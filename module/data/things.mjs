/** A thing that is not a creature, attacked: an unattended object of a square's size has this Reflex Defense. */
import { SAGA } from "../config.mjs";
export const THING_REFLEX = 5;

/** The figures of what stands for a thing on the map (module/objects.mjs), put over those of the creature it is made from. */
export function thingFigures(system, kind = "") {
  system.defenses.reflex.total = (kind === "missile") ? SAGA.missile.reflex : THING_REFLEX;
  system.dodgeBonus = 0;
}
