/**
 * Ship upkeep: what a ship runs up between ports, the loan it was bought on, and what breaks when it is disabled.
 *
 *     A ship keeps count of its jumps, the fuel it has burned and the days since it took on supplies (`system.upkeep`); a jump plotted by its crew
 *     adds to all three. In port it is settled in one bill (upkeep-window.mjs). The loan is there too: so much a month, so many payments left.
 *     System damage: the GM may roll for a ship brought to 0 hit points. What is destroyed is out of order until it is replaced.
 *
 * Both are optional rules, each with a setting. The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { isRefit, refitsOn, systemCost } from "./refit.mjs";

const ID = "saga-edition";
const U = (key, data) => data ? game.i18n.format(`SAGA.Upkeep.${key}`, data) : game.i18n.localize(`SAGA.Upkeep.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const R = () => SAGA.upkeep;
const say = (ship, text) => { const C = foundry.documents.ChatMessage.implementation; return C.create({ speaker: { alias: ship.name }, content: `<p>${esc(text)}</p>` }); };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How much dearer fuel and maintenance are for a ship's size: a hundred times for each size above Colossal. */
export function sizeFactor(size) {
  const sizes = Object.keys(SAGA.vehicleSizes);
  return R().perSize ** Math.max(0, sizes.indexOf(size) - sizes.indexOf("colossal"));
}

/** What a jump of so many days burns: a day's fuel for the jump itself, and one for each day or part of one in hyperspace. */
export const jumpFuel = days => 1 + Math.ceil(Math.max(0, days));

/** A price as it is written in the books: "75,000 (28,000 Used)", "1.7 million". 0: it says none. */
export function priceIn(text, used = false) {
  const found = [...String(text ?? "").matchAll(/([\d][\d,]*(?:\.\d+)?)\s*(million)?/gi)].map(m => Math.round(Number(m[1].replace(/,/g, "")) * (m[2] ? 1e6 : 1)));
  return (used ? found[1] : null) ?? found[0] ?? 0;
}

/** The usual terms for a ship of this price: what is put down, what is paid each month, and for how many months. */
export function loanTerms(kind, price) {
  const t = R().loans[kind];
  return { down: Math.round(price * t.down), monthly: Math.round(price * t.monthly), left: t.months };
}

/** How many payments are due by now, and the days to the next one. `due`: the moment the next payment falls due. */
export function owing(loan, now) {
  if ( !loan?.kind || !(loan.left > 0) ) return { due: 0, days: 0 };
  const month = R().month * 86400, due = (now < loan.due) ? 0 : Math.min(loan.left, Math.floor((now - loan.due) / month) + 1);
  return { due, days: due ? 0 : Math.ceil((loan.due - now) / 86400) };
}

/** The loan after so many payments. */
export function paidOff(loan, n) {
  const left = Math.max(0, loan.left - n);
  return left ? { ...loan, left, due: loan.due + (n * R().month * 86400) } : { kind: "", lender: "", monthly: 0, left: 0, due: 0 };
}

/**
 * The bill in port, line by line: { id, n, each }. By the month, one sum covers docking, fuel and maintenance, and more while there is a loan.
 * @param {object} o   size, upkeep (the ship's counts), people aboard, payments due, whether it is by the month, and the docking bay it is in (its
 *                     own prices, and what it is out of: see ideas.mjs)
 */
export function billFor({ size, upkeep, people = 1, due = 0, monthly = false, port = null }) {
  const x = sizeFactor(size), p = { ...R().prices, ...port }, out = id => port?.out?.includes(id), loan = upkeep.loan?.kind ? upkeep.loan : null;
  if ( monthly ) return [{ id: "month", n: 1, each: loan ? p.monthOwing : p.month }];
  return [{ id: "docking", n: 1, each: p.docking }, { id: "storage", n: 0, each: p.storage }, { id: "fuel", n: out("fuel") ? 0 : upkeep.fuel, each: p.fuel * x }, { id: "supplies", n: out("supplies") ? 0 : people * upkeep.days, each: p.supplies },
    { id: "maintenance", n: ((upkeep.jumps >= R().jumps) && !out("maintenance")) ? 1 : 0, each: p.maintenance * x }, ...(loan ? [{ id: "loan", n: due, each: loan.monthly }] : [])];
}
export const billTotal = rows => rows.reduce((sum, r) => sum + (Math.max(0, r.n) * Math.max(0, r.each)), 0);

/** The ship's counts once a bill is settled. */
export function settled(upkeep, rows, monthly = false) {
  const n = id => rows.find(r => r.id === id)?.n ?? 0, loan = upkeep.loan;
  if ( monthly ) return { jumps: 0, fuel: 0, days: 0, loan: loan?.kind ? paidOff(loan, 1) : loan };
  return { jumps: n("maintenance") ? 0 : upkeep.jumps, fuel: Math.max(0, upkeep.fuel - n("fuel")), days: n("supplies") ? 0 : upkeep.days, loan: (loan?.kind && n("loan")) ? paidOff(loan, n("loan")) : loan };
}

/** A sum shared out: the first pay the odd credits. */
export const shares = (total, n) => Array.from({ length: n }, (x, i) => Math.floor(total / n) + ((i < (total % n)) ? 1 : 0));

/** What a d20 says has broken: "" for nothing. */
export const brokenBy = roll => R().damage.find(d => roll <= d.upTo)?.what ?? "";

/**
 * Which rolls count. One that says nothing new for this ship is rolled twice more, and both count; so is the first, for a ship overdue for maintenance.
 * @param {() => Promise<number>} roll   Rolls a d20
 * @param {(what: string) => boolean} fits   Whether it can happen to this ship
 */
export async function breakages(roll, fits, { twice = false } = {}) {
  const out = [], done = new Set();
  let left = twice ? 2 : 1, most = 12;
  while ( left && most-- ) {
    left--;
    const n = await roll(), what = brokenBy(n), ok = !what || (fits(what) && !done.has(what));
    if ( ok && what ) done.add(what);
    if ( !ok ) left += 2;
    out.push({ roll: n, what: ok ? what : "", again: !ok });
  }
  return out;
}

/* -------------------------------------------- */
/*  A ship                                      */
/* -------------------------------------------- */

export const isShip = actor => (actor?.type === "vehicle") && !actor.system.unit?.kind && SAGA.craftKinds(actor).some(k => R().kinds.includes(k));
export const upkeepOn = ship => !!SAGA.options?.shipUpkeep && isShip(ship);
const crewOf = ship => [...new Set(ship.system.stations.map(s => { try { return s.actor ? fromUuidSync(s.actor) : null; } catch { return null; } }).filter(a => a && (a.type !== "vehicle")))];
export { crewOf as seatedIn };

/** Those aboard who eat: whoever is seated, and the crew it is listed with when that is more than the party could be. */
export function mouths(ship) {
  const seated = crewOf(ship).filter(a => !a.system.noConstitution).length;
  return SAGA.vehicleSizes[ship.system.size]?.capital ? Math.max(seated, ship.system.crew) : (seated || ship.system.crew);
}

/** What is destroyed aboard and has to be replaced: systems of the ship, and what it has no system for. */
export function destroyed(ship) {
  const x = SAGA.vehicleCostModifier[ship.system.size] ?? 1;
  return [...ship.itemTypes.vehicleSystem.filter(i => i.flags?.[ID]?.out?.until === "destroyed").map(i => ({ id: i.id, item: true, name: i.name, each: systemCost(i, x) + refitsOn(i).reduce((sum, r) => sum + systemCost(r, x), 0) })),
    ...ship.effects.filter(e => e.flags?.[ID]?.broken).map(e => ({ id: e.id, item: false, name: U(`part.${e.flags[ID].broken}`), each: 0 }))];
}

/** What the ship's sheet shows. Null: not kept for this one. */
export function upkeepContext(ship) {
  if ( !upkeepOn(ship) ) return null;
  const u = ship.system.upkeep, o = owing(u.loan, game.time.worldTime), overdue = u.jumps >= R().jumps;
  return { jumps: u.jumps, fuel: u.fuel, days: u.days, every: R().jumps, overdue, gm: game.user.isGM, mayPay: ship.isOwner,
    loan: u.loan.kind ? U(o.due ? "loanDue" : "loanLine", { lender: u.loan.lender || U(`lender.${u.loan.kind}`), monthly: u.loan.monthly.toLocaleString("en-US"), left: u.loan.left, days: o.days, n: o.due }) : "", late: o.due > 0,
    states: [overdue && U("stateMaintenance"), o.due && U("statePayment")].filter(Boolean) };
}

/* -------------------------------------------- */
/*  System damage                               */
/* -------------------------------------------- */

/** The systems of a ship that go with a breakage. Of its hyperdrives only the one in use: the backup is what is left to it. */
function partsOf(ship, what) {
  const whole = ship.itemTypes.vehicleSystem.filter(i => i.flags?.[ID]?.out?.until !== "destroyed");
  if ( what === "hyperdrive" ) return whole.filter(i => i.system.hyperdriveClass > 0).sort((a, b) => a.system.hyperdriveClass - b.system.hyperdriveClass).slice(0, 1);
  return whole.filter(i => (i.system.category === { sensors: "sensor", weapons: "weapon" }[what]) && !isRefit(i.system));
}
const has = (ship, what) => ship.effects.some(e => e.flags?.[ID]?.broken === what);

/** Whether a breakage can happen to this ship as it is now. */
function fits(ship, what) {
  if ( what === "used" ) return !ship.system.used;
  if ( ["weapons", "hyperdrive"].includes(what) ) return partsOf(ship, what).length > 0;
  return !has(ship, what);
}

async function breakPart(ship, what) {
  if ( what === "used" ) return ship.update({ "system.used": true });
  for ( const i of partsOf(ship, what) ) await i.setFlag(ID, "out", { until: "destroyed" });
  if ( ["weapons", "hyperdrive"].includes(what) ) return;
  const { craftEffect, putOn } = await import("./fleet.mjs"), more = { broken: what, ...((what === "engines") ? { engines: "out" } : {}) };
  let text = U(`gone.${what}`);
  if ( what === "lifeSupport" ) {
    const hours = await new foundry.dice.Roll(R().airHours).evaluate(), { addCountdown } = await import("./clock.mjs");
    more.air = foundry.utils.randomID();
    text = U("airLeft", { hours: hours.total });
    await addCountdown({ id: more.air, label: U("airOut", { name: ship.name }), seconds: hours.total * 3600 });
    await hours.toMessage({ speaker: { alias: ship.name }, flavor: esc(U("airRoll")) });
  }
  return putOn(ship, await craftEffect({ name: U(`broke.${what}`), text, lasts: "manual", from: ship, more }));
}

/** Roll for what broke. The GM's. */
export async function rollSystemDamage(ship) {
  const rolls = [], twice = !!SAGA.options.shipUpkeep && (ship.system.upkeep.jumps >= R().jumps);
  const out = await breakages(async () => { const r = await new foundry.dice.Roll("1d20").evaluate(); rolls.push(r); return r.total; }, what => fits(ship, what), { twice });
  const lines = out.map(o => `<li><b>${o.roll}</b> ${esc(o.again ? U("again") : o.what ? U(`broke.${o.what}`) : U("nothing"))}</li>`).join("");
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: ship.name }, rolls, content: `<p><strong>${esc(U("damageTitle", { name: ship.name }))}</strong></p>${twice ? `<p>${esc(U("twice"))}</p>` : ""}<ul>${lines}</ul>` });
  for ( const o of out ) if ( o.what ) await breakPart(ship, o.what);
}

/** Something destroyed has been replaced. */
export async function replacePart(ship, id) {
  const item = ship.items.get(id), effect = ship.effects.get(id);
  if ( item ) return item.unsetFlag(ID, "out");
  return effect?.delete();
}

/* -------------------------------------------- */

/** Called once, at init. */
export function registerUpkeep() {
  SAGA.options ??= {};
  for ( const key of ["shipUpkeep", "shipSystemDamage"] ) {
    game.settings.register(ID, key, { name: `SAGA.Settings.${key}.name`, hint: `SAGA.Settings.${key}.hint`, scope: "world", config: true, type: Boolean, default: false,
      onChange: value => { SAGA.options[key] = !!value; for ( const a of game.actors ) if ( (a.type === "vehicle") && a.sheet?.rendered ) a.sheet.render(); } });
    SAGA.options[key] = !!game.settings.get(ID, key);
  }
  onRelay("airBack", async ({ id }) => (await import("./clock.mjs")).endCountdown(id));
  // Life support replaced, however that came about: its hours no longer run out.
  Hooks.on("deleteActiveEffect", (effect, options, userId) => { if ( (userId === game.user.id) && effect.flags?.[ID]?.air ) relay("airBack", { id: effect.flags[ID].air }); });

  // A jump plotted by the crew: the card that says how many days it takes.
  Hooks.on("createChatMessage", async message => {
    const jumped = message.flags?.[ID]?.jumped;
    if ( !jumped || !game.users.activeGM?.isSelf || !message.rolls?.[0] ) return;
    const ship = fromUuidSync(jumped), days = message.rolls[0].total;
    if ( !upkeepOn(ship) ) return;
    const u = ship.system.upkeep, jumps = u.jumps + 1;
    await ship.update({ "system.upkeep.jumps": jumps, "system.upkeep.fuel": u.fuel + jumpFuel(days), "system.upkeep.days": u.days + Math.ceil(days) });
    if ( jumps === R().jumps ) await say(ship, U("maintenanceDue", { name: ship.name, n: jumps }));
  });

  // A used ship three steps down stays down until it is repaired. (A hit taken back takes that back too.)
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const to = changes.system?.condition;
    if ( (to === undefined) || (actor.type !== "vehicle") || !actor.system.used ) return;
    if ( options.sagaUndo && actor.flags?.[ID]?.usedStuck ) foundry.utils.mergeObject(changes, { system: { conditionPersistent: false }, flags: { [ID]: { usedStuck: false } } });
    else if ( (to > actor.system.condition) && (to >= R().usedSteps) && !actor.system.conditionPersistent ) foundry.utils.mergeObject(changes, { system: { conditionPersistent: true }, flags: { [ID]: { usedStuck: true } } });
  });

  Hooks.on("saga.vehicleDown", (ship, r) => {
    if ( !SAGA.options.shipSystemDamage || !isShip(ship) || (r.outcome === "dead") || (ship.system.hp.value > 0) ) return;
    return foundry.documents.ChatMessage.implementation.create({ speaker: { alias: ship.name }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
      content: `<p>${esc(U("offer", { name: ship.name }))}</p><div class="saga-card-buttons"><button type="button" data-saga-system-damage>${esc(U("offerButton"))}</button></div>`, flags: { [ID]: { systemDamage: ship.uuid } } });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const f = message.flags?.[ID], b = f?.systemDamage ? html.querySelector("[data-saga-system-damage]") : null;
    if ( !b ) return;
    if ( !game.user.isGM ) return b.remove();
    b.disabled = !!f.systemDamageDone;
    b.addEventListener("click", async () => { b.disabled = true; await message.setFlag(ID, "systemDamageDone", true); const ship = fromUuidSync(f.systemDamage); if ( ship ) return rollSystemDamage(ship); });
  });
}
