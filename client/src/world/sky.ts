import * as THREE from "three";

/**
 * The night sky: a gradient with a hazy band of stars, thin cloud lit by the moon, scattered stars, the
 * moon itself and two lines of hills behind the trees. The costly part (cloud and haze noise) is drawn
 * ONCE into a small cube map at start-up; per frame the sky is one texture lookup, the same at every
 * quality level. Everything is drawn round the camera at infinity, so it never moves or clips.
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

/** Plane of the star haze (its normal). */
const BAND = new THREE.Vector3(0.62, 0.5, 0.6).normalize();

export function buildSky(renderer: THREE.WebGLRenderer, zenith: THREE.Color, horizon: THREE.Color, moonDir: THREE.Vector3): THREE.Group {
  const sky = new THREE.Group();
  sky.name = "sky";
  const map = bakeDome(renderer, zenith, horizon, moonDir);
  const add = <T extends THREE.Object3D>(o: T, order: number): T => {
    o.renderOrder = order;
    o.frustumCulled = false;
    o.matrixAutoUpdate = false;
    sky.add(o);
    return o;
  };

  add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { map: { value: map } },
    vertexShader: `${AT_INFINITY} varying vec3 vDir; void main() { vDir = position; gl_Position = atInfinity(position); }`,
    // A little noise against banding: these are the darkest, smoothest colours in the game.
    fragmentShader: `uniform samplerCube map; varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(textureCube(map, vDir).rgb, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`,
  })), -10);
  add(hills(horizon), -9);
  add(stars(renderer, map), -8);

  const moon = add(new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    vertexShader: `${AT_INFINITY} varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = atInfinity(mat3(modelMatrix) * position + modelMatrix[3].xyz); }`,
    fragmentShader: `${NOISE} varying vec2 vP;
      void main() {
        float r = length(vP) / 0.8;
        float seas = smoothstep(0.42, 0.62, fbm(vec3(vP * 2.1 + 3.0, 1.5))) * 0.26 + (fbm(vec3(vP * 6.0, 4.0)) - 0.5) * 0.16;
        vec3 c = vec3(0.80, 0.85, 1.0) * (1.0 - seas) * (1.0 - 0.18 * r * r);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.96, 1.0, r)));
        #include <colorspace_fragment>
      }`,
  })), -7);
  moon.position.copy(moonDir).multiplyScalar(100);
  moon.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), moonDir.clone().negate());
  moon.updateMatrix();
  return sky;
}

/** Gradient, moon glow, star haze and clouds in a cube map; alpha = how much of a star gets through. */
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
        // Cloud: a flat layer seen in perspective, thin, brighter where the moon stands behind it.
        vec3 q = vec3(d.xz / (up + 0.22) * vec2(1.5, 2.3), 3.0);
        float f = fbm(q + fbm(q * 1.7) * 0.9);
        float cover = smoothstep(0.56, 0.86, f) * smoothstep(0.02, 0.22, d.y);
        vec3 cloud = mix(c, horizon * 1.05, 0.55) + glow * (pow(m, 5.0) * 0.22 + pow(m, 30.0) * 0.35);
        c = mix(c, cloud, cover * 0.8);
        c += glow * (pow(m, 60.0) * 0.8 + pow(m, 6.0) * 0.16) * (1.0 - cover * 0.35);
        gl_FragColor = vec4(c, 1.0 - cover * 0.9);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material);
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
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
function stars(renderer: THREE.WebGLRenderer, map: THREE.CubeTexture): THREE.Points {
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
    uniforms: { map: { value: map }, ratio: { value: 1 } },
    vertexShader: `${AT_INFINITY} attribute vec4 look; uniform samplerCube map; uniform float ratio; varying vec3 vColor;
      void main() { vColor = look.rgb * texture(map, position).a; gl_Position = atInfinity(position); gl_PointSize = look.a * ratio; }`,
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
