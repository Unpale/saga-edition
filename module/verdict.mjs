/** What a roll came to against what it was set against, by its total as it stands now. No imports: whoever needs it may read it. */

/** How a roll stands against what it was set against. `good` is null when it was set against nothing. */
export function standing(roll) {
  const v = roll.verdict, total = roll.total ?? 0, natural = roll.natural ?? 0;
  if ( v?.kind === "attack" ) return { good: !v.never && (!!v.sure || ((natural !== 1) && ((natural === 20) || (total >= v.defense)))), by: total - v.defense, name: v.name, defense: v.defense, label: v.label };
  if ( v?.kind === "versus" ) return { good: total >= v.defense, by: total - v.defense, name: v.name, defense: v.defense, label: v.label };
  if ( v?.kind === "dc" ) return { good: !!v.sure || (total >= v.dc), by: total - v.dc, dc: v.dc };
  return { good: null };
}

/** The roll's line about what it was set against, by the result as it stands now: a Force Point, a reroll or another target may have changed it. */
export function verdictLine(roll) {
  const v = roll.verdict, good = standing(roll).good;
  if ( v?.kind === "attack" ) return game.i18n.format(good ? "SAGA.Roll.hits" : "SAGA.Roll.misses", { name: v.name, defense: v.label });
  if ( v?.kind === "versus" ) return game.i18n.format(good ? "SAGA.Roll.beats" : "SAGA.Roll.fails", { name: v.name, defense: v.label });
  if ( v?.kind === "dc" ) return (v.sure && ((roll.total ?? 0) < v.dc)) ? game.i18n.format("SAGA.SkillUse.sureHelp", { dc: v.dc })
    : game.i18n.format(good ? "SAGA.SkillUse.succeeds" : "SAGA.SkillUse.failsDc", { dc: v.dc, why: v.why ? ` (${v.why})` : "" });
  return "";
}

/** What the total is made of: the die, the modifier, and whatever has gone on it since (a Force Point). */
export function sumText(roll) {
  const c = roll.card ?? {}, n = roll.natural ?? 0;
  if ( !c.dice || (!n && (c.dice === "1d20")) ) return "";
  const part = x => `${x >= 0 ? "+" : "−"} ${Math.abs(x)}`, set = /^-?\d+$/.test(c.dice), since = (roll.total ?? 0) - (set ? Number(c.dice) : n) - c.mod;
  return [c.dice === "1d20" ? n : c.dice, part(c.mod), ...((since && (set || n)) ? [part(since)] : [])].join(" ");
}
