/**
 * Sounds for what happens in play: a blaster fired, a blade lit, somebody hurt, an alarm. The GM picks the files in the Sound Effects window;
 * a moment without one is silent. No sounds come with the system.
 *
 *     World setting "sounds": { moment: { files: [path], volume: 0 to 1, gm: only the GM hears it } }. What there is to set: SAGA.sounds.
 *     Client setting "soundVolume": how loud this user has them, 0 for none.
 *     Flag "sounds" on a weapon, a ship's weapon, a Force power, a hazard, an actor: its own, { slot: { files, volume } }, in place of the general ones.
 *     World setting "soundsOfKind": the same for every copy of a thing, by kindOf() (its type and name), and for every weapon of a family, by familyKey().
 *     What a thing has slots for: slotsOf(). The most particular goes first: this copy, every copy, the family, the general one.
 *
 * Two ways a moment is noticed. What everybody's client learns of anyway (a card in the chat, a document changed) each client hears of by itself:
 * the hooks below. The rest is said by the client it happens on, with sfx(), to all of them:
 *
 *     sfx("alarm", { scene })             scene: only those looking at it (the GM always)
 *     sfx("timeUp", { gm: true })         only the GM
 *     sfx("trap", { own: ownsOf(item) })  its own sound first
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition", VOLUME = 0.8;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

export const momentOf = key => Object.values(SAGA.sounds).find(g => key in g)?.[key] ?? null;

/** What is set for a moment, with what it has when nobody has touched it. */
export function setFor(key, stored = {}) {
  const def = momentOf(key) ?? {}, mine = stored?.[key] ?? {};
  return { files: mine.files ?? (def.preset ? [def.preset] : []), volume: mine.volume ?? VOLUME, gm: !!def.gm || !!mine.gm };
}

const slotFor = key => Object.keys(SAGA.soundSlots).find(slot => SAGA.soundSlots[slot].includes(key)) ?? null;
/**
 * The first of some moments that has a sound: { key, src, volume, gm }, or null. For each, the thing's own comes before the general one.
 * @param {object[]} owns   The thing's own sounds, then those of every copy of it, then its family's (ownsOf)
 * @param {Function} pick   Which of so many
 */
export function choose(keys, stored, owns = [], pick = n => Math.floor(Math.random() * n)) {
  for ( const key of [keys].flat().filter(k => k && momentOf(k)) ) {
    const s = setFor(key, stored), slot = slotFor(key), own = slot ? (owns ?? []).map(o => o?.[slot]).find(o => o?.files?.length) : null, from = own ?? s;
    if ( from.files.length ) return { key, src: from.files[pick(from.files.length)], volume: from.volume ?? VOLUME, gm: s.gm };
  }
  return null;
}

/** The sounds a thing can have of its own, each with the word for it (SAGA.Sound.slot). */
export function slotsOf(doc) {
  const s = doc.system ?? {}, loaded = s.ammoCapacity > 0;
  if ( doc.documentName === "Actor" ) return ["hurt", "down"].map(k => [k, k]);
  if ( doc.type === "forcePower" ) return [["use", "used"]];
  if ( doc.type === "hazard" ) return [["use", s.explosive ? "explodes" : "strikes"]];
  if ( doc.type === "vehicleSystem" ) return (s.category === "weapon") ? [["use", "fire"]] : [];
  if ( doc.type !== "weapon" ) return [];
  return SAGA.soundFamilies[soundFamily(s)].filter(([slot]) => ({ stun: !!s.stun, autofire: !!s.autofire, reload: loaded, empty: loaded }[slot] ?? true));
}

/** The family a weapon sounds like, by its fields: SAGA.soundFamilies. */
export function soundFamily(s = {}) {
  if ( s.lightsaber || (s.group === "Lightsabers") ) return "lightsaber";
  if ( s.natural || (s.group === "Unarmed") ) return "unarmed";
  if ( s.group === "Grenades" ) return "grenade";
  const type = s.damageType, heavy = s.group === "Heavy Weapons";
  if ( !s.ranged ) return (s.stun || (type === "energy")) ? "shock" : (s.group === "Advanced Melee Weapons") ? "vibro" : ["slashing", "piercing"].includes(type) ? "blade" : "blunt";
  if ( type === "fire" ) return "flame";
  if ( ["ion", "sonic"].includes(type) ) return type;
  const ammo = SAGA.soundAmmo[s.ammoType];
  if ( ammo ) return (heavy && (ammo === "slugthrower")) ? "launcher" : ammo;
  if ( type === "energy" ) return "blaster";
  if ( heavy && type ) return "launcher";
  if ( ["Pistols", "Rifles"].includes(s.group) ) return type ? "slugthrower" : "blaster";
  return "bow";
}
export const familyKey = family => `family:${family}`;

/** What every copy of a thing goes by: its type and its name. (For a token's creature, the name of the actor it was made from.) */
export function kindOf(doc) {
  const actor = doc.documentName === "Actor", name = (actor ? doc.token?.baseActor?.name : null) ?? doc.name ?? "";
  return `${actor ? "actor" : (doc.type ?? "hazard")}:${name.trim().toLowerCase()}`;
}

/** The moments an attack may be, the most particular first. */
export const shotKinds = ({ melee = false, stun = false, autofire = false } = {}) => [(stun && !melee) ? "stun" : "", (autofire && !melee) ? "autofire" : "", "shot"].filter(Boolean);

/** The moment a shot of a ship's weapon is. */
export function shipKind(w) {
  if ( w.tractor || (w.range === "tractorBeam") ) return "shipTractor";
  if ( w.guided || (w.range === "missile") ) return "shipMissile";
  if ( w.ion || (w.range === "ionCannon") ) return "shipIon";
  return { laserCannon: "shipLaser", pointDefense: "shipLaser", turbolaser: "shipTurbolaser" }[w.range] ?? "shipBlaster";
}

/** How a roll came out: "crit", "hit", "miss", with the natural 20 or 1 where that is all there is to say. */
export function outcomeKinds(r) {
  const v = r.verdict, attack = v?.kind === "attack", d20 = !r.card || (r.card.dice !== "");
  const nat = (d20 && (r.natural === 20)) ? "natural20" : (d20 && (r.natural === 1)) ? "natural1" : "";
  if ( !attack ) return nat ? [nat] : [];
  const hit = (r.natural !== 1) && ((r.natural === 20) || (r.total >= v.defense));
  if ( !hit ) return [nat, "miss"].filter(Boolean);
  return [r.card?.crit ? "crit" : "", nat, "hit"].filter(Boolean);
}

/** What a change to an actor sounds like, the weightiest first. was: before it; now: after. */
export function harmKinds(was, now, vehicle = false) {
  const out = [];
  if ( now.condition > was.condition ) out.push(vehicle ? "shipHurt" : "condition");
  if ( (now.hp < was.hp) || (now.temp < was.temp) ) out.push(vehicle ? "shipHurt" : "hurt");
  return [...new Set(out)];
}

/* -------------------------------------------- */
/*  Playing                                     */
/* -------------------------------------------- */

export const stored = () => game.settings.get(ID, "sounds") ?? {};
export const storedKinds = () => game.settings.get(ID, "soundsOfKind") ?? {};
/** The own sounds of a thing: this copy's, then every copy's. (Of a hazard also as the plain object it is dealt with as.) */
export function ownsOf(doc) {
  if ( !doc ) return [];
  const all = storedKinds(), mine = doc.flags?.[ID]?.sounds ?? doc.sounds ?? null, kind = all[kindOf(doc)] ?? null;
  return [mine, kind, (doc.type === "weapon") ? all[familyKey(familyOf(doc))] : null].filter(Boolean);
}
/** The family a weapon is in: chosen for this copy, chosen for every copy, or by its fields. */
export const familyOf = doc => [doc.flags?.[ID]?.sounds?.family, storedKinds()[kindOf(doc)]?.family].find(f => f in SAGA.soundFamilies) ?? soundFamily(doc.system);
const last = new Map();

/** Play a moment on this client alone, if it has a sound. Several of the same at once are one. */
export function hear(keys, { own = [], gm = false, wait = 0 } = {}) {
  const mine = game.settings.get(ID, "soundVolume") / 100, s = choose(keys, stored(), own);
  if ( !s || !(mine > 0) || !(s.volume > 0) || game.audio.locked || ((gm || s.gm) && !game.user.isGM) ) return false;
  const now = Date.now(), gap = momentOf(s.key).gap ?? 150;
  if ( now - (last.get(s.key) ?? 0) < gap ) return true;
  last.set(s.key, now);
  if ( wait ) setTimeout(() => sound(s.src, s.volume * mine), wait); else sound(s.src, s.volume * mine);
  return true;
}
export const sound = (src, volume) => game.audio.play(src, { volume, context: game.audio.interface }).catch(err => { console.warn(`${ID} | sound ${src}`, err); return null; });

const looking = scene => !scene || game.user.isGM || (canvas?.scene?.id === scene);
/** Say to every client that something happened. actor: only those who can know of it. */
export function sfx(keys, { own = [], gm = false, scene = null, actor = null } = {}) {
  if ( !game.ready || !choose(keys, stored(), own) ) return;
  const data = { keys, own, gm, scene: scene?.id ?? scene ?? null, actor: actor?.uuid ?? null };
  if ( !gm || !game.user.isGM || (game.users.filter(u => u.active && u.isGM).length > 1) ) game.socket.emit(`system.${ID}`, { op: "sound", data });
  if ( gm && !game.user.isGM ) return;
  heardOf(data);
}
function heardOf({ keys, own, gm, scene, actor }) {
  if ( !looking(scene) || (actor && !knows(fromUuidSync(actor))) ) return;
  hear(keys, { own, gm });
}

/** Whether this user can know what happens to an actor: theirs, a player's, or one they could see on the map. */
function knows(actor) {
  if ( game.user.isGM || actor?.isOwner ) return true;
  const tokens = actor?.token ? [actor.token] : (actor?.getActiveTokens?.(false, true) ?? []), here = tokens.filter(t => t.parent === canvas?.scene);
  return here.length ? here.some(t => !t.hidden) : !!actor?.hasPlayerOwner;
}

/* -------------------------------------------- */
/*  Noticing                                    */
/* -------------------------------------------- */

/** What befalls one actor within a moment is one sound: the weightiest that has one. */
const WEIGHT = ["killed", "shipDestroyed", "down", "condition", "shipHurt", "hurt", "shipShields", "shield"], harmed = new Map();
function harm(actor, keys) {
  if ( !keys.length || actor.token?.flags?.[ID]?.thing || !knows(actor) ) return;
  const waits = harmed.get(actor.uuid);
  if ( waits ) return keys.forEach(k => waits.add(k));
  const set = new Set(keys);
  harmed.set(actor.uuid, set);
  setTimeout(() => {
    harmed.delete(actor.uuid);
    hear(WEIGHT.filter(k => set.has(k)), { own: ownsOf(actor) });
  }, 300);
}

/** A card in the chat. */
function onCard(message) {
  if ( !message.visible || !message.isContentVisible ) return;
  const f = message.flags?.[ID] ?? {}, r = f.roll;
  if ( f.jumped ) hear("hyperspace");
  if ( f.absorbed ) { const a = fromUuidSync(f.absorbed); if ( a ) harm(a, [(a.type === "vehicle") ? "shipShields" : "shield"]); }
  if ( !r || r.card?.damageOnly ) return;
  const actor = r.actor ? fromUuidSync(r.actor) : null;
  let first = false, own = [];
  if ( r.power ) {
    const power = fromUuidSync(r.power), kinds = [...(power?.system?.descriptors ?? [])];
    first = hear([kinds.includes("darkSide") ? "darkPower" : "", "power"], { own: ownsOf(power) });
  }
  else if ( r.ship ) { const w = fromUuidSync(r.ship); if ( w ) first = hear(shipKind(w.system), { own: ownsOf(w) }); }
  else if ( r.card?.attack && !r.initiative ) {
    const w = actor?.items?.get(r.item) ?? null, melee = r.asClub || ((r.targets ?? []).some(t => t.startsWith("attack.melee")) && !r.thrown), when = r.when ?? [];
    // A gun swung as a club sounds like a club; and what is no weapon of theirs, like its family.
    const as = r.asClub ? "blunt" : (when.includes("unarmed") && !w) ? "unarmed" : w ? "" : soundFamily({ group: r.group, ranged: !melee });
    own = as ? [storedKinds()[familyKey(as)]].filter(Boolean) : ownsOf(w);
    first = hear(shotKinds({ melee, stun: r.stun, autofire: (r.areaIn?.kind === "autofire") || when.includes("autofire") }), { own });
  }
  else {
    const did = Object.entries(SAGA.soundUses).find(([, uses]) => uses.some(u => (r.tags ?? []).includes(u)))?.[0], v = r.verdict;
    if ( did && (r.natural !== 1) && (!v || (r.total >= (v.dc ?? v.defense ?? 0))) ) first = hear(did);
  }
  hear(outcomeKinds(r), { own, wait: first ? 450 : 0 });
}

const BEFORE = { hp: "hp.value", temp: "hp.temp", condition: "condition", forcePoints: "forcePoints.value", destinyPoints: "destinyPoints.value", credits: "credits", level: "forcePoints.grantedLevel", wind: "secondWind.used", spent: "secondWind.spent" };
const reading = actor => Object.fromEntries(Object.entries(BEFORE).map(([k, path]) => [k, Number(foundry.utils.getProperty(actor.system, path)) || 0]));
function onActor(actor, changes, options) {
  const was = options.sagaHeard?.[actor.id];
  if ( !was || options.sagaQuiet || !knows(actor) ) return;
  const now = reading(actor), vehicle = actor.type === "vehicle", levels = now.level > was.level;
  if ( levels ) return hear("levelUp");
  harm(actor, harmKinds(was, now, vehicle));
  if ( (now.wind > was.wind) || (now.spent > was.spent) ) hear(["secondWind", "healed"]);
  else if ( (now.hp > was.hp) && !vehicle ) hear("healed");
  if ( now.forcePoints < was.forcePoints ) hear("forcePoint");
  if ( now.destinyPoints < was.destinyPoints ) hear("destinyPoint");
  if ( now.credits > was.credits ) hear("credits");
}
function onItem(item, changes, options) {
  const was = options.sagaHeard?.[item.id], actor = item.parent;
  if ( !was || !actor || !knows(actor) ) return;
  if ( ("lit" in (changes.system ?? {})) && (!!was.lit !== !!item.system.lit) ) hear(item.system.lit ? "ignite" : "extinguish", { own: ownsOf(item) });
  if ( item.system.ammoLeft > was.ammo ) hear("reload", { own: ownsOf(item) });
  if ( (item.type === "vehicleSystem") && item.flags?.[ID]?.out && !was.out ) hear("systemOut");
}

/** The last seconds of something that runs out, on this client. (Real time: module/clock.mjs, module/explosives.mjs.) */
export function tickDown(ends, now) { if ( ends.some(e => (e > now) && (e - now <= SAGA.soundTicks)) ) hear("tick"); }

/* -------------------------------------------- */

/** Loaded beforehand, so that the first shot is heard when it is fired. */
async function ahead() {
  if ( !(game.settings.get(ID, "soundVolume") > 0) ) return;
  for ( const src of new Set(Object.values(SAGA.sounds).flatMap(g => Object.keys(g)).flatMap(k => setFor(k, stored()).files).concat(Object.values(storedKinds()).flatMap(k => Object.values(k)).flatMap(s => s.files ?? []))) ) await game.audio.preload(src).catch(() => null);
}

export function registerSounds() {
  game.settings.register(ID, "sounds", { scope: "world", config: false, type: Object, default: {}, onChange: () => { foundry.applications.instances.get("saga-sounds")?.render(); ahead(); } });
  game.settings.register(ID, "soundsOfKind", { scope: "world", config: false, type: Object, default: {}, onChange: () => { foundry.applications.instances.get("saga-sounds")?.render(); ahead(); Hooks.callAll("saga.soundsOfKind"); } });
  game.settings.register(ID, "soundVolume", { name: "SAGA.Sound.mine.name", hint: "SAGA.Sound.mine.hint", scope: "client", config: true, type: Number, default: 100, range: { min: 0, max: 100, step: 5 } });
  Hooks.on("createChatMessage", onCard);
  Hooks.on("preUpdateActor", (actor, changes, options) => { if ( changes.system ) (options.sagaHeard ??= {})[actor.id] = reading(actor); });
  Hooks.on("updateActor", onActor);
  Hooks.on("preUpdateItem", (item, changes, options) => { if ( item.parent && (changes.system || changes.flags) ) (options.sagaHeard ??= {})[item.id] = { lit: !!item.system.lit, ammo: item.system.ammoLeft ?? Infinity, out: !!item.flags?.[ID]?.out }; });
  Hooks.on("updateItem", onItem);
  Hooks.on("createActiveEffect", effect => {
    const actor = effect.parent, vehicle = actor?.type === "vehicle";
    if ( !(actor instanceof foundry.documents.Actor) ) return;
    if ( effect.statuses.has("dead") ) harm(actor, [vehicle ? "shipDestroyed" : "killed"]);
    else if ( effect.statuses.has("unconscious") && !vehicle ) harm(actor, ["down"]);
  });
  Hooks.once("ready", () => { game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "sound" ) heardOf(data); }); ahead(); });
}
