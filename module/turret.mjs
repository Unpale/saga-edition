/**
 * A small gun somebody sets up beside them: a token of its own that fires at their word, can be shot at, and may go up when it is.
 * All of it is read from effects (see data/item.mjs):
 *   placesGun   the damage of its shot; the button sets it up. What it is comes from the effect's own modifiers, and from those other
 *               items add to it (addTo): "placed.hp", "placed.reflex", "placed.threshold", "placed.initiative", "placed.perception",
 *               "placed.dr"; "placed.reach" is how far off it can still be told to fire, "placed.dieStep" larger dice, "placed.twice"
 *               two shots in place of one with this penalty on each, "placed.ion" and "placed.stun" shots of that kind,
 *               "placed.bursts" the squares round it that its own destruction reaches. strikeAttack is its attack bonus.
 *   grants: "gunAttack"   it fires.
 * The gun is gone with the effect that set it up.
 */
import { relay, onRelay } from "./relay.mjs";
import { effectData } from "./effects.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { largerDice } from "./traits.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Turret.${key}`, data) : game.i18n.localize(`SAGA.Turret.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const IMG = `systems/${ID}/icons/turret.svg`;

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/** What a gun is, out of modifiers: every "placed.*" added up. */
export function figuresOf(modifiers) {
  const out = {};
  for ( const m of modifiers ?? [] ) if ( m.target?.startsWith("placed.") ) { const key = m.target.slice(7); out[key] = (out[key] ?? 0) + (m.value ?? 0); }
  return out;
}
/** The ways it can fire: the kinds of shot, and the penalty for two of them (0: one shot only). */
export const waysOf = f => ({ kinds: ["", ...(f.ion ? ["ion"] : []), ...(f.stun ? ["stun"] : [])], twice: Math.min(0, f.twice ?? 0) });

/* -------------------------------------------- */

const gunFlag = token => token?.flags?.[ID]?.gun ?? null;
/** The gun of somebody's that stands on a scene, if one does. */
export const gunOf = (actor, scene = canvas?.scene) => scene?.tokens.find(t => (gunFlag(t)?.by === actor.uuid) && !t.actor?.statuses?.has("dead")) ?? null;
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const figuresFor = (actor, item, def) => figuresOf(effectData(item, def, actor).flags[ID].modifiers);
const attackOf = (actor, item, def) => Math.floor(evalFormula(def.strikeAttack || "@bab", formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], tree: item.system.tree })));
const setupOf = item => item.system.effects.find(e => e.placesGun) ?? null;
/** The thing of an actor's that sets its gun up. */
const makerOf = actor => actor.items.find(i => i.system.effects?.some?.(e => e.placesGun) && !actor.system.suspended?.has(i.id)) ?? null;

/** Where it goes: a square beside its maker, pointed at. Null when it was called off; a player is held to it, the GM is told. */
export async function pointOut(actor, item) {
  const mine = tokenOf(actor);
  if ( !mine?.parent || (canvas?.scene !== mine.parent) ) { ui.notifications.warn(T("noToken", { name: actor.name })); return null; }
  const { placeArea } = await import("./placement.mjs"), at = await placeArea({ kind: "square", radius: 0.5, token: mine, hint: T("place", { name: item.name }) });
  if ( !at ) return null;
  const g = mine.parent.grid.size, spot = { x: at.centre.x - (g / 2), y: at.centre.y - (g / 2) };
  if ( squaresApart(placeOf(mine), { ...spot, w: g, h: g }, g) > 1 ) { ui.notifications.warn(T("beside", { name: actor.name })); if ( !game.user.isGM ) return null; }
  return { scene: mine.parent.id, level: mine.level ?? "", elevation: mine.elevation ?? 0, side: mine.disposition, ...spot };
}

/** Set it up, once its price is paid. */
export async function setUp(actor, item, def, spot) {
  const f = figuresFor(actor, item, def);
  return relay("placeGun", { ...spot, by: actor.uuid, item: item.uuid, name: T("name", { name: actor.name }), figures: f, attack: attackOf(actor, item, def), damage: largerDice(def.placesGun, f.dieStep ?? 0) });
}

/** It fires at whoever is targeted: once, or twice at a penalty, with what kind of shot, asked only where there is a choice. */
export async function fireGun(actor, item, def) {
  const gun = gunOf(actor), mine = tokenOf(actor), maker = makerOf(actor), setup = maker ? setupOf(maker) : null;
  if ( !gun?.actor || !setup ) return ui.notifications.warn(T("none", { name: actor.name }));
  if ( !(gun.actor.system.hp?.value > 0) ) return ui.notifications.warn(T("wrecked"));
  const f = figuresFor(actor, maker, setup), far = Math.max(1, f.reach ?? 0);
  if ( mine && (squaresApart(placeOf(mine), placeOf(gun), gun.parent.grid.size) > far) ) { ui.notifications.warn((far > 1) ? T("tooFar", { name: actor.name, n: far }) : T("notBeside", { name: actor.name })); if ( !game.user.isGM ) return; }
  const ways = waysOf(f);
  let kind = "", twice = false;
  if ( (ways.kinds.length > 1) || ways.twice ) {
    const pills = (name, rows) => `<div class="saga-pills">${rows.map(([key, text], i) => `<label class="saga-pill"><input type="radio" name="${name}" value="${key}"${i ? "" : " checked"}><span>${esc(text)}</span></label>`).join("")}</div>`;
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: gun.name }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<div class="saga-roll-dialog">${(ways.kinds.length > 1) ? `<fieldset><legend>${esc(T("shot"))}</legend>${pills("kind", ways.kinds.map(k => [k, T(`kind.${k || "plain"}`)]))}</fieldset>` : ""}
        ${ways.twice ? `<fieldset><legend>${esc(T("shots"))}</legend>${pills("shots", [["1", T("once")], ["2", T("twice", { n: Math.abs(ways.twice) })]])}</fieldset>` : ""}</div>`,
      ok: { label: T("fire"), callback: (event, button) => ({ kind: button.form.elements.kind?.value ?? "", shots: Number(button.form.elements.shots?.value ?? 1) }) } });
    if ( !got ) return false;
    kind = got.kind; twice = got.shots === 2;
  }
  // (Its attack is its owner's own, as they stand now.)
  await relay("aimGun", { token: gun.uuid, attack: attackOf(actor, maker, setup) + (twice ? ways.twice : 0) });
  const weapon = gun.actor.items.find(w => (w.type === "weapon") && ((w.flags?.[ID]?.shot ?? "") === kind));
  if ( !weapon ) return;
  const { rollWeaponAttack } = await import("./rolls.mjs"), { pickTarget } = await import("./effects.mjs");
  for ( let n = 0; n < (twice ? 2 : 1); n++ ) {
    // The second shot may go at somebody else.
    if ( n || !game.user.targets.size ) { const at = await pickTarget(actor, T("target", { name: gun.name })); if ( !at ) return; (at.object ?? at).setTarget?.(true, { releaseOthers: true }); }
    if ( !(await rollWeaponAttack(gun.actor, weapon, { granted: { only: true, tags: [item.name.toLowerCase(), item.name] } })) ) return;
  }
}

/** It came down to 0 hit points: it goes up, if it does that. Its owner beside it may stop that. Done by the GM's client. */
export async function gunDown(token) {
  const gun = gunFlag(token), by = gun ? fromUuidSync(gun.by) : null;
  if ( !gun || gun.gone ) return;
  await token.update({ [`flags.${ID}.gun.gone`]: true });
  const mine = tokenOf(by), near = mine && (mine.parent === token.parent) && !by.system.helpless && (squaresApart(placeOf(mine), placeOf(token), token.parent.grid.size) <= 1);
  if ( !(gun.bursts > 0) ) return Msg().create({ speaker: { alias: token.name }, content: `<div class="saga-effect-card"><p>${esc(T("down", { name: token.name }))}</p></div>` });
  if ( !near ) return goUp(token);
  return Msg().create({ speaker: { alias: token.name }, flags: { [ID]: { gunCard: { token: token.uuid, by: by.uuid } } },
    content: `<div class="saga-effect-card"><p>${esc(T("mayStop", { name: token.name, owner: by.name }))}</p><button type="button" data-saga-gun="stop">${esc(T("stop"))}</button><button type="button" data-saga-gun="up">${esc(T("goUp"))}</button></div>` });
}
async function goUp(token) {
  const gun = gunFlag(token), by = fromUuidSync(gun.by), { tokensNear } = await import("./cover.mjs"), { harm } = await import("./deeds.mjs");
  const near = tokensNear(token, gun.bursts, { adjacent: gun.bursts <= 1 }).filter(t => t.actor && !t.hidden), roll = await new foundry.dice.Roll(gun.damage).evaluate();
  await roll.toMessage({ speaker: { alias: token.name }, flavor: esc(T(near.length ? "bursts" : "burstsAlone", { name: token.name, n: roll.total, who: near.map(t => t.name).join(", ") })) });
  for ( const t of near ) await harm(t, roll.total, by ?? token.actor, token.name, "");
}

const clear = (actor, item) => Promise.all(game.scenes.map(s => { const ids = s.tokens.filter(t => (gunFlag(t)?.by === actor.uuid) && (!item || (gunFlag(t).item === item))).map(t => t.id); return ids.length ? s.deleteEmbeddedDocuments("Token", ids) : null; }));

/** The one actor every gun's token is made from. */
const base = async () => game.actors.find(a => a.flags?.[ID]?.gunBase) ?? foundry.documents.Actor.implementation.create({ name: T("actor"), type: "npc", img: IMG, system: { noConstitution: true, size: "tiny", hp: { value: 1, max: 1 } }, flags: { [ID]: { gunBase: true } } });

async function place({ scene: id, x, y, level, elevation, side, by, item, name, figures: f, attack, damage, several = false, shot: kindOfShot = {} }) {
  const scene = game.scenes.get(id), owner = fromUuidSync(by);
  if ( !scene || !owner ) return;
  if ( !several ) await clear(owner);
  const actor = await base(), shot = (kind, more = {}) => ({ _id: foundry.utils.randomID(), name: T(`weapon.${kind || "plain"}`), type: "weapon", img: IMG, flags: { [ID]: { shot: kind } },
    system: { group: "Pistols", damage, damageType: "energy", ranged: true, range: "pistol", carry: "held", size: "tiny", opportunity: false, ammoCapacity: 0, attackFixed: attack, stun: "", single: true, ...kindOfShot, ...more } });
  const [token] = await scene.createEmbeddedDocuments("Token", [{ actorId: actor.id, actorLink: false, name, x, y, width: 1, height: 1, elevation, disposition: side, locked: true, ...(level ? { level } : {}), texture: { src: IMG, scaleX: 0.75, scaleY: 0.75 },
    displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, displayBars: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER, sight: { enabled: false },
    flags: { [ID]: { gun: { by, item, damage, bursts: f.bursts ?? 0 } } },
    delta: { name, ownership: { ...owner.toObject().ownership, default: 0 }, system: { size: "tiny", noConstitution: true, hp: { value: f.hp || 1, max: f.hp || 1 } },
      items: [shot(""), ...(f.ion ? [shot("ion", { ion: true })] : []), ...(f.stun ? [shot("stun", { stun: "only", stunRange: 80 })] : [])],
      ...(f.dr ? { effects: [{ _id: foundry.utils.randomID(), name: T("armored"), img: IMG, flags: { [ID]: { modifiers: [{ target: "dr", value: f.dr }], rules: [] } } }] } : {}) } }]);
  // Whatever its size and scores make of them, these come out as they should.
  const s = token.actor.system, off = (want, is) => (want ?? is) - is;
  await token.actor.update({ "system.defenses.reflex.misc": s.defenses.reflex.misc + off(f.reflex, s.defenses.reflex.total), "system.threshold.misc": s.threshold.misc + off(f.threshold, s.threshold.total),
    ...Object.fromEntries(["initiative", "perception"].map(k => [`system.skills.${k}.misc`, s.skills[k].misc + off(f[k], s.skills[k].total)])) });
}

export function registerTurrets() {
  onRelay("placeGun", place);
  onRelay("aimGun", async ({ token, attack }) => { const a = fromUuidSync(token)?.actor, all = a?.itemTypes.weapon.filter(w => w.system.attackFixed !== attack) ?? []; if ( all.length ) await a.updateEmbeddedDocuments("Item", all.map(w => ({ _id: w.id, "system.attackFixed": attack }))); });
  onRelay("gunCard", async ({ message, stop }) => {
    const m = game.messages.get(message), c = m?.flags?.[ID]?.gunCard, token = c && !c.done ? fromUuidSync(c.token) : null;
    if ( !c || c.done ) return;
    await m.update({ [`flags.${ID}.gunCard.done`]: true });
    if ( token ) return stop ? Msg().create({ speaker: { alias: token.name }, content: `<p>${esc(T("stopped", { name: token.name }))}</p>` }) : goUp(token);
  });
  // With the effect that set it up, the gun goes. (With its maker's token gone, too: the fight has moved on.)
  Hooks.on("deleteActiveEffect", effect => { const f = effect.flags?.[ID], a = effect.parent; if ( f?.placesGun && game.users.activeGM?.isSelf && a?.uuid ) clear(a, effect.origin); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const c = message.flags?.[ID]?.gunCard, by = c ? fromUuidSync(c.by) : null;
    for ( const button of c ? html.querySelectorAll("[data-saga-gun]") : [] ) {
      if ( c.done || !(game.user.isGM || by?.isOwner) ) { button.disabled = true; continue; }
      button.addEventListener("click", async () => {
        const stop = button.dataset.sagaGun === "stop";
        html.querySelectorAll("[data-saga-gun]").forEach(b => { b.disabled = true; });
        return relay("gunCard", { message: message.id, stop });
      });
    }
  });
}
