/**
 * The Mission Briefing window: the holographic table. Everybody sees the picture and the markers on it as they are dropped, moved and taken
 * off; the GM's has the controls, and a player's only the kinds of markers, while the GM lets them put down their own. What a GM prepares stays theirs until they put it up for everyone.
 */
import { KINDS, onScreen, onDesk, changeScreen, changeDesk, contentOf, unsaved, saveTable, turnTo, placeMark, moveMark, dropMark, toneOf } from "./briefing.mjs";
import { relay } from "./relay.mjs";

const T = (key, data) => data ? game.i18n.format(`SAGA.Briefing.${key}`, data) : game.i18n.localize(`SAGA.Briefing.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  What is drawn                               */
/* -------------------------------------------- */

/** The signs of the kinds, in thin lines; the number stands in the middle of each. */
const SIGNS = {
  "": '<circle cx="20" cy="20" r="13"/>',
  entry: '<path d="M8 8H32V22L20 34L8 22Z"/>',
  objective: '<circle cx="20" cy="20" r="13"/><path d="M20 2V9M20 31V38M2 20H9M31 20H38"/>',
  danger: '<path d="M20 3L38 34H2Z"/>',
  exit: '<path d="M8 32H32V18L20 6L8 18Z"/>'
};
export const signSVG = kind => `<svg viewBox="0 0 40 40" aria-hidden="true">${SIGNS[kind] ?? SIGNS[""]}</svg>`;

/** The light of the projector: a picture's brightness becomes blue light, its dark parts let the table through, its outlines are brighter. */
const LIGHT = `<svg class="light" width="0" height="0" aria-hidden="true"><filter id="saga-hologram" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
  <feColorMatrix in="SourceGraphic" type="matrix" values="0.3 0.59 0.11 0 0  0.3 0.59 0.11 0 0  0.3 0.59 0.11 0 0  0 0 0 1 0" result="grey"/>
  <feConvolveMatrix in="grey" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" divisor="1" edgeMode="duplicate" preserveAlpha="true" result="lines"/>
  <feComposite in="grey" in2="lines" operator="arithmetic" k1="0" k2="1.05" k3="0.6" k4="0.03" result="sharp"/>
  <feComponentTransfer in="sharp" result="lit"><feFuncR type="gamma" amplitude="0.74" exponent="0.8"/><feFuncG type="gamma" amplitude="0.74" exponent="0.8"/><feFuncB type="gamma" amplitude="0.74" exponent="0.8"/></feComponentTransfer>
  <feColorMatrix in="lit" type="matrix" values="0.5 0 0 0 0.05  0.68 0 0 0 0.28  0.45 0 0 0 0.68  1.05 0 0 0 0.05"/></filter></svg>`;

/** The table with nothing on it yet. */
export const tableHTML = () => `${LIGHT}<div class="table"><div class="holo"><img class="pic" alt=""><div class="scan"></div><div class="marks"></div></div><p class="nopic" hidden></p></div><div class="projector" aria-hidden="true"><i></i></div>`;

/**
 * Bring a drawn table up to date: only what has changed is touched, so a new marker lights up and a moved one glides.
 * @param {object} [o]
 * @param {boolean} [o.gm]
 * @param {Function} [o.mine]   Whether a marker can be taken hold of here
 * @param {Function} [o.colorOf] The colour of the user with this id
 * @param {string} [o.held]     The marker being dragged here: left where the hand has it
 */
export function drawTable(root, { img, marks }, { gm = false, held = "", mine = () => gm, colorOf = () => "" } = {}) {
  const holo = root.querySelector(".holo"), pic = holo.querySelector(".pic"), layer = holo.querySelector(".marks"), note = root.querySelector(".nopic");
  if ( pic.getAttribute("src") !== img ) {
    pic.onload = () => { holo.style.setProperty("--ratio", (pic.naturalWidth / pic.naturalHeight) || 1); holo.classList.add("on"); };
    // The file is gone: words in its place.
    pic.onerror = () => { if ( !pic.getAttribute("src") ) return; note.textContent = gm ? T("goneFile", { file: decodeURIComponent(img) }) : T("gone"); note.hidden = false; };
    note.hidden = true;
    holo.classList.remove("on");
    if ( img ) pic.src = img; else pic.removeAttribute("src");
  }
  const old = new Map([...layer.children].map(el => [el.dataset.mark, el]));
  for ( const m of marks ) {
    let el = old.get(m.id);
    old.delete(m.id);
    const word = m.kind ? T(`kind.${m.kind}`) : "", tag = [m.by ? m.who : "", word].filter(Boolean).join(" · "), hold = mine(m);
    if ( el && ((el.localName === "button") !== hold) ) { el.remove(); el = null; }
    if ( !el ) {
      el = document.createElement(hold ? "button" : "div");
      if ( hold ) el.type = "button";
      el.className = `mark ${m.kind || "plain"}${m.by ? " theirs" : ""}`; el.dataset.mark = m.id;
      el.innerHTML = `${signSVG(m.kind)}<b>${m.n}</b>${tag ? `<span>${esc(tag)}</span>` : ""}`;
      el.setAttribute("aria-label", [m.n, tag].filter(Boolean).join(", "));
      if ( !hold ) el.setAttribute("role", "img");
      layer.append(el);
    }
    if ( m.by ) el.style.setProperty("--tone", toneOf(colorOf(m.by)));
    if ( m.id !== held ) { el.style.left = `${m.x * 100}%`; el.style.top = `${m.y * 100}%`; }
  }
  for ( const el of old.values() ) { const had = el === document.activeElement; el.remove(); if ( had ) holo.focus({ preventScroll: true }); }
}

/**
 * What a hand does on the table: a click on the picture places a marker, a drag moves one, a click on one takes it off.
 * With the keyboard: Enter on the picture places one in its middle, the arrows move the one in focus, Enter or Delete takes it off.
 * @param {object} does   { may(): whether anything at all, mine(id): whether this marker, place(x, y), move(id, x, y), drop(id), hold(id or "") }
 */
export function handleTable(root, does) {
  const holo = root.querySelector(".holo"), at = e => { const r = holo.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const lit = () => holo.classList.contains("on") && does.may(), put = (el, x, y) => { el.style.left = `${Math.min(1, Math.max(0, x)) * 100}%`; el.style.top = `${Math.min(1, Math.max(0, y)) * 100}%`; }, where = el => [parseFloat(el.style.left) / 100, parseFloat(el.style.top) / 100];
  let hand = null, nudged = null;
  holo.addEventListener("pointerdown", e => {
    if ( (e.button !== 0) || !lit() ) return;
    const el = e.target.closest(".mark");
    if ( el && !does.mine(el.dataset.mark) ) return;
    const [x, y] = at(e), [mx, my] = el ? where(el) : [x, y];
    hand = { el, id: el?.dataset.mark, from: [e.clientX, e.clientY], off: [mx - x, my - y], moved: false };
    holo.setPointerCapture(e.pointerId);
  });
  holo.addEventListener("pointermove", e => {
    if ( !hand ) return;
    if ( !hand.moved && (Math.hypot(e.clientX - hand.from[0], e.clientY - hand.from[1]) < 5) ) return;
    if ( !hand.moved ) { hand.moved = true; if ( hand.el ) { hand.el.classList.add("held"); does.hold(hand.id); } }
    if ( hand.el ) { const [x, y] = at(e); put(hand.el, x + hand.off[0], y + hand.off[1]); }
  });
  const letGo = (e, done) => {
    if ( !hand ) return;
    const h = hand;
    hand = null;
    h.el?.classList.remove("held");
    does.hold("");
    if ( h.moved ) { if ( h.el ) does.move(h.id, ...where(h.el)); }
    else if ( done ) h.el ? does.drop(h.id) : does.place(...at(e));
  };
  holo.addEventListener("pointerup", e => letGo(e, true));
  holo.addEventListener("pointercancel", e => letGo(e, false));
  const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  holo.addEventListener("keydown", e => {
    const el = e.target.closest(".mark"), step = STEPS[e.key];
    if ( !lit() || !(((e.key === "Enter") || (e.key === " ")) || (el && (step || (e.key === "Delete")))) ) return;
    e.preventDefault(); e.stopPropagation();
    if ( step ) { const [x, y] = where(el); put(el, x + (step[0] * 0.01), y + (step[1] * 0.01)); nudged = el; does.hold(el.dataset.mark); }
    else if ( e.repeat ) return;
    else if ( el ) does.drop(el.dataset.mark);
    else does.place(0.5, 0.5);
  });
  // Moved with the arrows, it is told to the others once the key is let go.
  const settle = () => { if ( !nudged ) return; const el = nudged; nudged = null; does.hold(""); if ( el.isConnected ) does.move(el.dataset.mark, ...where(el)); };
  holo.addEventListener("keyup", e => { if ( STEPS[e.key] ) settle(); });
  holo.addEventListener("focusout", settle);
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

class BriefingWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-briefing", classes: ["saga", "saga-attack", "saga-briefing"], tag: "div", window: { icon: "fa-solid fa-map-location-dot", resizable: true, title: "SAGA.Briefing.title" }, position: { width: 980, height: 760 } };
  /** own: this GM has opened it to work on, rather than having it put up on the screen. live: they look at what is up, and it is not from their desk. */
  kind = ""; held = ""; own = false; live = false; #typing = null;

  /** Whether this window is of what is on everybody's screen. */
  get up() { const on = onScreen(); return !!on.shown && (!game.user.isGM || this.live || (onDesk().out === on.shown)); }
  get table() { return this.up ? onScreen() : onDesk(); }
  /** Change the table that is worked on. */
  change(fn) { return this.up ? changeScreen(fn) : changeDesk(fn); }

  /** Whether this user may put markers down now, and whether one is theirs to move and take off. */
  get may() { return game.user.isGM || (this.up && onScreen().open); }
  #mine(m) { return !!m && (game.user.isGM || (m.by === game.user.id)); }
  /** A player's marker is put down, moved and taken off by the GM's client. Refused, the table is drawn as it is. */
  async #ask(what) { if ( (await relay("briefing", { ...what, img: onScreen().img }, { noGM: "SAGA.Briefing.noGM" })) === false ) this.render(); }

  /** @override */
  async _renderHTML() { return { ...this.table, up: this.up }; }

  /** @override */
  _replaceHTML(state, content) {
    const gm = game.user.isGM;
    if ( !content.querySelector(".table") ) {
      content.innerHTML = `${gm ? `<div class="bar"><input type="text" name="title" maxlength="100" placeholder="${esc(T("untitled"))}" aria-label="${esc(T("name"))}" autocomplete="off">
        <button type="button" class="saga-chip act" data-do="save"><span>${esc(T("save"))}</span></button><button type="button" class="saga-chip act" data-do="list"><span>${esc(T("list"))}</span></button><button type="button" class="saga-chip act" data-do="new"><span>${esc(T("new"))}</span></button></div><div class="also" hidden></div>` : ""}${tableHTML()}<div class="controls"></div>`;
      if ( gm ) this.#wireBar(content);
      const own = { may: () => this.may, mine: id => this.#mine(this.table.marks.find(m => m.id === id)), hold: id => { this.held = id; } };
      handleTable(content, gm ? { ...own,
        place: (x, y) => { const id = foundry.utils.randomID(8), kind = this.kind; return this.change(b => ({ marks: placeMark(b.marks, { id, kind, x, y }) })); },
        move: (id, x, y) => this.change(b => ({ marks: moveMark(b.marks, id, x, y) })),
        drop: id => this.change(b => ({ marks: dropMark(b.marks, id) }))
      } : { ...own,
        place: (x, y) => this.#ask({ do: "place", id: foundry.utils.randomID(8), kind: this.kind, x, y }),
        move: (id, x, y) => this.#ask({ do: "move", id, x, y }),
        drop: id => this.#ask({ do: "drop", id })
      });
    }
    content.classList.toggle("dark", !state.img);
    const holo = content.querySelector(".holo");
    if ( this.may ) holo.tabIndex = 0; else holo.removeAttribute("tabindex");
    drawTable(content, state, { gm, held: this.held, mine: m => this.may && this.#mine(m), colorOf: id => game.users.get(id)?.color?.css });
    if ( !gm ) return this.#kinds(content.querySelector(".controls"));
    const title = content.querySelector("[name=title]");
    if ( this.#typing === null ) { if ( title.value !== state.title ) title.value = state.title; }
    this.#bar(content);
    this.#also(content.querySelector(".also"), state);
    this.#controls(content.querySelector(".controls"), state);
  }

  /* ---- The title, and what is saved ---- */

  /** What is on the table, with the title as it stands in the field. */
  #now() { return { ...this.table, ...((this.#typing === null) ? {} : { title: this.#typing }) }; }
  #bar(content) { content.querySelector('[data-do="save"]').disabled = !unsaved(this.#now()); }
  /** A title is kept once the hand rests, or when something else is pressed. */
  #settle = foundry.utils.debounce(() => this.settle(), 400);
  async settle() { if ( this.#typing === null ) return; const title = this.#typing; await this.change(() => ({ title })); if ( this.#typing === title ) this.#typing = null; }
  #wireBar(content) {
    const title = content.querySelector("[name=title]"), on = (key, fn) => content.querySelector(`[data-do="${key}"]`).addEventListener("click", fn);
    title.addEventListener("input", () => { this.#typing = title.value; this.#bar(content); this.#settle(); });
    title.addEventListener("keydown", e => { if ( e.key === "Enter" ) { e.preventDefault(); this.save(); } });
    on("save", () => this.save());
    on("list", async () => (await import("./briefing-list.mjs")).openList());
    on("new", () => this.lay({}));
  }
  async save() {
    await this.settle();
    const up = this.up, got = await saveTable(this.table);
    await (up ? changeScreen : changeDesk)(() => got);
    return this.render();
  }
  /** Before a table is let go: whether to go on, with what is not saved saved if the GM wants it. */
  async #letGo(table, change) {
    if ( !unsaved(table) ) return true;
    const say = await foundry.applications.api.DialogV2.wait({ window: { title: T("unsaved") }, content: `<p>${esc(T("unsavedAsk", { title: table.title.trim() || T("untitled") }))}</p>`, rejectClose: false,
      buttons: [{ action: "save", label: T("save"), default: true }, { action: "drop", label: T("drop") }, { action: "stay", label: T("stay") }] });
    if ( say === "save" ) { const got = await saveTable(table); await change(() => got); }
    return ["save", "drop"].includes(say);
  }
  /** Put a table on the desk: a saved one, or an empty one. What is on the screens stays there. */
  async lay(table) {
    await this.settle();
    const on = onScreen();
    // The one that is up is worked on where it is.
    if ( table.id && on.shown && (on.id === table.id) ) { this.live = true; return this.render(); }
    const mine = onDesk(), out = !!on.shown && (mine.out === on.shown);
    if ( !(await this.#letGo(out ? on : mine, out ? changeScreen : changeDesk)) ) return;
    this.live = false;
    await changeDesk(() => ({ ...contentOf(table), id: table.id ?? "", out: "" }));
    return this.render();
  }

  /* ---- What the players see, when it is something else ---- */

  #also(box, { up }) {
    const on = onScreen();
    box.hidden = up || !on.shown;
    box.innerHTML = box.hidden ? "" : `<p>${esc(T("stillSee", { title: on.title.trim() || T("untitled") }))}</p><button type="button" class="saga-chip act" data-do="goto"><span>${esc(T("goTo"))}</span></button><button type="button" class="saga-chip" data-do="down"><span>${esc(T("close"))}</span></button>`;
    box.querySelector('[data-do="goto"]')?.addEventListener("click", async () => { await this.settle(); this.live = true; this.render(); });
    box.querySelector('[data-do="down"]')?.addEventListener("click", () => this.#takeDown());
  }
  async #show() {
    await this.settle();
    this.own = true;
    const on = onScreen();
    if ( on.shown && !(await this.#letGo(on, changeScreen)) ) return;
    const shown = foundry.utils.randomID(8), desk = onDesk();
    this.live = false;
    await changeDesk(() => ({ out: shown }));
    return changeScreen(() => ({ ...contentOf(desk), id: desk.id, shown, was: "" }));
  }
  async #takeDown() {
    await this.settle();
    this.own = true;
    const on = onScreen();
    // From this desk, it comes back to it. From another's, nobody would keep what is not saved.
    if ( (onDesk().out !== on.shown) && !(await this.#letGo(on, changeScreen)) ) return;
    this.live = false;
    return changeScreen(b => ({ shown: "", was: b.shown }));
  }

  /* ---- The picture, its markers, and putting it up ---- */

  /** The kinds of marker, to choose the next from. */
  #kindChips() { return `<div class="chips" role="group" aria-label="${esc(T("next"))}">${["", ...KINDS].map(k => `<button type="button" class="saga-chip kind${(k === this.kind) ? " on" : ""}" data-do="kind-${k}" data-kind="${k}" aria-pressed="${k === this.kind}">${signSVG(k)}<span>${esc(T(`kind.${k || "plain"}`))}</span></button>`).join("")}</div>`; }
  #wireKinds(box) { box.querySelectorAll("[data-kind]").forEach(el => el.addEventListener("click", () => { this.kind = el.dataset.kind; this.render(); })); }
  /** A player's: nothing but those, and only while they may. */
  #kinds(box) {
    const focus = box.querySelector(":focus")?.dataset.do;
    box.hidden = !this.may;
    box.innerHTML = this.may ? this.#kindChips() : "";
    this.#wireKinds(box);
    if ( focus ) box.querySelector(`[data-do="${focus}"]`)?.focus();
  }
  #controls(box, { up, img, marks, open }) {
    const gms = marks.filter(m => !m.by).length, theirs = marks.length - gms;
    const focus = box.querySelector(":focus")?.dataset.do;
    box.innerHTML = `<button type="button" class="saga-chip act" data-do="picture"><span>${esc(T(img ? "change" : "choose"))}</span></button>
      ${img ? `${this.#kindChips()}
      <div class="chips"><button type="button" class="saga-chip act" data-do="clear"${gms ? "" : " disabled"}><span>${esc(T("clear"))}</span></button>${theirs ? `<button type="button" class="saga-chip act" data-do="clearTheirs"><span>${esc(T("clearTheirs"))}</span></button>` : ""}</div>
      <button type="button" class="saga-chip${open ? " on" : ""}" data-do="open" aria-pressed="${!!open}"><span>${esc(T("mayMark"))}</span></button>` : ""}
      ${(img || up) ? `<button type="button" class="${up ? "saga-chip" : "primary"} show" data-do="show"><span>${esc(T(up ? "close" : "show"))}</span></button>` : ""}`;
    // (A picture that is gone is replaced, and its markers stay.)
    const gone = () => !this.element.querySelector(".nopic").hidden;
    box.querySelector('[data-do="picture"]').addEventListener("click", () => new foundry.applications.apps.FilePicker.implementation({ type: "image", current: img, callback: path => { const same = gone(); return this.change(b => same ? { img: path } : turnTo(b, path)); } }).render({ force: true }));
    this.#wireKinds(box);
    const clear = (key, words, stays) => box.querySelector(`[data-do="${key}"]`)?.addEventListener("click", async () => {
      if ( await foundry.applications.api.DialogV2.confirm({ window: { title: T(key) }, content: `<p>${esc(words)}</p>`, rejectClose: false }) ) this.change(b => (b.img === img) ? { marks: b.marks.filter(stays) } : {});
    });
    clear("clear", T("clearAsk", { n: gms }), m => m.by);
    clear("clearTheirs", T("clearTheirsAsk", { n: theirs }), m => !m.by);
    box.querySelector('[data-do="open"]')?.addEventListener("click", () => this.change(b => ({ open: !b.open })));
    box.querySelector('[data-do="show"]')?.addEventListener("click", () => up ? this.#takeDown() : this.#show());
    if ( focus ) box.querySelector(`[data-do="${focus}"]`)?.focus();
  }

  /** @override */
  async _preClose(options) { await super._preClose(options); await this.settle(); }
  /** @override */
  _onClose(options) { super._onClose(options); this.held = ""; this.own = this.live = false; }
}

let app = null;
export function openBriefing({ own = false, live = false } = {}) { app ??= new BriefingWindow(); if ( own && game.user.isGM ) app.own = true; if ( live ) app.live = true; app.render({ force: true }); return app; }
/** Open, or being drawn this very moment. */
const isOpen = () => (app?.state ?? 0) > 0;
export const workedOn = () => isOpen() && app.own;
export function closeBriefing() { app?.close(); }
let listed = null;
/** The list of the saved ones is drawn along with it. */
export const listIs = window => { listed = window; };
export function drawBriefing() { if ( isOpen() ) { if ( !onScreen().shown ) app.live = false; app.render(); } if ( listed?.rendered ) listed.render(); }
/** Which saved one is on the table here. */
export const onTable = () => isOpen() ? app.table.id : "";
