/**
 * The GM's challenge builder and the library of what was built. The rules are in challenge.mjs, playing one is in challenge-run.mjs.
 *
 *     Setting "challenges": { list: [challenge], now, out: [actor ids], more: [uuids] }
 */
import { SAGA } from "./config.mjs";
import { addTool } from "./toolbar.mjs";
import { rollOptions } from "./modifiers.mjs";
import * as C from "./challenge.mjs";
import { esc, T, chip, signed, skillName, costName, foeDc, foeOf, begin, running, pickPicture, registerRuns } from "./challenge-run.mjs";
import { READY } from "./challenge-ready.mjs";

const ID = "saga-edition", R = () => SAGA.challenge, clone = x => foundry.utils.deepClone(x);
const stageOf = (s = {}) => ({ title: "", text: "", goal: "", img: "", ...s, from: { won: 0, lost: 0, ...s.from }, skills: (s.skills ?? []).map(x => ({ vs: "", dc: 0, line: "", ...x })), fx: Object.fromEntries(Object.entries(s.fx ?? {}).map(([k, v]) => [k, { ...clone(R().fx[k]), ...v }])) });
const outcome = (o, cost = "none", dice = "2d6") => (typeof o === "object") ? o : { text: o ?? "", cost, dice, fight: "" };
/** All that a challenge has, whatever little is given. */
export const wholeChallenge = (d = {}, cl = 1) => ({ id: foundry.utils.randomID(8), name: d.name ?? "", pics: d.pics ?? [], cl: d.cl ?? cl, need: d.need ?? 5, secret: false, shows: { count: true, fx: false, dc: false },
  stages: (d.stages ?? [{}]).map(stageOf), win: outcome(d.win), lose: outcome(d.lose, d.cost, d.dice) });

/** A hero as odds() wants them: what they are good at, and what of theirs bends the odds. */
export function heroFor(a) {
  const s = a.system, has = r => !!s.rules?.has(r), keys = Object.keys(SAGA.skills);
  // Skills they may roll twice or again: whenever they like, or so many times.
  const again = {};
  for ( const k of keys ) {
    const o = rollOptions(s.modifiers?.reminders ?? [], [`skill.${k}`, "skill.all"], "", { tags: ["skill challenge"] }), ways = [...o.twice, ...o.rerolls].filter(e => (e.keep !== "worse") && !e.costsForce && !e.needsForce);
    if ( ways.length ) again[k] = ways.some(e => !e.per) || ways.length;
  }
  return { uuid: a.uuid, name: a.name, again, skills: Object.fromEntries(keys.map(k => [k, s.skills[k].total])), trained: keys.filter(k => s.skills[k].trained), force: s.forcePoints?.value ?? 0, helps: R().aid + (s.modifiers?.totals?.["aid.given"] ?? 0),
    lead: has("challengeLead"), learn: has("challengeLearn"), luck: has("challengeLuck"), safe: has("challengeSafe"), recover: has("challengeRecover"), retry: has("challengeRetry") };
}

const fxWith = (fx, k, put) => { const out = { ...fx }; if ( !put ) delete out[k]; else out[k] ??= clone(R().fx[k]); return out; };
const kept = () => ({ list: [], now: "", out: [], more: [], ...clone(game.settings.get(ID, "challenges") ?? {}) });
/** Whether anything was written in it: an untouched one makes way for the next. */
const touched = ({ name, pics, win, lose, stages: [s, ...more] }) => !!(name || pics?.length || win.text || lose.text || more.length || s.goal || s.text || s.skills.length || Object.keys(s.fx).length);
/** What the forecast tries putting in or taking out. */
const TRY = ["closeCall", "extreme", "recovery", "second", "antagonist", "catastrophe", "degenerating"];

class ChallengeBuilder extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-challenges", classes: ["saga", "saga-attack", "saga-encounter", "saga-builder"], tag: "div", window: { icon: "fa-solid fa-list-check", resizable: true, title: "SAGA.Challenge.builder" }, position: { width: 960, height: 760 } };
  /** Opened on what is saved; one of them, or a new one, is chosen first. */
  chosen = false;
  at = 0; #run = 0; #timer = null; #busy = Promise.resolve();

  get #state() { const st = kept(); if ( !st.list.length ) st.list.push(wholeChallenge({}, this.#level(st))); if ( !st.list.some(e => e.id === st.now) ) st.now = st.list[0].id; return st; }
  #everyone(st) { return [...new Set([...game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner), ...st.more.map(u => fromUuidSync(u)).filter(a => a?.system?.skills)])]; }
  #heroes(st) { return this.#everyone(st).filter(a => !st.out.includes(a.id)); }
  #level(st) { const h = this.#heroes(st); return h.length ? Math.max(1, Math.round(h.reduce((n, a) => n + (a.system.heroicLevel || a.system.level || 1), 0) / h.length)) : 1; }
  #change(fn, draw = true) { return this.#busy = this.#busy.then(async () => { const st = this.#state, ch = st.list.find(e => e.id === st.now); await fn(ch, ch.stages[Math.min(this.at, ch.stages.length - 1)], st); await game.settings.set(ID, "challenges", st); if ( draw ) await this.render(); else this.#soon(); }).catch(err => console.error(err)); }

  /** @override */
  async _renderHTML() {
    const st = this.#state, ch = st.list.find(e => e.id === st.now), saved = st.list.filter(touched);
    if ( !this.chosen && saved.length ) return `<div class="library"><ul>${saved.map(e => `<li><button type="button" data-pick="${e.id}"><b>${esc(e.name || T("unnamed"))}</b><small>${esc(T("cl"))} ${e.cl} · ${esc(T("needs", { n: e.need }))}</small>${e.stages[0]?.goal ? `<span>${esc(e.stages[0].goal)}</span>` : ""}</button></li>`).join("")}</ul><div class="chips">${chip(false, "data-new", esc(T("new")), " act")}${chip(false, "data-ready", esc(T("ready")), " act")}</div></div>`;
    this.chosen = true;
    this.at = Math.min(this.at, ch.stages.length - 1);
    const stage = ch.stages[this.at], foe = foeOf(stage.fx), fights = (game.settings.get(ID, "encounters")?.list ?? []).filter(e => e.name || e.foes?.length), heroes = this.#heroes(st), xp = ch.lose.fight ? 0 : C.challengeXp(ch);
    const pick = (name, list, now, more = "") => `<select data-f="${name}" ${more}>${list.map(([v, l]) => `<option value="${esc(v)}"${(String(v) === String(now)) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const text = (name, value, ph, more = "") => `<input type="text" data-f="${name}" value="${esc(value)}" placeholder="${esc(ph)}" ${more}>`, num = (name, value, min, max) => `<input type="number" class="n" data-f="${name}" value="${value || (min ? min : name.startsWith("fx.") ? "" : 0)}" placeholder="${name.endsWith(".bonus") ? C.foeBonus(ch.cl) : "∞"}" min="${min}" max="${max}">`;
    const area = (name, value, ph, rows = 2) => `<textarea data-f="${name}" rows="${rows}" placeholder="${esc(ph)}">${esc(value)}</textarea>`;
    const skills = Object.keys(SAGA.skills).filter(k => k !== "initiative").map(k => [k, skillName(k)]).sort((a, b) => a[1].localeCompare(b[1])), costs = R().costs.map(c => [c, T(`cost.${c}`)]);
    const hows = [...R().difficulties.map(h => [h, `${T(`how.${h}`)} (${C.challengeDc(ch.cl, h)})`]), ["dc", T("ownDc")], ...(foe ? [...["will", "fortitude", "reflex"].map(h => [h, T("versus", { what: game.i18n.localize(`SAGA.Defense.${h}`) })]), ["roll", T("versusSkill")]] : [])];
    const foePick = key => `<button type="button" class="saga-chip act${stage.fx[key].foe ? " on" : ""}" data-foe-pick="${key}"><span>${esc(stage.fx[key].foe?.name ?? T("pickFoe"))}</span></button>`;
    const cost = (path, c) => `${pick(`${path}.cost`, costs, c.cost)}${(c.cost === "damage") ? text(`${path}.dice`, c.dice, "2d6", "class=\"n\"") : ""}`;
    const F = (k, x) => ({
      antagonist: () => `${foePick(k)}${x.foe ? pick(`fx.${k}.skill`, [["", T("bonusOf")], ...skills], x.skill) : ""}${(x.foe && x.skill) ? "" : num(`fx.${k}.bonus`, x.bonus, 0, 60)}${pick(`fx.${k}.how`, hows.slice(0, 5), x.how)}`,
      opposed: () => foePick(k), second: () => cost(`fx.${k}`, x).replace(/<option value="none".*?<\/option>/, ""),
      degenerating: () => `<small>${esc(T("until"))}</small>${pick(`fx.${k}.until`, R().difficulties.slice(1).map(h => [h, T(`how.${h}`)]), x.until)}`,
      degreesFail: () => `${text(`fx.${k}.line`, x.line, T("priceLine"))}${cost(`fx.${k}`, x)}${(x.cost !== "none") ? pick(`fx.${k}.whom`, [["actor", T("whoFailed")], ["all", T("everyone")]], x.whom) : ""}`,
      degreesWin: () => `<small>${esc(T("every"))}</small>${num(`fx.${k}.every`, x.every, 1, 11)}${text(`fx.${k}.line`, x.line, T("gainLine"))}`,
      restricted: () => `<small>${esc(T("perHero"))}</small>${num(`fx.${k}.hero`, x.hero, 0, 9)}<small>${esc(T("perParty"))}</small>${num(`fx.${k}.party`, x.party, 0, 9)}${chip(x.closes, "data-closes", esc(T("closes")))}<div class="chips">${x.barred.map(b => chip(true, `data-unbar="${b}"`, `${esc(skillName(b))} <i class="fa-solid fa-xmark" inert></i>`)).join("")}${pick("bar", [["", T("bar")], ...skills.filter(s => !x.barred.includes(s[0]))], "")}</div>`,
      containment: () => text(`fx.${k}.every`, x.every, T("roundIs")), timed: () => `${num(`fx.${k}.rounds`, x.rounds, 1, 30)}<small>${esc(T("rounds"))}</small>${text(`fx.${k}.line`, x.line, T("whyHurry"))}`
    })[k]?.() ?? "";
    return `<div class="enc"><div class="left">
      <div class="chips tabs">${st.list.filter(e => (e.id === ch.id) || touched(e)).map(e => chip(e.id === ch.id, `data-pick="${e.id}"`, esc(e.name || T("unnamed")))).join("")}${chip(false, "data-new", esc(T("new")), " act")}${chip(false, "data-ready", esc(T("ready")), " act")}</div>
      <div class="nameline">${text("name", ch.name, T("name"))}
        <button type="button" class="fold" data-copy aria-label="${esc(T("copy"))}" data-tooltip="${esc(T("copy"))}"><i class="fa-solid fa-copy" inert></i></button><button type="button" class="fold" data-del aria-label="${esc(T("remove"))}" data-tooltip="${esc(T("remove"))}"><i class="fa-solid fa-trash" inert></i></button></div>
      <div class="chips"><small>${esc(T("cl"))}</small>${num("cl", ch.cl, 1, 20)}<span class="gap"></span>${R().successes.map((n, i) => chip(ch.need === n, `data-need="${n}"`, `${esc(T(`length.${i}`))} <small>${esc(T("needs", { n }))}</small>`)).join("")}</div>
      <h4>${esc(T("scenes"))}</h4><div class="chips">${ch.stages.map((s, i) => chip(i === this.at, `data-stage="${i}"`, esc(s.title || (i ? T("scene", { n: i + 1 }) : T("opening"))))).join("")}${chip(false, `data-stage-new data-tooltip="${esc(T("addSceneTip"))}"`, esc(T("addScene")), " act")}</div>
      ${this.at ? `<div class="line"><small>${esc(T("takesOver"))}</small>${num("from.won", stage.from.won, 0, 11)}<small>${esc(T("orAfter"))}</small>${num("from.lost", stage.from.lost, 0, 11)}<small>${esc(T("failuresWord"))}</small><button type="button" class="fold" data-stage-del aria-label="${esc(T("dropScene"))}" data-tooltip="${esc(T("dropScene"))}"><i class="fa-solid fa-trash" inert></i></button></div>` : ""}
      ${(ch.stages.length > 1) ? text("stage.title", stage.title, T("sceneTitle")) : ""}${text("stage.goal", stage.goal, T("goal"))}${area("stage.text", stage.text, T("sceneText"), 3)}
      <h4>${esc(T("pictures"))}</h4><div class="reel">${ch.pics.map((p, i) => `<span><button type="button" class="${(stage.img ? (stage.img === p) : (!this.at && !i)) ? "on" : ""}" data-pic="${i}" data-tooltip="${esc(T("opensWith"))}"><img src="${esc(p)}" alt=""></button><button type="button" class="fold" data-pic-del="${i}" aria-label="${esc(T("remove"))}"><i class="fa-solid fa-xmark" inert></i></button></span>`).join("")}${chip(false, "data-pic-new", esc(T("addPic")), " act")}</div>
      <h4>${esc(T("ways"))}</h4><ul class="skills">${stage.skills.map((s, i) => `<li data-skill="${i}">${pick("skill", skills, s.skill)}${pick("how", hows, s.how)}${(s.how === "dc") ? num("dc", s.dc, 0, 80) : (s.how === "roll") ? pick("vs", [["", "–"], ...skills], s.vs) : ""}${text("line", s.line, T("wayLine"))}<button type="button" class="fold" data-skill-del aria-label="${esc(T("remove"))}"><i class="fa-solid fa-xmark" inert></i></button></li>`).join("")}</ul><div class="chips">${chip(false, "data-skill-new", esc(T("addWay")), " act")}</div>
      <h4>${esc(T("twists"))}</h4><div class="chips">${Object.keys(R().fx).map(k => chip(k in stage.fx, `data-fx="${k}" data-tooltip="${esc(`${T(`fx.${k}.tip`)} ${T(`fx.${k}.use`)}`)}"`, esc(T(`fx.${k}.name`)))).join("")}</div>
      <ul class="fxset">${Object.entries(stage.fx).map(([k, x]) => { const f = F(k, x); return f ? `<li><b>${esc(T(`fx.${k}.name`))}</b><div class="line">${f}</div></li>` : ""; }).join("")}</ul></div>
      <div class="right"><h4>${esc(T("crew"))}</h4><div class="chips party">${this.#everyone(st).map(a => chip(!st.out.includes(a.id), `data-hero="${a.id}"`, esc(a.name))).join("")}${chip(false, "data-add-hero", esc(T("addHero")), " act")}</div>
      <h4>${esc(T("chances"))}</h4><div class="toll">${heroes.length ? "" : `<p class="none">${esc(T("noHeroes"))}</p>`}</div>
      <h4>${esc(T("ifWon"))}</h4>${area("win.text", ch.win.text, T("winText"))}
      <h4>${esc(T("ifLost"))}</h4>${area("lose.text", ch.lose.text, T("loseText"))}<div class="line"><small>${esc(T("everyonePaying"))}</small>${cost("lose", ch.lose)}</div>${fights.length ? `<div class="line"><small>${esc(T("fightAfter"))}</small>${pick("lose.fight", [["", T("noFight")], ...fights.map(e => [e.id, e.name || game.i18n.localize("SAGA.Encounter.unnamed")])], ch.lose.fight)}</div>` : ""}
      ${xp ? `<p class="fine">${esc(T("worth", { xp: xp.toLocaleString(game.i18n.lang), each: Math.floor(xp / Math.max(1, heroes.length)).toLocaleString(game.i18n.lang) }))}</p>` : ch.lose.fight ? `<p class="fine">${esc(T("fightXp"))}</p>` : ""}
      <h4>${esc(T("playersSee"))}</h4><div class="chips">${chip(!ch.secret, "data-open-game", esc(T("openGame")))}${chip(ch.secret, "data-secret", esc(T("secret")))}</div>${ch.secret ? "" : `<div class="chips"><small>${esc(T("andThere"))}</small>${["count", "fx", "dc"].map(k => chip(ch.shows[k], `data-show="${k}"`, esc(T(`shows.${k}`)))).join("")}</div>`}
      <button type="button" class="primary start" data-start>${esc(T("start"))}</button></div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const tops = [".left", ".right"].map(s => content.querySelector(s)?.scrollTop ?? 0), was = content.contains(document.activeElement) ? document.activeElement : null, where = was?.dataset?.f ? [was.dataset.f, was.closest("[data-skill]")?.dataset.skill] : null;
    content.innerHTML = result;
    [".left", ".right"].forEach((s, i) => { const el = content.querySelector(s); if ( el ) el.scrollTop = tops[i]; });
    if ( where ) content.querySelector(`${where[1] ? `[data-skill="${where[1]}"] ` : ""}[data-f="${where[0]}"]`)?.focus();
    const on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el))), pickFrom = async (...a) => (await import("./picker.mjs")).pickFrom(...a);
    on("[data-f]", el => {
      const path = el.dataset.f, value = (el.type === "number") ? Math.clamp(Math.round(Number(el.value)) || 0, Number(el.min), Number(el.max)) : el.value.trim(), li = el.closest("[data-skill]");
      this.#change((ch, stage) => {
        if ( path === "bar" ) { if ( value ) stage.fx.restricted.barred.push(value); return; }
        const [root, rest] = li ? [stage.skills[Number(li.dataset.skill)], path] : path.startsWith("stage.") ? [stage, path.slice(6)] : /^(fx|from)\./.test(path) ? [stage, path] : [ch, path];
        foundry.utils.setProperty(root, rest, value);
      }, (el.tagName === "SELECT") || (el.type === "number") || ["name", "stage.title"].includes(path));
    }, "change");
    on("[data-pick]", el => { this.at = 0; this.chosen = true; this.#change((c, s, st) => { st.now = el.dataset.pick; }); });
    const add = make => { this.at = 0; this.chosen = true; return this.#change((c, s, st) => { const n = make(c, st); st.list = st.list.filter(touched); st.list.push(n); st.now = n.id; }); };
    on("[data-new]", () => add((c, st) => wholeChallenge({}, this.#level(st))));
    on("[data-copy]", () => add(c => ({ ...clone(c), id: foundry.utils.randomID(8), name: T("copyOf", { name: c.name || T("unnamed") }) })));
    on("[data-ready]", async () => { const got = await pickFrom(READY.map((r, i) => ({ id: String(i), name: r.name, img: "icons/svg/clockwork.svg", words: `${T("needs", { n: r.need })} · ${r.stages[0].goal}` })), { title: T("ready") }); if ( got ) add((c, st) => wholeChallenge(READY[Number(got.id)], this.#level(st))); });
    on("[data-del]", async () => {
      const st = this.#state, ch = st.list.find(e => e.id === st.now);
      if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: T("remove") }, content: `<p>${esc(ch.name || T("unnamed"))}</p>`, rejectClose: false })) ) return;
      this.at = 0; this.chosen = false; this.#change((c, s, now) => { now.list = now.list.filter(e => e.id !== ch.id); });
    });
    on("[data-pic-new]", () => pickPicture(path => this.#change(ch => { if ( !ch.pics.includes(path) ) ch.pics.push(path); })));
    on("[data-pic]", el => this.#change((ch, stage) => { const p = ch.pics[Number(el.dataset.pic)]; stage.img = (stage.img === p) ? "" : p; }));
    on("[data-pic-del]", el => this.#change(ch => { const [p] = ch.pics.splice(Number(el.dataset.picDel), 1); for ( const s of ch.stages ) if ( s.img === p ) s.img = ""; }));
    on("[data-need]", el => this.#change(ch => { ch.need = Number(el.dataset.need); }));
    on("[data-stage]", el => { this.at = Number(el.dataset.stage); this.render(); });
    on("[data-stage-new]", () => this.#change(ch => { const last = ch.stages.at(-1); ch.stages.push(stageOf({ from: { won: Math.min(ch.need - 1, (last.from.won || 0) + 3), lost: 0 }, skills: clone(last.skills), fx: clone(last.fx) })); this.at = ch.stages.length - 1; }));
    on("[data-stage-del]", () => this.#change(ch => { ch.stages.splice(this.at, 1); this.at--; }));
    on("[data-skill-new]", () => this.#change((ch, stage) => { stage.skills.push({ skill: Object.keys(SAGA.skills).find(k => (k !== "initiative") && !stage.skills.some(s => s.skill === k)) ?? "perception", how: "medium", vs: "", dc: 0, line: "" }); }));
    on("[data-skill-del]", el => this.#change((ch, stage) => { stage.skills.splice(Number(el.closest("[data-skill]").dataset.skill), 1); }));
    const flip = (stage, k) => { if ( k in stage.fx ) delete stage.fx[k]; else stage.fx[k] = clone(R().fx[k]); };
    on("[data-fx]", el => this.#change((ch, stage) => { const k = el.dataset.fx, foe = foeOf(stage.fx); flip(stage, k); if ( foe && stage.fx[k] && ("foe" in stage.fx[k]) ) stage.fx[k].foe = foe; }));
    on("[data-closes]", () => this.#change((ch, stage) => { stage.fx.restricted.closes = !stage.fx.restricted.closes; }));
    on("[data-unbar]", el => this.#change((ch, stage) => { stage.fx.restricted.barred = stage.fx.restricted.barred.filter(b => b !== el.dataset.unbar); }));
    on("[data-foe-pick]", async el => {
      const list = game.actors.filter(a => a.system.skills).map(a => ({ id: a.uuid, name: a.name, img: a.img }));
      for ( const p of game.packs ) if ( p.documentName === "Actor" ) for ( const e of await p.getIndex({ fields: ["img"] }) ) if ( ["npc", "character"].includes(e.type) ) list.push({ id: e.uuid, name: e.name, img: e.img });
      const got = await pickFrom(list, { title: T("pickFoe") });
      if ( got ) this.#change((ch, stage) => { for ( const k of ["antagonist", "opposed"] ) if ( stage.fx[k] && ((k === el.dataset.foePick) || !stage.fx[k].foe) ) stage.fx[k].foe = { uuid: got.id, name: got.name }; });
    });
    on("[data-hero]", el => this.#change((c, s, st) => { const id = el.dataset.hero; st.out = st.out.includes(id) ? st.out.filter(x => x !== id) : [...st.out, id]; }));
    on("[data-add-hero]", async () => { const got = await pickFrom(game.actors.filter(a => a.system.skills).map(a => ({ id: a.uuid, name: a.name, img: a.img })), { title: T("addHero") }); if ( got ) this.#change((c, s, st) => { st.out = st.out.filter(x => x !== fromUuidSync(got.id).id); if ( !st.more.includes(got.id) ) st.more.push(got.id); }); });
    on("[data-show]", el => this.#change(ch => { ch.shows[el.dataset.show] = !ch.shows[el.dataset.show]; }));
    on("[data-secret]", () => this.#change(ch => { ch.secret = true; }));
    on("[data-open-game]", () => this.#change(ch => { ch.secret = false; }));
    on("[data-start]", async () => { await this.#busy; const st = this.#state, was = running()?.id; await begin(st.list.find(e => e.id === st.now), this.#heroes(st)); if ( running() && (running().id !== was) ) this.close(); });
    content.querySelector(".toll")?.addEventListener("click", event => { const k = event.target.closest("[data-try]")?.dataset.try; if ( k ) this.#change((ch, stage) => { const has = k in stage.fx; for ( const s of ch.stages ) s.fx = fxWith(s.fx, k, !has); }); });
    this.#soon();
  }

  #soon() { clearTimeout(this.#timer); this.#timer = setTimeout(() => this.#forecast(), 150); }

  /** The challenge played through by the party as they are, doing what they are best at; and what each twist would make of it. */
  async #forecast() {
    const run = ++this.#run, st = this.#state, ch = st.list.find(e => e.id === st.now), heroes = this.#heroes(st).map(heroFor), box = () => this.element?.querySelector(".toll");
    if ( !heroes.length || !box() ) return;
    const known = new Map();
    for ( const s of ch.stages ) for ( const row of s.skills ) if ( ["will", "fortitude", "reflex", "roll"].includes(row.how) ) known.set(row, await foeDc(foeOf(s.fx), row.how, row.vs, { dice: false }));
    for ( const s of ch.stages ) { const a = s.fx.antagonist, foe = (a?.foe && a.skill) ? await fromUuid(a.foe.uuid).catch(() => null) : null; if ( foe ) a.bonus = foe.system.skills?.[a.skill]?.total ?? a.bonus; }
    const play = c => C.odds(c, heroes, { against: row => known.get(row) ?? 0 }), pct = x => Math.round(x * 100), o = play(ch), out = [], stage = ch.stages[this.at];
    for ( const k of TRY ) {
      const has = k in stage.fx;
      out.push([k, has, play({ ...ch, stages: ch.stages.map(s => ({ ...s, fx: fxWith(s.fx, k, !has) })) }).win]);
      await new Promise(done => setTimeout(done));
      if ( (run !== this.#run) || !box() ) return;
    }
    const says = (o.win >= 0.9) ? "sure" : (o.win >= 0.7) ? "good" : (o.win >= 0.45) ? "even" : "hard";
    box().innerHTML = `<p class="says ${(says === "hard") ? "heavy" : ""}">${esc(T(`odds.${says}`))}</p><div class="tiles"><div><b>${pct(o.win)}%</b><small>${esc(T("toWin"))}</small></div><div><b>${o.lost.toFixed(1)}</b><small>${esc(T("onTheWay"))}</small></div><div><b>${o.force.toFixed(1)}</b><small>${esc(T("forceSpent"))}</small></div>${(o.paid >= 0.05) ? `<div><b>${o.paid.toFixed(1)}</b><small>${esc(T("sacrifices"))}</small></div>` : `<div><b>${Math.round(o.rounds)}</b><small>${esc(T("rounds"))}</small></div>`}</div>
      <ul class="each">${o.best.map(b => `<li><span>${esc(b.name)}</span><span class="best">${esc(b.skill ? skillName(b.skill) : "–")}</span><em>${pct(b.chance)}%</em></li>`).join("")}</ul>
      <p class="fine">${esc(T("changeIt"))}</p><div class="chips">${out.map(([k, has, win]) => chip(has, `data-try="${k}" data-tooltip="${esc(T(has ? "without" : "with", { n: pct(win) }))}"`, `${esc(T(`fx.${k}.name`))} <small>${pct(win)}%</small>`)).join("")}</div>`;
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); this.#run++; app = null; }
}

let app = null;
export function openChallenges() { if ( !game.user.isGM ) return null; app ??= new ChallengeBuilder(); app.render({ force: true }); return app; }

export function registerChallenges() {
  game.settings.register(ID, "challenges", { scope: "world", config: false, type: Object, default: {} });
  registerRuns();
  addTool("sagaChallenge", { group: "encounter", title: "SAGA.Challenge.builder", icon: "saga-art saga-art-challenge", gm: true, open: () => openChallenges() });
}
