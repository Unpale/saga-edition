/**
 * A console's screen. Everyone on the scene watches it while somebody is at the keys; whoever that is types. The GM's has a side of its
 * own: what a search nobody prepared finds, its voice, how it stands toward them, somebody fighting their orders.
 *
 * The screen is made once and then only filled in, so that what is being typed stays while the talk goes on.
 */
import { SAGA } from "./config.mjs";
import { VOICES } from "./data/voices.mjs";
import { leftText, shownTime } from "./clock.mjs";
import { COMMANDS, HELPFUL, offers } from "./slicing.mjs";
import { K, consolesOf, consoleOf, doorsOf, attitudeToward, contextOf, typeLine, standUp, sitDown, sitter, answerSearch, changeConsole, nameDoors, stationOf, endDownload, besideConsole } from "./consoles.mjs";

const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
/** The seal: rings with a gap each, that line up one by one as it trusts them more, and how far the beam gets. */
const RINGS = [92, 74, 56, 38], TURNED = [128, -94, 205, -150], BEAM = [100, 83, 65, 47, 15];
const chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" ${attrs}><span>${label}</span></button>`;
const word = (what, key) => key ? K(`${what}.${key}`) : "";

const open = new Map();

class ConsoleScreen extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-console"], tag: "div", window: { icon: "fa-solid fa-terminal", resizable: true }, position: { width: 820, height: 560 } };

  constructor(scene, id) {
    super({ id: `saga-console-${id}`, position: { width: Math.min(game.user.isGM ? 1080 : 820, window.innerWidth - 40), height: Math.min(560, window.innerHeight - 80) } });
    this.scene = scene; this.console = id; this.busy = false; this.sel = 0; this.options_ = [];
  }

  get title() { return consoleOf(this.scene, this.console)?.name ?? ""; }
  get con() { return consoleOf(this.scene, this.console); }
  get actor() { const t = this.con?.talk; return t ? fromUuidSync(t.actor) : null; }
  /** Whether this user does the typing. (The GM may for anybody.) */
  get mine() { const t = this.con?.talk; return !!t && !!this.actor?.isOwner && (game.user.isGM || (t.user === game.user.id) || !game.users.get(t.user)?.active); }

  async _renderHTML() { return ""; }

  _replaceHTML(result, content) {
    if ( !content.querySelector(".scr") ) { content.innerHTML = this.#frame(); this.#wire(content); }
    this.#paint(content);
  }

  #frame() {
    const g = 0.42, ring = r => `<path class="ring" d="M${r * Math.cos(g)} ${r * Math.sin(g)}A${r} ${r} 0 1 1 ${r * Math.cos(-g)} ${r * Math.sin(-g)}"/>`;
    return `<div class="scr${game.user.isGM ? " gm" : ""}">
      <div class="seal"><svg viewBox="-112 -112 224 224" aria-hidden="true">${RINGS.map(ring).join("")}<line class="beam" x1="112" y1="0" x2="112" y2="0"/><circle class="core" r="15"/></svg><div class="att"></div><div class="at"></div></div>
      <div class="talk"><div class="wipe" hidden></div><div class="log" aria-live="polite"></div><div class="sug" role="listbox" hidden></div>
        <form class="say"><div class="ghost"><span aria-hidden="true"></span><input type="text" autocomplete="off" spellcheck="false" maxlength="300" placeholder="${esc(K("placeholder"))}" aria-label="${esc(K("talkTo"))}"></div>
          <button type="submit" class="saga-chip"><span>${esc(K("send"))}</span></button><button type="button" class="saga-chip" data-leave><span>${esc(K("leave"))}</span></button></form></div>
      ${game.user.isGM ? `<div class="side"></div>` : ""}</div>`;
  }

  #paint(content) {
    const con = this.con;
    if ( !con ) return;
    const talk = con.talk, a = talk ? attitudeToward(con, this.actor) : (con.start ?? SAGA.consoles[con.kind].start), dead = !!con.locked, scr = content.querySelector(".scr"), waiting = this.busy || !!talk?.ask;
    if ( this.window.title ) this.window.title.textContent = con.name;
    scr.dataset.a = a; scr.classList.toggle("dead", dead);
    scr.querySelector(".att").textContent = dead ? K("lockedOut") : K(`attitude.${a}`);
    scr.querySelectorAll(".ring").forEach((p, i) => { const free = (a > i) && !dead; p.classList.toggle("open", free); p.style.transform = `rotate(${free ? 0 : TURNED[i]}deg)`; });
    scr.querySelector(".beam").setAttribute("x2", dead ? 112 : BEAM[a]);
    scr.querySelector(".core").classList.toggle("lit", (a === HELPFUL) && !dead);
    scr.querySelector(".at").innerHTML = talk ? `<div>${esc(K("atKeys"))}</div><b>${esc(talk.name)}</b>` : `<div>${esc(K("nobody"))}</div>`;
    this.#tick();
    const log = scr.querySelector(".log"), able = SAGA.consoles[con.kind].able, mine = this.mine;
    const line = l => (l.k === "help") ? `<div class="helps">${able.filter(c => c !== "help").map(c => `<button type="button" data-c="${c}"${mine ? "" : " disabled"}><b>/${c}</b> ${COMMANDS[c].arg ? `<i>${esc(word("arg", COMMANDS[c].arg))}</i>` : ""}<span>${esc(word("does", c))}</span></button>`).join("")}</div>`
      : (l.k === "roll") ? `<div class="ln roll"><p>${esc(K("check"))} <b>${Number(l.t)}</b></p></div>`
        : `<div class="ln ${["me", "pc", "op", "file", "note"].includes(l.k) ? l.k : "note"}">${(l.k === "pc") ? `<i>${esc(K("computer"))}</i>` : l.w ? `<i>${esc(l.w)}</i>` : ""}${l.t ? `<p>${esc(l.t)}</p>` : ""}</div>`;
    const html = (talk?.log ?? []).map(line).join("") + (waiting ? `<div class="ln pc wait"><i>${esc(K("computer"))}</i><p><u></u><u></u><u></u></p></div>` : "");
    if ( log.dataset.was !== html ) {
      log.dataset.was = html; log.innerHTML = html; log.scrollTop = log.scrollHeight;
      for ( const b of log.querySelectorAll("[data-c]") ) b.addEventListener("click", () => { const c = b.dataset.c; this.#fill(`/${c}${COMMANDS[c].arg ? " " : ""}`); });
    }
    const form = scr.querySelector(".say"), input = form.querySelector("input"), off = !mine || dead || waiting || !!talk?.over, had = input.disabled;
    form.classList.toggle("watch", !mine);
    input.disabled = form.querySelector("[type=submit]").disabled = off;
    if ( had && !off ) input.focus({ preventScroll: true });
    if ( game.user.isGM ) this.#paintSide(scr.querySelector(".side"), con, a);
    this.element.classList.toggle("saga-console-live", !!talk);
    // The doors it would tell of are named on the map.
    nameDoors(con.id, !!talk && !dead && (a >= 3) && !!doorsOf(this.scene, con).length);
  }

  /** The bar of a system wipe, with the time it leaves. */
  #tick() {
    const w = stationOf(this.scene).wipe, bar = this.element.querySelector(".wipe");
    bar.hidden = !w;
    if ( w ) bar.innerHTML = `<b>${esc(K("wipeStarts"))}</b><span>${esc(leftText(w.end - shownTime()))}</span>`;
    if ( w && !this.timer ) this.timer = setInterval(() => this.rendered && this.#tick(), 1000);
    if ( !w && this.timer ) { clearInterval(this.timer); this.timer = null; }
  }

  /* ---- Typing ---- */

  get #ctx() { return contextOf(this.scene, this.con, this.actor); }
  #fill(text) { const input = this.element.querySelector(".ghost input"); if ( input.disabled ) return; input.value = text; this.sel = 0; input.focus(); this.#suggest(); }

  #suggest() {
    const input = this.element.querySelector(".ghost input"), box = this.element.querySelector(".sug"), v = input.value;
    this.options_ = (v && this.mine) ? offers(v, this.#ctx, word) : [];
    this.sel = Math.min(this.sel, Math.max(0, this.options_.length - 1));
    box.hidden = !this.options_.length;
    box.innerHTML = this.options_.map((o, i) => `<div role="option" aria-selected="${i === this.sel}" class="${i === this.sel ? "on" : ""}" data-i="${i}"><b>${esc(o.label)}</b>${o.arg ? `<i>${esc(o.arg)}</i>` : ""}<span>${esc(o.note)}</span></div>`).join("");
    for ( const row of box.children ) row.addEventListener("pointerdown", event => { event.preventDefault(); this.sel = Number(row.dataset.i); this.#take(); });
    box.querySelector(".on")?.scrollIntoView({ block: "nearest" });
    const g = this.options_[this.sel]?.value ?? "";
    this.element.querySelector(".ghost span").innerHTML = (v && g.toLowerCase().startsWith(v.toLowerCase())) ? `<s>${esc(v)}</s>${esc(g.slice(v.length))}` : "";
  }

  #take() { const o = this.options_[this.sel]; if ( o ) this.#fill(o.value); }

  #wire(content) {
    const form = content.querySelector(".say"), input = form.querySelector("input");
    input.addEventListener("input", () => { this.sel = 0; this.#suggest(); });
    input.addEventListener("blur", () => { content.querySelector(".sug").hidden = true; });
    input.addEventListener("focus", () => this.#suggest());
    input.addEventListener("keydown", event => {
      const n = this.options_.length, shown = n && !content.querySelector(".sug").hidden;
      if ( !shown ) return;
      if ( ["ArrowDown", "ArrowUp"].includes(event.key) ) { event.preventDefault(); this.sel = (this.sel + ((event.key === "ArrowDown") ? 1 : -1) + n) % n; this.#suggest(); }
      else if ( event.key === "Tab" ) { event.preventDefault(); this.#take(); }
      else if ( event.key === "Escape" ) { event.preventDefault(); event.stopPropagation(); content.querySelector(".sug").hidden = true; content.querySelector(".ghost span").innerHTML = ""; }
      else if ( (event.key === "Enter") && (this.options_[this.sel].value.trim() !== input.value.trim()) ) { event.preventDefault(); this.#take(); }
    });
    form.addEventListener("submit", event => { event.preventDefault(); event.stopPropagation(); this.#send(input); });
    form.querySelector("[data-leave]").addEventListener("click", () => this.close());
  }

  async #send(input) {
    const raw = input.value.trim();
    if ( !raw || this.busy || !this.mine ) return;
    this.busy = true; input.value = ""; this.#suggest(); this.render();
    let sent = false;
    try { sent = await typeLine(this.scene, this.console, raw); }
    finally {
      this.busy = false;
      // (Called off: the words are still there to change.)
      if ( !sent && this.rendered ) input.value = raw;
      if ( this.rendered ) { await this.render(); if ( !input.disabled ) input.focus({ preventScroll: true }); }
    }
  }

  /* ---- The GM's side ---- */

  #paintSide(side, con, a) {
    const talk = con.talk, name = talk?.name ?? "", ask = talk?.ask, token = !talk && sitter(this.scene), focus = side.contains(document.activeElement) ? document.activeElement.name : "";
    const kept = Object.fromEntries([...side.querySelectorAll("input[type=text]")].map(i => [i.name, i.value]));
    side.innerHTML = `${ask ? `<div class="req"><small>${esc(K("looksFor", { name }))}</small><q>${esc(ask.what)}</q>${ask.how ? `<small>${esc(K("rolling"))}</small>` : `<input type="text" name="text" placeholder="${esc(K("itSays"))}" aria-label="${esc(K("itSays"))}">
        <div class="chips">${Object.entries(SAGA.consoleFind).map(([k, f]) => `<button type="button" class="saga-chip" data-find="${k}"><span>${esc(K(`find.${k}`))} <small>${f.dc}</small></span></button>`).join("")}${chip(false, `data-find=""`, esc(K("find.none")))}</div>`}</div>` : ""}
      ${con.download ? `<h4>${esc(K("downloading", { what: con.download.what }))}</h4><div class="chips">${chip(false, `data-dl="1"`, esc(K("finishDl")))}${chip(false, `data-dl=""`, esc(K("breakDl")))}</div>` : ""}
      ${(token && !con.download && besideConsole(this.scene, con, token)) ? `<div class="chips first"><button type="button" class="saga-chip act" data-sit><i class="fa-solid fa-keyboard" inert></i><span>${esc(K("sitDown", { name: token.name }))}</span></button></div>` : ""}
      <h4>${esc(K("voice"))}</h4><div class="chips"><select name="voice" aria-label="${esc(K("voice"))}">${Object.entries(VOICES).sort((x, y) => x[1].n.localeCompare(y[1].n)).map(([k, v]) => `<option value="${k}"${(con.voice === k) ? " selected" : ""}>${esc(v.n)}</option>`).join("")}</select>${chip(false, "data-shuffle", esc(K("shuffle")))}</div>
      ${talk ? `<h4>${esc(K("toward", { name }))}</h4><div class="chips">${[0, 1, 2, 3, 4].map(i => chip((a === i) && !con.locked, `data-att="${i}"`, esc(K(`attitude.${i}`)))).join("")}</div>` : con.locked ? `<div class="chips first">${chip(false, "data-unlock", esc(K("unlock")))}</div>` : ""}
      <h4>${esc(K("operator"))}</h4><div class="chips">${chip(!!con.operator, "data-op", esc(K("fights")))}${con.operator ? `<label class="amount"><span>${esc(K("operatorBonus"))}</span><input type="number" name="bonus" value="${Number(con.operator.bonus) || 0}" step="1"></label>` : ""}</div>
      ${talk ? `<h4>${esc(K("speakAs"))}</h4><form class="chips speak"><input type="text" name="speak" aria-label="${esc(K("speakAs"))}" autocomplete="off">${`<button type="submit" class="saga-chip"><span>${esc(K("sayIt"))}</span></button>`}</form>` : ""}
      <h4>${esc(K("happened"))}</h4><ul class="feed">${(con.feed ?? []).map(f => `<li>${esc(f)}</li>`).join("") || `<li class="none">${esc(K("nothingYet"))}</li>`}</ul>
      <div class="chips last">${chip(false, "data-settings", esc(K("settings")))}</div>`;
    for ( const i of side.querySelectorAll("input[type=text]") ) if ( kept[i.name] ) i.value = kept[i.name];
    if ( focus ) side.querySelector(`[name="${focus}"]`)?.focus();
    const on = (sel, type, fn) => side.querySelectorAll(sel).forEach(el => el.addEventListener(type, event => fn(el, event))), change = fn => changeConsole(this.scene, con.id, fn);
    on("[data-find]", "click", el => answerSearch(this.scene, con.id, el.dataset.find, side.querySelector("[name=text]")?.value.trim() ?? ""));
    on("[data-dl]", "click", el => endDownload(this.scene, con.id, !!el.dataset.dl));
    on("[data-sit]", "click", () => sitDown(this.scene, con.id, token));
    on("[name=voice]", "change", el => change(c => { c.voice = el.value; }));
    on("[data-shuffle]", "click", () => change(c => { const others = Object.keys(VOICES).filter(k => k !== c.voice); c.voice = others[Math.floor(Math.random() * others.length)]; }));
    on("[data-att]", "click", el => change(c => { c.attitudes = { ...(c.attitudes ?? {}), [this.actor.id]: Number(el.dataset.att) }; c.locked = false; if ( c.talk ) c.talk.log.push({ k: "pc", t: (VOICES[c.voice] ?? VOICES.regular).hi[Number(el.dataset.att)].replaceAll("{n}", c.talk.count ?? 30) }); }));
    on("[data-unlock]", "click", () => change(c => { c.locked = false; }));
    on("[data-op]", "click", () => change(c => { c.operator = c.operator ? null : { bonus: Math.floor(stationOf(this.scene).cl / 2) + 7 }; }));
    on("[name=bonus]", "change", el => change(c => { if ( c.operator ) c.operator.bonus = Number(el.value) || 0; }));
    on(".speak", "submit", (el, event) => { event.preventDefault(); const i = el.querySelector("input"), t = i.value.trim(); if ( !t ) return; i.value = ""; change(c => { c.talk?.log.push({ k: "pc", t: t.slice(0, 500) }); }); });
    on("[data-settings]", "click", () => import("./station.mjs").then(m => m.openConsoleSettings(this.scene, con.id)));
  }

  /** Whoever is at the keys gets up by closing it. The GM's and the others' only close. @override */
  async close(options = {}) {
    const t = this.con?.talk;
    clearInterval(this.timer); this.timer = null;
    open.delete(this.console); nameDoors(this.console, false);
    if ( t && !options.sagaQuiet && (t.user === game.user.id) ) standUp(this.scene, this.console);
    return super.close(options);
  }
}

export function openConsole(scene, id) {
  let app = open.get(id);
  if ( !app ) { app = new ConsoleScreen(scene, id); open.set(id, app); }
  return app.render({ force: true });
}

/** Who was at which keys when this client last looked: a screen opens for everyone when somebody sits down, and closes when they get up. */
let seated = new Map();
export function followScene(scene, fresh = false) {
  if ( fresh ) { for ( const app of [...open.values()] ) if ( app.scene !== scene ) app.close({ sagaQuiet: true }); seated = new Map(); }
  if ( !scene ) return;
  const now = new Map(consolesOf(scene).filter(c => c.talk).map(c => [c.id, c.talk.actor]));
  for ( const [id, who] of now ) if ( seated.get(id) !== who ) openConsole(scene, id);
  for ( const [id, app] of [...open] ) {
    const con = consoleOf(scene, id);
    if ( app.scene !== scene ) continue;
    if ( !con || con.broken || (!con.talk && seated.has(id)) ) app.close({ sagaQuiet: true });
    else if ( app.rendered ) app.render();
  }
  seated = now;
}
