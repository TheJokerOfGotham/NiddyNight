import * as THREE from "three";
import { skinModel, type SkinModel } from "../assets/modelLibrary.js";
import type { QualityLevel } from "../core/quality.js";
import { detailUniforms, SURFACE_TILE, SURFACES, surfaceIndex, type Surface } from "./detailTextures.js";

/**
 * How people and animals are drawn: one Lambert material whose surface comes from the same procedural
 * patterns as the farm (fur, hide, leather, cloth, hair), projected from the pose the body was modelled
 * in, so a pattern stays on the skin however it bends and models need no UVs.
 *
 *   Low     the pattern from the side a surface faces, a soft edge of light on fur and cloth
 *   Medium  the pattern blended from three sides, and as relief
 *   High    also a shine: wet noses, eyes, horn, leather, a brushed coat
 *
 * Per corner, `surf`: pattern, tint slot (used when a body is coloured, not drawn), whether a coat's patches
 * reach here, and gloss.
 */
const TIER: Record<QualityLevel, number> = { low: 0, medium: 1, high: 2 };
const SUFFIX: Record<QualityLevel, string> = { low: "@low", medium: "@medium", high: "" };
let level: QualityLevel = "medium";

/** Relief (mm at full contrast) and edge light of a pattern. */
const FEEL: Partial<Record<Surface, [relief: number, rim: number]>> = { fur: [5, 1], hair: [6, 0.9], cloth: [2.5, 0.6], skin: [1.2, 0.35], leather: [2.5, 0.2] };
const list = (f: (s: Surface) => number) => `float[](${SURFACES.map((s) => f(s).toFixed(4)).join(", ")})`;

const LIGHTING = /* glsl */ `
#include <lights_lambert_pars_fragment>
#if FLESH_TIER > 1
float fleshGloss = 0.0;
void RE_Direct_Flesh( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Lambert( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( fleshGloss < 0.02 ) return;
  float shine = saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) );
  reflectedLight.directSpecular += directLight.color * saturate( dot( geometryNormal, directLight.direction ) * 4.0 ) * fleshGloss * fleshGloss * 0.32 * pow( shine, mix( 9.0, 70.0, fleshGloss ) );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Flesh
#endif`;

const SURFACE = /* glsl */ `
#include <color_fragment>
vec3 side = abs( vRestNormal );
#if FLESH_TIER > 0
side = pow( side, vec3( 5.0 ) );
side /= side.x + side.y + side.z;
float hide = texture( detailMap, vec3( vRest.zy, vFeel.x ) ).r * side.x + texture( detailMap, vec3( vRest.zx, vFeel.x ) ).r * side.y + texture( detailMap, vec3( vRest.xy, vFeel.x ) ).r * side.z;
#else
// One look-up; the gradients are the body's own, so there is no seam where the side changes.
vec3 gx = dFdx( vRest ), gy = dFdy( vRest );
bool fromSide = side.x > max( side.y, side.z ), fromTop = side.y > side.z;
#define FACED( v ) ( fromSide ? (v).zy : fromTop ? (v).zx : (v).xy )
float hide = textureGrad( detailMap, vec3( FACED( vRest ), vFeel.x ), FACED( gx ), FACED( gy ) ).r;
#endif
#ifdef COAT_PATCHES
// How far from the nearest patch, in patches; its edge wavers, and hairs of both colours cross it.
float edge = 9.0;
for ( int i = 0; i < COAT_PATCHES; i ++ ) edge = min( edge, length( ( vBody - patchAt[i] ) / patchSize[i] ) );
edge += 0.13 * sin( vBody.z * 11.0 + vBody.y * 7.0 + vBody.x * 5.0 ) + 0.07 * sin( vBody.y * 19.0 - vBody.z * 13.0 + vBody.x * 9.0 ) - 1.0 + ( hide - 0.5 ) * 0.22;
float soft = max( fwidth( edge ), 0.02 );
diffuseColor.rgb *= mix( vec3( 1.0 ), patchTint, smoothstep( soft, -soft, edge ) * vSurf.x );
#endif
diffuseColor.rgb *= 1.0 + ( hide - 0.5 ) * 2.6 * detailStrength;`;

const RELIEF = /* glsl */ `
#include <normal_fragment_maps>
#if FLESH_TIER > 0
{
  vec3 px = dFdx( -vViewPosition ), py = dFdy( -vViewPosition ), r1 = cross( py, normal ), r2 = cross( normal, px );
  float det = dot( px, r1 );
  vec3 slope = sign( det ) * ( dFdx( hide ) * r1 + dFdy( hide ) * r2 ) * vFeel.y;
  normal = normalize( max( abs( det ), 1e-9 ) * normal - slope );
}
#endif
#if FLESH_TIER > 1
fleshGloss = vSurf.y * ( 0.75 + ( hide - 0.5 ) );
#endif`;

const OUT = /* glsl */ `
// Hair and nap catch the light that grazes them: the outline reads at night, and only where there is light.
float graze = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
outgoingLight *= 1.0 + graze * graze * graze * vFeel.z;
outgoingLight += reflectedLight.directSpecular;
#include <opaque_fragment>`;

/** Patches of a coat: their colour over the colour of the coat, and rounded blots, each a middle and its reach (across, up, along). */
export interface Patches { tint: THREE.Color; blots: ReadonlyArray<readonly [number, number, number, number, number, number]> }

export function fleshMaterial(patch?: Patches): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (patch) material.defines = { COAT_PATCHES: patch.blots.length };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = detailUniforms.detailMap;
    shader.uniforms.detailStrength = detailUniforms.detailStrength;
    if (patch) Object.assign(shader.uniforms, {
      patchTint: { value: patch.tint },
      patchAt: { value: patch.blots.map((b) => new THREE.Vector3(b[0], b[1], b[2])) },
      patchSize: { value: patch.blots.map((b) => new THREE.Vector3(b[3], b[4], b[5])) },
    });
    const head = `#include <common>\n#define FLESH_TIER ${TIER[level]}\nvarying vec3 vRest;\nvarying vec3 vRestNormal;\nvarying vec2 vSurf;\nflat varying vec3 vFeel;\n#ifdef COAT_PATCHES\nvarying vec3 vBody;\n#endif\n`;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `${head}attribute vec4 surf;
const float SIZE[${SURFACES.length}] = ${list((s) => 1 / SURFACE_TILE[s])};
const float RELIEF[${SURFACES.length}] = ${list((s) => (FEEL[s]?.[0] ?? 0) / 1000)};
const float RIM[${SURFACES.length}] = ${list((s) => FEEL[s]?.[1] ?? 0)};`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
int pattern = int( surf.x + 0.5 );
vRest = position * SIZE[pattern];
vRestNormal = normal;
#ifdef COAT_PATCHES
vBody = position;
#endif
vSurf = surf.zw / 255.0;
vFeel = vec3( surf.x, RELIEF[pattern], RIM[pattern] );`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `${head}uniform highp sampler2DArray detailMap;\nuniform float detailStrength;\n#ifdef COAT_PATCHES\nuniform vec3 patchTint, patchAt[COAT_PATCHES], patchSize[COAT_PATCHES];\n#endif`)
      .replace("#include <color_fragment>", SURFACE)
      .replace("#include <lights_lambert_pars_fragment>", LIGHTING)
      .replace("#include <normal_fragment_maps>", RELIEF)
      .replace("#include <opaque_fragment>", OUT);
  };
  material.customProgramCacheKey = () => `niddy-flesh-${TIER[level]}`;
  return material;
}

/** Tints by slot; a slot without one keeps its own colour. */
export type Tints = Partial<Record<Surface, THREE.Color>>;

export interface SkinOptions {
  /** Every bone of the model, as it stands in the pose the body was modelled in. */
  bones: Record<string, THREE.Object3D>;
  material: THREE.Material;
  tints: Tints;
  bounds: THREE.Sphere;
  /** Where the material's patches may be, in the body as modelled. */
  patched?: (p: THREE.Vector3) => boolean;
}

/**
 * A body modelled as one skin (blender/scripts/flesh.py) on the bones its view animates, or null if its bundle
 * didn't load. It follows the quality setting: fewer triangles on lower levels, the same bones.
 */
export function skinnedModel(name: string, o: SkinOptions): THREE.SkinnedMesh | null {
  const first = skinModel(name);
  if (!first) return null;
  const bones = first.bones.map((b) => {
    const bone = o.bones[b];
    if (!bone) throw new Error(`${name}: no bone ${b}`);
    return bone;
  });
  const made = new Map<string, THREE.BufferGeometry>();
  const shape = () => {
    const key = skinModel(name + SUFFIX[level]) ? name + SUFFIX[level] : name;
    let g = made.get(key);
    if (!g) made.set(key, (g = coloured(skinModel(key)!, o)));
    return g;
  };
  const mesh = new THREE.SkinnedMesh(shape(), o.material);
  mesh.bind(new THREE.Skeleton(bones as THREE.Bone[], bones.map((b) => b.matrixWorld.clone().invert())), new THREE.Matrix4());
  mesh.boundingSphere = o.bounds;
  mesh.userData.refit = () => { mesh.geometry = shape(); };
  return mesh;
}

function coloured(m: SkinModel, o: SkinOptions): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = m.position.count, colors = new Uint16Array(n * 3), slots = new Uint8Array((m.surf.array as Uint8Array).slice());
  const tint = new Map(Object.entries(o.tints).map(([s, c]) => [surfaceIndex(s as Surface), c!])), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = tint.get(m.surf.getY(i));
    colors[i * 3] = m.color.getX(i) * (t?.r ?? 1) * 65535;
    colors[i * 3 + 1] = m.color.getY(i) * (t?.g ?? 1) * 65535;
    colors[i * 3 + 2] = m.color.getZ(i) * (t?.b ?? 1) * 65535;
    slots[i * 4 + 2] = o.patched?.(p.fromBufferAttribute(m.position, i)) ? 255 : 0;
  }
  g.setIndex(m.index);
  g.setAttribute("position", m.position);
  g.setAttribute("normal", m.normal);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3, true));
  g.setAttribute("surf", new THREE.BufferAttribute(slots, 4));
  g.setAttribute("skinIndex", m.bone);
  g.setAttribute("skinWeight", m.weight);
  return g;
}

/** The quality setting changed: other shapes now, and other shaders once the materials are compiled again (recompile). */
export function setFleshLevel(to: QualityLevel, scene?: THREE.Object3D): void {
  level = to;
  scene?.traverse((o) => (o.userData.refit as (() => void) | undefined)?.());
}
