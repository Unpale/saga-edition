/**
 * What NPCs and creatures have that heroes do not: a Challenge Level.
 *
 *     A heroic NPC's is its heroic level. A nonheroic one's is a third of its nonheroic level, rounded down, with
 *     any heroic levels added. A beast's is its beast level less one. One with no classes at all has the number
 *     typed for it.
 */

/**
 * @param {{levels: number, nonheroic: boolean, beast: boolean}[]} classes
 * @param {number|null} typed   A Challenge Level set by hand, which stands in place of the rest
 * @returns {number|null} null: it cannot be told (no classes, nothing typed)
 */
export function challengeLevel(classes = [], typed = null) {
  if ( (typed !== null) && (typed !== undefined) && (typed !== "") ) return Number(typed);
  if ( !classes.length ) return null;
  const sum = list => list.reduce((total, c) => total + (c.levels ?? 0), 0);
  const beast = sum(classes.filter(c => c.beast)), nonheroic = sum(classes.filter(c => c.nonheroic && !c.beast)), heroic = sum(classes.filter(c => !c.nonheroic && !c.beast));
  return (beast ? Math.max(0, beast - 1) : 0) + Math.floor(nonheroic / 3) + heroic;
}
