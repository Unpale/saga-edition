/**
 * The vehicle sheet as the crew's display in a fight: everybody aboard has the same sheet open and reads off it how the
 * ship stands. What that takes beyond the numbers themselves is here, as pure functions the sheet calls:
 * how full a gauge is, what changed since the sheet was last drawn (shown beside the figure for a few seconds, on every
 * screen that has the sheet open, since each works it out from the same update), and which stations are the viewer's own.
 *
 * Nothing here touches Foundry.
 */

/** How long a change stays beside its figure, in milliseconds. */
export const DELTA_LASTS = 8000;

/** A gauge's fill, in per cent. */
export const percentOf = (value, max) => (max > 0) ? Math.round(Math.max(0, Math.min(1, value / max)) * 100) : 0;

/** The vitals a crew watches, as the sheet stands: hull, shields (null: none fitted), the step on the condition track. */
export function vitalsOf({ hp, shield, condition }) {
  return { hp: hp?.value ?? 0, shield: shield ? shield.current : null, up: shield ? !!shield.up : null, condition: condition ?? 0 };
}

/**
 * What changed between two readings of the vitals.
 * @returns {{key: string, by: number, worse: boolean}[]}  hp and shield: points gained or lost; condition: steps (down the track is worse);
 *   shieldState: 1 raised, -1 lowered
 */
export function vitalsDelta(before, after) {
  if ( !before || !after ) return [];
  const out = [];
  if ( after.hp !== before.hp ) out.push({ key: "hp", by: after.hp - before.hp, worse: after.hp < before.hp });
  if ( (before.shield !== null) && (after.shield !== null) && (after.shield !== before.shield) ) out.push({ key: "shield", by: after.shield - before.shield, worse: after.shield < before.shield });
  if ( (before.up !== null) && (after.up !== null) && (after.up !== before.up) ) out.push({ key: "shieldState", by: after.up ? 1 : -1, worse: !after.up });
  if ( after.condition !== before.condition ) out.push({ key: "condition", by: after.condition - before.condition, worse: after.condition > before.condition });
  return out;
}

/** The changes still worth showing: each key's latest, none older than they last. */
export function recentDeltas(list, now, lasts = DELTA_LASTS) {
  const latest = new Map();
  for ( const d of list ) if ( (now - d.at) < lasts ) latest.set(d.key, d);
  return [...latest.values()];
}

/** A change as it is written beside its figure: "−35", "+5". */
export const deltaText = by => `${by > 0 ? "+" : "\u2212"}${Math.abs(by)}`;

/**
 * Whether a station is the viewer's own: one of their characters sits there. (The GM runs every station, so none is marked for them.)
 * @param {string} occupant        The uuid of whoever sits there ("" for nobody)
 * @param {Iterable<string>} mine  The uuids of the actors this user owns
 */
export const isMine = (occupant, mine, isGM = false) => !isGM && !!occupant && new Set(mine).has(occupant);

/** For the stand-alone demo page: what the sheet adds to its context, made the same way. */
export function demoContext(context, { viewer, word }) {
  return {
    shieldPercent: percentOf(context.shield?.current, context.shield?.max), tempHp: 0, setup: viewer === "setup",
    stations: context.stations.map(s => ({ ...s, mine: isMine(s.mine ? "x" : "", ["x"], viewer !== "player") })),
    profile: { make: "", makeDefault: context.actor.name, unknownMake: false, hiding: null }
  };
}
