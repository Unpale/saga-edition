/**
 * What a bare hand deals: by the size of whoever strikes, and for a droid by the best appendage it has.
 * Touches nothing of Foundry.
 */
import { SAGA } from "./config.mjs";

const average = dice => { const m = /(\d+)d(\d+)/.exec(dice); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : (Number(dice) || 0); };

/** The dice of an unarmed strike. droid: the kinds of its appendages, or null for a creature of flesh. Empty: it has nothing to strike with. */
export function bareDice(size, { droid = null, steps = 0 } = {}) {
  const usual = droid ? (droid.map(kind => SAGA.droidUnarmed[kind]?.[size]).filter(Boolean).sort((a, b) => average(b) - average(a))[0] ?? "") : (SAGA.unarmedDamage[size] ?? "");
  const ladder = SAGA.unarmedSteps, at = ladder.indexOf(usual);
  // (Dice off the ladder, those of the largest sizes, climb no further.)
  return (!steps || (at < 0)) ? usual : ladder[Math.min(ladder.length - 1, Math.max(0, at + steps))];
}

/** The same for an actor. */
export function bareDamage(actor) {
  const s = actor?.system, fitted = actor?.itemTypes?.droidSystem ?? [];
  // (A droid whose sheet says nothing of how it moves or what it handles things with is taken to have hands.)
  const told = fitted.some(i => i.system.appendage || (i.system.category === "locomotion"));
  const parts = !s?.hasDroidSystems ? null : told ? fitted.map(i => i.system.appendage).filter(Boolean) : ["hand"];
  return bareDice(s?.size, { droid: parts, steps: s?.modifiers?.totals?.["unarmed.step"] ?? 0 });
}
