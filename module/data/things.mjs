/** A thing that is not a creature, attacked: an unattended object of a square's size has this Reflex Defense. */
import { SAGA } from "../config.mjs";
import { reflexOf } from "../itemtargets.mjs";
import { objectReflex } from "../freeobjects.mjs";
export const THING_REFLEX = 5;

/** The figures of what stands for a thing on the map (module/objects.mjs), put over those of the creature it is made from. */
export function thingFigures(system, kind = "", thing = null) {
  // (An item: by its size and by who has it.)
  system.defenses.reflex.total = (kind === "missile") ? SAGA.missile.reflex : (kind === "item") ? reflexOf(thing)
    // (A free-standing object: 5 and its size.)
    : (kind === "object") ? objectReflex(thing, system.parent?.token?.parent) : THING_REFLEX;
  system.dodgeBonus = 0;
}
