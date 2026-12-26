/**
 * Cybernetics, implants and bio-implants: what having them does, and what installing one takes.
 *
 *   - Each cybernetic part (a brain implant is one) is -1 on Use the Force checks, to -5 at most; each
 *     bio-implant likewise, with its own limit of -5.
 *   - A creature with any cybernetic part takes ion damage as a droid does.
 *   - Only one brain implant at a time. Without the training for it, it is -2 to Will Defense, and
 *     whatever moves the creature down the condition track moves it one step more.
 *   - An advanced cybernetic or a bio-implant may be rejected when installed: an attack against the
 *     host's Fortitude Defense. On a hit the host moves one persistent step down the track; the
 *     cybernetic does not function, the bio-implant is destroyed.
 *   - Installing takes a surgeon with the right feat, an hour, and a DC 20 Treat Injury check.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { creditText } from "./config.mjs";

/** The most a kind of part takes off Use the Force checks. */
export const FORCE_PENALTY_CAP = 5;
/** A bio-implant's rejection attack: this, plus this much for each bio-implant already there. */
export const BIO_REJECTION = { base: 5, perImplant: 2 };
export const SURGERY = { dc: 20, hours: 1, retryBonus: 10, selfPenalty: 5 };
/** The damage a natural weapon grown by a bio-implant may deal. */
export const NATURAL_TYPES = ["slashing", "piercing", "bludgeoning"];

/** A part taken out takes the natural weapon it grew with it. */
globalThis.Hooks?.on("deleteItem", (item, options, userId) => {
  if ( (userId !== game.user.id) || !item.parent?.items ) return;
  const grown = item.parent.items.filter(i => i.flags?.["saga-edition"]?.fromImplant === item.id).map(i => i.id);
  if ( grown.length ) item.parent.deleteEmbeddedDocuments("Item", grown);
});

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * Count the parts a creature has. Takes plain { implant, rejected, quantity } objects.
 * A rejected cybernetic is still in the body, but does nothing: it is left out.
 * @returns {{cybernetic: number, bio: number, brain: number}}
 */
export function countParts(parts) {
  const out = { cybernetic: 0, bio: 0, brain: 0 };
  for ( const p of parts ) {
    if ( !p.implant || p.rejected ) continue;
    const n = Math.max(1, p.quantity ?? 1);
    if ( p.implant === "bioImplant" ) out.bio += n;
    else { out.cybernetic += n; if ( p.implant === "implant" ) out.brain += n; }
  }
  return out;
}

/** What the parts take off Use the Force checks. */
export function forcePenalty({ cybernetic = 0, bio = 0 }) {
  return -(Math.min(FORCE_PENALTY_CAP, cybernetic) + Math.min(FORCE_PENALTY_CAP, bio));
}

/** The attack bonus of a part's rejection. 0: it cannot be rejected. */
export function rejectionBonus({ implant, rejection = 0 }, bioCount = 0) {
  if ( implant === "bioImplant" ) return BIO_REJECTION.base + (BIO_REJECTION.perImplant * bioCount);
  return rejection;
}

/**
 * Where in a body a part is: the body part, with its side where the body has two of it ("eye:left"). A paired part with no side
 * said is the part alone.
 */
export const placeOf = (part, side, pairs = []) => (part && pairs.includes(part) && ["left", "right"].includes(side)) ? `${part}:${side}` : (part || "");

/** Every place a body has, for its list: a paired part once for each side (and once with no side, for what was put there unsided). */
export const bodyPlaces = (parts, pairs = []) => parts.flatMap(part => pairs.includes(part) ? [`${part}:left`, `${part}:right`, part] : [part]);

/**
 * Whether a part may go where it is meant to: an advanced cybernetic (one that can be rejected) may not be tried again in a body part
 * where one was rejected. Plain prostheses, brain implants and bio-implants are not kept out by that.
 */
export function partClosed({ implant, rejection = 0 }, part, closed = []) {
  return (implant === "cybernetic") && (rejection > 0) && !!part && closed.includes(part);
}

/**
 * What is in a body, part by part, for the sheet: each body part that holds something or is closed, in the order given, then what
 * sits in no named part.
 * @param {{id, name, implant, bodyPart, rejected}[]} parts
 * @param {string[]} closed   Body parts where no more advanced cybernetics may be tried
 * @param {string[]} order    Every body part there is
 */
export function bodyRows(parts, closed = [], order = []) {
  const at = p => (p.implant === "implant") ? "brain" : placeOf(p.bodyPart, p.bodySide, order.filter(key => key.includes(":")).map(key => key.split(":")[0]));
  const used = part => closed.includes(part) || parts.some(p => at(p) === part);
  // (Of a pair, both sides are listed once either has something.)
  const other = part => part.endsWith(":left") ? part.replace(":left", ":right") : part.endsWith(":right") ? part.replace(":right", ":left") : "";
  const rows = order.filter(part => used(part) || (other(part) && used(other(part)))).map(part => ({ part, closed: closed.includes(part), parts: parts.filter(p => at(p) === part) }));
  const loose = parts.filter(p => !order.includes(at(p)));
  return loose.length ? [...rows, { part: "", closed: false, parts: loose }] : rows;
}

/** Whether the host's body rejects the part: the attack equals or beats its Fortitude Defense. */
export function isRejected(total, fortitude) {
  return total >= fortitude;
}

/* -------------------------------------------- */

const ID = "saga-edition";
const I = (key, data) => game.i18n.format(`SAGA.Implant.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
/** A place in a body in words: "Left eye", "Skeleton". */
const placeName = place => { const [part, side] = String(place).split(":"); return side ? I("sided", { side: I(`side.${side}`), part: I(`part.${part}`).toLowerCase() }) : I(`part.${part || "other"}`); };

/**
 * A part is being added to a character: it is installed, with what that takes said and the rejection
 * rolled; or it is recorded as installed before, with no roll.
 * @param {Actor} actor
 * @param {Item} item     The part, from a compendium or the sidebar
 * @returns {Promise<Item|null>}
 */
export async function installPart(actor, item) {
  const s = item.system;
  const have = (actor.itemTypes.equipment ?? []).filter(other => other.system.implant);
  const counts = countParts(have.map(other => other.system));
  // One brain implant at a time: a new one takes the place of the old.
  const old = (s.implant === "implant") ? have.filter(other => other.system.implant === "implant") : [];
  // Somebody the user runs who knows how halves a bio-implant's attack.
  const careful = (s.implant === "bioImplant") ? [...new Set([...(canvas?.tokens?.controlled ?? []).map(t => t.actor), ...game.actors.filter(a => a.isOwner)])].find(a => a?.system?.rules?.has?.("gentleImplants")) : null;
  // Rejected before, a bio-implant tried again attacks harder.
  const again = (s.implant === "bioImplant") && (actor.getFlag(ID, "rejectedImplants") ?? []).includes(item.name);
  const full = rejectionBonus(s, counts.bio) + (again ? SURGERY.retryBonus : 0), bonus = full;
  // Who can operate: those the user runs who have the feat, the patient among them.
  const featFor = (s.implant === "bioImplant") ? "biotechSurgery" : "cyberneticSurgery";
  const surgeons = [...new Set([actor, ...(canvas?.tokens?.controlled ?? []).map(t => t.actor), ...game.actors.filter(a => a.isOwner)])].filter(a => a?.system?.rules?.has?.(featFor)).slice(0, 3);
  const feat = s.implant === "bioImplant" ? "biotechSurgery" : "cyberneticSurgery";
  // Where in the body a cybernetic part goes: said on the part, or chosen here. Where one was rejected, no advanced one is tried again.
  const closed = actor.getFlag(ID, "closedParts") ?? [], parts = CONFIG.SAGA.bodyParts.filter(part => part !== "brain"), pairs = CONFIG.SAGA.bodyPairs ?? [];
  const where = (s.implant === "cybernetic") ? `<div class="form-group"><label>${escape(I("bodyPart"))}</label><div class="form-fields"><select name="bodyPart"><option value="">${escape(I("part.none"))}</option>${parts.map(part => `<option value="${part}"${(part === s.bodyPart) ? " selected" : ""}>${escape(I(`part.${part}`))}</option>`).join("")}</select>
    <select name="bodySide" data-tooltip="${escape(I("sideTip"))}"><option value="">${escape(I("side.none"))}</option>${["left", "right"].map(side => `<option value="${side}"${(side === s.bodySide) ? " selected" : ""}>${escape(I(`side.${side}`))}</option>`).join("")}</select></div></div>` : "";
  const said = action => (event, button) => ({ how: action, part: button.form?.elements?.bodyPart?.value ?? s.bodyPart ?? "", side: button.form?.elements?.bodySide?.value ?? s.bodySide ?? "" });
  const lines = [
    I(`surgery.${feat}`, { dc: SURGERY.dc }),
    actor.system.rules?.has(feat) ? I("surgeonSelf") : "",
    s.surgeryCost ? I("surgeryCost", { cost: creditText(s.surgeryCost.toLocaleString(game.i18n.lang)) }) : "",
    old.length ? I("replaces", { name: old.map(o => o.name).join(", ") }) : "",
    bonus ? I("rejectionRisk", { bonus, fortitude: actor.system.defenses.fortitude.total }) : I("noRejection"),
    closed.length ? I("closedNow", { parts: closed.map(placeName).join(", ") }) : "",
    again ? I("triedBefore", { bonus: SURGERY.retryBonus }) : ""
  ].filter(Boolean);
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: I("installTitle", { name: item.name }), icon: "fa-solid fa-microchip" }, classes: ["saga", "saga-roll-window"], position: { width: 440 },
    content: `<div class="saga-roll-dialog">${where}${lines.map(line => `<p class="hint">${escape(line)}</p>`).join("")}</div>`,
    buttons: [
      ...surgeons.map((a, i) => ({ action: `by:${a.uuid}`, callback: said(`by:${a.uuid}`), label: I("operatedBy", { name: a.name, bonus: (a.system.skills?.treatInjury?.total ?? 0) - ((a === actor) ? SURGERY.selfPenalty : 0) }), icon: "fa-solid fa-user-doctor", default: i === 0 })),
      { action: "install", callback: said("install"), label: I(surgeons.length ? "installElsewhere" : (bonus ? "installRoll" : "install")), icon: "fa-solid fa-syringe", default: !surgeons.length },
      ...((careful && bonus) ? [{ action: "careful", callback: said("careful"), label: I("installBy", { name: careful.name, bonus: Math.floor(full / 2) }), icon: "fa-solid fa-user-doctor" }] : []),
      // (Had from before, with no fee and no rejection: the GM's to say.)
      ...(game.user.isGM ? [{ action: "had", callback: said("had"), label: I("alreadyHad"), icon: "fa-solid fa-check" }] : [])
    ],
    rejectClose: false
  });
  if ( !picked ) return null;
  const choice = picked.how, part = (s.implant === "cybernetic") ? picked.part : "", side = (part && pairs.includes(part)) ? picked.side : "", place = placeOf(part, side, pairs);
  // An advanced cybernetic says where it goes: what a rejection closes is that body part.
  if ( (choice !== "had") && (s.implant === "cybernetic") && (s.rejection > 0) && (!part || (pairs.includes(part) && !side)) ) { ui.notifications.warn(I(part ? "saySide" : "sayWhere", { name: item.name })); return null; }
  // An advanced cybernetic where one was rejected before: no more are tried there. (A player is refused, the GM told.)
  if ( (choice !== "had") && partClosed(s, place, closed) ) {
    ui.notifications.warn(I("partClosed", { name: actor.name, part: placeName(place) }));
    if ( !game.user.isGM ) return null;
  }
  // Somebody hired for it takes the fee the part names: a player who cannot pay is refused, the GM told.
  const fee = (choice === "install") ? (s.surgeryCost ?? 0) : 0, purse = actor.system.credits ?? 0;
  if ( fee > purse ) {
    ui.notifications.warn(I("cannotPay", { name: actor.name, cost: creditText(fee.toLocaleString(game.i18n.lang)), have: creditText(purse.toLocaleString(game.i18n.lang)) }));
    if ( !game.user.isGM ) return null;
  }
  // The surgeon's Treat Injury check: failed, nothing is installed and it can be tried again.
  let how = choice;
  if ( choice.startsWith("by:") ) {
    const surgeon = fromUuidSync(choice.slice(3));
    // (Operating on oneself: a penalty.)
    const check = await new foundry.dice.Roll("1d20 + @mod", { mod: (surgeon?.system.skills?.treatInjury?.total ?? 0) - ((surgeon === actor) ? SURGERY.selfPenalty : 0) }).evaluate();
    const made = check.total >= SURGERY.dc;
    await check.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: surgeon ?? actor }),
      flavor: `${escape(I("surgeryRoll", { name: item.name, who: actor.name, dc: SURGERY.dc }))}<p class="saga-banner">${escape(I(made ? "surgeryMade" : "surgeryFailed", { name: item.name }))}</p>` });
    if ( !made ) return null;
    how = surgeon?.system.rules?.has?.("gentleImplants") ? "careful" : "install";
  }
  if ( fee ) await (await import("./ledger.mjs")).changeCredits(actor, -Math.min(fee, purse), I("feePaid", { name: item.name }));
  if ( old.length ) await actor.deleteEmbeddedDocuments("Item", old.map(o => o.id));
  const data = item.toObject();
  // (In the body it is neither held nor stowed.)
  Object.assign(data.system, { carry: "carried", container: "" });
  if ( s.implant === "cybernetic" ) Object.assign(data.system, { bodyPart: part, bodySide: side });
  // A plain prosthesis put where an advanced cybernetic was rejected: that one comes out, and the lasting harm it did is over.
  const failed = ((s.implant === "cybernetic") && !s.rejection && part) ? have.filter(other => other.system.rejected && (other.system.implant === "cybernetic") && (placeOf(other.system.bodyPart, other.system.bodySide, pairs) === place)) : [];
  if ( failed.length ) {
    const left = (actor.system.persistentFrom ?? []).filter(why => !failed.some(other => other.name === why));
    await actor.deleteEmbeddedDocuments("Item", failed.map(other => other.id));
    await actor.update({ "system.persistentFrom": left, "system.conditionPersistent": left.length > 0 });
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(I("replacedFailed", { name: failed.map(other => other.name).join(", "), who: actor.name, part: placeName(place) }))}</p>` });
  }
  let rejected = false;
  if ( ["install", "careful"].includes(how) && bonus ) {
    const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: (how === "careful") ? Math.floor(full / 2) : bonus }).evaluate();
    rejected = isRejected(roll.total, actor.system.defenses.fortitude.total);
    await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      flavor: `${escape(I("rejectionRoll", { name: item.name, fortitude: actor.system.defenses.fortitude.total }))}
        <p class="saga-banner">${escape(I(rejected ? (s.implant === "bioImplant" ? "rejectedBio" : "rejectedCyber") : "accepted", { name: item.name, who: actor.name }))}</p>` });
    if ( rejected ) {
      const bottom = CONFIG.SAGA.conditionTrack.length - 1;
      await actor.update({ "system.condition": Math.min(bottom, actor.system.condition + 1), "system.conditionPersistent": true, "system.persistentFrom": [...new Set([...(actor.system.persistentFrom ?? []), item.name])] });
      // A rejected bio-implant is destroyed. A rejected cybernetic stays in the body and does nothing.
      if ( s.implant === "bioImplant" ) { await actor.setFlag(ID, "rejectedImplants", [...new Set([...(actor.getFlag(ID, "rejectedImplants") ?? []), item.name])]); return null; }
      data.system.rejected = true;
      // No more advanced cybernetics are tried in that body part.
      if ( place ) await actor.setFlag(ID, "closedParts", [...new Set([...closed, place])]);
    }
  }
  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  // A natural weapon it grows comes with it.
  if ( made && s.naturalWeapon && !data.system.rejected ) await actor.createEmbeddedDocuments("Item", [{ name: item.name, type: "weapon", img: item.img,
    // (Slashing, piercing or bludgeoning: each a form of the weapon, switched on its row.)
    system: { natural: true, damage: s.naturalWeapon, damageType: NATURAL_TYPES[0], carry: "held", form: game.i18n.localize(`SAGA.DamageType.${NATURAL_TYPES[0]}`),
      forms: NATURAL_TYPES.map(type => ({ label: game.i18n.localize(`SAGA.DamageType.${type}`), damageType: type })) }, flags: { [ID]: { fromImplant: made.id } } }]);
  return made ?? null;
}

/** What is in a creature's body, part by part, for its sheet. Null: nothing is, and no part is closed. */
export function bodyContext(actor) {
  const have = (actor.itemTypes.equipment ?? []).filter(item => item.system.implant), closed = actor.getFlag(ID, "closedParts") ?? [];
  if ( !have.length && !closed.length ) return null;
  const rows = bodyRows(have.map(item => ({ id: item.id, name: item.name, implant: item.system.implant, bodyPart: item.system.bodyPart ?? "", bodySide: item.system.bodySide ?? "", rejected: !!item.system.rejected })), closed, bodyPlaces(CONFIG.SAGA.bodyParts, CONFIG.SAGA.bodyPairs ?? []));
  return { gm: game.user.isGM, penalty: actor.system.implants?.forcePenalty ?? 0,
    rows: rows.map(row => ({ ...row, label: placeName(row.part), parts: row.parts.map(p => ({ ...p, kind: game.i18n.localize(`SAGA.Implant.short.${p.implant}`) })) })) };
}

/** A body part is open to advanced cybernetics again (the GM's say). */
export const reopenPart = (actor, part) => actor.setFlag(ID, "closedParts", (actor.getFlag(ID, "closedParts") ?? []).filter(x => x !== part));
