/**
 * Where the Milestone 8 machines, prisons and escape doors stand. The four
 * original machines (fuse box, generator, auger, pump) keep their bespoke
 * geometry in objectives.ts; the barn cage is now one of four prisons.
 */
export interface MachinePos {
  id: string;
  name: string;
  task: string;
  x: number;
  z: number;
  /** The side survivors stand on. */
  face: "+x" | "-x" | "+z" | "-z";
  color?: number;
}

export const FARM_SITE_POSITIONS = {
  machines: [
    // In the north cornfield's middle clearing (grid cell 9, 7).
    { id: "water_pump", name: "Irrigation pump", task: "Prime the irrigation pump in the north corn", x: -27.0, z: -65.0, face: "+x", color: 0x3f5a6a },
    // In the pasture's machine shed.
    { id: "fuel_pump", name: "Fuel pump", task: "Fix the fuel pump in the machine shed", x: 66.5, z: -50.0, face: "+z", color: 0x6a4a2e },
    // Under the orchard's press shed.
    { id: "press", name: "Cider press", task: "Restart the cider press in the orchard", x: 9.0, z: -65.6, face: "+z", color: 0x5a4632 },
  ] as MachinePos[],
  prisons: [
    { id: "barn_cage", name: "barn cage", x: 14.5, z: -2.7, lock: "-x" as const },
    { id: "west_cage", name: "west pen", x: -42.0, z: 4.0, lock: "+x" as const },
    { id: "orchard_cage", name: "orchard pen", x: 38.5, z: -73.0, lock: "-x" as const },
    { id: "pasture_cage", name: "pasture pen", x: 64.0, z: 14.0, lock: "-z" as const },
  ],
  escapes: [
    { id: "north_gate", name: "north gate", x: 20.0, z: -83.8, axis: "x" as const, outward: -1 as const },
    { id: "east_gate", name: "east gate", x: 87.8, z: -30.0, axis: "z" as const, outward: 1 as const },
  ],
};
