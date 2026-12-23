import * as THREE from "three";
import { bodyPiece, fleshMaterial } from "../render/flesh.js";

/** Where the club sits in the hunter's hand, and how far it is tipped forward (rad). */
export const HELD = new THREE.Vector3(0, -0.08, -0.02), HELD_AT = 0.55;
/** Of the model's size: it is held close to the eye. */
const SCALE = 0.72;
/** The hunter's wrist in the body as modelled (blender/scripts/models/hunter.py). */
export const WRIST = [0.3, 0.78, 0] as const;

/**
 * The hunter's club as the hunter sees it, pointing up from the grip at the origin, with the glove and
 * sleeve that hold it: cut from the body the others see (CharacterRig), whose club hangs down from the hand.
 */
export function clubInHand(): THREE.Group {
  const hanging = new THREE.Group();
  hanging.rotation.x = Math.PI;
  hanging.scale.setScalar(SCALE);
  // Everything at its place in the body, then turned so that the club, tipped forward there, hangs straight.
  const held = bodyPiece("hunter", ["club", "hand.r", "elbow.r"], [WRIST[0] + HELD.x, WRIST[1] + HELD.y, WRIST[2] + HELD.z], fleshMaterial());
  if (held) {
    held.rotation.x = -HELD_AT;
    hanging.add(held);
  } else {
    const wood = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
    const box = (w: number, h: number, y: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, w).translate(0, y, 0), wood);
    hanging.add(box(0.07, 0.76, -0.37), box(0.14, 0.22, -0.76));
  }
  const club = new THREE.Group();
  club.add(hanging);
  return club;
}
