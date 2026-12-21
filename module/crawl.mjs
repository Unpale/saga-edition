/**
 * The opening crawl: a scene whose "map" is a film opening. A line on black, a logo falling away into the stars,
 * then text rolling up into the distance, with music the GM chose.
 *
 * Foundry has no kinds of scene, so a crawl is an ordinary scene that carries the flag `crawl` (what is shown) and
 * opens its own editor (CrawlSheet) instead of the map settings. The flag `crawlRun` says where the showing stands.
 * Every client works its own picture out of those two and the server's clock, so all see the same moment, and one
 * that reconnects comes back in at the right place. Only "I am ready" goes over the socket.
 *
 *   Reel          the picture itself, drawn into any box: the whole screen, or the editor's preview
 *   Stage         the Reel over the whole screen while a crawl scene is viewed, with the GM's controls
 *   CrawlSheet    the editor
 */
import { pickFrom } from "./picker.mjs";

const ID = "saga-edition";
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const C = (key, data) => data ? game.i18n.format(`SAGA.Crawl.${key}`, data) : game.i18n.localize(`SAGA.Crawl.${key}`);

/* ---------- The pure parts ---------- */

export const BLANK = { opening: "", logoText: "", logo: "", episode: "", title: "", text: "", pace: 8, music: "", volume: 0.8, next: "" };

/** How far up the tilted sheet the text travels before it is gone, in hundredths of the screen's shorter side. */
const REACH = 330;
/** The moments, in milliseconds. */
const OPENING = 6000, GAP = 700, LOGO = 10500, OVERLAP = 3000, TAIL = 1500, LEAD = 1500;

/** When each part begins and ends. `height` is the crawl text's own height, in the same hundredths; 0: there is none. */
export function timeline(data, height = 0) {
  let t = 500;
  const out = { opening: null, logo: null, crawl: null, music: 0, total: 0 };
  if ( data.opening?.trim() ) { out.opening = { from: t, to: t + OPENING }; t += OPENING + GAP; }
  out.music = t;
  if ( data.logo || data.logoText?.trim() ) { out.logo = { from: t, to: t + LOGO }; t += LOGO - OVERLAP; }
  if ( height > 0 ) {
    const pace = Math.max(1, Number(data.pace) || BLANK.pace);
    out.crawl = { from: t, to: t + Math.round(((REACH + height) / pace) * 1000) };
  }
  out.total = Math.max(out.opening?.to ?? 0, out.logo?.to ?? 0, out.crawl?.to ?? 0) + TAIL;
  return out;
}

/** How far into the showing a run is at this moment. */
export function elapsedOf(run, now) {
  if ( run?.state === "playing" ) return now - run.at;
  return run?.state === "paused" ? run.elapsed : 0;
}

/** "1 min 20 s" */
export function spell(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60);
  return m ? C("minSec", { m, s: s % 60 }) : C("sec", { s });
}
const clockOf = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** Who is there and what each still lacks. A player counts as ready only while connected, on this scene, and loaded. */
export function rollCall(users, sceneId, reports) {
  return users.filter(u => !u.isGM && (u.role > 0)).map(u => {
    const told = reports.get(u.id);
    const state = !u.active ? "away" : (u.viewedScene && (u.viewedScene !== sceneId)) ? "elsewhere" : !u.viewedScene ? "loading" : (told?.scene === sceneId) ? told.state : "loading";
    return { id: u.id, name: u.name, state, ready: ["ready", "noSound", "noLogo"].includes(state) };
  });
}

const crawlOf = scene => { const c = scene?.flags?.[ID]?.crawl; return c ? { ...BLANK, ...c } : null; };
const runOf = scene => scene?.flags?.[ID]?.crawlRun ?? { state: "waiting" };

/* ---------- The picture ---------- */

class Reel {
  constructor(box, data) { this.box = box; this.data = data; this.position = 0; this.running = false; this.anims = []; this.faults = new Set(); this.#build(); }

  #build() {
    const d = this.data, lines = t => escape(t.trim()).replace(/\n/g, "<br>");
    const paragraphs = (d.text ?? "").split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    this.box.classList.add("saga-reel");
    this.box.innerHTML = `<canvas class="stars"></canvas>
      ${d.opening?.trim() ? `<p class="opening">${lines(d.opening)}</p>` : ""}
      ${d.logo ? `<div class="logo"><img src="${escape(d.logo)}" alt="${escape(d.logoText)}"></div>` : d.logoText?.trim() ? `<div class="logo"><span>${lines(d.logoText)}</span></div>` : ""}
      <div class="far"><div class="sheet-of-text"><div class="roll">
        ${d.episode?.trim() ? `<p class="episode">${lines(d.episode)}</p>` : ""}${d.title?.trim() ? `<p class="name">${lines(d.title)}</p>` : ""}
        ${paragraphs.map(p => `<p>${escape(p).replace(/\s*\n\s*/g, " ")}</p>`).join("")}
      </div></div></div>`;
    this.hasText = !!(d.episode?.trim() || d.title?.trim() || paragraphs.length);
    this.#stars();
    this.watch = new ResizeObserver(() => this.#stars());
    this.watch.observe(this.box);
  }

  /** The same sky for everyone: the stars come from a fixed sequence, not from chance. */
  #stars() {
    const canvas = this.box.querySelector("canvas.stars"), ratio = window.devicePixelRatio || 1;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if ( !canvas || !w || !h ) return;
    canvas.width = w * ratio; canvas.height = h * ratio;
    const ctx = canvas.getContext("2d");
    let seed = 1977;
    const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for ( let i = 0; i < 650; i++ ) {
      const x = next() * canvas.width, y = next() * canvas.height, bright = next() ** 3, size = (0.35 + bright * 0.9) * ratio * Math.max(0.6, Math.min(w, h) / 900);
      ctx.fillStyle = `rgba(${next() > 0.8 ? "205,220,255" : "255,255,255"},${0.25 + bright * 0.75})`;
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
    }
  }

  /** Letters, logo and music in hand. What could not be had is kept in `faults`; the showing goes on without it. */
  async load({ sound = true } = {}) {
    const img = this.box.querySelector(".logo img");
    await Promise.all(["600 20px Signika", "400 20px Signika", '400 20px "Bruno Ace"'].map(f => document.fonts.load(f).catch(() => null)));
    if ( img ) await img.decode().catch(() => {
      this.faults.add("noLogo");
      const span = document.createElement("span");
      span.textContent = this.data.logoText || ""; img.replaceWith(span);
    });
    if ( this.dead ) return;
    this.#lay();
    if ( sound ) await this.loadSound();
  }

  async loadSound() {
    if ( !this.data.music || this.sound || game.audio.locked ) return;
    const sound = new foundry.audio.Sound(this.data.music, { context: game.audio.music });
    try { await sound.load(); } catch { /* told below */ }
    if ( sound.failed || !sound.loaded ) { this.faults.add("noSound"); return; }
    this.sound = sound;
    if ( this.running ) this.#soundOn();
  }

  /** Measure the text and set every part on the one line of time. */
  #lay() {
    const unit = Math.min(this.box.clientWidth, this.box.clientHeight) / 100;
    const roll = this.box.querySelector(".roll");
    this.height = (this.hasText && unit) ? roll.offsetHeight / unit : 0;
    const times = this.times = timeline(this.data, this.height);
    for ( const a of this.anims ) a.cancel();
    this.anims = [];
    const add = (el, part, frames) => { if ( !el ) return; if ( !part ) { el.style.visibility = "hidden"; return; }
      const a = el.animate(frames, { delay: part.from, duration: part.to - part.from, fill: "both", easing: "linear" }); a.pause(); this.anims.push(a); };
    add(this.box.querySelector(".opening"), times.opening, [{ opacity: 0 }, { opacity: 1, offset: 0.16 }, { opacity: 1, offset: 0.84 }, { opacity: 0 }]);
    // The opening line stands on plain black; the stars come back with the logo.
    if ( times.opening ) add(this.box.querySelector(".stars"), { from: 0, to: times.opening.to + GAP }, [{ opacity: 1 }, { opacity: 0, offset: 0.06 }, { opacity: 0, offset: 0.999 }, { opacity: 1 }]);
    // A typed logo is set as wide as a drawn one would be.
    const span = this.box.querySelector(".logo span");
    if ( span && unit && span.offsetWidth ) span.style.fontSize = `${Math.min(40, (14 * 135 * unit) / span.offsetWidth)}cqmin`;
    // Falling straight back: its size goes as one over its distance.
    const FAR = 34, steps = 40;
    add(this.box.querySelector(".logo"), times.logo, Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps;
      return { offset: t, transform: `translate(-50%, -50%) scale(${(1.25 / (1 + FAR * t ** 1.5)).toFixed(5)})`, opacity: i ? Math.min(1, (1 - t) * 5) : 1, visibility: "visible" }; }));
    add(roll, times.crawl, [{ transform: `translateY(${REACH}cqmin)` }, { transform: `translateY(${-this.height}cqmin)` }]);
    // The logo is full size from its first moment, so before that it must not be there at all.
    this.#place(this.position);
  }

  get total() { return this.times?.total ?? 0; }

  #place(ms) {
    for ( const a of this.anims ) a.currentTime = ms;
    this.#cue(ms);
  }

  /** The logo appears all at once when its time comes. */
  #cue(ms) {
    const logo = this.box.querySelector(".logo"), part = this.times?.logo;
    clearTimeout(this.cue);
    if ( !logo || !part ) return;
    logo.hidden = ms < part.from;
    if ( this.running && (ms < part.from) ) this.cue = setTimeout(() => { logo.hidden = false; }, part.from - ms);
  }

  now() { return this.running ? performance.now() - this.began : this.position; }

  /** Run from a moment; below zero waits that long first. */
  play(from = this.position) {
    this.running = true; this.began = performance.now() - from; this.position = from;
    this.#place(from);
    for ( const a of this.anims ) if ( from < a.effect.getComputedTiming().endTime ) { a.play(); a.currentTime = from; }
    this.#soundOn();
  }

  /** A page in the background stops its animations' clock: put them back where the time says they should be. */
  keep() {
    if ( !this.running ) return;
    const at = this.now();
    for ( const a of this.anims ) if ( (a.playState === "running") && (Math.abs(a.currentTime - at) > 150) ) a.currentTime = at;
  }

  pause(at = this.now()) { this.running = false; this.position = at; for ( const a of this.anims ) a.pause(); this.#place(at); this.#soundOff(200); }

  #soundOn() {
    clearTimeout(this.soundCue); clearTimeout(this.soundEnd);
    if ( !this.sound || !this.times ) return;
    const at = this.now() - this.times.music, left = this.total - this.now();
    if ( left <= 0 ) return;
    if ( at < 0 ) { this.soundCue = setTimeout(() => this.#soundOn(), -at); return; }
    if ( this.sound.duration && (at / 1000 >= this.sound.duration) ) return;
    const sound = this.sound;
    sound.play({ offset: at / 1000, volume: Number(this.data.volume) || 0, loop: false });
    // It goes down with the last of the text instead of stopping dead.
    this.soundEnd = setTimeout(() => this.#soundOff(3500), Math.max(0, left - 3500));
  }

  /** A stopped sound is put away and a fresh one made ready, so a quick stop and start never wait on each other. */
  #soundOff(fade = 0) {
    clearTimeout(this.soundCue); clearTimeout(this.soundEnd);
    if ( !this.sound?.playing ) return;
    this.sound.stop({ fade, volume: 0 });
    this.sound = null;
    if ( !this.dead ) this.loadSound();
  }

  destroy() {
    this.dead = true; this.running = false; this.watch?.disconnect(); clearTimeout(this.cue);
    this.#soundOff(600);
    for ( const a of this.anims ) a.cancel();
    this.box.innerHTML = "";
  }
}

/* ---------- Over the whole screen ---------- */

const Stage = {
  el: null, reel: null, scene: null, sign: "", state: "loading", reports: new Map(), aside: false,

  /** Put the screen in step with the scene being viewed. */
  sync() {
    if ( !game.ready ) return;
    const scene = canvas?.scene ?? game.scenes.viewed ?? game.scenes.active, data = crawlOf(scene);
    if ( !data ) return this.clear();
    const sign = `${scene.id}|${JSON.stringify(data)}`;
    if ( sign !== this.sign ) this.build(scene, data, sign);
    this.follow();
  },

  clear() {
    if ( !this.el ) return;
    this.reel?.destroy(); this.el.remove(); clearTimeout(this.ending); clearInterval(this.tick);
    this.el = this.reel = this.scene = null; this.sign = ""; this.last = ""; this.aside = this.pressed = false;
  },

  build(scene, data, sign) {
    this.clear();
    this.scene = scene; this.sign = sign; this.state = "loading";
    const el = this.el = document.createElement("div");
    el.id = "saga-crawl"; el.className = "saga";
    el.innerHTML = `<div class="screen"></div><p class="ask" hidden>${escape(C("clickForSound"))}</p><div class="desk" hidden></div>`;
    document.body.append(el);
    // Nothing on screen while the hand is still; the GM's controls come back when it moves.
    const stir = () => { el.classList.remove("still"); clearTimeout(this.stillness); this.stillness = setTimeout(() => el.classList.add("still"), 2500); };
    el.addEventListener("pointermove", stir); el.addEventListener("focusin", stir); stir();
    el.querySelector(".desk").addEventListener("click", event => { const b = event.target.closest("[data-do]"); if ( b && !b.disabled ) this.act(b.dataset.do); });
    // The controls are never redrawn under a button that is being pressed, or the press would be lost.
    el.querySelector(".desk").addEventListener("pointerdown", () => { this.pressed = true; window.addEventListener("pointerup", () => setTimeout(() => { this.pressed = false; this.desk(); }, 0), { once: true }); });
    this.tick = setInterval(() => this.time(), 250);
    const reel = this.reel = new Reel(el.querySelector(".screen"), data);
    this.ready(reel, data);
    if ( game.user.isGM ) game.socket.emit(`system.${ID}`, { op: "crawlAsk", data: { scene: scene.id } });
  },

  async ready(reel, data) {
    this.report("loading");
    await reel.load();
    if ( reel !== this.reel ) return;
    this.follow();
    // A browser plays nothing until its page has been clicked: the player is asked to, and the GM sees who has not.
    if ( data.music && game.audio.locked ) {
      this.report("click");
      this.el.querySelector(".ask").hidden = game.user.isGM;  // the GM clicks to play in any case
      await game.audio.unlock;
      if ( reel !== this.reel ) return;
      this.el.querySelector(".ask").hidden = true;
      // The GM's unlocking click may be the one on Play: nothing is taken from under it.
      if ( !game.user.isGM ) this.report("loading");
      await reel.loadSound();
      if ( reel !== this.reel ) return;
    }
    this.report(["noSound", "noLogo"].find(f => reel.faults.has(f)) ?? "ready");
  },

  report(state) {
    this.state = state;
    if ( !game.user.isGM && this.scene ) game.socket.emit(`system.${ID}`, { op: "crawlReady", data: { scene: this.scene.id, user: game.user.id, state } });
    this.desk();
  },

  /** Do what the scene's run says: wait, play from the right moment, hold, or stand at the end. */
  follow() {
    if ( !this.reel?.times ) return this.desk();
    const run = runOf(this.scene), reel = this.reel, key = JSON.stringify(run);
    clearTimeout(this.ending);
    let at = elapsedOf(run, game.time.serverTime), state = run.state;
    if ( (state === "playing") && (at >= reel.total) ) state = "done";
    if ( state === "playing" ) {
      // A change that does not touch the run leaves the picture alone.
      if ( (key !== this.last) || !reel.running || (Math.abs(reel.now() - at) > 400) ) reel.play(at);
      this.ending = setTimeout(() => this.end(), Math.max(0, reel.total - at));
    }
    else if ( state === "paused" ) reel.pause(run.elapsed);
    else if ( state === "done" ) reel.pause(reel.total);
    else reel.pause(0);
    this.last = key; this.phase = state;
    this.desk();
  },

  /** The last of it has gone. One GM's client says so for all, and moves everyone on when a scene was chosen. */
  async end() {
    const scene = this.scene;
    if ( scene && game.users.activeGM?.isSelf && (runOf(scene).state === "playing") ) {
      const next = game.scenes.get(crawlOf(scene)?.next);
      await this.set({ state: "done" });
      if ( next && scene.active ) return next.activate();
    }
    this.follow();
  },

  set(run) { return this.scene.update({ [`flags.${ID}.crawlRun`]: { at: 0, elapsed: 0, ...run } }); },

  async act(what) {
    const scene = this.scene, now = game.time.serverTime;
    if ( !game.user.isGM || !scene ) return;
    if ( what === "bring" ) return scene.activate();
    if ( what === "play" ) { this.aside = false; return this.set({ state: "playing", at: now + LEAD }); }
    if ( what === "hold" ) return this.set({ state: "paused", elapsed: elapsedOf(runOf(scene), now) });
    if ( what === "resume" ) return this.set({ state: "playing", at: now - runOf(scene).elapsed });
    if ( what === "skip" ) return this.set({ state: "playing", at: now - this.reel.total + 50 });
    if ( what === "back" ) return this.set({ state: "waiting" });
    if ( what === "next" ) return game.scenes.get(crawlOf(scene).next)?.activate();
    if ( what === "edit" ) return scene.sheet.render({ force: true });
    if ( what === "aside" ) { this.aside = !this.aside; return this.desk(); }
  },

  time() { this.reel?.keep(); const at = this.el?.querySelector(".desk .at"); if ( at && this.reel ) at.textContent = `${clockOf(Math.min(this.reel.now(), this.reel.total))} / ${clockOf(this.reel.total)}`; },

  /** Where the picture stands against the rest of the screen, and what the GM can do about it. */
  desk() {
    const el = this.el;
    if ( !el ) return;
    const phase = this.phase ?? "waiting", gm = game.user.isGM, live = ["playing", "paused"].includes(phase);
    // Players see nothing but the picture until it is over. With no GM to run it, or for a GM between showings, the screen is theirs.
    el.classList.toggle("over", gm ? (live && !this.aside) : (phase !== "done") && !!game.users.activeGM);
    el.classList.toggle("live", live);
    if ( !gm ) return;
    const scene = this.scene, data = crawlOf(scene), desk = el.querySelector(".desk");
    const chip = (act, icon, label) => `<button type="button" class="saga-chip" data-do="${act}"><i class="fa-solid ${icon}" inert></i>${escape(label)}</button>`;
    const main = (act, label, on = true) => `<button type="button" class="primary" data-do="${act}" ${on ? "" : "disabled"}>${escape(label)}</button>`;
    const call = rollCall(game.users.contents, scene.id, this.reports), missing = call.filter(p => !p.ready), next = game.scenes.get(data.next);
    const names = list => list.map(p => p.name).join(", ");
    let html = "";
    if ( live ) {
      const gone = call.filter(p => ["away", "elsewhere"].includes(p.state));
      html = `<div class="bar"><span class="at"></span>${phase === "playing" ? chip("hold", "fa-pause", C("pause")) : chip("resume", "fa-play", C("resume"))}
        ${chip("play", "fa-backward-fast", C("again"))}${chip("skip", "fa-forward-fast", C("skip"))}${chip("back", "fa-stop", C("stop"))}
        ${chip("aside", "fa-window-restore", C(this.aside ? "full" : "aside"))}${gone.length ? `<span class="gone"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(C("missing", { names: names(gone) }))}</span>` : ""}</div>`;
    }
    else {
      const faults = [...(this.reel?.faults ?? [])].map(f => `<p class="fault"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(C(`fault.${f}`))}</p>`).join("");
      const list = call.length ? `<ul class="call">${call.map(p => `<li class="${p.ready ? "in" : "out"}"><i class="fa-solid ${p.ready ? "fa-check" : p.state === "loading" ? "fa-spinner" : "fa-xmark"}" inert></i><b>${escape(p.name)}</b><span>${escape(C(`state.${p.state}`))}</span></li>`).join("")}</ul>` : `<p class="nobody">${escape(C("nobody"))}</p>`;
      const keys = !scene.active ? main("bring", C("bring"))
        : phase === "done" ? `${next ? main("next", C("goNext", { name: next.name })) : ""}${chip("play", "fa-backward-fast", C("again"))}${chip("back", "fa-users", C("toWaiting"))}`
        : `${main("play", C("play"), !missing.length && (this.state !== "loading"))}${missing.length ? chip("play", "fa-play", C("without", { names: names(missing) })) : ""}`;
      html = `<div class="wait"><h3>${escape(phase === "done" ? C("over") : call.length ? C("loaded", { n: call.length - missing.length, of: call.length }) : scene.name)}</h3>
        ${phase === "done" ? "" : list}${faults}<div class="keys">${keys}${chip("edit", "fa-pen", C("edit"))}</div></div>`;
    }
    desk.hidden = false;
    if ( !this.pressed && ((html !== this.drawn) || !desk.innerHTML) ) { const had = (this.drawnPhase === phase) && desk.contains(document.activeElement) ? document.activeElement.dataset.do : null; desk.innerHTML = this.drawn = html; this.drawnPhase = phase; if ( had ) desk.querySelector(`[data-do="${had}"]`)?.focus(); }
    this.time();
  }
};

/* ---------- The editor ---------- */

const { DocumentSheetV2 } = foundry.applications.api;

export class CrawlSheet extends DocumentSheetV2 {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "saga-crawl-editor"],
    window: { icon: "fa-solid fa-film", resizable: true },
    position: { width: 980, height: 700 },
    form: { submitOnChange: true, closeOnSubmit: false }
  };

  get title() { return C("sheetTitle", { name: this.document.name }); }

  /** It is a window like the workshop, not a character sheet, and is dressed as one. @override */
  _initializeApplicationOptions(options) { const o = super._initializeApplicationOptions(options); o.classes = o.classes.filter(c => c !== "sheet"); return o; }

  /** The form as it stands, saved or not. */
  #held() {
    const held = crawlOf(this.document) ?? { ...BLANK };
    for ( const key of Object.keys(BLANK) ) { const f = this.form?.elements.namedItem(`flags.${ID}.crawl.${key}`) ?? this.element.querySelector(`[name="flags.${ID}.crawl.${key}"]`); if ( f ) held[key] = f.value; }
    held.pace = Number(held.pace); held.volume = Number(held.volume);
    return held;
  }

  /** @override */
  async _renderHTML() {
    const d = crawlOf(this.document) ?? BLANK, n = key => `name="flags.${ID}.crawl.${key}"`;
    const line = (key, rows = 0) => `<label class="row"><span>${escape(C(`field.${key}`))}</span>${rows ? `<textarea ${n(key)} rows="${rows}">${escape(d[key])}</textarea>` : `<input type="text" ${n(key)} value="${escape(d[key])}">`}</label>`;
    const search = [...game.playlists].some(p => p.sounds.size);
    return `<div class="parts">
      <div class="words">
        <label class="row"><span>${escape(C("field.name"))}</span><input type="text" name="name" value="${escape(this.document.name)}"></label>
        <h3>${escape(C("part.opening"))}</h3>${line("opening", 2)}
        <h3>${escape(C("part.logo"))}</h3>
        <div class="row"><span>${escape(C("field.logo"))}</span><file-picker type="image" ${n("logo")} value="${escape(d.logo)}"></file-picker></div>
        ${line("logoText", 2)}
        <h3>${escape(C("part.crawl"))}</h3>${line("episode")}${line("title")}${line("text", 9)}
        <label class="row"><span>${escape(C("field.pace"))}</span><span class="slide"><small>${escape(C("slow"))}</small><input type="range" ${n("pace")} min="3" max="20" step="0.5" value="${d.pace}"><small>${escape(C("fast"))}</small></span></label>
        <h3>${escape(C("part.music"))}</h3>
        <div class="row"><span>${escape(C("field.music"))}</span><span class="with"><file-picker type="audio" ${n("music")} value="${escape(d.music)}"></file-picker>${search ? `<button type="button" data-find-music>${escape(C("fromPlaylists"))}</button>` : ""}</span></div>
        <label class="row"><span>${escape(C("field.volume"))}</span><span class="slide"><small>0</small><input type="range" ${n("volume")} min="0" max="1" step="0.05" value="${d.volume}"><small>100</small></span></label>
        <h3>${escape(C("part.after"))}</h3>
        <div class="row"><span>${escape(C("field.next"))}</span><span class="with"><input type="hidden" ${n("next")} value="${escape(d.next)}"><b class="next"></b><button type="button" data-pick-next>${escape(C("choose"))}</button><button type="button" data-no-next>${escape(C("stay"))}</button></span></div>
      </div>
      <div class="look">
        <div class="preview"></div>
        <div class="scrub"><button type="button" data-run></button><input type="range" class="at" min="0" max="1000" value="0" aria-label="${escape(C("scrub"))}"><span class="t"></span></div>
        <div class="readout"><b class="length"></b><span>${escape(C("length"))}</span></div>
        <button type="button" class="primary" data-go>${escape(C("toScene"))}</button>
      </div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    // Saving redraws the window: what is being typed in stays as it is.
    if ( content.querySelector(".parts") ) {
      // What was changed elsewhere is taken in, or the next save here would undo it.
      const saved = crawlOf(this.document) ?? BLANK;
      for ( const field of content.querySelectorAll("[name]") ) {
        const value = field.name === "name" ? this.document.name : saved[field.name?.split(".").pop()];
        if ( (value !== undefined) && !field.contains(document.activeElement) && (String(field.value) !== String(value)) ) field.value = value;
      }
      this.window.title.textContent = this.title;
      return this.#next();
    }
    content.innerHTML = result;
    const find = s => content.querySelector(s);
    content.addEventListener("input", event => {
      if ( event.target.matches(".at") ) { this.reel?.pause(Number(event.target.value) / 1000 * this.reel.total); this.#shown(); return; }
      if ( event.target.name ) this.#redraw(event.target);
    });
    content.addEventListener("change", event => { if ( event.target.name ) this.#redraw(event.target); });
    content.addEventListener("focusin", event => { if ( event.target.name && !this.reel?.running ) this.#turnTo(event.target); });
    find("[data-run]").addEventListener("click", () => { const r = this.reel; if ( !r?.times ) return; if ( r.running ) r.pause(); else r.play(r.now() >= r.total ? 0 : r.now()); this.#shown(); });
    find("[data-go]").addEventListener("click", async () => { await this.submit(); await this.document.view(); this.close(); });
    find("[data-find-music]")?.addEventListener("click", async () => {
      const list = [...game.playlists].flatMap(p => p.sounds.contents.filter(s => s.path).map(s => ({ id: s.path, name: s.name, img: "icons/svg/sound.svg", words: p.name })));
      const picked = await pickFrom(list, { title: C("findMusic") });
      if ( picked ) { const f = find(`[name="flags.${ID}.crawl.music"]`); f.value = picked.id; f.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    const next = async id => { await this.document.update({ [`flags.${ID}.crawl.next`]: id }); find(`[name="flags.${ID}.crawl.next"]`).value = id; this.#next(); };
    find("[data-pick-next]").addEventListener("click", async () => {
      const picked = await pickFrom(game.scenes.filter(s => s.id !== this.document.id).map(s => ({ id: s.id, name: s.name, img: s.thumb || "icons/svg/mystery-man.svg", words: s.folder?.name ?? "" })), { title: C("findNext") });
      if ( picked ) next(picked.id);
    });
    find("[data-no-next]").addEventListener("click", () => next(""));
    this.#next();
    this.tick = setInterval(() => { if ( this.reel?.running ) { this.reel.keep(); if ( this.reel.now() >= this.reel.total ) this.reel.pause(this.reel.total); this.#shown(); } }, 200);
    this.#redraw();
  }

  #next() {
    const id = this.element.querySelector(`[name="flags.${ID}.crawl.next"]`)?.value, next = game.scenes.get(id), b = this.element.querySelector("b.next");
    if ( !b ) return;
    b.textContent = next?.name ?? C("stayStars");
    this.element.querySelector("[data-no-next]").hidden = !next;
  }

  /** Draw the preview anew shortly after the last key, and show the part being worked on. */
  #redraw(field) {
    clearTimeout(this.pending);
    this.pending = setTimeout(async () => {
      const box = this.element?.querySelector(".preview");
      if ( !box ) return;
      const data = this.#held(), at = this.reel?.now() ?? 0, running = !!this.reel?.running;
      this.reel?.destroy();
      const reel = this.reel = new Reel(box, data);
      await reel.load();
      if ( reel !== this.reel ) return;
      if ( running ) reel.play(Math.min(at, reel.total));
      else if ( field ) this.#turnTo(field);
      else reel.pause(Math.min(at, reel.total));
      this.#shown();
    }, field ? 300 : 0);
  }

  #turnTo(field) {
    const reel = this.reel, t = reel?.times, key = field.name?.split(".").pop();
    if ( !t ) return;
    const pace = Math.max(1, Number(reel.data.pace) || BLANK.pace);
    // The line the caret is in, some way up the sheet.
    const along = part => t.crawl ? t.crawl.from + ((part * reel.height + 70) / pace) * 1000 : null;
    const at = key === "opening" ? (t.opening && t.opening.from + 3000) : ["logo", "logoText"].includes(key) ? (t.logo && t.logo.from + 900)
      : ["episode", "title"].includes(key) ? along(0.1) : key === "text" ? along(0.15 + 0.85 * (field.selectionStart || 0) / Math.max(1, field.value.length)) : null;
    if ( at !== null && at !== undefined ) { reel.pause(at); this.#shown(); }
  }

  #shown() {
    const r = this.reel, el = this.element;
    if ( !r?.times || !el ) return;
    const run = el.querySelector("[data-run]"), label = C(r.running ? "pause" : "preview");
    if ( run.textContent !== label ) run.textContent = label;
    el.querySelector(".at").value = Math.round(Math.min(1, Math.max(0, r.now() / r.total)) * 1000);
    el.querySelector(".scrub .t").textContent = clockOf(Math.min(r.now(), r.total));
    el.querySelector(".length").textContent = spell(r.total);
  }

  /** @override */
  _onClose(options) { super._onClose(options); clearInterval(this.tick); clearTimeout(this.pending); this.reel?.destroy(); this.reel = null; }
}

/* ---------- Joining it up ---------- */

async function createCrawl() {
  const scene = await Scene.create({ name: C("newName"), width: 1920, height: 1080, padding: 0, backgroundColor: "#000000", grid: { type: 0 }, tokenVision: false,
    flags: { core: { sheetClass: `${ID}.CrawlSheet` }, [ID]: { crawl: { ...BLANK }, crawlRun: { state: "waiting", at: 0, elapsed: 0 } } } });
  scene?.sheet.render({ force: true });
  return scene;
}

export function registerCrawl() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Scene, ID, CrawlSheet, { label: "SAGA.Crawl.sheet", canBeDefault: false });
  Hooks.on("renderSceneDirectory", (app, html) => {
    const keys = (html instanceof HTMLElement ? html : html[0]).querySelector(".header-actions");
    if ( !keys || !game.user.isGM || keys.querySelector("[data-saga-crawl]") ) return;
    const b = document.createElement("button");
    b.type = "button"; b.dataset.sagaCrawl = ""; b.innerHTML = `<i class="fa-solid fa-film" inert></i><span>${escape(C("create"))}</span>`;
    b.addEventListener("click", createCrawl);
    keys.append(b);
  });
  const sync = () => Stage.sync();
  Hooks.on("canvasReady", sync);
  Hooks.on("updateScene", scene => { if ( (scene.id === Stage.scene?.id) || crawlOf(scene) || scene.active ) sync(); });
  Hooks.on("deleteScene", scene => { if ( scene.id === Stage.scene?.id ) sync(); });
  Hooks.on("userConnected", (user, on) => { if ( !on ) Stage.reports.delete(user.id); Stage.desk(); });
  Hooks.once("ready", () => {
    game.socket.on(`system.${ID}`, ({ op, data } = {}) => {
      if ( (op === "crawlReady") && game.user.isGM ) { Stage.reports.set(data.user, data); Stage.desk(); }
      if ( (op === "crawlAsk") && (Stage.scene?.id === data.scene) ) Stage.report(Stage.state);
    });
    sync();
  });
  // Which scene a player is on reaches us by the list of players being told, with no hook of its own.
  setInterval(() => { if ( Stage.el && game.user?.isGM && (Stage.phase !== "playing") ) Stage.desk(); }, 1000);
}
