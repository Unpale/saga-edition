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
import { allOutTimes, intoWall } from "./craftrules.mjs";
import { apart, craftToken, around, sizeRank, tierAt, change, putOn, craftEffect, under, moveSpots, nearestSpot, spaceIn } from "./fleet.mjs";
import { fireWeapon, targeted, pickWeapon, offerShots, nearer, rejudge } from "./gunnery.mjs";
import { squaresText, vehicleView, crewNumbers, occupantOf, isVehicle, crewCheck, settle, collide, crewManeuvers } from "./vehicle.mjs";
import { relay } from "./relay.mjs";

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
 * Whether a dogfight may be started with this craft: at starship scale it is in the next square, or within what a maneuver reaches.
 * A player is refused, the GM is told and may go on.
 */
export function mayDogfight(vehicle, target, within = 1) {
  const them = target?.actor ?? null, here = craftToken(vehicle);
  if ( !isVehicle(them) || !here || (vehicle.system.scale !== "starship") || (target.parent !== here.parent) ) return true;
  const n = apart(spaceIn(here), spaceIn(target));
  if ( n <= within ) return true;
  ui.notifications.warn(V("refuse.dogfightFar", { name: them.name, n: squaresText(n), within }));
  return game.user.isGM;
}

/**
 * Start a dogfight, attack within one, or break off: an opposed Pilot check against the other pilot.
 * @param {object} [o]  together: what a fighter group adds; extra and name: what a maneuver adds; declared: the other pilot has had their say
 * @returns {Promise<boolean|null>}  won; null: called off
 */
export async function dogfight(vehicle, crew, act, { together = 0, extra = 0, name = "", declared = false } = {}) {
  const s = vehicle.system, starting = (act === "dogfight") && !s.state.dogfight;
  const foe = starting ? targeted()[0]?.actor : (lookup(s.state.dogfightWith) ?? targeted()[0]?.actor);
  const other = (isVehicle(foe) && (foe !== vehicle)) ? foe : null;
  if ( starting && other && !SAGA.craftIs(other, "dogfight") ) { ui.notifications.warn(V("refuse.notAFighter", { name: other.name })); return null; }
  const them = other ? crewNumbers(other, occupantOf(other, "pilot")) : null;
  // The one to be left has a maneuver for it: said first, so that it can be flown before the checks are made.
  if ( (act === "disengage") && them && !declared && [...(them.actor?.items ?? [])].some(i => (i.type === "maneuver") && (i.system.does === "hinder") && !i.system.spent) ) {
    await Msg().create({ speaker: speakerOf(vehicle), content: `<div class="saga-effect-card"><p>${escape(V("maneuver.leaving", { name: vehicle.name, other: other.name }))}</p><button type="button" data-saga-disengage><i class="fa-solid fa-dice-d20" inert></i> ${escape(V("maneuver.leaveNow"))}</button></div>`,
      flags: { [ID]: { dogfight: { by: vehicle.uuid, other: other.uuid, act, declared: true, won: false }, disengage: { vehicle: vehicle.uuid, together, extra, name } } } });
    return null;
  }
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
    // (The other pilot's check that falls short beside a wall costs that craft as much: craftrules.mjs.)
    if ( won ) await intoWall(other, mine.total - theirs.total);
    // An elusive pilot who wins throws the other's aim.
    const [winner, loser, pilot] = won ? [vehicle, other, crew] : [other, vehicle, them];
    if ( pilot.has("elusiveDogfighter") ) await putOn(loser, await craftEffect({ name: V("elusive", { name: winner.name }), lasts: "round", from: winner, modifiers: [{ target: "attack.ranged", value: R().elusive, when: ["asPilot"] }], more: { elusive: true } }), { instead: "elusive" });
  }
  else won = !!(await foundry.applications.api.DialogV2.confirm({ window: { title: V("act.dogfight") }, content: `<p>${escape(V("dogfightAsk", { total: mine.total }))}</p>`, rejectClose: false }));
  const set = changes => vehicle.update(Object.fromEntries(Object.entries(changes).map(([key, value]) => [`system.state.${key}`, value])));
  // What made it harder to leave was for this one attempt. It failed: whoever made it so has a shot.
  const held = (act === "disengage") ? [...vehicle.effects].filter(e => e.flags?.[ID]?.hinders) : [];
  if ( held.length ) await vehicle.deleteEmbeddedDocuments("ActiveEffect", held.map(e => e.id));
  if ( !won ) for ( const e of held ) {
    const by = lookup(e.flags[ID].hinders), seat = by?.system.stations.find(st => st.role === "pilot"), here = craftToken(vehicle);
    if ( seat && here ) await offerShots(by, V("maneuver.stillThere", { name: vehicle.name, by: by.name }), [{ station: seat.id, target: here, name: e.name, opportunity: true }]);
  }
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

const ATTACKS = ["attack", "strike", "attackRun"], AIMED = ["next", "hinder", "angle", "focus", "lock", "dogfight"];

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

/** What came of a shot, from the note its damage left on the one it struck. Null: none yet. */
const cameOf = (message, them) => game.messages.contents.slice(-40).reverse().map(x => x.flags?.[ID]).find(f => f?.undo && !f.undone && (f.undo.actor === them.uuid) && message && (f.dealt?.opts?.source?.message === message.id)) ?? null;

/** Whether a hit destroyed a craft: no hit points left, and damage that reached its threshold. */
export const destroyedBy = (message, them) => { const f = cameOf(message, them); return f?.came ? (f.came.outcome === "dead") : ((them.system.hp.value <= 0) && ((message?.flags?.[ID]?.damage?.total ?? 0) >= them.system.threshold.total)); };

/** An attack pattern already flown: turned on whoever is targeted now, or given up. Either takes a swift action. */
async function turnPattern(vehicle, crew, item, flown) {
  const target = targeted()[0]?.actor, aimed = ["angle", "focus"].includes(flown.does);
  const how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-chess-board" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${escape(V("maneuver.patternAsk", { name: item.name }))}</p>`,
    buttons: [...((aimed && isVehicle(target) && (target !== vehicle)) ? [{ action: "turn", label: V("maneuver.turnTo", { name: target.name }) }] : []), { action: "end", label: V("maneuver.endPattern") }] });
  if ( !["turn", "end"].includes(how) || !(await acts(crew, "swift", { what: item.name }, vehicle)) ) return;
  const list = vehicle.flags[ID].maneuvers;
  await vehicle.setFlag(ID, "maneuvers", (how === "end") ? list.filter(m => m !== flown) : list.map(m => (m === flown) ? { ...m, target: target.uuid, targetName: target.name } : m));
  return say(vehicle, V((how === "end") ? "maneuver.ended" : "maneuver.turned", { name: item.name, target: target?.name ?? "" }));
}

/** Use one of the occupant's starship maneuvers from their station. */
/**
 * A seat nobody sits in, as the one whose action it is: a ship's pilot and each of its gunners have their own actions in the ship's turn, kept
 * on the ship's place in the fight as a character's aboard are (turn.mjs keeps them by id; they are cleared as its turn begins).
 */
export const seatOf = (vehicle, station) => ({ id: `seat-${station?.id ?? "pilot"}`, name: `${vehicle.name}: ${station?.label?.trim() || game.i18n.localize(`SAGA.Vehicle.roles.${station?.role ?? "pilot"}`)}`,
  uuid: "", system: {}, statuses: new Set(), effects: [], items: [], flags: { [ID]: { vehicle: vehicle.uuid } } });
/** The action something takes, of whoever does it: a character's own, or the empty seat's in its ship's turn. */
const acts = (crew, kind, how, vehicle = null, station = null) => crew.actor ? takeAction(crew.actor, kind, how) : vehicle ? takeAction(seatOf(vehicle, station), kind, how) : true;

export async function useManeuver(vehicle, crew, item, station) {
  // (An empty seat has maneuvers only by the optional rule: the ship's own, rolled with the numbers of its crew's quality.)
  if ( !item || (!crew.actor && !(crew.generic && crewManeuvers(vehicle).open)) ) return;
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
  let target = targeted().find(t => t.actor !== vehicle) ?? null, miss = null;
  // The attack that missed, from a craft beside this one, and somebody else beside it to take the attack.
  if ( m.does === "redirect" ) {
    miss = missOn(vehicle);
    if ( !miss ) return refuse("maneuver.noMiss");
    const beside = around(vehicle, 1), by = miss.flags[ID].vehicleShot.vehicle;
    if ( !beside.some(x => x.actor.uuid === by) ) { refuse("maneuver.notBeside"); if ( !game.user.isGM ) return; }
    const others = beside.filter(x => !x.ally && (x.actor.uuid !== by) && (reflexOf(x.actor) !== null)).map(x => x.token);
    if ( !others.length ) return refuse("maneuver.nobodyElse");
    target = (others.length === 1) ? others[0] : await whichOf(others, item.name);
    if ( !target ) return;
  }
  if ( (AIMED.includes(m.does) || m.collides) && !target ) return refuse("maneuver.noTarget");
  if ( (m.does === "dogfight") && !mayDogfight(vehicle, target, Math.max(1, m.answersWithin ?? 0)) ) return;
  const weapon = ATTACKS.includes(m.does) ? await pickWeapon(vehicle, station, item.name, m.spreads) : null;
  if ( ATTACKS.includes(m.does) && !weapon ) return;
  // (One lent by a squadron's leader is gone once used; one's own may be passed to the squadron.)
  const spend = async () => {
    await item.update({ "system.spent": true });
    if ( item.flags?.[ID]?.lent ) setTimeout(() => item.parent?.items.has(item.id) && item.delete(), 4000);
    else if ( crew.actor ) await (await import("./squadtactics.mjs")).offerManeuver(crew.actor, item);
  };

  // A gunner's attack that is better the more it beats: the attack decides, its damage says what came of it.
  if ( m.does === "strike" ) {
    const message = await fireWeapon(vehicle, weapon, view, { from: station, strike: { name: item.name, tiers: item.system.toObject().tiers } });
    return message ? spend() : null;
  }
  if ( ["cripple", "explode"].includes(m.does) ) return afterHit(vehicle, crew, item, spend, station);

  if ( !(await acts(crew, m.action || "standard", { times: m.actionTimes ?? 1, what: `${item.name} (${vehicle.name})` }, vehicle, station)) ) return;
  let total = null, natural = 0;
  if ( ["pilot", "useTheForce"].includes(m.check) ) {
    const tiers = [...m.tiers].map(t => t.dc).sort((a, b) => a - b);
    const r = await crewCheck(vehicle, crew, { skill: m.check, role: station.role, extra: (m.check === "pilot") ? crew.handling : 0, title: item.name, tags: ["Starship maneuver", item.name] });
    if ( !r ) return;
    // Short of its lowest result it is spent for nothing: whatever the pilot can still do about the roll is asked now.
    if ( tiers.length && (r.total < tiers[0] + (r.harder ?? 0)) ) await settle(crew, r, tiers[0] + (r.harder ?? 0));
    // (Its results are DCs too: next to a protrusion each is so much higher.)
    total = r.total - (r.harder ?? 0); natural = r.natural;
  }
  await spend();
  // The best result reached; with none reached it is spent for nothing.
  const reached = (m.check === "none") ? ([...m.tiers].at(-1) ?? null) : tierAt(m.tiers, total), failed = !!m.tiers.length && !reached;
  const own = item.system.toObject().modifiers ?? [], got = own.filter(x => (x.atResult > 0) && ((m.check === "none") || (total >= x.atResult)));
  const top = Math.max(0, ...got.map(x => x.atResult));
  const modifiers = failed ? [] : [...own.filter(x => !(x.atResult > 0)), ...got.filter(x => x.atResult === top)];
  const reflexWas = reflexOf(vehicle);
  const entry = { id: item.id, name: item.name, modifiers, pattern, by: (crew.actor ?? vehicle).uuid, does: m.does, target: target?.actor.uuid ?? "", targetName: target?.name ?? "",
    ...((m.does === "reflex") ? { reflexSet: total } : {}), ...((m.does === "weave") ? { speedTimes: 0.5 } : {}) };
  const inPlay = (vehicle.flags?.[ID]?.maneuvers ?? []).filter(x => (x.id !== item.id) && !(pattern && x.pattern && (x.by === (crew.actor ?? vehicle).uuid)));
  if ( !failed && (modifiers.length || pattern || ["reflex", "weave", "charisma"].includes(m.does)) ) await vehicle.setFlag(ID, "maneuvers", [...inPlay, entry]);
  // A natural 20 on the check brings every spent maneuver back at the end of this turn.
  if ( (m.check === "pilot") && (natural === 20) ) await (crew.actor ?? vehicle).setFlag(ID, "maneuversBack", true);
  const lines = [failed ? escape(V("maneuver.failed", { total })) : reached ? `<strong>${escape(((m.check === "none") || !reached.dc) ? V("maneuver.done") : V("maneuver.reached", { dc: reached.dc }))}</strong> ${escape(reached.text)}` : "",
    m.special ? `<em>${escape(m.special)}</em>` : "", (!failed && (pattern || modifiers.length)) ? `<span class="hint">${escape(V(pattern ? "maneuver.holdsPattern" : "maneuverHolds"))}</span>` : "",
    ((m.check === "pilot") && (natural === 20)) ? `<span class="hint">${escape(V("maneuver.natural20"))}</span>` : ""].filter(Boolean);
  await Msg().create({ speaker: speakerOf(crew.actor ?? vehicle), content: `<p><strong>${escape(item.name)}</strong></p>${lines.map(l => `<p>${l}</p>`).join("")}` });
  // It flew at its target and was not up to it: they collide, and only the other one may still turn aside.
  if ( failed && m.collides ) {
    await vehicle.update({ "system.state.moved": true, "system.state.fullStop": false, [`flags.${ID}.noAvoid`]: { combat: game.combat?.id ?? "", round: game.combat?.round ?? 0, turn: game.combat?.turn ?? 0 } });
    return collide(vehicle, crew, target, { lines: [V("collisionNoAvoid", { name: vehicle.name })] });
  }
  if ( failed ) return;
  // The Reflex Defense it gives counts for the attack it answers as well.
  if ( m.does === "reflex" ) await rejudge(vehicle, item.name, reflexOf(vehicle) - reflexWas);
  // An action gained: the pilot's, or the craft's where the craft alone is in the turn order.
  if ( reached?.gives && game.combat?.started ) await relay("giveAction", { actor: (crew.actor && game.combat.getCombatantsByActor(crew.actor).length) ? crew.actor.uuid : vehicle.uuid, kind: reached.gives });
  return act(vehicle, crew, item, reached, { weapon, target, station, miss });
}

/** One of several craft, chosen by name. */
export async function whichOf(tokens, title) {
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(tokens.map(t => ({ id: t.id, name: t.name, img: t.texture?.src ?? "", words: "" })), { title });
  return got ? tokens.find(t => t.id === got.id) : null;
}

/**
 * A maneuver that takes the craft somewhere: whoever flies it picks the spot on the map, among those its move allows, and the craft is put there.
 * (Its fields "moves" and "movesTimes"; called off, the craft stays where it is and is moved by hand.) False: the target is out of its reach.
 */
export async function moveCraft(vehicle, crew, item, target) {
  const m = item.system, mine = craftToken(vehicle);
  if ( !m.moves || !mine || !canvas?.ready || (canvas.scene !== mine.parent) ) return null;
  if ( (m.moves !== "free") && (!target || (target.parent !== mine.parent)) ) return null;
  const g = mine.parent.grid.size, me = spaceIn(mine), them = (m.moves === "free") ? null : spaceIn(target);
  const n = Math.floor(vehicleView(vehicle).speed * (m.movesTimes || allOutTimes(vehicle, crew.has("fullThrottle") ? R().fullThrottle : R().allOutSpeed)));
  const spots = moveSpots(m.moves, me, them, n);
  if ( !spots.length ) { ui.notifications.warn(V("maneuver.outOfReach", { name: item.name, target: target?.name ?? "", craft: vehicle.name, n: squaresText(n) })); return false; }
  const { placeToken } = await import("./placement.mjs");
  const spot = await placeToken({ token: mine, hint: V("maneuver.pickSpot", { name: item.name, craft: vehicle.name, n: squaresText(n) }),
    snap: p => { const s = nearestSpot(spots, me, { i: p.x / g, j: p.y / g }); return { x: s.i * g, y: s.j * g }; } });
  if ( spot ) await relay("pushToken", { uuid: mine.uuid, x: spot.x, y: spot.y });
  return spot;
}

/** What the maneuver does with the result reached. */
async function act(vehicle, crew, item, tier, { weapon, target, station, miss = null }) {
  const m = item.system, them = target?.actor ?? null;
  const set = changes => vehicle.update(Object.fromEntries(Object.entries(changes).map(([key, value]) => [`system.state.${key}`, value])));
  switch ( m.does ) {
    case "attack": {
      // (Its move first: it attacks as it passes.)
      await moveCraft(vehicle, crew, item, target);
      const shot = await fireWeapon(vehicle, weapon, vehicleView(vehicle), { from: station, strike: { name: item.name, attack: tier?.attack ?? 0, dice: tier?.dice ?? 0, ignoresShield: m.ignoresShield, spreads: m.spreads, collides: m.collides === "undestroyed", free: true } });
      // The gunners who waited for this fire with the pilot.
      const seats = m.gunnersToo ? vehicle.system.stations.filter(st => (st.role === "gunner") && (st.id !== station.id) && lookup(st.actor)) : [];
      if ( shot && seats.length ) await offerShots(vehicle, V("maneuver.gunnersToo", { name: item.name }), seats.map(st => ({ station: st.id, target, name: item.name, attack: tier?.attack ?? 0, ignoresShield: m.ignoresShield })));
      // A miss leaves the target in its way. (A hit is judged once its damage is dealt: see registerManeuvers.)
      const roll = shot?.flags?.[ID]?.roll;
      if ( (m.collides === "undestroyed") && (roll?.verdict?.kind === "attack") && (roll.natural !== 20) && ((roll.natural === 1) || (roll.total < roll.verdict.defense)) ) await collide(vehicle, crew, target);
      return shot;
    }
    case "attackRun": await set({ attackRun: true, moved: true, fullStop: false, shotDue: "free" }); await moveCraft(vehicle, crew, item, target); return fireWeapon(vehicle, weapon, vehicleView(vehicle), { from: station });
    case "allOut": await set({ allOut: true, moved: true, fullStop: false }); return moveCraft(vehicle, crew, item, target);
    case "dogfight":
      if ( under(them, "noDogfight") ) return say(vehicle, V("refuse.slipsBy", { name: them.name }));
      if ( !(await dogfight(vehicle, crew, "dogfight", { extra: tier?.check ?? 0, name: item.name })) ) return false;
      // Won: it closes in at once.
      if ( m.closesIn && craftToken(vehicle) && (craftToken(vehicle).parent === target.parent) ) {
        const mine = craftToken(vehicle), to = nearer(mine, target, m.closesIn, mine.parent.grid.size);
        if ( to.steps ) await relay("pushToken", { uuid: mine.uuid, x: to.x, y: to.y });
      }
      return true;
    case "disengage": return dogfight(vehicle, crew, "disengage", { extra: tier?.check ?? 0, name: item.name });
    case "next": return putOn(vehicle, await craftEffect({ name: `${item.name}: ${them.name}`, text: tier?.text ?? "", from: vehicle, modifiers: tier?.attack ? [{ target: "attack.ranged", value: tier.attack, versus: them.uuid }] : [],
      more: { endsOn: "attack", aimedAt: them.uuid, pushes: them.uuid } }));
    case "lock": return putOn(vehicle, await craftEffect({ name: `${item.name}: ${them.name}`, text: tier?.text ?? "", lasts: "encounter", from: vehicle, more: { lock: them.uuid },
      modifiers: [{ target: "attack.ranged", value: tier?.attack ?? 0, versus: them.uuid }, { target: "skill.pilot", value: tier?.check ?? 0, onlyFor: ["Attack in a dogfight"] }] }), { instead: "lock" });
    case "hinder": return putOn(them, await craftEffect({ name: item.name, text: tier?.text ?? "", from: vehicle, more: { hinders: vehicle.uuid }, modifiers: tier?.check ? [{ target: "skill.pilot", value: -Math.abs(tier.check), onlyFor: ["Disengage"] }] : [] }));
    case "redirect": return redirect(item, tier, target, miss);
  }
}

/** The last attack that missed this craft. One already sent on to it goes no further. */
function missOn(vehicle) {
  const mine = craftToken(vehicle);
  return game.messages.contents.slice(-20).reverse().find(x => { const f = x.flags?.[ID]; return f?.vehicleShot && !f.vehicleShot.redirected && (f.vehicleShot.targets?.[0]?.token === mine?.id) && (f.roll?.verdict?.kind === "attack") && (f.roll.total < f.roll.verdict.defense) && (f.roll.natural !== 20); }) ?? null;
}

/** That attack goes on to another: the same roll, set against the new one. */
async function redirect(item, tier, target, was) {
  const f = foundry.utils.deepClone(was.flags[ID]), defense = reflexOf(target.actor), total = f.roll.total + (tier?.attack ?? 0), hit = total > defense;
  const title = `${item.name}: ${f.roll.card.title}`;
  f.roll = { ...f.roll, total, name: title, natural: Math.min(f.roll.natural, 19), history: [], damageRoll: null, forced: true, check: null, area: null, verdict: { kind: "attack", name: target.name, defense: defense + (hit ? 0 : 1), target: target.actor.uuid, label: game.i18n.localize("SAGA.Defense.reflex"), line: 0 },
    // (What was said of the craft it missed, its cover and the verdict, was the first shot's: the card says the one it now stands against.)
    card: { ...f.roll.card, title, crit: false, lines: ["", ...(f.roll.card.lines ?? []).filter(l => !f.roll.verdict.name || !String(l).includes(f.roll.verdict.name))], outcome: [V("maneuver.redirected", { name: target.name })] } };
  f.vehicleShot = { ...f.vehicleShot, redirected: true, crit: false, extra: 0, kinds: ["hit"], targets: [{ scene: target.parent.id, token: target.id }] };
  delete f.damage;
  return Msg().create({ speaker: was.speaker, content: `<p>${escape(title)}</p>`, flags: { [ID]: f } });
}

/** What a gunner makes of the hit just scored. */
async function afterHit(vehicle, crew, item, spend, station = null) {
  const m = item.system, last = lastShot(vehicle), them = last?.token.actor;
  const refuse = key => ui.notifications.warn(V(key, { name: item.name }));
  if ( !last?.hit || !isVehicle(them) ) return refuse("maneuver.noHitYet");
  if ( m.does === "cripple" ) {
    const came = cameOf(last.message, them);
    if ( came ? !(came.came?.over || (last.shot.crit && ((came.lost ?? 0) > 0))) : (!last.shot.crit && !(last.damage >= them.system.threshold.total)) ) return refuse("maneuver.notHardEnough");
    const tier = tierAt(m.tiers, Math.max(0, last.margin));
    if ( !tier || !(await acts(crew, m.action, { what: item.name }, vehicle, station)) ) return;
    await spend();
    await putOn(them, await craftEffect({ name: item.name, text: tier.text, lasts: "encounter", from: vehicle, more: { repair: tier.check || 0 }, modifiers: [
      ...(tier.speed ? [{ target: speedKey(them), value: -tier.speed }] : []), ...(tier.handling ? ["defense.reflex", "skill.initiative", "skill.pilot"].map(target => ({ target, value: -tier.handling })) : [])] }));
    return say(vehicle, `${item.name}: ${them.name}. ${tier.text}`);
  }
  if ( (them.system.hp.value > 0) || !destroyedBy(last.message, them) ) return refuse("maneuver.notDestroyed");
  // Everything beside the one destroyed: by how far the attack beats each one's own defense.
  const near = around(them, 1).map(x => x.token).filter(t => reflexOf(t.actor) !== null), dealt = new Map(), area = [];
  if ( !(await acts(crew, m.action, { what: item.name }, vehicle, station)) ) return;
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

/** Called once, at init. */
export function registerManeuvers() {
  // An attack made while flying at its target has dealt its damage: the target still there, they collide.
  const met = new Set();
  Hooks.on("saga.shotLanded", (message, actor) => {
    const shot = message.flags?.[ID]?.vehicleShot, vehicle = lookup(shot?.vehicle), here = craftToken(actor);
    if ( !shot?.collides || (shot.collides.target !== actor.uuid) || !vehicle || !here || met.has(message.id) ) return;
    met.add(message.id);
    if ( !destroyedBy(message, actor) ) collide(vehicle, crewNumbers(vehicle, occupantOf(vehicle, "pilot")), here);
  });
  // A craft that said it breaks off makes its check.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const d = message.flags?.[ID]?.disengage, button = d ? html.querySelector("[data-saga-disengage]") : null;
    if ( !button ) return;
    if ( d.done ) { button.disabled = true; return; }
    button.addEventListener("click", async () => {
      const vehicle = lookup(d.vehicle);
      if ( !vehicle?.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle?.name ?? "" }));
      button.disabled = true;
      if ( message.canUserModify(game.user, "update") ) await message.setFlag(ID, "disengage", { done: true });
      return dogfight(vehicle, crewNumbers(vehicle, occupantOf(vehicle, "pilot")), "disengage", { together: d.together, extra: d.extra, name: d.name, declared: true });
    });
  });
}
