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

/** The most a kind of part takes off Use the Force checks. */
export const FORCE_PENALTY_CAP = 5;
/** A bio-implant's rejection attack: this, plus this much for each bio-implant already there. */
export const BIO_REJECTION = { base: 5, perImplant: 2 };
export const SURGERY = { dc: 20, hours: 1, retryBonus: 10, selfPenalty: 5 };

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

/** Whether the host's body rejects the part: the attack equals or beats its Fortitude Defense. */
export function isRejected(total, fortitude) {
  return total >= fortitude;
}

/* -------------------------------------------- */

const ID = "saga-edition";
const I = (key, data) => game.i18n.format(`SAGA.Implant.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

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
  const lines = [
    I(`surgery.${feat}`, { dc: SURGERY.dc }),
    actor.system.rules?.has(feat) ? I("surgeonSelf") : "",
    s.surgeryCost ? I("surgeryCost", { cost: s.surgeryCost }) : "",
    old.length ? I("replaces", { name: old.map(o => o.name).join(", ") }) : "",
    bonus ? I("rejectionRisk", { bonus, fortitude: actor.system.defenses.fortitude.total }) : I("noRejection"),
    again ? I("triedBefore", { bonus: SURGERY.retryBonus }) : ""
  ].filter(Boolean);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: I("installTitle", { name: item.name }), icon: "fa-solid fa-microchip" }, classes: ["saga", "saga-roll-window"], position: { width: 440 },
    content: `<div class="saga-roll-dialog">${lines.map(line => `<p class="hint">${escape(line)}</p>`).join("")}</div>`,
    buttons: [
      ...surgeons.map((a, i) => ({ action: `by:${a.uuid}`, label: I("operatedBy", { name: a.name, bonus: (a.system.skills?.treatInjury?.total ?? 0) - ((a === actor) ? SURGERY.selfPenalty : 0) }), icon: "fa-solid fa-user-doctor", default: i === 0 })),
      { action: "install", label: I(surgeons.length ? "installElsewhere" : (bonus ? "installRoll" : "install")), icon: "fa-solid fa-syringe", default: !surgeons.length },
      ...((careful && bonus) ? [{ action: "careful", label: I("installBy", { name: careful.name, bonus: Math.floor(full / 2) }), icon: "fa-solid fa-user-doctor" }] : []),
      { action: "had", label: I("alreadyHad"), icon: "fa-solid fa-check" }
    ],
    rejectClose: false
  });
  if ( !choice ) return null;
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
  if ( old.length ) await actor.deleteEmbeddedDocuments("Item", old.map(o => o.id));
  const data = item.toObject();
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
    }
  }
  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  // A natural weapon it grows comes with it.
  if ( made && s.naturalWeapon && !data.system.rejected ) await actor.createEmbeddedDocuments("Item", [{ name: item.name, type: "weapon", img: item.img,
    system: { natural: true, damage: s.naturalWeapon, damageType: "slashing", damageTypeAlt: "piercing", damageTypeMode: "or", carry: "held" }, flags: { [ID]: { fromImplant: made.id } } }]);
  return made ?? null;
}
