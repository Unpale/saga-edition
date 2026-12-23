/**
 * Organizations: what the characters belong to, how well they stand in it and what that brings them.
 *
 *     An organization is an entry of the world setting "organizations" ({ list }), written by the GM's client only:
 *     { id, name, img, text, type, scale, step, shown, founder, enlists, officers, criteria: [{ id, key, picks, n, by, label }], ranks: [{ id, at, title, bonus, orders, gains }], duties: [key],
 *       vendors: [id], members: [{ uuid, base, enlisted, skill, rank, log: [{ id, key, label, by, at }], paid, order }], mission: null | { id, name, lead, heroes, used: { order: times }, ships, spent, spentShips, hide, issued } }
 *     step: every line of its criteria counts for that much less (1, 2 or 4: how large it is), and never for less than 1.
 *
 *     A member's standing is what they start with, what their sheet says now, and every deed the GM has put down. It decides the rank.
 *     What a rank brings that has numbers is put on the member's sheet as special abilities (flag "org"), kept right by the GM's client.
 *     The window is organization-window.mjs; special orders and issued gear are missions.mjs.
 */
import { SAGA } from "./config.mjs";
import { TYPES, CRITERIA, START, GAINS, START_GAINS, ARMY, ENLISTED_MOST, OFFICER_LEAST, ISSUE } from "./organization-data.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How much less each line counts for in a larger organization. */
export const stepFor = scale => (scale >= 15) ? 4 : (scale >= 8) ? 2 : 1;
/** So much, in an organization of that size: rounded toward nothing, and at least 1 of whatever counts at all. */
export function counts(raw, step = 1) { if ( !raw ) return 0; const n = Math.max(1, Math.floor((Math.abs(raw) / step) + 1e-9)); return raw < 0 ? -n : n; }

const low = s => String(s ?? "").trim().toLowerCase();
const among = (picks, has) => (picks ?? []).some(p => has.some(h => low(h) === low(p)));

/** What one line of the criteria says about somebody's sheet, before the size of the organization: 0 when it does not apply. */
export function weigh(c, f) {
  const t = { ...CRITERIA[c.key], ...c }, picks = c.picks ?? [], if_ = yes => (yes !== !!t.not) ? c.by : 0;
  // (One that nothing was chosen for says nothing yet.)
  if ( t.pick && !picks.length ) return 0;
  switch ( t.how ) {
    case "level": return c.by * f.level / 2;
    case "species": return if_(among(picks, f.species));
    case "class": return if_(among(picks, f.classes.map(x => x.name)));
    case "classLevels": return c.by * f.classes.filter(x => among(picks, [x.name])).reduce((s, x) => s + x.levels, 0) / 2;
    case "ability": return if_((f.abilities[t.ability] ?? 10) >= t.n);
    case "abilityLow": return if_((f.abilities[t.ability] ?? 10) <= t.n);
    case "bab": return c.by * ((f.bab >= 15) ? 3 : (f.bab >= 10) ? 2 : (f.bab >= 5) ? 1 : 0);
    case "babBelow": return if_(f.bab < t.n);
    case "skill": return if_(picks.some(k => f.skills[k]?.trained));
    case "focus": return if_(picks.some(k => f.skills[k]?.focus));
    case "skillAt": return if_(Object.values(f.skills).some(s => (s.ability === "int") && (s.total >= t.n)));
    case "feat": return if_(among(picks, f.feats));
    case "talent": return if_(among(picks, f.talents.map(x => x.name)));
    case "tree": return if_(among(picks, f.talents.map(x => x.tree)));
    case "force": return if_(f.force);
    case "power": return if_(among(picks, f.powers));
    case "dark": return c.by * f.dark / 4;
    case "wealth": return c.by * Math.floor(f.credits / 50000);
    case "item": return if_(among(picks, f.gear));
  }
  return 0;
}

/** The lines that come off the sheet: [{ c, by }], only those that count. */
export const sheetLines = (org, f) => org.criteria.filter(c => CRITERIA[c.key]?.how !== "deed").map(c => ({ c, by: counts(weigh(c, f), org.step) })).filter(l => l.by);
/** How far a deed moves somebody. size: the enemy's CL, the credits, or the amount the GM said. */
export function deedWorth(c, org, size = 0) {
  const per = CRITERIA[c.key]?.per, sign = Math.sign(c.by) || 1;
  if ( per === "cl" ) return size > 0 ? counts(c.by * size / 4, org.step) : 0;
  if ( per === "credits" ) return counts(c.by * Math.floor(size / 5000), org.step);
  return counts((per === "ask") ? sign * Math.abs(size || c.by) : c.by, org.step);
}

/** Its size: a founder's own is half their heroic level and their Charisma bonus. */
export const scaleOf = (org, founder = null) => founder?.founds ? Math.clamp(Math.floor(founder.heroic / 2) + Math.max(0, Math.floor(((founder.abilities.cha ?? 10) - 10) / 2)), 1, 20) : org.scale;

/** A member's standing: { start, lines, told, total, rank, next }. rank and next are entries of org.ranks, or null. */
export function standingOf(org, m, f) {
  const lines = sheetLines(org, f), told = m.log.reduce((s, e) => s + e.by, 0), trained = (org.type === "military") && f.officerTraining, start = (m.base ?? 0) + ((org.founder === m.uuid) && f.founds ? 10 : 0) + (trained ? 2 : 0);
  let total = start + told + lines.reduce((s, l) => s + l.by, 0);
  if ( (org.type === "military") && org.officers && (total > 0) && lines.some(l => CRITERIA[l.c.key].how === "classLevels") ) total = Math.max(total, OFFICER_LEAST);
  if ( (org.type === "military") && m.enlisted && !trained ) total = Math.min(total, ENLISTED_MOST);
  const ranks = [...org.ranks].sort((a, b) => a.at - b.at), rank = ranks.filter(r => r.at <= total).at(-1) ?? null, next = ranks.find(r => r.at > total) ?? null;
  return { start, lines, told, total, rank, next };
}
/** Everything a rank brings: its own and what the ones below it do, each once, the lowest first. */
export const gainsAt = (org, rank) => rank ? [...new Set(org.ranks.filter(r => r.at <= rank.at).sort((a, b) => a.at - b.at).flatMap(r => r.gains ?? []))].filter(k => GAINS[k]) : [];

/** What a set of criteria still owes: beyond ten that raise, each needs one that lowers. */
export const owesCriteria = org => { const up = org.criteria.filter(c => c.by > 0).length, down = org.criteria.length - up; return Math.max(0, up - 10 - down); };
/** What a set of rewards still owes: beyond one for each tier, each needs a duty. (An army's own ranks are as they are.) */
export function owesDuties(org) {
  const all = [...new Set(org.ranks.flatMap(r => r.gains ?? []))].map(k => GAINS[k]).filter(g => g?.tier), free = new Set(all.map(g => g.tier)).size;
  return (org.type === "military") ? 0 : Math.max(0, all.length - free - org.duties.length);
}

/** Special orders left to whoever leads: { minor, major, command }. */
export function ordersLeft(rank, used = {}, table) {
  const had = rank?.orders ?? [0, 0, 0], gone = { minor: 0, major: 0, command: 0 };
  for ( const [k, n] of Object.entries(used) ) if ( table[k] ) gone[table[k].tier] += n;
  return Object.fromEntries(["minor", "major", "command"].map((t, i) => [t, { left: Math.max(0, had[i] - gone[t]), of: had[i] }]));
}

/** What the heroes may have issued: their levels, with the bonus of the highest rank among them. */
export function poolOf(heroes, ships = false) {
  const levels = heroes.reduce((s, h) => s + h.level, 0) + Math.max(0, ...heroes.map(h => h.bonus ?? 0));
  return { levels, gear: levels * (ships ? ISSUE.withShips : ISSUE.each), ships: ships ? levels * ISSUE.ships : 0 };
}

/** The Challenge Level of a ready-made NPC, read off the first line of its notes ("Medium Human Nonheroic 6/Soldier 2"). Null: it does not say. */
export function levelInNotes(notes, challengeLevel) {
  const first = /<p>(.*?)<\/p>/.exec(String(notes ?? ""))?.[1] ?? "", parts = [...first.matchAll(/([A-Za-z' -]+?) (\d+)(?=\/|$|\s*\()/g)].map(m => ({ levels: Number(m[2]), nonheroic: /nonheroic$/i.test(m[1]), beast: /beast$/i.test(m[1]) }));
  return parts.length ? challengeLevel(parts) : null;
}

/* -------------------------------------------- */
/*  What there is                               */
/* -------------------------------------------- */

export const T = (key, data) => data ? game.i18n.format(`SAGA.Org.${key}`, data) : game.i18n.localize(`SAGA.Org.${key}`);
export const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const uid = () => foundry.utils.randomID(8), copy = x => foundry.utils.deepClone(x);
export const signed = n => (n < 0) ? `−${Math.abs(n)}` : `+${n}`;

export const organizations = () => { try { return copy(game.settings.get(ID, "organizations")?.list ?? []); } catch { return []; } };
export const organization = id => organizations().find(o => o.id === id) ?? null;
let queue = Promise.resolve();
/** Change one, one change after another. fn(org): false leaves it as it was. The GM's client only. */
export const change = (id, fn) => { const run = queue.then(async () => { const list = organizations(), org = list.find(o => o.id === id); if ( !org || (await fn(org)) === false ) return false; await game.settings.set(ID, "organizations", { list }); return true; }); queue = run.catch(err => console.error(`${ID} | organizations`, err)); return run; };
const changeList = fn => { const run = queue.then(async () => { const list = fn(organizations()); if ( list ) await game.settings.set(ID, "organizations", { list }); }); queue = run.catch(err => console.error(`${ID} | organizations`, err)); return run; };

export const newCriterion = (key, picks = null, by = null) => ({ id: uid(), key, picks: picks ?? [...(CRITERIA[key].picks ?? [])], n: CRITERIA[key].n ?? 0, by: by ?? CRITERIA[key].by, label: "" });
const newRank = (title, at, gains = [], bonus = 0, orders = [0, 0, 0]) => ({ id: uid(), title, at, bonus, orders: [...orders], gains: [...gains] });
/** The criteria and ranks a kind of organization starts out with. */
export function startOf(type) {
  const army = type === "military";
  return { criteria: START[type].map(([key, picks, by]) => newCriterion(key, picks ?? null, by ?? null)), step: null, duties: [],
    ranks: army ? ARMY.map(([key, at, bonus, orders, gains = []]) => newRank(T(`army.${key}`), at, gains, bonus, orders)) : [newRank(T(`titles.${type}.0`), 1), ...START_GAINS[type].map((g, i) => newRank(T(`titles.${type}.${i + 1}`), (i + 1) * 10, [g]))] };
}
export async function create(type, name = "") {
  const org = { id: uid(), name: name || T("unnamed"), img: "icons/svg/shield.svg", text: "", type, scale: 9, shown: true, founder: "", officers: false, vendors: [], members: [], mission: null, ...startOf(type) };
  // (An army's own table already is what its deeds are worth.)
  org.step = (type === "military") ? 1 : stepFor(org.scale);
  await changeList(list => [...list, org]);
  return org.id;
}
export const remove = id => changeList(list => list.filter(o => o.id !== id));

/** What the criteria look at, off a sheet. */
export function factsOf(actor) {
  const s = actor?.system, by = actor?.itemTypes ?? {}, names = type => (by[type] ?? []).map(i => i.name), rules = s?.rules;
  if ( !s?.abilities ) return { level: 0, heroic: 0, species: [], classes: [], abilities: {}, bab: 0, skills: {}, feats: [], talents: [], powers: [], gear: [], force: false, dark: 0, credits: 0, founds: false, officerTraining: false };
  return { level: s.level ?? 0, heroic: s.heroicLevel ?? s.level ?? 0, species: [...names("species"), ...(s.speciesName ? [s.speciesName] : [])], classes: (by.class ?? []).map(c => ({ name: c.name, levels: c.system.levels ?? 0 })),
    abilities: Object.fromEntries(Object.entries(s.abilities).map(([k, a]) => [k, a.total ?? a.value ?? 10])), bab: s.bab ?? 0,
    skills: Object.fromEntries(Object.entries(s.skills ?? {}).map(([k, x]) => [k, { trained: !!x.trained, focus: !!x.focus, total: x.total ?? 0, ability: SAGA.skills[k] }])),
    feats: names("feat"), talents: (by.talent ?? []).map(t => ({ name: t.name, tree: t.system.tree })), powers: names("forcePower"), gear: ["weapon", "armor", "equipment"].flatMap(names), force: !!rules?.has?.("forceSensitivity"), dark: s.darkSide ?? 0, credits: s.credits ?? 0,
    founds: !!rules?.has?.("foundsOrganization"), officerTraining: !!rules?.has?.("officerTraining") };
}
export const actorOf = uuid => { try { return fromUuidSync(uuid); } catch { return null; } };
export const standing = (org, m) => standingOf(org, m, factsOf(actorOf(m.uuid)));
/** The one a character belongs to: { org, m, s }. */
export function membership(actor) {
  if ( !actor ) return null;
  for ( const org of organizations() ) { const m = org.members.find(x => x.uuid === actor.uuid); if ( m ) return { org, m, s: standing(org, m) }; }
  return null;
}
/** Whether a user sees it: the GM all of them; a player what their own characters belong to, unless the GM keeps it to themselves. */
export const visible = org => game.user.isGM || (org.shown && org.members.some(m => actorOf(m.uuid)?.testUserPermission?.(game.user, "OWNER")));

/** How a line of the criteria reads: with what was chosen for it. */
export function criterionText(c) {
  if ( c.label ) return c.label;
  const t = CRITERIA[c.key], what = (t.pick === "skill") ? c.picks.map(k => game.i18n.localize(`SAGA.Skill.${k}`)) : c.picks, list = what?.length ? what.join(", ") : T("notChosen");
  return T(`criterion.${c.key}`, { what: list, n: c.n });
}

/* -------------------------------------------- */
/*  Members and deeds                           */
/* -------------------------------------------- */

/** Somebody joins; whoever belongs elsewhere leaves that first. */
export async function join(id, uuid) {
  await changeList(list => { for ( const o of list ) { if ( o.id !== id ) o.members = o.members.filter(m => m.uuid !== uuid); else if ( !o.members.some(m => m.uuid === uuid) ) o.members.push({ uuid, base: 0, enlisted: false, skill: "", rank: null, log: [], order: null }); } return list; });
}
export const leave = (id, uuid) => change(id, org => { org.members = org.members.filter(m => m.uuid !== uuid); if ( org.founder === uuid ) org.founder = ""; });

/**
 * A deed put down for some of the members.
 * @param {number} size   The enemy's CL, the credits, or how much, where the deed asks
 * @returns {Promise<{name: string, by: number}[]>}   what it came to for each
 */
export async function putDown(id, critId, uuids, size = 0) {
  const out = [];
  await change(id, org => {
    const c = org.criteria.find(x => x.id === critId), t = CRITERIA[c?.key];
    if ( !c ) return false;
    for ( const m of org.members.filter(x => uuids.includes(x.uuid)) ) {
      const f = factsOf(actorOf(m.uuid)), had = t.once ? m.log.findIndex(e => e.crit === c.id) : -1, name = actorOf(m.uuid)?.name ?? "?";
      // A fact is true or it is not: the second time takes it back.
      if ( had >= 0 ) { m.log.splice(had, 1); out.push({ name, by: 0 }); continue; }
      const by = (t.equal && (size < f.level)) ? 0 : deedWorth(c, org, size);
      if ( by ) m.log.push({ id: uid(), crit: c.id, label: criterionText(c), by, at: game.time.worldTime });
      out.push({ name, by });
    }
  });
  return out;
}

/* -------------------------------------------- */
/*  What the rank puts on the sheet             */
/* -------------------------------------------- */

/** The special abilities a member should have for their rank: { key: item data }. */
function abilitiesFor(org, m, s) {
  const out = {}, base = (key, name, text, system) => { out[key] = { name, type: "trait", img: org.img, system: { ...system, description: `<p>${esc(text)}</p>` }, flags: { [ID]: { org: { id: org.id, key } } } }; };
  const words = k => k ? T(`when.${k}`, { name: org.name }) : "";
  if ( s.rank?.bonus ) base("bonus", `${s.rank.title}, ${org.name}`, T("bonusText", { bonus: signed(s.rank.bonus), name: org.name }), { modifiers: [{ target: "skill.persuasion", value: s.rank.bonus, condition: words("member"), confirm: true }] });
  for ( const key of gainsAt(org, s.rank) ) {
    const item = GAINS[key].item;
    if ( !item || ((key === "forceSkill") && !m.skill) ) continue;
    const fill = list => (list ?? []).map(x => ({ ...x, ...(x.condition ? { condition: words(x.condition) } : {}), target: x.target.replace("@mine", m.skill || "all") }));
    base(key, T(`gain.${key}.name`), T(`gain.${key}.text`, { score: s.total, name: org.name }), { ...item, ...(item.limit ? { maxUses: 1 } : {}), modifiers: fill(item.modifiers), effects: (item.effects ?? []).map(e => ({ ...e, ...(e.label ? { label: T(`action.${e.label}`) } : {}), modifiers: fill(e.modifiers) })) });
  }
  return out;
}
const stamp = d => JSON.stringify([d.name, d.img, d.system]);

/** Put right what every member has on their sheet for their rank, and say who has risen or fallen. Run by the GM's client. */
async function settle() {
  if ( !game.users.activeGM?.isSelf ) return;
  const list = organizations(), news = [], wanted = new Map();
  for ( const org of list ) for ( const m of org.members ) {
    const actor = actorOf(m.uuid);
    if ( !actor?.system?.abilities ) continue;
    const s = standing(org, m);
    wanted.set(actor.uuid, abilitiesFor(org, m, s));
    if ( (s.rank?.id ?? "") !== (m.rank ?? null) ) news.push({ org, m, actor, s, first: m.rank === null, was: org.ranks.find(r => r.id === m.rank) });
  }
  for ( const actor of game.actors ) {
    const mine = actor.items.filter(i => i.flags?.[ID]?.org), want = wanted.get(actor.uuid) ?? {};
    if ( !mine.length && !Object.keys(want).length ) continue;
    const gone = mine.filter(i => !want[i.flags[ID].org.key] || (mine.find(x => x.flags[ID].org.key === i.flags[ID].org.key) !== i)), left = mine.filter(i => !gone.includes(i));
    const make = Object.entries(want).filter(([k]) => !left.some(i => i.flags[ID].org.key === k)).map(([k, d]) => { d.flags[ID].org.stamp = stamp(d); return d; });
    const fix = left.filter(i => i.flags[ID].org.stamp !== stamp(want[i.flags[ID].org.key])).map(i => { const d = want[i.flags[ID].org.key]; return { _id: i.id, name: d.name, img: d.img, system: d.system, [`flags.${ID}.org.id`]: d.flags[ID].org.id, [`flags.${ID}.org.stamp`]: stamp(d) }; });
    if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone.map(i => i.id));
    if ( fix.length ) await actor.updateEmbeddedDocuments("Item", fix);
    if ( make.length ) await actor.createEmbeddedDocuments("Item", make);
  }
  if ( !news.length ) return;
  for ( const n of news ) await change(n.org.id, org => { const m = org.members.find(x => x.uuid === n.m.uuid); if ( m ) m.rank = n.s.rank?.id ?? ""; });
  for ( const n of news ) {
    const up = !n.first && n.s.rank && (n.s.rank.at > (n.was?.at ?? -Infinity)), out = !n.s.rank;
    if ( n.first || (!up && !out) ) continue;
    // A promotion is for the table to hear; somebody about to be thrown out is the GM's news to break.
    await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: n.org.name }, whisper: (out || !n.org.shown) ? game.users.filter(u => u.isGM).map(u => u.id) : [],
      content: `<div class="saga-effect-card"><p><strong>${esc(T(out ? "thrownOut" : "promoted", { name: n.actor.name, title: n.s.rank?.title ?? "", org: n.org.name }))}</strong></p></div>` });
  }
}
let timer = null, busy = Promise.resolve();
export function settleSoon() { clearTimeout(timer); timer = setTimeout(() => { busy = busy.then(settle).catch(err => console.error(`${ID} | organizations`, err)); }, 250); }
/** For whoever has to wait until it is done (tests, macros). */
export const settled = async () => { await new Promise(r => setTimeout(r, 300)); return busy; };

/* -------------------------------------------- */
/*  At the shops                                */
/* -------------------------------------------- */

let memo = null;
/** What a vendor friendly to the character's organization does for them: { discount, free: the licences there is no fee for }. */
export function favorAt(actor, vendorId) {
  // (Asked for every line of a shop's shelves: worked out once for the lot.)
  if ( memo?.actor !== actor ) { memo = { actor, at: actor?.uuid ? membership(actor) : null }; setTimeout(() => { memo = null; }); }
  const at = memo.at;
  if ( !at ) return { discount: 0, free: [] };
  const gains = gainsAt(at.org, at.s.rank).map(k => GAINS[k]);
  return { discount: at.org.vendors.includes(vendorId) ? Math.max(0, ...gains.map(g => g.discount ?? 0)) : 0, free: gains.flatMap(g => g.fees ?? []) };
}

/** What the sheet shows. */
export function sheetView(actor) {
  const at = membership(actor);
  return (at && (game.user.isGM || at.org.shown)) ? { id: at.org.id, name: at.org.name, img: at.org.img, title: at.s.rank?.title ?? T("noRank"), score: at.s.total, next: at.s.next ? T("toNext", { n: at.s.next.at - at.s.total, title: at.s.next.title }) : "" } : null;
}

/** Called at init. */
export function registerOrganizations() {
  game.settings.register(ID, "organizations", { scope: "world", config: false, type: Object, default: { list: [] }, onChange: () => { settleSoon(); Hooks.callAll("saga.orgChanged"); for ( const a of game.actors ) if ( a.sheet?.rendered && (a.type !== "vehicle") ) a.sheet.render(); ui.controls?.render({ reset: true }); } });
  const member = actor => actor && organizations().some(o => o.members.some(m => m.uuid === actor.uuid));
  const touched = actor => { if ( !(actor instanceof foundry.documents.Actor) || !member(actor) ) return; settleSoon(); Hooks.callAll("saga.orgChanged"); };
  Hooks.on("updateActor", touched);
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, item => { if ( !item.flags?.[ID]?.org ) touched(item.parent); });
  Hooks.on("deleteActor", actor => { if ( game.users.activeGM?.isSelf && member(actor) ) for ( const o of organizations() ) if ( o.members.some(m => m.uuid === actor.uuid) ) leave(o.id, actor.uuid); });
  Hooks.once("ready", settleSoon);
}
export { TYPES };
