/**
 * The Mission Briefing window: the holographic table. Everybody sees the picture and the markers on it as they are dropped, moved and taken
 * off; only the GM's has the controls, and only the GM's can be pressed.
 */
import { KINDS, briefing, changeBriefing, turnTo, placeMark, moveMark, dropMark } from "./briefing.mjs";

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
export const tableHTML = () => `${LIGHT}<div class="table"><div class="holo"><img class="pic" alt=""><div class="scan"></div><div class="marks"></div></div></div><div class="projector" aria-hidden="true"><i></i></div>`;

/**
 * Bring a drawn table up to date: only what has changed is touched, so a new marker lights up and a moved one glides.
 * @param {object} [o]
 * @param {boolean} [o.gm]      Its markers can be taken hold of
 * @param {string} [o.held]     The marker being dragged here: left where the hand has it
 */
export function drawTable(root, { img, marks }, { gm = false, held = "" } = {}) {
  const holo = root.querySelector(".holo"), pic = holo.querySelector(".pic"), layer = holo.querySelector(".marks");
  if ( pic.getAttribute("src") !== img ) {
    pic.onload = () => { holo.style.setProperty("--ratio", (pic.naturalWidth / pic.naturalHeight) || 1); holo.classList.add("on"); };
    holo.classList.remove("on");
    if ( img ) pic.src = img; else pic.removeAttribute("src");
  }
  const old = new Map([...layer.children].map(el => [el.dataset.mark, el]));
  for ( const m of marks ) {
    let el = old.get(m.id);
    old.delete(m.id);
    const word = m.kind ? T(`kind.${m.kind}`) : "";
    if ( !el ) {
      el = document.createElement(gm ? "button" : "div");
      if ( gm ) el.type = "button";
      el.className = `mark ${m.kind || "plain"}`; el.dataset.mark = m.id;
      el.innerHTML = `${signSVG(m.kind)}<b>${m.n}</b>${word ? `<span>${esc(word)}</span>` : ""}`;
      el.setAttribute("aria-label", [m.n, word].filter(Boolean).join(", "));
      if ( !gm ) el.setAttribute("role", "img");
      layer.append(el);
    }
    if ( m.id !== held ) { el.style.left = `${m.x * 100}%`; el.style.top = `${m.y * 100}%`; }
  }
  for ( const el of old.values() ) { const had = el === document.activeElement; el.remove(); if ( had ) holo.focus({ preventScroll: true }); }
}

/**
 * What the GM's hand does on the table: a click on the picture places a marker, a drag moves one, a click on one takes it off.
 * With the keyboard: Enter on the picture places one in its middle, the arrows move the one in focus, Enter or Delete takes it off.
 * @param {object} does   { place(x, y), move(id, x, y), drop(id), hold(id or "") }
 */
export function handleTable(root, does) {
  const holo = root.querySelector(".holo"), at = e => { const r = holo.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const lit = () => holo.classList.contains("on"), put = (el, x, y) => { el.style.left = `${Math.min(1, Math.max(0, x)) * 100}%`; el.style.top = `${Math.min(1, Math.max(0, y)) * 100}%`; }, where = el => [parseFloat(el.style.left) / 100, parseFloat(el.style.top) / 100];
  holo.tabIndex = 0;
  let hand = null, nudged = null;
  holo.addEventListener("pointerdown", e => {
    if ( (e.button !== 0) || !lit() ) return;
    const el = e.target.closest(".mark"), [x, y] = at(e), [mx, my] = el ? where(el) : [x, y];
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
  static DEFAULT_OPTIONS = { id: "saga-briefing", classes: ["saga", "saga-attack", "saga-briefing"], tag: "div", window: { icon: "fa-solid fa-map-location-dot", resizable: true, title: "SAGA.Briefing.title" }, position: { width: 980, height: 740 } };
  /** own: this GM has opened it to work on, rather than having it put up on the screen. */
  kind = ""; held = ""; own = false;

  /** @override */
  async _renderHTML() { return briefing(); }

  /** @override */
  _replaceHTML(state, content) {
    const gm = game.user.isGM;
    if ( !content.querySelector(".table") ) {
      content.innerHTML = `${tableHTML()}${gm ? '<div class="controls"></div>' : ""}`;
      if ( gm ) handleTable(content, {
        place: (x, y) => { const id = foundry.utils.randomID(8), kind = this.kind; return changeBriefing(b => ({ marks: placeMark(b.marks, { id, kind, x, y }) })); },
        move: (id, x, y) => changeBriefing(b => ({ marks: moveMark(b.marks, id, x, y) })),
        drop: id => changeBriefing(b => ({ marks: dropMark(b.marks, id) })),
        hold: id => { this.held = id; }
      });
    }
    content.classList.toggle("dark", !state.img);
    drawTable(content, state, { gm, held: this.held });
    if ( gm ) this.#controls(content.querySelector(".controls"), state);
  }

  #controls(box, { shown, img, marks }) {
    const focus = box.querySelector(":focus")?.dataset.do;
    box.innerHTML = `<button type="button" class="saga-chip act" data-do="picture"><span>${esc(T(img ? "change" : "choose"))}</span></button>
      ${img ? `<div class="chips" role="group" aria-label="${esc(T("next"))}">${["", ...KINDS].map(k => `<button type="button" class="saga-chip kind${(k === this.kind) ? " on" : ""}" data-do="kind-${k}" data-kind="${k}" aria-pressed="${k === this.kind}">${signSVG(k)}<span>${esc(T(`kind.${k || "plain"}`))}</span></button>`).join("")}</div>
      <button type="button" class="saga-chip act" data-do="clear"${marks.length ? "" : " disabled"}><span>${esc(T("clear"))}</span></button>
      <button type="button" class="${shown ? "saga-chip" : "primary"} show" data-do="show"><span>${esc(T(shown ? "close" : "show"))}</span></button>` : ""}`;
    box.querySelector('[data-do="picture"]').addEventListener("click", () => new foundry.applications.apps.FilePicker.implementation({ type: "image", current: img, callback: path => changeBriefing(b => turnTo(b, path)) }).render({ force: true }));
    box.querySelectorAll("[data-kind]").forEach(el => el.addEventListener("click", () => { this.kind = el.dataset.kind; this.render(); }));
    box.querySelector('[data-do="clear"]')?.addEventListener("click", async () => {
      if ( await foundry.applications.api.DialogV2.confirm({ window: { title: T("clear") }, content: `<p>${esc(T("clearAsk", { n: marks.length }))}</p>`, rejectClose: false }) ) changeBriefing(b => (b.img === img) ? { marks: [] } : {});
    });
    box.querySelector('[data-do="show"]')?.addEventListener("click", () => { this.own = true; return changeBriefing(b => ({ shown: b.shown ? "" : foundry.utils.randomID(8) })); });
    if ( focus ) box.querySelector(`[data-do="${focus}"]`)?.focus();
  }

  /** @override */
  _onClose(options) { super._onClose(options); this.held = ""; this.own = false; }
}

let app = null;
export function openBriefing({ own = false } = {}) { app ??= new BriefingWindow(); if ( own && game.user.isGM ) app.own = true; app.render({ force: true }); return app; }
export const workedOn = () => !!app?.rendered && app.own;
export function closeBriefing() { app?.close(); }
export function drawBriefing() { if ( app?.rendered ) app.render(); }
