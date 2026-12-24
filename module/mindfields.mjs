/**
 * What the Force and the mind do to one another, as arithmetic: a power's result a step lower, one Force Point paid for
 * several copies of a talent, how a suite of powers is made up. Testable on its own.
 */

const low = text => String(text ?? "").trim().toLowerCase();

/** The results at which a power does something else: its table's, and those its effects are tied to. */
export function bandsOf(system) {
  const tied = [...(system.effects ?? [])].filter(e => (e.atResult > 1) && !e.cost && !e.isCost).map(e => e.atResult);
  return [...new Set([...[...(system.tiers ?? [])].map(t => t.dc), ...tied])].sort((a, b) => a - b);
}

/** The highest result of a power that does what the band below does. One that does the same whatever is rolled is not lessened. */
export function oneStepLower(system, total) {
  const bands = bandsOf(system), top = bands.filter(dc => dc <= total).at(-1);
  return ((bands.length < 2) || (top === undefined)) ? total : top - 1;
}

/** Bonuses bought with one Force Point however many copies of their item there are: offered once, added together. */
export function mergePaid(bonuses) {
  const out = [];
  for ( const b of bonuses ) {
    const same = b.onePoint ? out.find(o => o.onePoint && (o.source === b.source) && (o.index === b.index)) : null;
    if ( same ) same.value += b.value; else out.push({ ...b });
  }
  return out;
}

/**
 * What a suite of powers lacks of what some of its places ask for.
 * @param {object} o  dark, light, total: powers known; allowed: places; needDark: how many must be of the dark side; noLight: places no
 *                    light side power may take
 * @returns {{dark: number, light: number}}  dark side powers still missing that no free place is left for; light side powers too many
 */
export function powerMix({ dark = 0, light = 0, total = 0, allowed = 0, needDark = 0, noLight = 0 }) {
  return { dark: Math.max(0, needDark - dark - Math.max(0, allowed - total)), light: noLight ? Math.max(0, light - Math.max(0, allowed - noLight)) : 0 };
}

/** Whether a creature is kept from using a power on another, by the notes ({ power, on }) it carries. */
export const barredOn = (notes, power, uuid) => [...(notes ?? [])].some(b => b && (b.on === uuid) && (low(b.power) === low(power)));

/** A creature that resists being moved wins with a check that equals the power's: the power must beat it. */
export const holdsFirm = (power, grapple) => grapple >= power;

/** Whether somebody perceives a creature at all: sees it with nothing between them, or hears it. */
export const perceives = ({ clear = true, blind = false, deaf = false }) => (clear && !blind) || !deaf;
