/**
 * Equipment upgrades.
 *
 *   - Every weapon, suit of armor and piece of equipment has upgrade slots: one as it comes, two for powered
 *     armor. Stripping it of something (a step of damage, a step of range, its stun setting ...) or making
 *     it a size larger gains a slot.
 *   - An upgrade is fitted to one item and uses that item's slots. Fitting or removing one is a Mechanics
 *     check, harder and longer the more slots it takes and when it is scratch-built.
 *   - What a fitted upgrade gives counts only for its item: a weapon's upgrade for attacks with that weapon,
 *     an armor's while the armor is worn, any other while the item is carried.
 *
 * What stripping takes away, and what fitting takes, are tables in config.mjs. The pure parts touch nothing
 * of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { creditText } from "./config.mjs";
import { logHistory } from "./history.mjs";
import { promptCheck, forceOnCard } from "./rolls.mjs";
import { downtimeOn } from "./downtime.mjs";
import { roomFor } from "./heirloom.mjs";
import { signatureNeed, onlyThis } from "./techtraits.mjs";
import { fitsHostSize, hostNumbers, repairBroken } from "./parts.mjs";
import { RATINGS, ratingOf } from "./loot-rules.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** A step down in the size of a weapon's damage dice: 3d12 becomes 3d10. The number of dice stays. */
export function stepDice(formula) {
  const order = SAGA.upgrades.diceSteps;
  return String(formula ?? "").replace(/d(\d+)/g, (all, faces) => { const at = order.indexOf(Number(faces)); return (at >= 0 && at < order.length - 1) ? `d${order[at + 1]}` : all; });
}

/** What a weapon is after stripping: plain fields in, the changed fields out. */
export function strippedWeapon(w, strips = [], { enlarged = false } = {}) {
  const out = {};
  const has = key => strips.includes(key);
  if ( has("damage") ) { out.damage = stepDice(w.damage); if ( w.damage2 ) out.damage2 = stepDice(w.damage2); }
  if ( has("range") && w.ranged ) {
    const next = SAGA.upgrades.rangeSteps[w.range || "simple"];
    if ( next ) out.range = next; else { out.ranged = false; out.range = ""; }
  }
  if ( has("design") ) out.exotic = true;
  if ( has("stun") ) out.stun = "";
  if ( has("autofire") ) { out.autofire = false; out.single = true; }
  if ( enlarged && w.size ) { const sizes = Object.keys(SAGA.sizes), at = sizes.indexOf(w.size); if ( at >= 0 && at < sizes.length - 1 ) out.size = sizes[at + 1]; }
  if ( enlarged ) out.cost = (w.cost ?? 0) * SAGA.upgrades.enlargeCost;
  return out;
}

/** The range a retractable stock gives a weapon: its own, or a step less on a weapon stripped of range. */
export function stockRange(range, strips = []) {
  return strips.includes("range") ? (SAGA.upgrades.rangeSteps[range] ?? range) : range;
}

/** What a suit of armor is after stripping. Made larger, armor becomes a step heavier instead. */
export function strippedArmor(a, strips = [], { enlarged = false } = {}) {
  const out = {};
  if ( strips.includes("material") ) { out.reflex = Math.max(0, a.reflex - 1); out.fortitude = Math.max(0, a.fortitude - 1); }
  if ( strips.includes("joints") ) { out.weight = a.weight * 2; if ( a.maxDex !== null && a.maxDex !== undefined ) out.maxDex = a.maxDex - 1; }
  if ( enlarged ) { const at = SAGA.armorTypes.indexOf(a.armorType); if ( at >= 0 && at < SAGA.armorTypes.length - 1 ) out.armorType = SAGA.armorTypes[at + 1]; out.cost = (a.cost ?? 0) * SAGA.upgrades.enlargeCost; }
  return out;
}

/** Which strips an item can still take: those of its kind that it has not had and that would cost it something. */
export function stripsFor(type, s) {
  const taken = [...(s.stripped ?? [])];
  const open = key => !taken.includes(key);
  if ( type === "weapon" ) return [
    open("damage") && /d\d+/.test(s.damage ?? "") && "damage", open("range") && s.ranged && "range", open("design") && !s.exotic && "design",
    open("stun") && (s.stun === "setting") && "stun", open("autofire") && s.autofire && s.single && "autofire"].filter(Boolean);
  if ( type === "armor" ) return [open("material") && ((s.reflex > 0) || (s.fortitude > 0)) && "material", open("joints") && "joints"].filter(Boolean);
  return [];
}

/** Whether an item can be made a size larger for a slot: once, and never heavy armor. */
export function mayEnlarge(type, s) {
  if ( s.enlarged ) return false;
  return !((type === "armor") && (s.armorType === SAGA.armorTypes.at(-1)));
}

/**
 * What gaining a slot costs in credits, from the item's cost as it was bought: stripping is a share of it,
 * and making it larger is what takes it from its cost to its cost made larger.
 */
export function gainCost(what, baseCost = 0) {
  const cost = Math.max(0, baseCost ?? 0);
  return Math.round((what === "enlarge") ? cost * (SAGA.upgrades.enlargeCost - 1) : cost * SAGA.upgrades.strip.cost / 100);
}

/** An item's upgrade slots: what it has, and what its upgrades use. */
export function slotCount(s, fitted = []) {
  const total = (s.upgradeSlots ?? 1) + [...(s.stripped ?? [])].length + (s.enlarged ? 1 : 0);
  const used = fitted.reduce((sum, slots) => sum + slots, 0);
  return { total, used, free: total - used };
}

/** What fitting an upgrade takes: the Mechanics DC and the time. Removing it is easier by the removal step. */
export function installCheck(slots, { scratch = false, remove = false } = {}) {
  const row = SAGA.upgrades.install[Math.min(2, Math.max(0, slots))][scratch ? "scratch" : "bought"];
  return { dc: row.dc + (remove ? SAGA.upgrades.removeDc : 0), time: row.time };
}

/**
 * What fitting this upgrade takes. One made and not bought (`fitDaysPer`) takes its own check and a day for each so many
 * credits of its price; a bought one may name its own check and time (`fitDc`, `fitTime`); any other goes by the slots it uses.
 * Taken off again, one with its own figures is easier by the same step as any.
 * @returns {{dc: number, time: string, days: number}}
 */
export function fitNeed(u, price = 0) {
  if ( !(u.fitDc > 0) ) return { ...installCheck(u.slots ?? 0, { scratch: !!u.scratchBuilt }), days: 0 };
  const days = (u.fitDaysPer > 0) ? Math.max(1, Math.ceil((price ?? 0) / u.fitDaysPer)) : 0;
  return { dc: u.fitDc, days, time: days ? `${days} day${days > 1 ? "s" : ""}` : (u.fitTime || installCheck(u.slots ?? 0).time) };
}
/** Whether an upgrade is a modification made by hand: no taking 10, and helpers share its time out. */
export const isMade = u => (u?.fitDc > 0) && (u.fitDaysPer > 0);
/** What taking an upgrade off takes. */
export function removeNeed(u) {
  if ( !(u.fitDc > 0) || isMade(u) ) return installCheck(u.slots ?? 0, { scratch: !!u.scratchBuilt, remove: true });
  return { dc: u.fitDc + SAGA.upgrades.removeDc, time: fitNeed(u).time };
}

/**
 * Why an upgrade cannot join what an item already has: another of its set, or itself again.
 * @param {object} u        The upgrade's fields, with its name
 * @param {object[]} fitted { name, alone, oneMoreOf } of what is on the item already (or in the basket for it)
 */
export function clashes(u, fitted = []) {
  const out = [];
  const same = String(u.name ?? "").trim().toLowerCase();
  if ( u.alone ) {
    // (Two of a set that work in different forms of a weapon do not meet.)
    const others = fitted.filter(x => (x.alone === u.alone) && !(x.inForm && u.inForm && (x.inForm !== u.inForm))), room = 1 + fitted.filter(x => x.oneMoreOf === u.alone).length;
    if ( others.length >= room ) out.push({ key: "alone", data: { other: others.map(x => x.name).join(", ") } });
  }
  if ( (u.once || u.alone) && !out.length && fitted.some(x => String(x.name ?? "").trim().toLowerCase() === same) ) out.push({ key: "once", data: {} });
  return out;
}

/**
 * What an upgrade changes on the item it is fitted to, as an update of that item and the update that undoes it.
 * @param {object} u   The upgrade's fields
 * @param {string} type The item's type
 * @param {object} s   The item's own fields
 */
export function hostChange(u, type, s) {
  const set = {}, undo = {};
  const add = (key, by) => { if ( !by ) return; const was = s[key] ?? 0; set[`system.${key}`] = was + by; undo[`system.${key}`] = was; };
  if ( type === "armor" ) {
    if ( u.addMaxDex && (s.maxDex !== null) && (s.maxDex !== undefined) ) add("maxDex", u.addMaxDex);
    add("reflex", u.addReflex); add("fortitude", u.addFortitude);
  }
  if ( u.addSlots ) { const was = s.upgradeSlots ?? 1; set["system.upgradeSlots"] = was + u.addSlots; undo["system.upgradeSlots"] = was; }
  if ( type === "weapon" ) {
    if ( (u.ammoTimes > 1) && (s.ammoCapacity > 0) ) { set["system.ammoCapacity"] = s.ammoCapacity * u.ammoTimes; undo["system.ammoCapacity"] = s.ammoCapacity; }
    if ( u.selectiveFire && s.ranged && !s.area ) {
      if ( s.autofire && !s.single ) { set["system.single"] = true; undo["system.single"] = false; }
      else if ( s.single && !s.autofire ) { set["system.autofire"] = true; undo["system.autofire"] = false; undo["system.autofireOn"] = false; }
    }
  }
  // (Its rating becomes another: the licence its carrier has was for the one it had.)
  const av = alteredHost(type, s, s, [...(u.alters ?? [])].filter(a => a.field === "availability")).availability;
  if ( av && (s.licence === "held") && (ratingOf({ system: { availability: av } }) !== ratingOf({ system: s })) ) { set["system.licence"] = "none"; undo["system.licence"] = "held"; }
  return { set, undo };
}

/**
 * What an item is with its upgrades' changes made: plain fields in, the changed fields out. See SAGA.upgrades.alter.
 * @param {string} type     The item's type
 * @param {object} s        The item's fields as they stand (after stripping)
 * @param {object} own      The item's fields as stored, which "percent" is a share of
 * @param {object[]} alters { field, how, value, on } of every upgrade fitted and switched on
 */
export function alteredHost(type, s, own, alters = []) {
  const A = SAGA.upgrades.alter, allowed = A.fields[type] ?? [], out = {};
  const now = key => (key in out) ? out[key] : s[key];
  const round = (key, n) => (key === "weight") ? Math.max(0, Math.round(n * 100) / 100) : Math.round(n);
  const step = (list, was, by) => { const at = list.indexOf(was); return (at < 0) ? undefined : list[Math.min(list.length - 1, Math.max(0, at + by))]; };
  const dice = (formula, fn) => { const m = /^(\s*)(\d+)d(\d+)(.*)$/.exec(String(formula ?? "")); return m ? fn(Number(m[2]), Number(m[3]), m[4], m[1]) : undefined; };
  for ( const a of alters ) {
    if ( !allowed.includes(a.field) || !A.hows.includes(a.how) ) continue;
    // A line of a form the upgrade gives counts only while the weapon is in that form.
    if ( a.form && (a.form !== (s.form ?? "")) ) continue;
    // Only on a weapon of a kind: melee or ranged, or one that deals a type of damage.
    if ( a.on ) {
      if ( type !== "weapon" ) continue;
      const way = ["melee", "ranged"].includes(a.on);
      if ( way ? (a.on !== (now("ranged") ? "ranged" : "melee")) : ![now("damageType"), now("damageTypeAlt")].includes(a.on) ) continue;
    }
    const key = a.field, was = now(key), text = String(a.value ?? "").trim(), n = Number(text), by = (a.how === "stepUp") ? 1 : -1;
    const stepping = (a.how === "stepUp") || (a.how === "stepDown");
    let to;
    if ( A.dice.includes(key) ) {
      const faces = SAGA.upgrades.diceSteps;
      if ( a.how === "set" ) to = text;
      else if ( stepping ) to = dice(was, (count, f, rest) => { const at = faces.indexOf(f), next = faces[at - by]; return ((at >= 0) && next) ? `${count}d${next}${rest}` : undefined; });
      else if ( !Number.isFinite(n) ) continue;
      else if ( a.how === "add" ) to = dice(was, (count, f, rest) => `${Math.max(1, count + n)}d${f}${rest}`);
      else if ( a.how === "diceTimes" ) to = dice(was, (count, f, rest) => `${Math.max(1, Math.floor(count * n))}d${f}${rest}`);
      else if ( a.how === "perDie" ) to = dice(was, (count, f, rest) => `${count}d${f}${rest}${(count * n) < 0 ? " - " : " + "}${Math.abs(count * n)}`);
    }
    else if ( key === "ranges" ) {
      // A weapon's four ranges: its own, or those of its kind.
      const m = /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(was ?? ""));
      const four = m ? m.slice(1).map(Number) : SAGA.weaponRanges[now("range")];
      if ( a.how === "set" ) to = text;
      else if ( !four || !Number.isFinite(n) ) continue;
      else if ( a.how === "times" ) to = four.map(x => Math.round(x * n)).join("/");
      else if ( a.how === "percent" ) to = four.map(x => Math.round(x * (1 + n / 100))).join("/");
      else if ( a.how === "add" ) to = four.map(x => Math.max(0, x + n)).join("/");
    }
    else if ( A.yesNo.includes(key) ) { if ( a.how === "set" ) to = !/^(no|false|0|)$/i.test(text); }
    else if ( A.whenEmpty.includes(key) ) { if ( a.how === "set" ) to = was || text; }
    else if ( key === "size" ) { const sizes = Object.keys(SAGA.sizes); to = stepping ? step(sizes, was, by) : (a.how === "set") && sizes.includes(text) ? text : undefined; }
    // The type of damage a weapon deals (a crystal that makes a blade burn): set to a type; the second type may be set to none.
    else if ( (key === "damageType") || (key === "damageTypeAlt") ) { if ( (a.how === "set") && (SAGA.damageTypes.includes(text) || (!text && (key === "damageTypeAlt"))) ) to = text; }
    // (Whether its two types are dealt together, "and", or one is chosen for each attack, "or".)
    else if ( key === "damageTypeMode" ) { if ( (a.how === "set") && ["", "and", "or"].includes(text) ) to = text; }
    // Its rating becomes another one; whatever else is said of it (rare) stays.
    else if ( key === "availability" ) { if ( (a.how === "set") && RATINGS.includes(text) ) to = new Set([...[...(was ?? [])].filter(k => !RATINGS.includes(k)), text]); }
    else if ( key === "armorType" ) to = stepping ? step(SAGA.armorTypes, was, by) : (a.how === "set") && SAGA.armorTypes.includes(text) ? text : undefined;
    else if ( A.ladders[key] ) { const list = A.ladders[key], at = (key === "range") && (was === "simple") ? "pistol" : (was ?? ""); to = stepping ? step(list, at, by) : (a.how === "set") && list.includes(text) ? text : undefined; }
    else {
      // A number. One the item does not have (shots not counted, no limit on Dexterity) is left alone.
      if ( (was === null) || (was === undefined) || !Number.isFinite(n) ) continue;
      if ( (key === "ammoCapacity") && !(was > 0) ) continue;
      // The lowest roll that threatens a critical hit: 0 stands for 20, and the lowest asked for wins.
      if ( key === "critRange" ) { if ( (a.how === "set") && (n >= 2) && (n < (was || 20)) ) out[key] = n; continue; }
      if ( a.how === "add" ) to = round(key, was + n);
      else if ( a.how === "times" ) to = round(key, was * n);
      else if ( a.how === "percent" ) to = round(key, was + (Number(own?.[key]) || 0) * n / 100);
      else if ( a.how === "set" ) to = round(key, n);
      // No more than so much, unless it had more already.
      if ( (to !== undefined) && (a.cap > 0) ) to = Math.min(to, Math.max(a.cap, was));
      // Stronger, it is harder to break by as much as its Strength modifier went up.
      if ( (key === "objectStrength") && (to !== undefined) ) out.objectBreak = (now("objectBreak") ?? 0) + Math.floor((to - 10) / 2) - Math.floor((was - 10) / 2);
      if ( (to !== undefined) && (key !== "maxDex") ) to = Math.max(0, to);
    }
    if ( to !== undefined ) out[key] = to;
  }
  // It holds no more shots than there is room for now.
  if ( (type === "weapon") && (out.ammoCapacity > 0) && (s.ammoLeft > out.ammoCapacity) ) out.ammoLeft = out.ammoCapacity;
  return out;
}

/**
 * What an item is as an object: its damage reduction, hit points, damage threshold, Strength and break DC, from
 * its size. A weapon has a weapon's figures where there are any for its size. Nothing for a thing with no size
 * (a natural weapon, equipment that has none).
 */
export function objectStats(type, s) {
  if ( s.natural ) return {};
  const size = (type === "armor") ? (s.fit || "medium") : (s.size || "");
  const row = ((type === "weapon") ? SAGA.objects.weapon[size] : null) ?? SAGA.objects.manufactured[size];
  return row ? { objectDr: row.dr, objectHp: row.hp, objectThreshold: row.threshold, objectStrength: row.strength, objectBreak: row.breakDc } : {};
}

/**
 * An item with everything its upgrades change: first what they change of the item itself, then what it is as an
 * object at the size that leaves it, then what they change of that.
 */
export function alteredItem(type, s, own, alters = []) {
  const isObject = a => String(a.field ?? "").startsWith("object");
  const out = alteredHost(type, s, own, alters.filter(a => !isObject(a) && (a.field !== "skillBonus")));
  const object = objectStats(type, { ...s, ...out });
  return { ...out, ...object, ...alteredHost(type, { ...s, ...out, ...object }, object, alters.filter(isObject)), ...skillBonusOf(s, alters) };
}

/**
 * A line on "skillBonus" (a mastercraft device): each equipment bonus the item gives to skill checks is so much more;
 * an item that gives none gives that much, as an equipment bonus, on the checks made with it (chosen where the roll is).
 * @returns {{modifiers?: object[]}} the item's modifiers as they then stand, or nothing when no such line is there
 */
export function skillBonusOf(s, alters = [], label = "") {
  const more = alters.filter(a => (a.field === "skillBonus") && (a.how === "add")).reduce((n, a) => n + (Number(a.value) || 0), 0);
  if ( !more ) return {};
  const plain = m => (typeof m?.toObject === "function") ? m.toObject() : { ...m };
  const own = [...(s.modifiers ?? [])].map(plain), gives = m => String(m.target ?? "").startsWith("skill.") && ["", "equipment"].includes(m.type ?? "") && ((Number(m.value) || 0) > 0);
  if ( own.some(gives) ) return { modifiers: own.map(m => gives(m) ? { ...m, value: (Number(m.value) || 0) + more } : m) };
  return { modifiers: [...own, { target: "skill.all", value: more, type: "equipment", condition: label || SAGA.upgrades.alter.withIt, group: "", useSkill: "" }] };
}

/** The forms a weapon has with those its upgrades give: its own (or a plain one), and one for each form named. */
export function formsWith(forms = [], alters = []) {
  const labels = [...new Set(alters.map(a => a.form).filter(Boolean))].filter(label => !forms.some(f => f.label === label));
  if ( !labels.length ) return forms;
  const blank = label => ({ label, note: "", attack: 0, reach: null, areaRadius: null });
  return [...(forms.length ? forms : [blank(SAGA.upgrades.alter.plainForm)]), ...labels.map(blank)];
}

/**
 * What is mounted on a weapon: for each upgrade that mounts its own weapon on this one (a bayonet ring), while that
 * weapon is in its mounted form, a form for this one that is the mounted weapon (its damage as mounted, its damage
 * type and weapon group, a melee attack that uses no shots) and the size the two are together.
 * The rifle is then one weapon with two ways to use it: to fire, and to stab.
 */
export function mountedForms(item) {
  const actor = item?.parent, out = { forms: [], size: "" };
  if ( !actor?.items || !item.id ) return out;
  for ( const u of actor.items ) {
    const s = (u.type === "upgrade") ? u._source?.system : null;
    if ( !s || s.off || !s.mounts || (s.mountOn !== item.id) ) continue;
    const mounted = actor.items.get(s.fittedTo), src = mounted?._source?.system, label = (s.alters ?? []).map(a => a.form).find(Boolean);
    if ( !src || !label || (src.form !== label) ) continue;
    const base = { ...src, ...strippedWeapon(src, [...(src.stripped ?? [])], { enlarged: src.enlarged }) };
    const now = alteredHost("weapon", { ...base, form: label }, src, s.alters ?? []);
    out.forms.push({ label: mounted.name, note: "", attack: 0, damage: now.damage ?? base.damage, damage2: "", damageType: base.damageType ?? "", damageTypeAlt: base.damageTypeAlt ?? "", damageTypeMode: base.damageTypeMode ?? "",
      ranged: "no", thrown: "no", autofire: "no", single: "", ion: "", reach: null, range: "", ranges: "", accuracy: "", area: "none", areaRadius: null, stun: "none", stunDamage: "", group: base.group ?? "", noAmmo: true, ...(src.hostProficiency ? { proficientAs: item._source?.system?.group ?? "" } : {}) });
    if ( now.size ) out.size = now.size;
  }
  return out;
}

/** What an upgrade's changes put back on its item when it comes off: the settings it gave. */
export function alterResets(alters = []) {
  const out = {};
  for ( const a of alters ) {
    for ( const [key, value] of Object.entries(SAGA.upgrades.alter.resets[a.field] ?? {}) ) out[`system.${key}`] = value;
    if ( a.form ) out["system.form"] = "";
  }
  return out;
}

/**
 * The form of its weapon a fitted part works in: its own `inForm`, which counts only while another part of its set on the
 * same weapon has a different one (the two crystals of a dual-phase lightsaber). Empty: it works in every form.
 */
export function boundForm(s, mates = []) {
  if ( !s?.inForm || !s.alone ) return "";
  return mates.some(m => (m.alone === s.alone) && m.inForm && (m.inForm !== s.inForm)) ? s.inForm : "";
}

/** The form a weapon is in, by what is stored of it: the one chosen, else its first. Empty: it has none. */
export function formNow(src) {
  const forms = src?.forms ?? [];
  return forms.length ? (forms.find(form => form.label === src.form) ?? forms[0]).label : "";
}

/** The upgrades fitted to an item and switched on that work in the form it is in now. */
export function workingParts(item) {
  const actor = item?.parent;
  if ( !actor?.items || !item.id ) return [];
  const on = actor.items.filter(u => (u.type === "upgrade") && (u._source?.system?.fittedTo === item.id) && !u._source.system.off);
  const stored = on.map(u => u._source.system), now = formNow(item._source?.system);
  return on.filter(u => { const only = boundForm(u._source.system, stored); return !only || (only === now); });
}

/** The forms of a weapon that are the setting of a part of its own. */
export function settingsOf(item) {
  const actor = item?.parent, out = new Set();
  if ( !actor?.items || !item.id ) return out;
  const stored = actor.items.filter(u => (u.type === "upgrade") && (u._source?.system?.fittedTo === item.id) && !u._source.system.off).map(u => u._source.system);
  for ( const s of stored ) { const only = boundForm(s, stored); if ( only ) out.add(only); }
  return out;
}

/** The changes of every upgrade fitted to an item and switched on, read from the character's upgrades as stored. */
export function fittedAlters(item) {
  return workingParts(item).flatMap(u => u._source.system.alters ?? []);
}

/**
 * Why an upgrade does not go on an item: one reason for each of the upgrade's limits the item fails. Empty:
 * it goes on. The limits are fields of the upgrade; an empty one asks nothing.
 * @param {object} u      The upgrade's fields
 * @param {object} item   { type, name, system }
 * @returns {{key: string, data: object}[]}
 */
/** Whether an item has what an upgrade asks of it, by key: an armor's bonus to Fortitude Defense, a weapon's stun or ion setting, something that runs on a cell or a pack. */
export function hostHas(key, type, s) {
  if ( key === "fortitude" ) return (type === "armor") && ((s.fortitude ?? 0) > 0);
  if ( key === "stun" ) return (type === "weapon") && !!s.stun;
  if ( key === "stunOrIon" ) return (type === "weapon") && (!!s.stun || !!s.ion);
  if ( key === "power" ) return ((s.ammoCapacity ?? 0) > 0) || !!s.ammoType || ((s.charges ?? 0) > 0) || !!s.refillWith;
  // Held and used in one hand: not armor, one hand on it, and not made for two.
  if ( key === "oneHand" ) return (type !== "armor") && ((s.hands ?? 1) <= 1) && !s.oneHandPenalty;
  // A device with an Intelligence score (a computer, a storage device), or with a Strength score (every sized object has one).
  if ( key === "intelligence" ) return (type === "equipment") && ((s.intelligence ?? 0) > 0);
  if ( key === "strength" ) return (type === "equipment") && ((s.objectStrength ?? 0) > 0);
  // A weapon of an earlier age (the GM's tick on the weapon).
  if ( key === "earlierAge" ) return (type === "weapon") && !!s.earlierAge;
  // A melee weapon that deals no energy damage, or a ranged one with a stun setting.
  if ( key === "solidMeleeOrStun" ) return (type === "weapon") && (s.ranged ? !!s.stun : ![s.damageType, s.damageTypeAlt].includes("energy"));
  return true;
}

/**
 * Whether a character's feat for work of a kind (a rule) covers this kind of gear. A feat taken for one kind of gear
 * (its chosenGear) covers that kind; one with nothing chosen covers all. No such feat at all: not covered.
 */
export function featCovers(feats, rule, type) {
  const mine = [...(feats ?? [])].filter(f => [...(f.system?.rules ?? [])].includes(rule));
  return mine.length ? mine.some(f => !f.system.chosenGear || (f.system.chosenGear === type)) : false;
}

/**
 * Whether an item comes with all that an upgrade gives (a helmet package in armor made with one): every rule and every bonus of the upgrade's is among
 * the item's own, of the same type and no smaller, so nothing would come of it. One that does anything besides, or whose bonus has no type, is never so.
 */
export function builtIn(u, s) {
  const mods = [...(u.modifiers ?? [])], rules = [...(u.rules ?? [])], own = [...(s.modifiers ?? [])], has = new Set(s.rules ?? []);
  if ( !(mods.length || rules.length) || [...(u.effects ?? [])].length || [...(u.alters ?? [])].length || (u.shieldRating > 0) || u.addMaxDex || u.addReflex || u.addFortitude || u.addSlots ) return false;
  return rules.every(r => has.has(r)) && mods.every(m => m.type && own.some(o => (o.target === m.target) && (o.type === m.type) && ((o.condition ?? "") === (m.condition ?? "")) && ((o.value ?? 0) >= (m.value ?? 0))));
}

export function unfitFor(u, item) {
  const s = item.system ?? {}, out = [];
  const miss = (key, data = {}) => out.push({ key, data });
  const has = set => [...(set ?? [])].length > 0;
  const lower = set => [...(set ?? [])].map(x => String(x).trim().toLowerCase());
  const sizes = Object.keys(SAGA.sizes);
  if ( has(u.onlyTypes) && ![...u.onlyTypes].includes(item.type) ) miss("types", { types: [...u.onlyTypes].join(", ") });
  const weapon = item.type === "weapon";
  if ( u.onlyWay && !(weapon && (u.onlyWay === (s.ranged ? "ranged" : "melee"))) ) miss(u.onlyWay);
  if ( has(u.onlyGroups) && !(weapon && (lower(u.onlyGroups).includes(String(s.group ?? "").trim().toLowerCase()) || (u.onlyExotic && s.exotic))) ) miss("groups", { groups: [...u.onlyGroups].join(", ") });
  if ( has(u.onlyNotGroups) && weapon && lower(u.onlyNotGroups).includes(String(s.group ?? "").trim().toLowerCase()) ) miss("notGroups", { groups: [...u.onlyNotGroups].join(", ") });
  if ( has(u.onlyDamage) && !(weapon && [s.damageType, s.damageTypeAlt].some(t => t && [...u.onlyDamage].includes(t))) ) miss("damage", { types: [...u.onlyDamage].join(", ") });
  // A weapon's own size; a suit of armor's is the size of who it is made for.
  const size = sizes.indexOf(s.size || s.fit || "");
  if ( u.onlySizeMin && !((size >= 0) && (size >= sizes.indexOf(u.onlySizeMin))) ) miss("sizeMin", { size: u.onlySizeMin });
  if ( u.onlySizeMax && !((size >= 0) && (size <= sizes.indexOf(u.onlySizeMax))) ) miss("sizeMax", { size: u.onlySizeMax });
  if ( has(u.onlyArmor) && !((item.type === "armor") && [...u.onlyArmor].includes(s.armorType)) ) miss("armor", { types: [...u.onlyArmor].join(", ") });
  if ( u.onlyLoaded && !(weapon && (s.ammoCapacity > 0)) ) miss("loaded");
  // What the item must have about it (SAGA.upgrades.has): a bonus, a setting, something it runs on.
  for ( const key of (u.onlyHas ?? []) ) if ( !hostHas(key, item.type, s) ) miss(`has.${key}`);
  if ( u.onlyAutofireOnly && !(weapon && s.autofire && !s.single) ) miss("autofireOnly");
  if ( u.onlySingleShot && !(weapon && s.single && !s.area) ) miss("singleShot");
  if ( u.onlyNotLightsaber && weapon && s.lightsaber ) miss("notLightsaber");
  if ( u.onlyNotDouble && weapon && s.damage2 ) miss("notDouble");
  if ( has(u.onlyNames) && !lower(u.onlyNames).includes(String(item.name ?? "").trim().toLowerCase()) ) miss("names", { names: [...u.onlyNames].join(", ") });
  if ( builtIn(u, s) ) miss("builtIn");
  // A setting it would give (a stock, a stun setting) that the item has already.
  for ( const a of (u.alters ?? []) ) if ( SAGA.upgrades.alter.whenEmpty.includes(a.field) && (a.how === "set") && s[a.field] ) miss("hasAlready", { field: a.field });
  const gone = [...(u.improves ?? [])].filter(key => [...(s.stripped ?? [])].includes(key) || (s.pendingStrip === key));
  if ( gone.length ) miss("strippedArea", { areas: gone });
  if ( has(u.onlyCategories) && !lower(u.onlyCategories).includes(String(s.category ?? "").trim().toLowerCase()) ) miss("categories", { categories: [...u.onlyCategories].join(", ") });
  return out;
}

/** The reasons in words. */
export function unfitWords(u, item) {
  return unfitFor(u, item).map(r => game.i18n.format(`SAGA.Upgrade.unfit.${r.key}`, r.data.areas ? { areas: r.data.areas.map(key => game.i18n.localize(`SAGA.Upgrade.area.${key}`)).join(", ") } : r.data.field ? { what: game.i18n.localize(`SAGA.Upgrade.alter.field.${r.data.field}`) } : r.data));
}

/** Whether an upgrade of a kind goes on an item of a type. */
export function fits(kind, type) {
  return (kind === "universal") ? ["weapon", "armor", "equipment"].includes(type) : (kind === type);
}

/* -------------------------------------------- */

const U = (key, data) => data ? game.i18n.format(`SAGA.Upgrade.${key}`, data) : game.i18n.localize(`SAGA.Upgrade.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>` });
const HOSTS = ["weapon", "armor", "equipment"];
const fittedTo = (actor, host) => (actor.itemTypes.upgrade ?? []).filter(u => u.system.fittedTo === host.id);

/**
 * The upgrades that count now, as sources of modifiers: each fitted one whose item is in use. A weapon's
 * upgrade has its attack, damage and critical modifiers tied to that one weapon.
 */
const heldOnly = m => [...(m.holding ?? [])].includes("@host");
export function upgradeSources(actor, inUse) {
  const out = [];
  for ( const u of (actor?.itemTypes?.upgrade ?? []) ) {
    const host = actor.items.get(u.system.fittedTo);
    if ( !host || !inUse(host) || u.system.off ) continue;
    // (A line of a part may exist only on an item of some sizes, and may read a figure of the item it is on: "@host.fortitude".)
    // (... and may hold only while the item it is on is in hand: "@host" among the weapons its `holding` names. A Krath weapon is one wielded, not one carried.)
    const lines = (u.system.modifiers ?? []).filter(m => fitsHostSize(m, host.system) && !(heldOnly(m) && (host.system.carry !== "held"))).map(m => String(m.formula ?? "").includes("@host.") ? { ...m, formula: hostNumbers(m.formula, host.system) } : m).map(m => heldOnly(m) ? { ...m, holding: new Set([...m.holding].filter(n => n !== "@host")) } : m);
    if ( host.type !== "weapon" ) { out.push((lines.length === (u.system.modifiers ?? []).length) && lines.every((m, i) => m === u.system.modifiers[i]) ? u : { id: u.id, name: u.name, type: u.type, system: Object.create(u.system, { modifiers: { value: lines } }) }); continue; }
    // (One that works in another form of the weapon than the one it is in counts for nothing now.)
    if ( u._source?.system?.inForm && !workingParts(host).includes(u) ) continue;
    const tag = new Set([`id:${host.id}`.toLowerCase()]);
    out.push({ id: u.id, name: u.name, type: u.type, system: Object.create(u.system, { modifiers: { value: lines.map(m =>
      /^(attack|damage|ignore|weapon)\.|^critRange$|^answer\.dc$|^action\.draw$|^disarm\.keeps$/.test(m.target ?? "") ? { ...m, weaponNames: tag } : m) } }) });
  }
  return out;
}

/** A Mechanics check by the character who owns the item. */
/**
 * The check is made the way any skill check is: rolled, taken at 10 where that is allowed, or rolled with
 * whatever the character has for it (a talent that rolls twice, one that takes 10 under pressure). Mechanics
 * allows taking 10 and 20, but 20 only where failing costs nothing: that is taking an upgrade off with care,
 * and nothing else here.
 * @returns {Promise<boolean|null>} null: called off before anything was rolled
 */
async function mechanics(actor, title, dc, lines = [], { take10 = true, take20 = false, decided } = {}) {
  // Rolled on the calendar already, with those who helped: only what came of it is left to do.
  if ( decided !== undefined ) return !!decided;
  const skill = actor.system.skills.mechanics;
  // With no calendar to bring helpers in, what they add is typed into the roll: the dialog says so, the card does not.
  const html = downtimeOn() ? "" : `<p class="hint">${escape(U("aidByHand", { bonus: SAGA.downtime.aid.bonus, dc: SAGA.downtime.aid.dc }))}</p>`;
  const message = await promptCheck(actor, { mod: skill.total, flavor: title, targets: ["skill.mechanics", "skill.all"], untrained: !skill.trained,
    use: { take10, take20, html, resolve: () => ({ dc: { value: dc, label: U("against", { dc }) }, notes: lines }) } });
  if ( !message ) return null;
  const total = await settle(message, actor, { title, text: t => U("shortBy", { total: t, dc, by: dc - t }), enough: t => t >= dc });
  return total >= dc;
}

/**
 * A Mechanics roll with nothing decided by it yet: for work on the calendar, where the outcome waits for the
 * helpers' rolls and the end of the day. With a DC (aiding another) the card says whether it was made.
 */
export function rollMechanics(actor, title, { take10 = true, take20 = false, dc = null, lines = [] } = {}) {
  const skill = actor.system.skills.mechanics;
  return promptCheck(actor, { mod: skill.total, flavor: title, targets: ["skill.mechanics", "skill.all"], untrained: !skill.trained,
    use: { take10, take20, resolve: () => ({ ...(dc ? { dc: { value: dc, label: U("against", { dc }) } } : {}), notes: lines }) } });
}

/**
 * Let a check be finished before it is judged. While it is not enough, and the character still has a Force
 * Point to put on it or a reroll on its card, a window says where it stands: the Force Point is spent from
 * the window itself, a reroll from the card in the chat.
 * @param {object} o   { title, text(total): what the window says, enough(total): whether nothing more is needed }
 * @returns {Promise<number>} what the check came to in the end
 */
export async function settle(message, actor, { title, text, enough }) {
  let total = afterCard(message, actor);
  while ( !enough(total) ) {
    const card = game.messages.get(message.id)?.flags?.[ID]?.roll ?? {};
    const canForce = !card.forced && ((actor.system.forcePoints?.value ?? 0) > 0);
    const canReroll = ((card.check?.rerolls?.length ?? 0) > 0) && !card.check.rerolled;
    if ( !canForce && !canReroll ) break;
    const how = await foundry.applications.api.DialogV2.wait({ window: { title, icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${escape(text(total))}</p>${canReroll ? `<p class="hint">${escape(U("shortReroll"))}</p>` : ""}</div>`,
      buttons: [...(canForce ? [{ action: "force", label: U("shortForce", { left: actor.system.forcePoints.value }), icon: "fa-solid fa-star" }] : []), { action: "done", label: U("shortDone"), icon: "fa-solid fa-check", default: !canForce }] });
    if ( how === "force" ) { await forceOnCard(game.messages.get(message.id), actor); total = afterCard(message, actor); continue; }
    total = afterCard(message, actor);
    break;
  }
  return total;
}

/** What a check came to once its chat card was done with: a reroll and a Force Point go on the card's own total. */
export function afterCard(message) {
  const now = globalThis.game?.messages?.get(message.id) ?? message;
  return now.flags?.[ID]?.roll?.total ?? now.rolls?.[0]?.total ?? 0;
}

/** Fit an upgrade to an item, or take it off (hostId: ""). byHand: no check, for what is already fitted in the story. */
/** The time a rough removal takes: the step below the careful one. */
export function roughTime(time) {
  const steps = [...new Set(SAGA.upgrades.install.flatMap(row => [row.bought.time, row.scratch.time]))];
  const at = steps.indexOf(time);
  return steps[Math.max(0, at - 1)] ?? time;
}

/** A fitting that is not attempted: said, and told apart from one that was tried. */
const refused = text => { ui.notifications.warn(text); return "refused"; };

export async function fitUpgrade(actor, upgrade, hostId, { byHand = false, quiet = false, rough = false, decided } = {}) {
  if ( !actor?.isOwner || !upgrade ) return;
  const s = upgrade.system, was = actor.items.get(s.fittedTo);
  if ( !hostId ) {
    if ( !was ) return;
    const need = removeNeed(s);
    const ok = byHand || await mechanics(actor, U("removing", { name: upgrade.name, item: was.name }), need.dc, [U("takes", { time: rough ? roughTime(need.time) : need.time }), ...(rough ? [U("roughNote")] : [])], { take20: !rough, decided });
    if ( ok === null ) return "cancelled";
    // What it changed on the item goes back as it was, whether it comes out or is only switched off.
    const undo = upgrade.getFlag(ID, "undo");
    if ( undo && Object.keys(undo).length ) await was.update(undo);
    const resets = alterResets(s.alters ?? []);
    if ( Object.keys(resets).length ) await was.update(resets);
    if ( !ok ) {
      // Taken out roughly, a failure destroys it and frees its slot. Taken out with care, it is switched off and stays.
      if ( rough ) { const name = upgrade.name; await upgrade.delete({ sagaUndone: true }); await logHistory(was, U("log.destroyed", { name })); return say(actor, U("removeDestroyed", { name, item: was.name })); }
      await upgrade.update({ "system.off": true, [`flags.${ID}.undo`]: new foundry.data.operators.ForcedDeletion() });
      return say(actor, U("removeFailed", { name: upgrade.name }));
    }
    await upgrade.update({ "system.fittedTo": "", "system.off": false, "system.inForm": "", [`flags.${ID}.undo`]: new foundry.data.operators.ForcedDeletion() });
    // (The part it shared the weapon's settings with works in every form again.)
    if ( s.inForm ) for ( const mate of fittedTo(actor, was).filter(u => (u !== upgrade) && u.system.inForm && (u.system.alone === s.alone)) ) await mate.update({ "system.inForm": "" });
    // A shield generator taken off takes its shield with it.
    if ( (s.shieldRating > 0) && (was.type === "armor") && (was.system.shieldRating === s.shieldRating) ) await was.update({ "system.shieldRating": 0, "system.shieldCurrent": 0 });
    await logHistory(was, U("log.removed", { name: upgrade.name }));
    return quiet ? true : say(actor, U("removed", { name: upgrade.name, item: was.name }));
  }
  const host = actor.items.get(hostId);
  if ( !host || !fits(s.kind, host.type) ) return refused(U("wrongKind", { name: upgrade.name }));
  // What the upgrade says it goes on is held to.
  const why = unfitWords(s, host);
  if ( why.length ) return refused(U("doesNotFit", { name: upgrade.name, item: host.name, why: why.join("; ") }));
  const others = fittedTo(actor, host).filter(u => u !== upgrade);
  // A weapon whose second form can hold a part of its own (a dual-phase lightsaber): a second one of a set may take that form's place.
  // The first then works in the weapon's first form, this one in its second.
  let second = null;
  const mates = s.alone ? others.filter(u => u.system.alone === s.alone) : [], ownForms = host._source.system.forms ?? [];
  if ( host.system.secondSetting && (ownForms.length >= 2) && (mates.length === 1) && (mates[0].name !== upgrade.name) ) {
    const formA = ownForms[0].label, formB = ownForms[1].label;
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: U("secondTitle"), icon: "fa-solid fa-gem" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${escape(U("secondHint", { item: host.name, first: mates[0].name, second: upgrade.name, formA, formB }))}</p></div>`, yes: { label: U("secondButton") } });
    if ( yes ) second = { mate: mates[0], formA, formB };
  }
  const clash = clashes({ ...s.toObject(), name: upgrade.name, ...(second ? { inForm: second.formB } : {}) }, [...others.map(u => ({ name: u.name, alone: u.system.alone, oneMoreOf: u.system.oneMoreOf, inForm: (u === second?.mate) ? second.formA : u.system.inForm })), ...roomFor(host)]);
  if ( clash.length ) return refused(U("doesNotFit", { name: upgrade.name, item: host.name, why: clash.map(r => U(`unfit.${r.key}`, r.data)).join("; ") }));
  // Work that takes a feat is for whoever has it; done for the character by someone else, nothing is asked.
  if ( !byHand && s.needsRule && !actor.system.rules?.has(s.needsRule) ) return refused(U("needsFeat", { name: upgrade.name, rule: game.i18n.localize(`SAGA.Rule.${s.needsRule}`) }));
  // A feat taken for one kind of gear does that kind only: a player is refused, the GM is told.
  if ( !byHand && s.needsRule && !featCovers(actor.itemTypes?.feat, s.needsRule, host.type) ) { ui.notifications.warn(U("wrongGear", { name: upgrade.name, rule: game.i18n.localize(`SAGA.Rule.${s.needsRule}`), kind: game.i18n.localize(`SAGA.Item.gearKind.${host.type}`) })); if ( !game.user.isGM ) return "refused"; }
  const slots = slotCount(host.system, others.map(u => u.system.slots));
  if ( slots.free < s.slots ) return refused(U("noSlots", { item: host.name, free: slots.free, need: s.slots }));
  const need = fitNeed(s, s.cost);
  // (On its owner's signature device it may be taken at 10; a second one is harder, and from then on one works at a time.)
  const sig = signatureNeed(s, need.dc, { signature: host.system.signature, others: others.map(u => u.system) });
  need.dc = sig.dc;
  // (On a lightsaber of one's own make, with Quick Modification: a minute.)
  if ( host.system.lightsaber && (host.system.madeBy === actor.uuid) && actor.system.rules?.has("quickModification") ) Object.assign(need, { time: "1 minute", days: 0 });
  // A modification with a check of its own (Tech Specialist) cannot be taken at 10.
  const made = byHand || await mechanics(actor, U("fitting", { name: upgrade.name, item: host.name }), need.dc, [U("takes", { time: need.time }), ...(s.only ? [U("onlyFor", { only: s.only })] : [])], { take10: !isMade(s) || sig.take10, decided });
  if ( made === null ) return "cancelled";
  if ( !made ) { await say(actor, U("fitFailed", { name: upgrade.name })); return "failed"; }
  if ( sig.second ) await onlyThis(host);
  const change = hostChange(s, host.type, host.system);
  if ( Object.keys(change.set).length ) await host.update(change.set);
  if ( second ) await second.mate.update({ "system.inForm": second.formA });
  await upgrade.update({ "system.fittedTo": host.id, "system.inForm": second ? second.formB : "", [`flags.${ID}.undo`]: change.undo });
  if ( (s.shieldRating > 0) && (host.type === "armor") && (host.system.shieldRating < s.shieldRating) ) await host.update({ "system.shieldRating": s.shieldRating, "system.shieldCurrent": s.shieldRating });
  // The workshop says it all on one receipt.
  return quiet ? true : say(actor, U("fitted", { name: upgrade.name, item: host.name }));
}

/** Strip an item of something, or make it a size larger, for one more upgrade slot. */
/**
 * Take credits for work on an item from whoever is doing it.
 */
export async function chargeFor(actor, item, amount, text) {
  if ( !(amount > 0) ) return;
  return actor.update({ "system.credits": (actor.system.credits ?? 0) - amount }, { sagaWhy: text });
}

export async function gainSlot(actor, item) {
  if ( !actor?.isOwner || !item ) return;
  const s = item.system;
  // Not working, with no stripping half-done on it (a part of it gave out on a natural 1, a blow broke it): repaired, as any object is.
  if ( s.broken && !s.pendingStrip ) return repairBroken(actor, item, mechanics);
  // A stripping that went badly is fixed before anything else: another hour, the same cost, the same check.
  if ( s.broken && s.pendingStrip ) {
    const cost = gainCost(s.pendingStrip, item._source.system.cost ?? 0), have = actor.system.credits ?? 0;
    const what = U(`strip.${s.pendingStrip}`);
    const fix = await foundry.applications.api.DialogV2.prompt({ window: { title: U("fixTitle", { item: item.name }), icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${escape(U("fixHint", { item: item.name, what, dc: SAGA.upgrades.strip.dc, cost: cost.toLocaleString("en-US") }))}</p>
        <label class="saga-tick"><input type="checkbox" name="byHand"><span>${escape(U("alreadyDone"))}</span></label>
        <label class="saga-tick"><input type="checkbox" name="free"><span>${escape(U("noCharge"))}</span></label>
        <p class="hint">${escape(U("youHave", { credits: have.toLocaleString("en-US") }))}</p></div>`,
      ok: { label: U("fixButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
    if ( !fix ) return;
    const charge = !fix.free && (cost > 0);
    if ( charge && (cost > have) ) return ui.notifications.warn(U("cannotAfford", { price: cost.toLocaleString("en-US"), credits: have.toLocaleString("en-US") }));
    const mended = fix.byHand || await mechanics(actor, U("fixing", { item: item.name }), SAGA.upgrades.strip.dc);
    if ( mended === null ) return;
    if ( charge ) await chargeFor(actor, item, cost, U("why.fix", { item: item.name }));
    if ( !mended ) return say(actor, U("fixFailed", { item: item.name }));
    await item.update({ "system.broken": false, "system.pendingStrip": "", "system.stripped": [...(s.stripped ?? []), s.pendingStrip] });
    await logHistory(item, U("log.stripped", { what }));
    return say(actor, U("fixed", { item: item.name, what }));
  }
  // What it costs is worked from the item's cost as bought, before anything was done to it.
  const base = item._source.system.cost ?? 0, credits = actor.system.credits ?? 0;
  const priced = (key, label) => ({ key, cost: gainCost(key, base), label: `${label} \u2013 ${creditText(gainCost(key, base).toLocaleString("en-US"))}` });
  const options = [...stripsFor(item.type, s).map(key => priced(key, U(`strip.${key}`))), ...(mayEnlarge(item.type, s) ? [priced("enlarge", U(item.type === "armor" ? "enlargeArmor" : "enlarge"))] : [])];
  if ( !options.length ) return ui.notifications.warn(U("nothingToStrip", { item: item.name }));
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: U("gainTitle", { item: item.name }), icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><p class="hint">${escape(U("gainHint", { dc: SAGA.upgrades.strip.dc, hours: SAGA.upgrades.strip.hours, cost: SAGA.upgrades.strip.cost }))}</p>
      <div class="form-group"><label>${escape(U("gainWhat"))}</label><div class="form-fields"><select name="what">${options.map(o => `<option value="${o.key}">${escape(o.label)}</option>`).join("")}</select></div></div>
      <label class="saga-tick"><input type="checkbox" name="byHand"><span>${escape(U("alreadyDone"))}</span></label>
      <label class="saga-tick"><input type="checkbox" name="free"><span>${escape(U("noCharge"))}</span></label>
      <p class="hint">${escape(U("youHave", { credits: credits.toLocaleString("en-US") }))}</p></div>`,
    ok: { label: U("gainButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !picked?.what ) return;
  // The credits for it, unless it is not being paid for.
  const price = options.find(o => o.key === picked.what)?.cost ?? 0;
  const charge = !picked.free && (price > 0);
  if ( charge && (price > credits) ) return ui.notifications.warn(U("cannotAfford", { price: price.toLocaleString("en-US"), credits: credits.toLocaleString("en-US") }));
  const pay = () => charge ? chargeFor(actor, item, price, U((picked.what === "enlarge") ? "why.enlarge" : "why.strip", { item: item.name })) : null;
  const paid = charge ? ` ${U("paidFor", { price: price.toLocaleString("en-US") })}` : "";
  // Making it larger is bought, not worked: no check. Stripping is eight hours and a Mechanics check.
  if ( picked.what === "enlarge" ) { await pay(); await item.update({ "system.enlarged": true }); await logHistory(item, U("log.enlarged")); return say(actor, U("enlarged", { item: item.name }) + paid); }
  // Stripping is paid for whether or not the work goes well.
  const went = picked.byHand || await mechanics(actor, U("stripping", { item: item.name, what: U(`strip.${picked.what}`) }), SAGA.upgrades.strip.dc);
  if ( went === null ) return;
  await pay();
  if ( !went ) {
    // It goes badly: the item does not work until it is fixed, and gains nothing yet.
    await item.update({ "system.broken": true, "system.pendingStrip": picked.what });
    await logHistory(item, U("log.broke"));
    return say(actor, U("stripFailed", { item: item.name }));
  }
  await item.update({ "system.stripped": [...(s.stripped ?? []), picked.what] });
  await logHistory(item, U("log.stripped", { what: U(`strip.${picked.what}`) }));
  return say(actor, U("stripped", { item: item.name, what: U(`strip.${picked.what}`) }) + paid);
}

/** What the Gear tab shows: every upgrade with where it may go, and every item's slots. */
export function upgradesContext(actor) {
  const upgrades = actor.itemTypes.upgrade ?? [];
  const hosts = HOSTS.flatMap(type => actor.itemTypes[type] ?? []);
  const slotsOf = host => slotCount(host.system, fittedTo(actor, host).map(u => u.system.slots));
  return {
    rows: upgrades.map(u => {
      const s = u.system, host = actor.items.get(s.fittedTo);
      const need = fitNeed(s, s.cost);
      return { id: u.id, name: u.name, img: u.img, slots: s.slots, kind: U(`kind.${s.kind}`), only: s.only, fittedTo: host?.id ?? "", host: host?.name ?? "",
        need: U("needs", { dc: need.dc, time: need.time }),
        fit: host ? "" : U("fitLine", { dc: need.dc, time: need.time }), retry: (!host && u.getFlag(ID, "retry")) ? U("retryLine", { cost: Math.round((s.cost ?? 0) / 2).toLocaleString("en-US") }) : "", scratch: !!s.scratchBuilt, off: !!s.off,
        hosts: { "": U("notFitted"), ...Object.fromEntries(hosts.filter(h => fits(s.kind, h.type)).map(h => { const c = slotsOf(h); return [h.id, `${h.name} (${c.used}/${c.total})`]; })) } };
    }),
    hosts: hosts.map(h => ({ id: h.id, name: h.name, img: h.img, ...slotsOf(h), fitted: fittedTo(actor, h).map(u => u.name).join(", "),
      stripped: [...(h.system.stripped ?? [])].map(key => U(`strip.${key}`)).concat(h.system.enlarged ? [U("isEnlarged")] : []).join("; "),
      canGain: (stripsFor(h.type, h.system).length > 0) || mayEnlarge(h.type, h.system) })).filter(h => h.fitted || h.stripped || upgrades.length)
  };
}

/* -------------------------------------------- */
/*  Making room, a step at a time               */
/* -------------------------------------------- */

/**
 * Strip an item of one thing, with no questions asked: the cost is taken (or billed), the check is made.
 * @returns {Promise<"done"|"failed">} failed: the item does not work until it is fixed
 */
export async function stripStep(actor, item, what, { decided } = {}) {
  const s = item.system;
  if ( !stripsFor(item.type, s).includes(what) ) return "done";
  const went = await mechanics(actor, U("stripping", { item: item.name, what: U(`strip.${what}`) }), SAGA.upgrades.strip.dc, [], { decided });
  if ( went === null ) return null;
  await chargeFor(actor, item, gainCost(what, item._source.system.cost ?? 0), U("why.strip", { item: item.name }));
  if ( !went ) {
    await item.update({ "system.broken": true, "system.pendingStrip": what });
    await logHistory(item, U("log.broke"));
    await say(actor, U("stripFailed", { item: item.name }));
    return "failed";
  }
  await item.update({ "system.stripped": [...(s.stripped ?? []), what] });
  await logHistory(item, U("log.stripped", { what: U(`strip.${what}`) }));
  await say(actor, U("stripped", { item: item.name, what: U(`strip.${what}`) }));
  return "done";
}

/** Fix an item a stripping left not working: the same cost again, and the check. */
export async function fixStep(actor, item, { decided } = {}) {
  const s = item.system, what = s.pendingStrip;
  if ( !s.broken || !what ) return "done";
  const mended = await mechanics(actor, U("fixing", { item: item.name }), SAGA.upgrades.strip.dc, [], { decided });
  if ( mended === null ) return null;
  await chargeFor(actor, item, gainCost(what, item._source.system.cost ?? 0), U("why.fix", { item: item.name }));
  if ( !mended ) { await say(actor, U("fixFailed", { item: item.name })); return "failed"; }
  await item.update({ "system.broken": false, "system.pendingStrip": "", "system.stripped": [...(s.stripped ?? []), what] });
  await logHistory(item, U("log.stripped", { what: U(`strip.${what}`) }));
  await say(actor, U("fixed", { item: item.name, what: U(`strip.${what}`) }));
  return "done";
}

/** Make an item a size larger: bought, not worked, so there is no check. */
export async function enlargeStep(actor, item) {
  if ( !mayEnlarge(item.type, item.system) ) return "done";
  await chargeFor(actor, item, gainCost("enlarge", item._source.system.cost ?? 0), U("why.enlarge", { item: item.name }));
  await item.update({ "system.enlarged": true });
  await logHistory(item, U("log.enlarged"));
  await say(actor, U("enlarged", { item: item.name }));
  return "done";
}
