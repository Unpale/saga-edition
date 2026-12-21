/**
 * Weapon ranges: which band a distance falls in, and the attack penalty that goes with it.
 * Plain arithmetic, testable on its own.
 */

/**
 * The far ends of a weapon's point-blank, short, medium and long range, in squares.
 * @param {object} weapon   The weapon's data: its own "ranges" ("6/8/10/12") or a "range" kind
 * @param {Record<string, number[]>} tables   The standard range tables, by kind
 * @returns {number[]|null}  null when the weapon has no range set
 */
export function rangeLimits(weapon, tables) {
  const own = /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(weapon?.ranges ?? "");
  if ( own ) return own.slice(1).map(Number);
  return tables[weapon?.range] ?? null;
}

/**
 * The band a distance falls in and its penalty.
 * @param {number} distance    In squares
 * @param {number[]} limits    From rangeLimits
 * @param {object} [o]
 * @param {string} [o.accuracy]   "accurate": no penalty at short range. "inaccurate": cannot reach long range.
 * @param {Record<string, number>} o.penalties   Penalty by band
 * @param {number} [o.lost]       How many of its furthest bands the weapon cannot reach (a silencer: 2)
 * @param {number} [o.stunRange]  Set when the weapon is on stun: it reaches this far and takes no range penalty
 * @returns {{band: "pointBlank"|"short"|"medium"|"long"|"beyond", penalty: number}}
 */
export function rangeBand(distance, limits, { accuracy = "", penalties, stunRange = null, lost = 0, easyShort = false } = {}) {
  if ( stunRange !== null ) return { band: distance <= stunRange ? "pointBlank" : "beyond", penalty: 0 };
  const names = ["pointBlank", "short", "medium", "long"];
  const index = limits.findIndex(limit => distance <= limit);
  let band = index < 0 ? "beyond" : names[index];
  if ( (band === "long") && (accuracy === "inaccurate") ) band = "beyond";
  if ( (index >= 0) && (index >= names.length - Math.max(0, lost)) ) band = "beyond";
  return bandPenalty(band, { accuracy, penalties, easyShort });
}

/** The penalty of a band, for a weapon of this accuracy. */
export function bandPenalty(band, { accuracy = "", penalties, easyShort = false }) {
  if ( band === "beyond" ) return { band, penalty: 0 };
  const penalty = ((band === "short") && ((accuracy === "accurate") || easyShort)) ? 0 : (penalties[band] ?? 0);
  return { band, penalty };
}

/* -------------------------------------------- */
/*  Weapon sizes                                */
/* -------------------------------------------- */

/**
 * How a weapon is handled, from its size against its wielder's: light when it is smaller, one-handed when
 * it is the same size, two-handed when it is one size larger, and too large to use beyond that.
 * @param {string} weaponSize    A size key ("small"), or "" when the weapon has no size set
 * @param {string} wielderSize   A size key
 * @param {string[]} order       Every size key, smallest first
 * @returns {""|"light"|"oneHanded"|"twoHanded"|"tooLarge"}  "" when it cannot be told
 */
export function weaponHandling(weaponSize, wielderSize, order) {
  const w = order.indexOf(weaponSize), c = order.indexOf(wielderSize);
  if ( (w < 0) || (c < 0) ) return "";
  if ( w < c ) return "light";
  if ( w === c ) return "oneHanded";
  return (w === c + 1) ? "twoHanded" : "tooLarge";
}
