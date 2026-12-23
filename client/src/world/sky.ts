import * as THREE from "three";
import { weather } from "../render/weather.js";

/**
 * The night sky: a gradient with a hazy band of stars, clouds lit by the moon, scattered stars, the
 * moon itself and two lines of hills behind the trees. The costly part (cloud and haze noise) is drawn
 * ONCE into two small cube maps at start-up: the sky behind the clouds, and how thick the clouds are.
 * Per frame the sky is two texture lookups, the same at every quality level, and only where nothing
 * stands in front of it. The clouds turn slowly and close up when it rains (weather.ts); overcast is as
 * bright as clear, so the weather never decides how well anyone sees.
 * Everything is drawn round the camera at infinity, so it never moves or clips.
 */
const NOISE = /* glsl */ `
  float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;

/** Rotation of the camera only, at the far plane. */
const AT_INFINITY = /* glsl */ `
  vec4 atInfinity(vec3 p) { vec4 q = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0); q.z = q.w * 0.999999; return q; }`;

/**
 * Clouds towards a direction. `cloudAt`: x = thickness of the cloud field, y = its finer grain;
 * `cloudCover`: how much of the sky behind it is hidden, thin at the edges.
 */
const CLOUDS = /* glsl */ `
  uniform samplerCube clouds; uniform float overcast; uniform vec2 turn;
  vec2 cloudAt(vec3 d) { return texture(clouds, vec3(turn.x * d.x - turn.y * d.z, d.y, turn.y * d.x + turn.x * d.z)).rg; }
  float cloudCover(float f, float up) {
    float edge = mix(0.44, 0.08, overcast);
    return smoothstep(edge, edge + 0.26, f) * smoothstep(0.0, 0.2, up) * mix(0.86, 0.96, overcast);
  }`;

/** Plane of the star haze (its normal). */
const BAND = new THREE.Vector3(0.62, 0.5, 0.6).normalize();

export function buildSky(renderer: THREE.WebGLRenderer, zenith: THREE.Color, horizon: THREE.Color, moonDir: THREE.Vector3): THREE.Group {
  const sky = new THREE.Group();
  sky.name = "sky";
  const map = bakeDome(renderer, zenith, horizon, moonDir);
  const cloud = { clouds: { value: bakeClouds(renderer) }, overcast: weather.overcast, turn: weather.turn };
  const add = <T extends THREE.Object3D>(o: T, order: number): T => {
    o.renderOrder = order;
    o.frustumCulled = false;
    o.matrixAutoUpdate = false;
    sky.add(o);
    return o;
  };

  add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { map: { value: map }, horizon: { value: horizon }, moonDir: { value: moonDir }, ...cloud },
    vertexShader: `${AT_INFINITY} varying vec3 vDir; void main() { vDir = position; gl_Position = atInfinity(position); }`,
    // A little noise against banding: these are the darkest, smoothest colours in the game.
    fragmentShader: `${CLOUDS} uniform samplerCube map; uniform vec3 horizon; uniform vec3 moonDir; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir), c = textureCube(map, vDir).rgb;
        vec2 f = cloudAt(vDir);
        float cover = cloudCover(f.x, d.y), m = max(dot(d, moonDir), 0.0), m2 = m * m, m8 = m2 * m2 * m2 * m2;
        // Thick cloud is darker below; thin cloud lets the moon through, most of all at its edges.
        float thick = smoothstep(0.35, 0.95, f.x);
        vec3 body = horizon * mix(vec3(0.98, 0.97, 0.94), vec3(0.62, 0.60, 0.60), thick) * (0.64 + 0.5 * f.y) * (1.0 - 0.14 * overcast);
        float rim = cover * (1.0 - cover) * 4.0 * (1.0 - 0.75 * overcast);
        vec3 moonlight = vec3(0.082, 0.108, 0.203);
        body += moonlight * (rim * (0.12 + 0.5 * m2 * m2 + 0.7 * m8) + (1.0 - 0.7 * thick) * (0.10 * m2 * m2 + (0.55 - 0.25 * overcast) * m8 * m8 * m8));
        c = mix(c, body, cover);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`,
  })), 10); // after everything solid: nothing is worked out for sky that can't be seen
  add(hills(horizon), 11);
  add(stars(renderer, cloud), -8);

  const moon = add(new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { ...cloud },
    vertexShader: `${AT_INFINITY} varying vec2 vP; varying vec3 vDir; void main() { vP = uv * 2.0 - 1.0; vDir = mat3(modelMatrix) * position + modelMatrix[3].xyz; gl_Position = atInfinity(vDir); }`,
    fragmentShader: `${NOISE} ${CLOUDS} varying vec2 vP; varying vec3 vDir;
      void main() {
        float r = length(vP) / 0.8;
        float seas = smoothstep(0.42, 0.62, fbm(vec3(vP * 2.1 + 3.0, 1.5))) * 0.26 + (fbm(vec3(vP * 6.0, 4.0)) - 0.5) * 0.16;
        vec3 c = vec3(0.80, 0.85, 1.0) * (1.0 - seas) * (1.0 - 0.18 * r * r);
        float clear = 1.0 - cloudCover(cloudAt(vDir).x, 1.0) * mix(0.6, 1.0, overcast);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.96, 1.0, r)) * clear * clear);
        #include <colorspace_fragment>
      }`,
  })), -7);
  moon.position.copy(moonDir).multiplyScalar(100);
  moon.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), moonDir.clone().negate());
  moon.updateMatrix();
  return sky;
}

/** The sky behind the clouds: gradient, moon halo and star haze in a cube map. */
function bakeDome(renderer: THREE.WebGLRenderer, zenith: THREE.Color, horizon: THREE.Color, moonDir: THREE.Vector3): THREE.CubeTexture {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { zenith: { value: zenith }, horizon: { value: horizon }, moonDir: { value: moonDir }, band: { value: BAND }, glow: { value: new THREE.Color(0x56628c) } },
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${NOISE} uniform vec3 zenith; uniform vec3 horizon; uniform vec3 moonDir; uniform vec3 band; uniform vec3 glow; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0), m = max(dot(d, moonDir), 0.0);
        vec3 c = mix(horizon, zenith, pow(up, 0.45));
        // Star haze: a soft band with a dark lane through it.
        float off = dot(d, band), n = fbm(d * 5.0 + 11.0);
        float haze = exp(-off * off * 16.0) * (0.35 + 1.1 * n) * (1.0 - 0.75 * exp(-pow((off + (n - 0.5) * 0.22) * 13.0, 2.0)));
        c += vec3(0.010, 0.011, 0.017) * haze * smoothstep(0.05, 0.4, d.y);
        // The moon's glow, and a faint ring of ice haze around it.
        float ring = (acos(min(m, 1.0)) - 0.3) * 30.0;
        c += glow * (pow(m, 60.0) * 0.8 + pow(m, 6.0) * 0.16 + exp(-ring * ring) * 0.028);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  return bakeCube(renderer, material, 512, THREE.HalfFloatType);
}

/** How thick the cloud is in every direction (x), and its grain (y). Unlit: the clouds move, the moon doesn't. */
function bakeClouds(renderer: THREE.WebGLRenderer): THREE.CubeTexture {
  return bakeCube(renderer, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${NOISE} varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // A flat layer seen in perspective: long banks, broken up by finer billows.
        vec3 q = vec3(d.xz / (max(d.y, 0.0) + 0.2) * vec2(1.0, 1.7), 3.0);
        float bend = fbm(q * 1.6 + 5.0);
        float banks = fbm(q * 0.9 + bend * 0.8), billows = fbm(q * 3.4 + bend * 1.6);
        float f = banks * 0.68 + billows * 0.32;
        gl_FragColor = vec4(clamp((f - 0.27) * 2.1, 0.0, 1.0), clamp((fbm(q * 5.0 + bend * 2.0 + 9.0) - 0.5) * 1.6 + 0.5, 0.0, 1.0), 0.0, 1.0);
      }`,
  }), 256, THREE.UnsignedByteType);
}

/** Draws a dome once into a cube map. */
function bakeCube(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, size: number, type: THREE.TextureDataType): THREE.CubeTexture {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material);
  const target = new THREE.WebGLCubeRenderTarget(size, { type, generateMipmaps: false, minFilter: THREE.LinearFilter });
  const scene = new THREE.Scene();
  scene.add(dome);
  const shadows = renderer.shadowMap.needsUpdate;
  new THREE.CubeCamera(0.1, 100, target).update(renderer, scene);
  renderer.shadowMap.needsUpdate = shadows;
  dome.geometry.dispose();
  material.dispose();
  return target.texture;
}

/** Many faint stars and a few bright ones, some of them warm or blue, thicker along the haze. Dimmed by cloud. */
function stars(renderer: THREE.WebGLRenderer, cloud: Record<string, THREE.IUniform>): THREE.Points {
  const count = 1700, position = new Float32Array(count * 3), look = new Float32Array(count * 4);
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    do {
      const a = rand() * Math.PI * 2, y = 0.04 + rand() * 0.96, r = Math.sqrt(1 - y * y);
      p.set(Math.cos(a) * r, y, Math.sin(a) * r);
    } while (rand() > 0.45 + 0.55 * Math.exp(-(p.dot(BAND) ** 2) * 14));
    position.set([p.x * 100, p.y * 100, p.z * 100], i * 3);
    const bright = rand() ** 7, tint = rand();
    const c = tint < 0.12 ? [1, 0.8, 0.62] : tint < 0.35 ? [0.74, 0.84, 1] : [0.95, 0.96, 1];
    const level = (0.16 + 0.84 * bright + 0.2 * rand()) * Math.min(1, p.y * 5);
    look.set([c[0]! * level, c[1]! * level, c[2]! * level, 1.3 + bright * 2.6], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("look", new THREE.BufferAttribute(look, 4));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { ...cloud, ratio: { value: 1 } },
    vertexShader: `${AT_INFINITY} ${CLOUDS} attribute vec4 look; uniform float ratio; varying vec3 vColor;
      void main() { vColor = look.rgb * (1.0 - cloudCover(cloudAt(position).x, 1.0)); gl_Position = atInfinity(position); gl_PointSize = look.a * ratio; }`,
    fragmentShader: `varying vec3 vColor; void main() {
      gl_FragColor = vec4(vColor * smoothstep(1.0, 0.35, length(gl_PointCoord * 2.0 - 1.0)), 1.0);
      #include <colorspace_fragment>
    }`,
  }));
  points.onBeforeRender = () => { (points.material as THREE.ShaderMaterial).uniforms.ratio!.value = Math.max(1, renderer.getPixelRatio()); };
  return points;
}

/** Two ridges on the horizon, a shade darker than the haze they stand in and dissolving into it below. */
function hills(horizon: THREE.Color): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], n = 128;
  const wave = (a: number, k: number) => Math.sin(a * 3 + k) * 0.35 + Math.sin(a * 7 + k * 3) * 0.35 + Math.sin(a * 13 + k * 7) * 0.2 + Math.sin(a * 29 + k * 2) * 0.05;
  for (const [k, base, height, tone] of [[1.3, 7, 4.6, 0.78], [4.1, 3.6, 3.4, 0.6]] as const) {
    const top = (i: number) => base + height * wave((i / n) * Math.PI * 2, k);
    for (let i = 0; i < n; i++) {
      const at = (j: number, y: number, t: number) => {
        const a = (j / n) * Math.PI * 2;
        pos.push(Math.cos(a) * 100, y, Math.sin(a) * 100);
        col.push(horizon.r * t, horizon.g * t, horizon.b * t);
      };
      at(i, -1, 1); at(i + 1, top(i + 1), tone); at(i, top(i), tone);
      at(i, -1, 1); at(i + 1, -1, 1); at(i + 1, top(i + 1), tone);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("tone", new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthWrite: false, fog: false,
    vertexShader: `${AT_INFINITY} attribute vec3 tone; varying vec3 vTone; void main() { vTone = tone; gl_Position = atInfinity(position); }`,
    fragmentShader: `varying vec3 vTone; void main() { gl_FragColor = vec4(vTone, 1.0);
      #include <colorspace_fragment>
    }`,
  }));
}
