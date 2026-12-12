import * as THREE from "three";
import { eulerToQuat, type LevelDefinition } from "@niddynight/shared";

/**
 * Builds the visual test environment from the shared level definition: the same
 * data the physics world is built from, so what you see is what you collide with.
 * Night-time palette as a nod to the eventual farm setting.
 */
export function buildEnvironment(scene: THREE.Scene, level: LevelDefinition): void {
  const skyColor = new THREE.Color(0x0d1530);
  scene.background = skyColor;
  scene.fog = new THREE.Fog(skyColor, 30, 140);

  // --- Lighting: cool moonlight key + hemisphere fill + low ambient. ---
  scene.add(new THREE.HemisphereLight(0x5a6fa8, 0x1d2a18, 0.9));
  scene.add(new THREE.AmbientLight(0x404a66, 0.6));

  const moon = new THREE.DirectionalLight(0xbfd0ff, 1.6);
  moon.position.set(-30, 50, 20);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const s = level.groundSize / 2;
  Object.assign(moon.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 150 });
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);

  // Visible moon disc in the light's direction.
  const moonDisc = new THREE.Mesh(
    new THREE.CircleGeometry(6, 24),
    new THREE.MeshBasicMaterial({ color: 0xe9eeff, fog: false }),
  );
  moonDisc.position.copy(moon.position).normalize().multiplyScalar(250);
  moonDisc.lookAt(0, 0, 0);
  scene.add(moonDisc);

  scene.add(createStars(1200, 300));
  scene.add(createGround(level.groundSize, level.groundColor));

  // --- Obstacles: one material per colour, flat-shaded for the low-poly look. ---
  const materials = new Map<number, THREE.MeshLambertMaterial>();
  const materialFor = (color: number) => {
    let m = materials.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, flatShading: true });
      materials.set(color, m);
    }
    return m;
  };

  for (const shape of level.shapes) {
    const geometry =
      shape.kind === "box"
        ? new THREE.BoxGeometry(shape.size[0], shape.size[1], shape.size[2])
        : new THREE.CylinderGeometry(shape.radius, shape.radius, shape.height, 10);
    const mesh = new THREE.Mesh(geometry, materialFor(shape.color));
    mesh.position.set(shape.pos[0], shape.pos[1], shape.pos[2]);
    if (shape.kind === "box") {
      const q = eulerToQuat(shape.rot);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Static geometry: skip per-frame matrix recomputation.
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene.add(mesh);
  }
}

/** Flat ground with per-triangle colour variation (gives motion cues and a low-poly look). */
function createGround(size: number, baseColor: number): THREE.Mesh {
  const segments = 48;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments).toNonIndexed();
  geo.rotateX(-Math.PI / 2);
  const base = new THREE.Color(baseColor);
  const colors = new Float32Array(geo.attributes.position!.count * 3);
  const c = new THREE.Color();
  // Deterministic pseudo-random so every client sees the same pattern.
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < colors.length; i += 9) {
    c.copy(base).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.06);
    for (let v = 0; v < 3; v++) c.toArray(colors, i + v * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function createStars(count: number, radius: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  let seed = 42;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    // Upper hemisphere only.
    const theta = rand() * Math.PI * 2;
    const y = 0.08 + rand() * 0.92;
    const r = Math.sqrt(1 - y * y);
    positions.set([Math.cos(theta) * r * radius, y * radius, Math.sin(theta) * r * radius], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, fog: false }));
}
