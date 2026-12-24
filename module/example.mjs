/**
 * Lead by Example: a talent its owner has used this encounter is worth more to those it is then shared with. Each of them
 * chooses what it is better in: its DC, its bonus, or the damage it costs them. Only what the talent has is offered.
 * The copy they were lent keeps its own lines as they were, so the choice can be made again.
 */
const ID = "saga-edition";
const X = (key, data) => data ? game.i18n.format(`SAGA.Feature.example.${key}`, data) : game.i18n.localize(`SAGA.Feature.example.${key}`);

/** How much of each. */
export const EXAMPLE = { dc: 5, bonus: 2, less: 10 };

const gains = m => /^(attack|defense|damage)\./.test(m.target ?? "") && ((m.value > 0) || (!!m.formula && !(m.value < 0) && !/^\s*-/.test(m.formula)));
const hurts = e => !!e.userDamage || ((e.applies === "self") && !!e.damage);

/** What a talent may be better in: of its lines and effects (plain data). */
export function exampleChoices({ modifiers = [], effects = [] } = {}) {
  return [...(effects.some(e => e.checkDc) ? ["dc"] : []), ...([...modifiers, ...effects.flatMap(e => e.modifiers ?? [])].some(gains) ? ["bonus"] : []), ...(effects.some(hurts) ? ["less"] : [])];
}

/** Its lines and effects with the one chosen. */
export function withExample({ modifiers = [], effects = [] } = {}, choice = "") {
  const better = m => ((choice === "bonus") && gains(m)) ? { ...m, value: (m.value ?? 0) + EXAMPLE.bonus } : m, spared = text => text ? `max(0, (${text}) - ${EXAMPLE.less})` : text;
  return { modifiers: modifiers.map(better), effects: effects.map(e => ({ ...e, ...(e.modifiers ? { modifiers: e.modifiers.map(better) } : {}),
    ...(((choice === "dc") && e.checkDc) ? { checkDc: `(${e.checkDc}) - ${EXAMPLE.dc}` } : {}),
    ...(((choice === "less") && hurts(e)) ? { ...(e.userDamage ? { userDamage: spared(e.userDamage) } : {}), ...((e.applies === "self") && e.damage ? { damage: spared(e.damage) } : {}) } : {}) })) };
}

/* -------------------------------------------- */

/** Used in this fight: noted as one of its effects is used. */
export async function noteUse(actor, item) {
  if ( (item.type === "talent") && game.combat?.started && actor.system.rules?.has("leadsByExample") && (item.flags?.[ID]?.usedIn !== game.combat.id) ) await item.setFlag(ID, "usedIn", game.combat.id);
}

/**
 * Whether what is about to be shared was used first. One with something to press was noted as it was used; of one that simply
 * works, only its owner can say.
 */
export async function wasUsed(actor, talent) {
  if ( !actor.system.rules?.has("leadsByExample") ) return false;
  if ( game.combat?.started && (talent.flags?.[ID]?.usedIn === game.combat.id) ) return true;
  if ( (talent.system.effects ?? []).some(e => !e.trigger) || !exampleChoices(talent.system.toObject()).length ) return false;
  return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: talent.name }, rejectClose: false, content: `<p>${foundry.utils.escapeHTML(X("ask", { talent: talent.name }))}</p>` }));
}

/** What the lent copy carries: its lines as they were, and the choice, made already when there is only one. */
export function ledData(data) {
  const base = { modifiers: data.system.modifiers ?? [], effects: data.system.effects ?? [] }, may = exampleChoices(base);
  if ( !may.length ) return data;
  const choice = (may.length === 1) ? may[0] : "";
  return { ...data, system: { ...data.system, ...(choice ? withExample(base, choice) : {}) }, flags: { ...data.flags, [ID]: { ...data.flags?.[ID], led: { choice, base } } } };
}

/** The words on its button on the sheet. */
export const exampleView = item => { const led = item.flags?.[ID]?.led; return !led ? "" : led.choice ? X(led.choice, { n: EXAMPLE[led.choice] }) : X("choose"); };

/** Choose, or choose again. */
export async function chooseExample(actor, item) {
  const led = item.flags?.[ID]?.led, may = led ? exampleChoices(led.base) : [];
  if ( !may.length || !item.isOwner ) return;
  const got = (may.length === 1) ? may[0] : await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: may.map(key => ({ action: key, label: X(key, { n: EXAMPLE[key] }), default: led.choice === key })) });
  if ( !got ) return;
  const now = withExample(foundry.utils.deepClone(led.base), got);
  return item.update({ "system.modifiers": now.modifiers, "system.effects": now.effects, [`flags.${ID}.led.choice`]: got });
}
