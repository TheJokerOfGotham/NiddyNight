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
const FEEL: Partial<Record<Surface, [relief: number, rim: number]>> = { fur: [5, 1], hair: [6, 0.9], cloth: [2.5, 0.6], skin: [0.8, 0.35], leather: [1.1, 0.2] };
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
#ifdef WOVEN_BANDS
// Bands woven into cloth, at fixed heights of the body as modelled.
vec3 woven = vec3( 1.0 );
for ( int i = 0; i < WOVEN_BANDS; i ++ ) {
  float from = abs( vBody.y - bands[i].x + 0.004 * sin( vBody.x * 23.0 + vBody.z * 17.0 ) ) - bands[i].y, thread = max( fwidth( from ), 0.0012 );
  woven = mix( woven, bandTint[int( bands[i].z )], smoothstep( thread, -thread, from ) );
}
diffuseColor.rgb *= mix( vec3( 1.0 ), woven, vSurf.x );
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

/** Bands woven into the cloth: two colours over the colour of the cloth, and each band's height, half width (m) and colour; later ones lie over earlier ones. */
export interface Weave { tints: readonly [THREE.Color, THREE.Color]; bands: ReadonlyArray<readonly [number, number, 0 | 1]> }

/** `glow`: lit by this share of its own colour whatever the light (hands close to the eye, at night). */
export function fleshMaterial(patch?: Patches, weave?: Weave, glow = 0): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (patch) material.defines = { COAT_PATCHES: patch.blots.length };
  if (weave) material.defines = { WOVEN_BANDS: weave.bands.length };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = detailUniforms.detailMap;
    shader.uniforms.detailStrength = detailUniforms.detailStrength;
    if (patch) Object.assign(shader.uniforms, {
      patchTint: { value: patch.tint },
      patchAt: { value: patch.blots.map((b) => new THREE.Vector3(b[0], b[1], b[2])) },
      patchSize: { value: patch.blots.map((b) => new THREE.Vector3(b[3], b[4], b[5])) },
    });
    if (weave) Object.assign(shader.uniforms, { bandTint: { value: weave.tints }, bands: { value: weave.bands.map((b) => new THREE.Vector3(...b)) } });
    const head = `#include <common>\n#define FLESH_TIER ${TIER[level]}\nvarying vec3 vRest;\nvarying vec3 vRestNormal;\nvarying vec2 vSurf;\nflat varying vec3 vFeel;\n#if defined( COAT_PATCHES ) || defined( WOVEN_BANDS )\nvarying vec3 vBody;\n#endif\n`;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `${head}attribute vec4 surf;
const float SIZE[${SURFACES.length}] = ${list((s) => 1 / SURFACE_TILE[s])};
const float RELIEF[${SURFACES.length}] = ${list((s) => (FEEL[s]?.[0] ?? 0) / 1000)};
const float RIM[${SURFACES.length}] = ${list((s) => FEEL[s]?.[1] ?? 0)};`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
int pattern = int( surf.x + 0.5 );
vRest = position * SIZE[pattern];
vRestNormal = normal;
#if defined( COAT_PATCHES ) || defined( WOVEN_BANDS )
vBody = position;
#endif
vSurf = surf.zw / 255.0;
vFeel = vec3( surf.x, RELIEF[pattern], RIM[pattern] );`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `${head}uniform highp sampler2DArray detailMap;\nuniform float detailStrength;\n#ifdef COAT_PATCHES\nuniform vec3 patchTint, patchAt[COAT_PATCHES], patchSize[COAT_PATCHES];\n#endif\n#ifdef WOVEN_BANDS\nuniform vec3 bandTint[2], bands[WOVEN_BANDS];\n#endif`)
      .replace("#include <color_fragment>", SURFACE)
      .replace("#include <lights_lambert_pars_fragment>", LIGHTING)
      .replace("#include <normal_fragment_maps>", RELIEF)
      .replace("#include <opaque_fragment>", glow ? `outgoingLight += diffuseColor.rgb * ${glow.toFixed(3)};\n${OUT}` : OUT);
  };
  material.customProgramCacheKey = () => `niddy-flesh-${TIER[level]}-${glow}`;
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
  /** Where the material's patches or bands may be: a place in the body as modelled, and its tint slot. */
  patched?: (p: THREE.Vector3, slot: number) => boolean;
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
  mesh.userData.refit = () => {
    const old = mesh.geometry;
    mesh.geometry = shape();
    if (old !== mesh.geometry) old.dispose();
  };
  return mesh;
}

/**
 * A piece of a body as a plain mesh, for a view of one's own hands: what follows these bones, with `pivot`
 * (its place in the body as modelled) at the origin. Null if the bundle didn't load.
 */
export function bodyPiece(name: string, bones: string[], pivot: readonly [number, number, number], material: THREE.Material): THREE.Mesh | null {
  if (!skinModel(name)) return null;
  const shape = () => {
    const m = skinModel(name + SUFFIX[level]) ?? skinModel(name)!, own = new Set(bones.map((b) => m.bones.indexOf(b)));
    const follows = (i: number) => {
      let share = 0;
      for (let k = 0; k < 4; k++) if (own.has(m.bone.getComponent(i, k))) share += m.weight.getComponent(i, k);
      return share > 0.5;
    };
    const to = new Map<number, number>(), index: number[] = [];
    for (let i = 0; i < m.index.count; i += 3) {
      const t = [m.index.getX(i), m.index.getX(i + 1), m.index.getX(i + 2)];
      if (t.every(follows)) for (const v of t) { if (!to.has(v)) to.set(v, to.size); index.push(to.get(v)!); }
    }
    const g = new THREE.BufferGeometry(), from = [...to.keys()];
    const pick = (a: THREE.BufferAttribute, size: number, off: readonly number[] = []) => {
      const data = new Float32Array(from.length * size);
      from.forEach((v, i) => { for (let k = 0; k < size; k++) data[i * size + k] = a.getComponent(v, k) - (off[k] ?? 0); });
      return new THREE.BufferAttribute(data, size);
    };
    g.setIndex(index);
    g.setAttribute("position", pick(m.position, 3, pivot));
    g.setAttribute("normal", pick(m.normal, 3));
    g.setAttribute("color", pick(m.color, 3));
    g.setAttribute("surf", pick(m.surf, 4));
    return g;
  };
  const mesh = new THREE.Mesh(shape(), material);
  mesh.userData.refit = () => { mesh.geometry.dispose(); mesh.geometry = shape(); };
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
    slots[i * 4 + 2] = o.patched?.(p.fromBufferAttribute(m.position, i), m.surf.getY(i)) ? 255 : 0;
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
