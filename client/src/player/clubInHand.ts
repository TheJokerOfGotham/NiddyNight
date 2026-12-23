import * as THREE from "three";
import { part } from "./figure.js";

/** Where the club sits in the hunter's hand, and how far it is tipped forward (rad). */
export const HELD = new THREE.Vector3(0, -0.08, -0.02), HELD_AT = 0.55;
/** The hunter's coat. */
export const COAT = new THREE.Color(0x241a17);
/** Of the model's size: it is held close to the eye. */
const SCALE = 0.72;

/**
 * The hunter's club as the hunter sees it, pointing up from the grip at the origin, with the glove and
 * sleeve that hold it: the same models the others see (CharacterRig), whose club hangs down from the hand.
 */
export function clubInHand(): THREE.Group {
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
  const box = (w: number, h: number, y: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, w).translate(0, y, 0), wood);
  const hanging = new THREE.Group();
  hanging.rotation.x = Math.PI;
  hanging.scale.setScalar(SCALE);
  hanging.add(...part("hunter.club", () => [box(0.07, 0.76, -0.37), box(0.14, 0.22, -0.76)]));
  // The hand, seen from the club: the other way round from the rig, where the club is at an angle in the hand.
  const hand = new THREE.Group(), forearm = new THREE.Group();
  hand.rotation.x = -HELD_AT;
  hand.position.copy(HELD).negate().applyAxisAngle(new THREE.Vector3(1, 0, 0), -HELD_AT);
  forearm.position.y = 0.28;
  forearm.add(...part("hunter.forearm", () => [], { tints: { fabric: COAT } }));
  hand.add(...part("hunter.fist", () => []), forearm);
  hanging.add(hand);
  const club = new THREE.Group();
  club.add(hanging);
  return club;
}
