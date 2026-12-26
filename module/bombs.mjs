/**
 * Power pack bombs: power packs taped together with their safety dowels pulled. An effect with `packBomb` "make" (on a power
 * pack or an energy cell) makes one; "arm" (on the bomb made) sets it going.
 *   Making: how many packs of each damage die (a pack is of the die of the weapon it is for; a standard cell is a d6), 2 to 5,
 *   with or without a timing device. A Mechanics check: DC 15, or 25 with a timer (Tech Specialist: 5 less). Made, the packs
 *   are used up and the bomb carries its damage: 2 dice of each pack's die. Failed by 10 or more (with a timer, failed at all),
 *   it goes off in the maker's hands.
 *   Arming: 1d6 rounds, rolled for the GM alone, as a secret countdown; it cannot be disarmed. When it runs out the GM sets it
 *   off where it lies: an area attack (SAGA.packBomb.attack), a burst of SAGA.packBomb.radius squares, half damage on a miss.
 */
import { sfx } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const B = (key, data) => data ? game.i18n.format(`SAGA.Bomb.${key}`, data) : game.i18n.localize(`SAGA.Bomb.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const DICE = ["d6", "d8", "d10", "d12"];
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>` });

/** The damage of so many packs of each die: two dice for each. */
export function bombDamage(counts) {
  return DICE.filter(d => counts[d] > 0).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1))).map(d => `${counts[d] * 2}${d}`).join(" + ");
}

/** The packs a character has to make one of: whatever carries the effect that makes one. */
const packsOf = actor => actor.items.filter(i => (i.system.effects ?? []).some(e => e.packBomb === "make") && ((i.system.quantity ?? 1) > 0));

/** Make one. */
export async function makeBomb(actor, item) {
  const have = packsOf(actor).reduce((n, i) => n + (i.system.quantity ?? 1), 0), tech = actor.system.rules?.has("techSpecialist");
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: B("make"), icon: "fa-solid fa-bomb" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog saga-attack saga-set-charge saga-bomb"><p class="hint">${escape(B("hint", { have }))}</p>
      <h4>${escape(B("packs"))}</h4>${DICE.map((d, i) => `<div class="form-group"><label>${escape(B(`die.${d}`))}</label><div class="form-fields"><input type="number" name="${d}" min="0" max="5" step="1" value="${i ? 0 : 2}"></div></div>`).join("")}
      <h4>${escape(B("detonator"))}</h4><div class="chips"><label class="saga-chip"><input type="checkbox" name="timer"><span>${escape(B("timer"))} <small>DC ${SAGA.packBomb.timerDc - (tech ? 5 : 0)}</small></span></label></div></div>`,
    ok: { label: B("makeButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !got ) return;
  const counts = Object.fromEntries(DICE.map(d => [d, Math.max(0, Math.floor(Number(got[d]) || 0))])), packs = DICE.reduce((n, d) => n + counts[d], 0);
  if ( (packs < 2) || (packs > 5) ) return ui.notifications.warn(B("howMany"));
  if ( packs > have ) return ui.notifications.warn(B("tooFew", { name: actor.name, have, packs }));
  const timer = !!got.timer, dc = (timer ? SAGA.packBomb.timerDc : SAGA.packBomb.dc) - (tech ? 5 : 0), damage = bombDamage(counts);
  const { promptCheck } = await import("./rolls.mjs"), skill = actor.system.skills?.mechanics ?? { total: 0 };
  const message = await promptCheck(actor, { mod: skill.total ?? 0, flavor: B("checkFlavor", { damage }), targets: ["skill.mechanics", "skill.all"], untrained: !skill.trained,
    use: { resolve: () => ({ dc: { value: dc, label: `DC ${dc}` } }) } });
  if ( !message ) return;
  const total = message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0;
  // The packs go into it, made or not.
  let left = packs;
  for ( const p of packsOf(actor) ) {
    if ( left <= 0 ) break;
    const q = p.system.quantity ?? 1, take = Math.min(q, left);
    left -= take;
    if ( q > take ) await p.update({ "system.quantity": q - take }); else await p.delete();
  }
  if ( total >= dc ) {
    const pack = game.packs.get(`${ID}.equipment`), entry = pack ? (await pack.getIndex()).find(e => e.name === "Power Pack Bomb") : null;
    const data = entry ? (await pack.getDocument(entry._id)).toObject() : { name: "Power Pack Bomb", type: "equipment", system: {} };
    delete data._id;
    Object.assign(data, { name: B("named", { damage }) });
    foundry.utils.mergeObject(data, { "system.quantity": 1, "system.stackable": false, [`flags.${ID}.packBomb`]: { damage, timer } });
    await actor.createEmbeddedDocuments("Item", [data]);
    return say(actor, B("made", { name: actor.name, damage }));
  }
  if ( timer || (dc - total >= 10) ) { await say(actor, B("blewUp", { name: actor.name })); return relay("bombNow", { damage, maker: actor.uuid }); }
  return say(actor, B("failed", { name: actor.name }));
}

/** Arm one: its rounds rolled for the GM alone, a secret countdown, and the bomb out of the inventory. */
export async function armBomb(actor, item) {
  const bomb = item.getFlag(ID, "packBomb");
  if ( !bomb?.damage ) return ui.notifications.warn(B("notMade"));
  // What its user may add to one explosive: asked only while they still may.
  const { chargeExtras } = await import("./hazards.mjs"), extras = await chargeExtras(actor, "bomb");
  let damage = bomb.damage;
  if ( extras.length ) {
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name, icon: "fa-solid fa-bomb" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<div class="saga-roll-dialog saga-attack saga-set-charge saga-bomb"><p>${escape(B("extra"))}</p><div class="chips">${extras.map((e, i) => `<label class="saga-chip"><input type="checkbox" name="${i}"><span>${escape(e.short)} <small>+${e.value}d</small></span></label>`).join("")}</div></div>`,
      ok: { label: B("arm"), callback: (event, button) => [...button.form.querySelectorAll("input:checked")].map(i => extras[Number(i.name)]) } });
    if ( !got ) return;
    if ( got.length ) { const more = got.reduce((n, e) => n + e.value, 0); damage = damage.replace(/\d+(?=d)/, n => String(Number(n) + more)); await (await import("./effects.mjs")).markUsed(actor, got); }
  }
  const roll = await new foundry.dice.Roll("1d6").evaluate();
  await relay("bombCountdown", { damage, rounds: roll.total, maker: actor.name });
  if ( (item.system.quantity ?? 1) > 1 ) await item.update({ "system.quantity": item.system.quantity - 1 }); else await item.delete();
  return say(actor, B("armed", { name: actor.name }));
}

/** Its explosion, as a hazard of the moment, placed where it lies. */
async function setOff(damage) {
  const { hazardAttack } = await import("./hazards.mjs");
  sfx("explosion");
  return hazardAttack({ name: B("name"), img: "icons/svg/explosion.svg", uuid: "", owner: "", ownerName: "",
    system: { cl: 0, attack: SAGA.packBomb.attack, defense: "reflex", damage, damageType: "energy", halfOnMiss: true, area: "burst", areaRadius: SAGA.packBomb.radius,
      steps: 0, skills: [], kinds: [], statuses: [], modifiers: [], recurrence: "", special: "" } });
}

/** The GM's card: a button to set it off. */
const tellGM = (damage, why) => foundry.documents.ChatMessage.implementation.create({ whisper: foundry.documents.ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
  content: `<div class="saga-effect-card"><p>${escape(why)}</p><button type="button" data-saga-bomb="${escape(damage)}"><i class="fa-solid fa-burst" inert></i> ${escape(B("setOff", { damage }))}</button></div>` });

export function registerBombs() {
  onRelay("bombNow", ({ damage, maker }) => tellGM(damage, B("nowGM", { name: fromUuidSync(maker)?.name ?? "" })));
  onRelay("bombCountdown", async ({ damage, rounds, maker }) => {
    const { addCountdown } = await import("./clock.mjs");
    return addCountdown({ label: B("countdown", { name: maker }), seconds: rounds * 6, shown: false, bomb: damage });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const b of html.querySelectorAll("[data-saga-bomb]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", () => { b.disabled = true; setOff(b.dataset.sagaBomb); });
    }
  });
}
