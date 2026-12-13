import { PROP_TYPES } from "@niddynight/shared";
for (const t of PROP_TYPES) console.log(t.id.padEnd(14), t.size.padEnd(7), "r", t.collision.radius, "h", t.collision.height);
