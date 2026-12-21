/**
 * Dogfights and starship maneuvers.
 *
 * What a maneuver does is in its fields, never in its name: its check sets the result reached, the result's numbers
 * say how well ("attack", "dice", "check", "speed", "shield", "handling", "damage"), and "does" says what with:
 *
 *   attack      the pilot attacks at once, at no further action          strike    the gunner makes this attack, better the more it beats
 *   next        the next attack on the one targeted is better            redirect  the attack that just missed goes on to someone else
 *   allOut      all-out movement at once                                  attackRun the approach of an attack run, and its shot
 *   dogfight    starts a dogfight        disengage  leaves one            hinder    makes it harder for the one targeted to leave
 *   cripple     the hit just made slows the target or spoils its handling explode   the craft just destroyed takes its neighbours along
 *   angle       shields toward one craft    focus  fire upon one craft    lock      better against one craft in a dogfight
 *   reflex      the check is the craft's Reflex Defense                   weave     half speed      charisma  aims by the Force
 *
 * Its modifiers (each from the result it is first reached at) are the craft's until the pilot's next turn; an attack
 * pattern's until the fight ends or another takes its place.
 */
import { SAGA } from "./config.mjs";
import { takeAction } from "./turn.mjs";
import { craftToken, around, sizeRank, tierAt, change, putOn, craftEffect, under } from "./fleet.mjs";
import { fireWeapon, targeted } from "./gunnery.mjs";
import { vehicleView, crewNumbers, occupantOf, systemsOf, firesFrom, isVehicle, crewCheck, settle } from "./vehicle.mjs";

const ID = "saga-edition";
const R = () => SAGA.vehicleRules;
const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const Msg = () => foundry.documents.ChatMessage.implementation;
const speakerOf = actor => Msg().getSpeaker({ actor });
const say = (vehicle, text, flags = null) => Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(text)}</p>`, ...(flags ? { flags: { [ID]: flags } } : {}) });
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const reflexOf = actor => actor?.system?.defenses?.reflex?.total ?? null;
const speedKey = vehicle => (vehicle.system.scale === "starship") ? "speedStarship" : "speed";

/* -------------------------------------------- */
/*  Dogfights                                   */
/* -------------------------------------------- */

/**
 * Start a dogfight, attack within one, or break off: an opposed Pilot check against the other pilot.
 * @param {object} [o]  together: what a fighter group adds; extra and name: what a maneuver adds
 * @returns {Promise<boolean|null>}  won; null: called off
 */
export async function dogfight(vehicle, crew, act, { together = 0, extra = 0, name = "" } = {}) {
  const s = vehicle.system, starting = (act === "dogfight") && !s.state.dogfight;
  const foe = starting ? targeted()[0]?.actor : (lookup(s.state.dogfightWith) ?? targeted()[0]?.actor);
  const other = (isVehicle(foe) && (foe !== vehicle)) ? foe : null;
  if ( starting && other && !SAGA.vehicleKinds[other.system.kind]?.dogfight ) { ui.notifications.warn(V("refuse.notAFighter", { name: other.name })); return null; }
  const them = other ? crewNumbers(other, occupantOf(other, "pilot")) : null;
  // A larger craft whose pilot knows how punches through those who try to pin it down.
  const penalty = !starting ? 0 : (them?.has("punchThrough") && (sizeRank(s.size) < sizeRank(other.system.size))) ? R().punchThrough : R().dogfight;
  const title = name || V(starting ? "dogfightStart" : (act === "disengage" ? "act.disengage" : "dogfightAttack"));
  const what = starting ? ["Start a dogfight", "Resist a dogfight"] : (act === "disengage") ? ["Disengage", "Hold in a dogfight"] : ["Attack in a dogfight", "Evade in a dogfight"];
  const mine = await crewCheck(vehicle, crew, { skill: "pilot", role: "pilot", extra: crew.handling + penalty + together + extra, title, tags: ["Dogfight", what[0]], against: other ? [other.uuid] : [],
    lines: [...(penalty ? [`${V("part.dogfight")} ${signed(penalty)}`] : []), ...(together ? [V("group.helps", { bonus: signed(together) })] : []), ...(extra ? [`${name} ${signed(extra)}`] : [])] });
  if ( !mine ) return null;
  let won;
  if ( other ) {
    const theirs = await crewCheck(other, them, { skill: "pilot", role: "pilot", extra: them.handling, title: V("dogfightOpposed"), tags: ["Dogfight", what[1]], against: [vehicle.uuid], quiet: true });
    won = (await settle(crew, mine, theirs.total, { strict: true })).pass;
    // An elusive pilot who wins throws the other's aim.
    const [winner, loser, pilot] = won ? [vehicle, other, crew] : [other, vehicle, them];
    if ( pilot.has("elusiveDogfighter") ) await putOn(loser, await craftEffect({ name: V("elusive", { name: winner.name }), lasts: "round", from: winner, modifiers: [{ target: "attack.ranged", value: R().elusive, when: ["asPilot"] }], more: { elusive: true } }), { instead: "elusive" });
  }
  else won = !!(await foundry.applications.api.DialogV2.confirm({ window: { title: V("act.dogfight") }, content: `<p>${escape(V("dogfightAsk", { total: mine.total }))}</p>`, rejectClose: false }));
  const set = changes => vehicle.update(Object.fromEntries(Object.entries(changes).map(([key, value]) => [`system.state.${key}`, value])));
  if ( starting ) {
    if ( won ) { await set({ dogfight: true, dogfightWith: other?.uuid ?? "" }); if ( other ) await change(other, { "system.state.dogfight": true, "system.state.dogfightWith": vehicle.uuid }); }
    await say(vehicle, V(won ? "did.dogfightOn" : "did.dogfightNo", { name: vehicle.name }));
    return won;
  }
  if ( (act === "disengage") && won ) {
    await set({ dogfight: false, dogfightWith: "", shotDue: "", moved: true });
    if ( other && (other.system.state.dogfightWith === vehicle.uuid) ) await change(other, { "system.state.dogfight": false, "system.state.dogfightWith": "" });
    // Nobody keeps a lock on who got away.
    for ( const craft of [vehicle, other].filter(Boolean) ) if ( craft.effects.some(e => e.flags?.[ID]?.lock) ) await putOn(craft, null, { instead: "lock" });
    await say(vehicle, V("did.disengaged", { name: vehicle.name }), { dogfight: { by: vehicle.uuid, other: other?.uuid ?? "", act, won: true } });
    return true;
  }
  if ( won ) await set({ shotDue: "swift" });
  // Roll Out: a failed attempt to leave costs the gunners nothing.
  else if ( !((act === "disengage") && crew.has("rollOut")) ) await set({ gunnersHindered: true });
  await say(vehicle, V(won ? "did.dogfightShot" : (act === "disengage") ? "did.stillIn" : "did.dogfightLost", { name: vehicle.name, penalty: R().gunnersHindered }), { dogfight: { by: vehicle.uuid, other: other?.uuid ?? "", act, won: !!won } });
  return won;
}

/* -------------------------------------------- */
/*  Maneuvers                                   */
/* -------------------------------------------- */

const ATTACKS = ["attack", "strike", "attackRun"], AIMED = ["next", "hinder", "redirect", "angle", "focus", "lock", "dogfight"];

/** One of the weapons fired from a seat: the only one, or the one chosen. Null: none, or called off. */
async function pickWeapon(vehicle, station, title, spreads = false) {
  const list = systemsOf(vehicle).filter(i => (i.system.category === "weapon") && i.system.damage && firesFrom(vehicle, i, station) && !i.flags?.[ID]?.out && (!spreads || i.system.autofire));
  if ( !list.length ) { ui.notifications.warn(V(spreads ? "refuse.noAutofire" : "refuse.noWeapon")); return null; }
  if ( list.length === 1 ) return list[0];
  const id = await foundry.applications.api.DialogV2.prompt({ window: { title, icon: "fa-solid fa-crosshairs" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="chips set">${list.map((i, n) => `<label class="saga-chip"><input type="radio" name="weapon" value="${i.id}"${n ? "" : " checked"}><span>${escape(i.name)}</span></label>`).join("")}</div></div>`,
    ok: { label: V("fire.choose"), callback: (event, button) => button.form.elements.weapon.value } });
  return list.find(i => i.id === id) ?? null;
}

/** The last shot this craft fired at one target, with how far it beat the defense. */
function lastShot(vehicle) {
  for ( const message of game.messages.contents.slice(-20).reverse() ) {
    const shot = message.flags?.[ID]?.vehicleShot, r = message.flags?.[ID]?.roll;
    if ( (shot?.vehicle !== vehicle.uuid) || (r?.verdict?.kind !== "attack") || !shot.targets?.length ) continue;
    const token = game.scenes.get(shot.targets[0].scene)?.tokens.get(shot.targets[0].token);
    return token ? { message, shot, total: r.total, margin: r.total - r.verdict.defense, hit: (r.natural === 20) || ((r.natural !== 1) && (r.total >= r.verdict.defense)), damage: message.flags[ID].damage?.total ?? 0, token } : null;
  }
  return null;
}

/** An attack pattern already flown: turned on whoever is targeted now, or given up. Either takes a swift action. */
async function turnPattern(vehicle, crew, item, flown) {
  const target = targeted()[0]?.actor, aimed = ["angle", "focus"].includes(flown.does);
  const how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-chess-board" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${escape(V("maneuver.patternAsk", { name: item.name }))}</p>`,
    buttons: [...((aimed && isVehicle(target) && (target !== vehicle)) ? [{ action: "turn", label: V("maneuver.turnTo", { name: target.name }) }] : []), { action: "end", label: V("maneuver.endPattern") }] });
  if ( !["turn", "end"].includes(how) || !(await takeAction(crew.actor, "swift", { what: item.name })) ) return;
  const list = vehicle.flags[ID].maneuvers;
  await vehicle.setFlag(ID, "maneuvers", (how === "end") ? list.filter(m => m !== flown) : list.map(m => (m === flown) ? { ...m, target: target.uuid, targetName: target.name } : m));
  return say(vehicle, V((how === "end") ? "maneuver.ended" : "maneuver.turned", { name: item.name, target: target?.name ?? "" }));
}

/** Use one of the occupant's starship maneuvers from their station. */
export async function useManeuver(vehicle, crew, item, station) {
  if ( !item || !crew.actor ) return;
  const m = item.system, tags = [...(m.descriptors ?? [])], pattern = tags.includes("attackPattern"), st = vehicle.system.state, view = vehicleView(vehicle);
  const refuse = key => ui.notifications.warn(V(key, { name: item.name }));
  const flown = (vehicle.flags?.[ID]?.maneuvers ?? []).find(x => x.pattern && (x.id === item.id));
  if ( flown ) return turnPattern(vehicle, crew, item, flown);
  if ( m.spent ) return refuse("maneuverSpent");
  if ( tags.includes("dogfight") && !st.dogfight ) return refuse("maneuver.noDogfight");
  if ( tags.includes("force") && !crew.trained("useTheForce") ) return refuse("maneuver.noForce");
  if ( (m.does === "weave") && !st.defensive ) return refuse("maneuver.noDefensive");
  if ( (m.does === "weave") && (Math.floor(view.speed / 2) < 1) ) return refuse("maneuver.tooSlow");
  if ( (m.does === "angle") && !((view.shieldInfo?.max ?? 0) >= 5) ) return refuse("refuse.noShields");
  const target = targeted().find(t => t.actor !== vehicle) ?? null;
  if ( AIMED.includes(m.does) && !target ) return refuse("maneuver.noTarget");
  const weapon = ATTACKS.includes(m.does) ? await pickWeapon(vehicle, station, item.name, m.spreads) : null;
  if ( ATTACKS.includes(m.does) && !weapon ) return;
  const spend = () => item.update({ "system.spent": true });

  // A gunner's attack that is better the more it beats: the attack decides, its damage says what came of it.
  if ( m.does === "strike" ) {
    const message = await fireWeapon(vehicle, weapon, view, { from: station, strike: { name: item.name, tiers: item.system.toObject().tiers } });
    return message ? spend() : null;
  }
  if ( ["cripple", "explode"].includes(m.does) ) return afterHit(vehicle, crew, item, spend);

  if ( !(await takeAction(crew.actor, m.action || "standard", { times: m.actionTimes ?? 1, what: `${item.name} (${vehicle.name})` })) ) return;
  let total = null, natural = 0;
  if ( ["pilot", "useTheForce"].includes(m.check) ) {
    const tiers = [...m.tiers].map(t => t.dc).sort((a, b) => a - b);
    const r = await crewCheck(vehicle, crew, { skill: m.check, role: station.role, extra: (m.check === "pilot") ? crew.handling : 0, title: item.name, tags: ["Starship maneuver", item.name] });
    if ( !r ) return;
    // Short of its lowest result it is spent for nothing: whatever the pilot can still do about the roll is asked now.
    if ( tiers.length && (r.total < tiers[0]) ) await settle(crew, r, tiers[0]);
    total = r.total; natural = r.natural;
  }
  await spend();
  // The best result reached; with none reached it is spent for nothing.
  const reached = (m.check === "none") ? ([...m.tiers].at(-1) ?? null) : tierAt(m.tiers, total), failed = !!m.tiers.length && !reached;
  const own = item.system.toObject().modifiers ?? [], got = own.filter(x => (x.atResult > 0) && ((m.check === "none") || (total >= x.atResult)));
  const top = Math.max(0, ...got.map(x => x.atResult));
  const modifiers = failed ? [] : [...own.filter(x => !(x.atResult > 0)), ...got.filter(x => x.atResult === top)];
  const entry = { id: item.id, name: item.name, modifiers, pattern, by: crew.actor.uuid, does: m.does, target: target?.actor.uuid ?? "", targetName: target?.name ?? "",
    ...((m.does === "reflex") ? { reflexSet: total } : {}), ...((m.does === "weave") ? { speedTimes: 0.5 } : {}) };
  const inPlay = (vehicle.flags?.[ID]?.maneuvers ?? []).filter(x => (x.id !== item.id) && !(pattern && x.pattern && (x.by === crew.actor.uuid)));
  if ( !failed && (modifiers.length || pattern || ["reflex", "weave", "charisma"].includes(m.does)) ) await vehicle.setFlag(ID, "maneuvers", [...inPlay, entry]);
  // A natural 20 on the check brings every spent maneuver back at the end of this turn.
  if ( (m.check === "pilot") && (natural === 20) ) await crew.actor.setFlag(ID, "maneuversBack", true);
  const lines = [failed ? escape(V("maneuver.failed", { total })) : reached ? `<strong>${escape((m.check === "none") ? V("maneuver.done") : V("maneuver.reached", { dc: reached.dc }))}</strong> ${escape(reached.text)}` : "",
    m.special ? `<em>${escape(m.special)}</em>` : "", (!failed && (pattern || modifiers.length)) ? `<span class="hint">${escape(V(pattern ? "maneuver.holdsPattern" : "maneuverHolds"))}</span>` : "",
    ((m.check === "pilot") && (natural === 20)) ? `<span class="hint">${escape(V("maneuver.natural20"))}</span>` : ""].filter(Boolean);
  await Msg().create({ speaker: speakerOf(crew.actor), content: `<p><strong>${escape(item.name)}</strong></p>${lines.map(l => `<p>${l}</p>`).join("")}` });
  if ( failed ) return;
  return act(vehicle, crew, item, reached, { weapon, target, station });
}

/** What the maneuver does with the result reached. */
async function act(vehicle, crew, item, tier, { weapon, target, station }) {
  const m = item.system, them = target?.actor ?? null;
  const set = changes => vehicle.update(Object.fromEntries(Object.entries(changes).map(([key, value]) => [`system.state.${key}`, value])));
  switch ( m.does ) {
    case "attack": return fireWeapon(vehicle, weapon, vehicleView(vehicle), { from: station, strike: { name: item.name, attack: tier?.attack ?? 0, dice: tier?.dice ?? 0, ignoresShield: m.ignoresShield, spreads: m.spreads, free: true } });
    case "attackRun": await set({ attackRun: true, moved: true, fullStop: false, shotDue: "free" }); return fireWeapon(vehicle, weapon, vehicleView(vehicle), { from: station });
    case "allOut": return set({ allOut: true, moved: true, fullStop: false });
    case "dogfight":
      if ( under(them, "noDogfight") ) return say(vehicle, V("refuse.slipsBy", { name: them.name }));
      return dogfight(vehicle, crew, "dogfight", { extra: tier?.check ?? 0, name: item.name });
    case "disengage": return dogfight(vehicle, crew, "disengage", { extra: tier?.check ?? 0, name: item.name });
    case "next": return putOn(vehicle, await craftEffect({ name: `${item.name}: ${them.name}`, text: tier?.text ?? "", from: vehicle, modifiers: tier?.attack ? [{ target: "attack.ranged", value: tier.attack, versus: them.uuid }] : [],
      more: { endsOn: "attack", aimedAt: them.uuid, pushes: them.uuid } }));
    case "lock": return putOn(vehicle, await craftEffect({ name: `${item.name}: ${them.name}`, text: tier?.text ?? "", lasts: "encounter", from: vehicle, more: { lock: them.uuid },
      modifiers: [{ target: "attack.ranged", value: tier?.attack ?? 0, versus: them.uuid }, { target: "skill.pilot", value: tier?.check ?? 0, onlyFor: ["Attack in a dogfight"] }] }), { instead: "lock" });
    case "hinder": return tier?.check ? putOn(them, await craftEffect({ name: item.name, text: tier.text, from: vehicle, modifiers: [{ target: "skill.pilot", value: -Math.abs(tier.check), onlyFor: ["Disengage"] }] })) : null;
    case "redirect": return redirect(vehicle, item, tier, target);
  }
}

/** An attack that missed this craft goes on to another: the same roll, set against the new one. */
async function redirect(vehicle, item, tier, target) {
  const mine = craftToken(vehicle);
  const was = game.messages.contents.slice(-20).reverse().find(x => { const f = x.flags?.[ID]; return f?.vehicleShot && (f.vehicleShot.targets?.[0]?.token === mine?.id) && (f.roll?.verdict?.kind === "attack") && (f.roll.total < f.roll.verdict.defense) && (f.roll.natural !== 20); });
  if ( !was ) return ui.notifications.warn(V("maneuver.noMiss"));
  const f = foundry.utils.deepClone(was.flags[ID]), defense = reflexOf(target.actor), total = f.roll.total + (tier?.attack ?? 0), hit = total > defense;
  const title = `${item.name}: ${f.roll.card.title}`;
  f.roll = { ...f.roll, total, name: title, natural: Math.min(f.roll.natural, 19), history: [], damageRoll: null, forced: true, check: null, area: null, verdict: { kind: "attack", name: target.name, defense: defense + (hit ? 0 : 1), target: target.actor.uuid, label: game.i18n.localize("SAGA.Defense.reflex") },
    card: { ...f.roll.card, title, crit: false, outcome: [V("maneuver.redirected", { name: target.name })] } };
  f.vehicleShot = { ...f.vehicleShot, crit: false, extra: 0, kinds: ["hit"], targets: [{ scene: target.parent.id, token: target.id }] };
  delete f.damage;
  return Msg().create({ speaker: was.speaker, content: `<p>${escape(title)}</p>`, flags: { [ID]: f } });
}

/** What a gunner makes of the hit just scored. */
async function afterHit(vehicle, crew, item, spend) {
  const m = item.system, last = lastShot(vehicle), them = last?.token.actor;
  const refuse = key => ui.notifications.warn(V(key, { name: item.name }));
  if ( !last?.hit || !isVehicle(them) ) return refuse("maneuver.noHitYet");
  if ( m.does === "cripple" ) {
    if ( !last.shot.crit && !(last.damage >= them.system.threshold.total) ) return refuse("maneuver.notHardEnough");
    const tier = tierAt(m.tiers, Math.max(0, last.margin));
    if ( !tier || !(await takeAction(crew.actor, m.action, { what: item.name })) ) return;
    await spend();
    await putOn(them, await craftEffect({ name: item.name, text: tier.text, lasts: "encounter", from: vehicle, more: { repair: tier.check || 0 }, modifiers: [
      ...(tier.speed ? [{ target: speedKey(them), value: -tier.speed }] : []), ...(tier.handling ? ["defense.reflex", "skill.initiative", "skill.pilot"].map(target => ({ target, value: -tier.handling })) : [])] }));
    return say(vehicle, `${item.name}: ${them.name}. ${tier.text}`);
  }
  if ( them.system.hp.value > 0 ) return refuse("maneuver.notDestroyed");
  // Everything beside the one destroyed: by how far the attack beats each one's own defense.
  const near = around(them, 1).map(x => x.token).filter(t => reflexOf(t.actor) !== null), dealt = new Map(), area = [];
  if ( !(await takeAction(crew.actor, m.action, { what: item.name })) ) return;
  await spend();
  for ( const token of near ) {
    const by = last.total - reflexOf(token.actor), tier = (by > 0) ? tierAt(m.tiers, by) : null;
    if ( tier && !dealt.has(tier.dc) ) dealt.set(tier.dc, await new foundry.dice.Roll(tier.damage.replace(/x/i, "*")).evaluate());
    const amount = tier ? dealt.get(tier.dc).total : 0;
    area.push({ scene: token.parent.id, token: token.id, name: token.name, cover: "none", share: tier ? "full" : "none", amount });
  }
  const most = Math.max(0, ...area.map(a => a.amount));
  return Msg().create({ speaker: speakerOf(vehicle), rolls: [...dealt.values()].map(r => r.toJSON()), content: `<p>${escape(item.name)}</p>`, flags: { [ID]: {
    roll: { actor: vehicle.uuid, item: null, name: item.name, total: last.total, natural: 0, verdict: null, damageKinds: [], history: [], area, damageRoll: { total: most, formula: [...dealt.values()].map(r => r.formula).join(", "), crit: false, types: ["energy"], kind: "", notes: [] },
      card: { title: item.name, sub: vehicle.name, banner: "", crit: false, lines: [], notes: [], remember: [], mod: last.total, dice: "", attack: true, areaKind: "" } },
    damage: { total: most, ignoreDR: false, kind: "", types: ["energy"], area, actor: vehicle.uuid, when: [], targets: [] } } } });
}
