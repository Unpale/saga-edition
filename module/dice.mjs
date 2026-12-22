/**
 * What everybody's dice did, for the fun of it: every die a user rolls is counted by its faces, for the evening and for good.
 *
 *     User flag "dice": { total: { "20": [how often each face came up] }, sessions: [{ at, last, dice }] }. Each client counts its own.
 *     An evening is over once nothing was rolled for six hours.
 */
const ID = "saga-edition";
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const D = (key, data) => data ? game.i18n.format(`SAGA.Dice.${key}`, data) : game.i18n.localize(`SAGA.Dice.${key}`);
const GAP = 6 * 3600 * 1000, KEPT = 40;

/** Every die of some rolls, as [faces, result]: those not kept were rolled too. */
export const facesOf = rolls => rolls.flatMap(r => (r?.dice ?? []).flatMap(d => (d.results ?? []).filter(x => Number.isInteger(x.result) && (x.result >= 1) && (x.result <= d.faces)).map(x => [d.faces, x.result])));

/** Counts with some dice more. */
export function counted(dice = {}, faces) {
  const out = Object.fromEntries(Object.entries(dice).map(([k, v]) => [k, [...v]]));
  for ( const [f, n] of faces ) { if ( !(f >= 2 && f <= 100) ) continue; out[f] ??= Array(f).fill(0); out[f][n - 1] += 1; }
  return out;
}

/** What a user's flag becomes. now: milliseconds. */
export function withDice(kept, faces, now) {
  const sessions = [...(kept?.sessions ?? [])], last = sessions.at(-1);
  if ( last && (now - last.last < GAP) ) sessions[sessions.length - 1] = { ...last, last: now, dice: counted(last.dice, faces) };
  else sessions.push({ at: now, last: now, dice: counted({}, faces) });
  return { total: counted(kept?.total, faces), sessions: sessions.slice(-KEPT) };
}

/** A die's counts as numbers to read. */
export const summary = list => { const n = list.reduce((s, x) => s + x, 0); return { n, average: n ? list.reduce((s, x, i) => s + (x * (i + 1)), 0) / n : 0, top: list.at(-1), low: list[0] }; };

let waiting = [];
const write = foundry.utils.debounce(async () => {
  const faces = waiting; waiting = [];
  if ( faces.length ) await game.user.setFlag(ID, "dice", withDice(game.user.flags?.[ID]?.dice, faces, Date.now()));
}, 2500);
const note = rolls => { const faces = facesOf(rolls); if ( faces.length ) { waiting.push(...faces); write(); } };

class DiceWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-dice", classes: ["saga", "saga-attack", "saga-dice"], tag: "div", window: { icon: "fa-solid fa-dice-d20", resizable: true, title: "SAGA.Dice.title" }, position: { width: 520, height: 560 } };
  view = "session";

  /** The evenings anyone rolled in, newest first; those of different users that overlap are one. */
  #evenings(users) {
    const out = [];
    for ( const s of users.flatMap(u => u.flags[ID].dice.sessions).sort((a, b) => a.at - b.at) ) { const e = out.at(-1); if ( e && (s.at - e.last < GAP) ) e.last = Math.max(e.last, s.last); else out.push({ at: s.at, last: s.last }); }
    return out.reverse();
  }

  /** @override */
  async _renderHTML() {
    // The GM's own dice are the GM's to see.
    const users = game.users.filter(u => u.flags?.[ID]?.dice && (!u.isGM || game.user.isGM)), evenings = this.#evenings(users), when = (this.view === "all") ? null : (evenings.find(e => String(e.at) === this.view) ?? evenings[0]);
    const diceOf = u => when ? u.flags[ID].dice.sessions.filter(s => (s.at <= when.last) && (s.last >= when.at)).reduce((sum, s) => { for ( const [f, l] of Object.entries(s.dice) ) sum[f] = l.map((n, i) => n + (sum[f]?.[i] ?? 0)); return sum; }, {}) : u.flags[ID].dice.total;
    const rows = users.map(u => ({ u, dice: diceOf(u) })).filter(r => Object.keys(r.dice).length), one = n => n.toLocaleString(game.i18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const d20 = rows.map(r => ({ name: r.u.name, ...summary(r.dice[20] ?? [0]) })).filter(r => r.n >= 10).sort((a, b) => b.average - a.average);
    const chip = (v, on, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" data-view="${v}"><span>${esc(label)}</span></button>`, date = ms => new Date(ms).toLocaleDateString(game.i18n.lang, { day: "numeric", month: "short" });
    return `<div class="chips">${chip(evenings[0]?.at ?? "session", !!when && (when === evenings[0]), D("session"))}${chip("all", !when && !!users.length, D("all"))}${(evenings.length > 1) ? `<select name="evening"><option value="">${esc(D("evening"))}</option>${evenings.slice(1).map(e => `<option value="${e.at}"${(when === e) ? " selected" : ""}>${esc(date(e.at))}</option>`).join("")}</select>` : ""}</div>
      ${rows.map(({ u, dice }) => {
        const sorted = Object.entries(dice).sort((a, b) => b[0] - a[0]), best = dice[20], s = best ? summary(best) : null, high = best ? Math.max(1, ...best) : 1;
        return `<h4>${esc(u.name)}</h4>${s?.n ? `<div class="faces">${best.map((n, i) => `<i class="${(i === 19) ? "top" : (i === 0) ? "low" : ""}" style="height:${Math.round((n / high) * 100)}%" data-tooltip="${esc(D("face", { face: i + 1, n }))}"></i>`).join("")}</div>
          <p class="nat"><span>${esc(D("twenties"))} <em>${s.top}</em></span><span>${esc(D("ones"))} <em>${s.low}</em></span></p>` : ""}
          <div class="tiles">${sorted.map(([f, l]) => { const x = summary(l); return `<div><b>d${f}</b><em>${one(x.average)}</em><small>${esc(D("rolls", { n: x.n }))}</small></div>`; }).join("")}</div>`;
      }).join("") || `<p class="none">${esc(D("none"))}</p>`}
      ${(d20.length > 1) ? `<p class="luck">${esc(D("lucky", { name: d20[0].name, n: one(d20[0].average) }))}<br>${esc(D("cursed", { name: d20.at(-1).name, n: one(d20.at(-1).average) }))}</p>` : ""}
      ${(game.user.isGM && rows.length) ? `<div class="chips"><button type="button" class="saga-chip act" data-clear><span>${esc(D("clear"))}</span></button></div>` : ""}`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.querySelectorAll("[data-view]").forEach(el => el.addEventListener("click", () => { this.view = el.dataset.view; this.render(); }));
    content.querySelector("[name=evening]")?.addEventListener("change", event => { if ( event.target.value ) { this.view = event.target.value; this.render(); } });
    content.querySelector("[data-clear]")?.addEventListener("click", async () => {
      if ( await foundry.applications.api.DialogV2.confirm({ window: { title: D("clear") }, content: `<p>${esc(D("clearAsk"))}</p>`, rejectClose: false }) ) for ( const u of game.users ) if ( u.flags?.[ID]?.dice ) await u.unsetFlag(ID, "dice");
    });
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); app = null; }
}
let app = null;
export function openDice() { app ??= new DiceWindow(); app.render({ force: true }); return app; }

export function registerDice() {
  // (A blind roll stays the GM's secret.) Dice added to a card already there are counted by whoever added them.
  Hooks.on("createChatMessage", (message, options, userId) => { if ( (userId === game.user.id) && !message.blind ) note(message.rolls ?? []); });
  Hooks.on("preUpdateChatMessage", (message, changes, options, userId) => {
    if ( (userId !== game.user.id) || message.blind || !Array.isArray(changes.rolls) ) return;
    note(changes.rolls.slice(message.rolls?.length ?? 0).map(r => { try { return (typeof r === "string") ? foundry.dice.Roll.fromJSON(r) : r?.dice ? r : foundry.dice.Roll.fromData(r); } catch { return null; } }));
  });
  Hooks.on("updateUser", (user, changed) => { if ( app?.rendered && changed.flags?.[ID] ) app.render(); });
  Hooks.on("getSceneControlButtons", controls => {
    const tools = controls.tokens?.tools;
    if ( tools ) tools.sagaDice = { name: "sagaDice", title: "SAGA.Dice.title", icon: "fa-solid fa-dice-d20", order: Object.keys(tools).length, button: true, visible: true, onChange: () => openDice() };
  });
}
