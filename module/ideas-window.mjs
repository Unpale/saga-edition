/**
 * Adventure Ideas, the GM's window: jobs, bounties, contacts, docking bays and the law; worlds, beasts and hazards; missions and the battle they are part of.
 *
 *     Everything is rolled at once and can then be changed a line at a time, or picked. What is kept goes to the journal, where the GM may show it; a beast becomes a
 *     character sheet and a hazard an item. The battle and the docking bay the heroes' ships are in are kept in the setting "ideas": { battle, port }.
 */
import { SAGA } from "./config.mjs";
import { addTool } from "./toolbar.mjs";
import * as I from "./ideas.mjs";
import { JOBS, CRIMES, WANTED, FAVORS, BAY, LAW, COURT, WATCH, WORLD, BEASTS, NATURAL, HABITAT, QUALITIES, BEAST_FEATS, BEAST_SKILLS, MISSIONS } from "./ideas-data.mjs";

const ID = "saga-edition", G = (key, data) => data ? game.i18n.format(`SAGA.Ideas.${key}`, data) : game.i18n.localize(`SAGA.Ideas.${key}`), L = key => game.i18n.localize(key);
const esc = text => foundry.utils.escapeHTML(String(text ?? "")), num = n => n.toLocaleString("en-US"), signed = n => `${(n < 0) ? "−" : "+"}${Math.abs(n)}`;
const chip = (on, attrs, label, cls = "") => `<button type="button" class="saga-chip${on ? " on" : ""}${cls}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span></button>`;
const act = (what, label, icon = "") => `<button type="button" class="saga-chip act" data-do="${what}">${icon ? `<i class="fa-solid ${icon}" inert></i> ` : ""}<span>${esc(label)}</span></button>`;
const again = (what, tip) => `<button type="button" class="fold" data-do="${what}" aria-label="${esc(G("rollAgain", { what: tip }))}" data-tooltip="${esc(G("rollAgain", { what: tip }))}"><i class="fa-solid fa-dice-d20" inert></i></button>`;
const bin = (what, tip) => `<button type="button" class="fold" data-do="${what}" aria-label="${esc(tip)}" data-tooltip="${esc(tip)}"><i class="fa-solid fa-trash" inert></i></button>`;
const select = (path, options, now) => `<select data-set="${path}">${options.map(([v, l]) => `<option value="${esc(v)}"${(String(v) === String(now)) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
const number = (path, value, min, max) => `<input type="number" class="n" data-set="${path}" value="${value}" min="${min}" max="${max}">`;
const text = (path, value, hint) => `<input type="text" data-set="${path}" value="${esc(value)}" placeholder="${esc(hint)}">`;
const line = (label, inner) => `<div class="row"><label>${esc(label)}</label><div class="line">${inner}</div></div>`;
const tiles = list => `<div class="tiles">${list.map(([v, l]) => `<div><b>${esc(v)}</b><small>${esc(l)}</small></div>`).join("")}</div>`;
const skillName = k => (k === "knowledge") ? G("anyKnowledge") : L(`SAGA.Skill.${k}`);

const kept = () => ({ battle: { name: "", missions: [], won: "", lost: "", even: "" }, port: null, ...foundry.utils.deepClone(game.settings.get(ID, "ideas") ?? {}) });
/** The docking bay the heroes' ships are in, with what it charges. Null: none in particular. */
export const portNow = () => game.settings.get(ID, "ideas")?.port ?? null;

const TABS = { fringe: ["job", "bounty", "contact", "bay", "law"], worlds: ["world", "beast", "hazard"], war: ["mission", "battle"] };
const heroes = () => game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner);
const party = () => { const h = heroes(); return h.length ? Math.max(1, Math.round(h.reduce((n, a) => n + (a.system.heroicLevel || a.system.level || 1), 0) / h.length)) : 1; };

class IdeasWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-ideas", classes: ["saga", "saga-attack", "saga-encounter", "saga-ideas"], tag: "div", window: { icon: "fa-solid fa-lightbulb", resizable: true, title: "SAGA.Ideas.title" }, position: { width: 760, height: 720 } };

  tab = "job";
  /** What is on the table: each kind of idea, as it was last rolled or changed. */
  s = (() => { const cl = party(); return { cl, hold: 100, job: I.rollJob(), bounties: [1, 2, 3].map(() => I.rollBounty(cl)), contact: { name: "", ...I.rollContact() }, bay: { name: "", ...I.rollBay() },
    law: { rank: "minorMisdemeanor", priors: 0, how: "convicted", persuasion: "", bureaucracy: "", defense: 15, evidence: 0, again: 0, watch: "usual", came: "" }, trial: null, start: 2,
    world: { name: "", ...I.rollWorld() }, beast: I.rollBeast(cl), hazard: { name: "", cl, made: false, trigger: "", defense: "reflex", type: "bludgeoning", die: 6, steps: 0, persistent: false, prone: false, half: true, radius: 0, recurs: "", skills: [{ skill: "perception", how: "medium", text: G("hazard.notices"), ends: false }] }, mission: I.rollMission() }; })();
  #busy = Promise.resolve();

  /* ---- What each tab shows ---- */

  #job() {
    const { job, cl } = this.s, j = JOBS[job.kind], p = I.jobPay(job, cl), n = Math.max(1, heroes().length), how = h => `<small class="how">${esc(L(`SAGA.Challenge.how.${h}`))}</small>`;
    return `${line(G("job.kind"), select("job.kind", Object.entries(JOBS).map(([k, x]) => [k, x.name]), job.kind) + again("job", G("job.kind")))}
      <p class="says">${esc(j.text)}</p>
      ${line(G("cl"), number("cl", cl, 1, 20))}
      <h4>${esc(G("job.aim"))}</h4><ul class="picks">${j.aims.map(([h, t], i) => `<li>${chip(i === job.aim, `data-aim="${i}"`, I.fill(t, cl))}${how(h)}</li>`).join("")}</ul>
      <h4>${esc(G("job.snags"))}</h4><ul class="picks">${j.snags.map(([h, t, space], i) => `<li>${chip(job.snags.includes(i), `data-snag="${i}"`, I.fill(t, cl))}${how(h)}${(space && job.snags.includes(i)) ? act(`space.${space}`, G("job.rollSpace"), "fa-dice-d20") : ""}</li>`).join("")}</ul>
      ${j.cargo ? `<h4>${esc(G("job.cargo"))} ${again("cargo", G("job.cargo"))}</h4>${line(G("job.hold"), number("hold", this.s.hold, 0, 100000))}<p>${esc(job.cargo.map(([w, t]) => G("job.tons", { what: w, n: num(t) })).join(", ") || G("job.empty"))}</p>` : ""}
      <h4>${esc(G("job.pay"))}</h4>${tiles([...(p.ransom ? [[num(p.ransom), G("job.ransom")]] : []), [num(p.pay), p.ransom ? G("job.cut", { n: Math.round(j.cut * 100) }) : G("job.together")], [num(Math.floor(p.pay / n)), G("job.each")], [num(p.xp), G("job.xp")]])}
      <footer>${act("keep", G("keep"), "fa-book")}<button type="button" class="primary" data-do="job">${esc(G("job.roll"))}</button></footer>`;
  }

  #bounty() {
    return `<ul class="board">${this.s.bounties.map((b, i) => `<li>${select(`bounties.${i}.crime`, CRIMES.map(c => [c[1], c[1]]), b.crime)}${select(`bounties.${i}.like`, [...WANTED.filter(w => w[1]).map(w => [w[1], w[1]]), ["", G("bounty.special")]], b.like)}
        <input type="number" class="n wide" data-set="bounties.${i}.reward" value="${b.reward}" min="0" max="10000000" aria-label="${esc(G("bounty.reward"))}">${b.like ? `<button type="button" class="fold" data-do="open.${i}" aria-label="${esc(G("bounty.open"))}" data-tooltip="${esc(G("bounty.open"))}"><i class="fa-solid fa-id-card" inert></i></button>` : ""}${again(`bounty.${i}`, G("bounty.one"))}${bin(`unbounty.${i}`, G("bounty.remove"))}</li>`).join("") || `<li class="none">${esc(G("bounty.none"))}</li>`}</ul>
      <div class="chips">${act("bounty", G("bounty.add"), "fa-plus")}</div>
      <h4>${esc(G("bounty.trail"))}</h4><ul class="plain">${["where", "planet", "address", "hiding", "jump", "permit"].map(k => `<li>${esc(G(`bounty.${k}`))}</li>`).join("")}</ul>
      <footer>${act("keep", G("keep"), "fa-book")}<button type="button" class="primary" data-do="bounties">${esc(G("bounty.roll"))}</button></footer>`;
  }

  #contact() {
    const c = this.s.contact, o = I.contactOf(c, this.s.cl), asks = c.ally ? G("contact.free") : o.refuses ? G("contact.refuses") : o.favor ? G(`contact.${o.favor}`) : num(o.fee);
    return `${text("contact.name", c.name, G("contact.name"))}
      <div class="chips">${chip(!c.ally, 'data-ally=""', G("contact.contact"))}${chip(c.ally, 'data-ally="1"', G("contact.ally"))}</div>
      ${line(G("heroLevel"), number("cl", this.s.cl, 1, 20))}
      ${line(G("contact.level"), select("contact.level", [-3, -2, -1, 0, 1, 2, 3].map(n => [n, n ? G((n < 0) ? "contact.below" : "contact.above", { n: Math.abs(n) }) : G("contact.same")]), c.level) + again("contact.level", G("contact.level")))}
      ${line(G("contact.key"), select("contact.key", [0, 1, 2, 3, 4].map(n => [n, signed(n)]), c.key) + again("contact.key", G("contact.key")))}
      ${line(G("contact.more"), select("contact.more", [0, 2].map(n => [n, signed(n)]), c.more) + again("contact.more", G("contact.more")))}
      ${line(G("contact.feels"), select("contact.attitude", COURT.map(k => [k, L(`SAGA.Attitude.${k}`)]), c.attitude) + again("contact.attitude", G("contact.feels")))}
      ${line(G("contact.skill"), select("contact.skill", FAVORS.map(k => [k, skillName(k)]), c.skill) + again("contact.skill", G("contact.skill")))}
      ${tiles([[o.level, G("contact.theirLevel")], [signed(o.check), skillName(c.skill)], [num(o.lends), G("contact.lends")], [asks, G("contact.asks")]])}
      <footer>${act("keep", G("keep"), "fa-book")}<button type="button" class="primary" data-do="contact">${esc(G("contact.roll"))}</button></footer>`;
  }

  #bay() {
    const b = this.s.bay, p = I.bayPrices(b), port = portNow(), none = { fuel: "fuel", food: "supplies", mechanic: "maintenance" };
    return `${text("bay.name", b.name, G("bay.name"))}
      ${Object.keys(BAY).map(k => `${line(G(`bay.${k}`), select(`bay.${k}`, BAY[k].map(([, x], i) => [i, x.q]), b[k]) + again(`bay.${k}`, G(`bay.${k}`)))}<p class="under">${esc(BAY[k][b[k]][1].text)}${p.out.includes(none[k]) ? ` <b class="warn">${esc(G("bay.out"))}</b>` : ""}</p>`).join("")}
      ${tiles([[p.docking, G("bay.day")], [p.storage, G("bay.month")], [p.fuel, G("bay.fuelDay")], [p.supplies, G("bay.foodDay")], [p.maintenance, G("bay.service")]])}
      ${SAGA.options.shipUpkeep ? `<div class="chips">${act("dock", G("bay.dock"), "fa-anchor")}${port ? `<small>${esc(G("bay.docked", { name: port.name || G("bay.unnamed") }))}</small>${act("newday", G("bay.newDay"), "fa-sun")}${act("undock", G("bay.leave"))}` : ""}</div>` : ""}
      <footer>${act("keep", G("keep"), "fa-book")}<button type="button" class="primary" data-do="bay">${esc(G("bay.roll"))}</button></footer>`;
  }

  #law() {
    const l = this.s.law, t = this.s.trial, out = I.sentence(l), dc = I.pleaDc(l.rank, l.priors), checks = (k, d) => line(G(`law.${k}`, { dc: d }), `<div class="chips">${["", "made", "well"].map(v => chip(l[k] === v, `data-check="${k}.${v}"`, G(`law.check.${v || "none"}`))).join("")}</div>`);
    const time = !out.time ? G("law.noJail") : (out.time === "life") ? G("law.life") : G(`law.${out.time[1]}${(out.time[0] === 1) ? "" : "s"}`, { n: out.time[0] });
    return `<h4>${esc(G("law.crime"))}</h4><div class="chips">${Object.entries(LAW).map(([k, x]) => chip(l.rank === k, `data-rank="${k}"`, x.name)).join("")}</div><p class="fine">${esc(LAW[l.rank].what.join(" · "))}</p>
      ${line(G("law.priors"), `<div class="chips">${[0, 1, 2].map(n => chip(l.priors === n, `data-priors="${n}"`, G(`law.prior.${n}`))).join("")}</div>`)}
      <h4>${esc(G("law.arrival"))}</h4>${line(G("law.watch"), `<div class="chips">${Object.keys(WATCH).map(k => chip(l.watch === k, `data-watch="${k}"`, G(`law.watched.${k}`))).join("")}</div>`)}<div class="chips">${act("patrol", G("law.patrol"))}${act("units", G("law.units"))}${act("crisis", G("law.crisis"))}</div>${l.came ? `<p class="says">${esc(l.came)}</p>` : ""}
      <h4>${esc(G("law.trial"))}</h4>
      ${line(G("law.court"), t ? `<b>${esc(L(`SAGA.Attitude.${COURT[t.at]}`))}</b>` : select("start", COURT.slice(1, 4).map((k, i) => [i + 1, L(`SAGA.Attitude.${k}`)]), this.s.start))}
      ${t?.verdict ? "" : line(G("law.defense"), `${number("law.defense", l.defense, 0, 80)}<small>${esc(G("law.evidence"))}</small>${number("law.evidence", l.evidence, -20, 20)}<small>${esc(G("law.retrials"))}</small>${number("law.again", l.again, 0, 5)}${act("hear", G("law.hear", { bonus: signed(I.prosecutor(l.rank, l.again) + l.evidence) }), "fa-gavel")}`)}
      ${t ? `<ul class="plain">${t.log.map((h, i) => `<li>${esc(G("law.heard", { n: i + 1, defense: h.defense, prosecution: h.prosecution, to: L(`SAGA.Attitude.${h.to}`), time: G(`law.takes.${I.hearingTakes(i + 1)}`) }))}</li>`).join("")}</ul>${t.verdict ? `<p class="says">${esc(G(`law.verdict.${t.verdict}`))}</p>` : ""}<div class="chips">${act("retrial", G("law.newTrial"))}</div>` : ""}
      <h4>${esc(G("law.sentence"))}</h4><div class="chips">${["convicted", "guilty", "minimum"].map(k => chip(l.how === k, `data-how="${k}"`, G(`law.how.${k}`))).join("")}</div>
      ${(l.how === "minimum") ? "" : checks("persuasion", dc) + checks("bureaucracy", 25)}
      ${tiles([[num(out.fine), G("law.fine")], [time, G("law.time")]])}${(out.jail !== null) ? `<p class="fine">${esc(G("law.orElse", { fine: num(out.jail) }))}</p>` : ""}`;
  }

  #world() {
    const w = this.s.world;
    return `${text("world.name", w.name, G("world.name"))}
      ${Object.entries(WORLD).filter(([k]) => I.asked(w, k)).map(([k, x]) => line(x.name, select(`world.${k}`, x.rows.map((r, i) => [i, r[1]]), w[k]) + again(`world.${k}`, x.name)) + (((k === "moons") && (w.type === 3)) ? `<p class="under">${esc(G("world.giant"))}</p>` : "")).join("")}
      <footer>${act("keep", G("keep"), "fa-book")}<button type="button" class="primary" data-do="world">${esc(G("world.roll"))}</button></footer>`;
  }

  #beast() {
    const b = this.s.beast, a = new foundry.documents.Actor.implementation(I.beastData(b, this.made ?? [])), s = a.system, blade = b.weapons[0], bonus = s.bab + Math.max(s.abilities.str.mod, b.feats.includes("Weapon Finesse") ? s.abilities.dex.mod : -9), L2 = k => L(`SAGA.Defense.${k}`);
    return `${text("beast.name", b.name, G("beast.name"))}
      ${line(G("beast.level"), number("beast.level", b.level, 1, 20))}
      ${line(G("beast.size"), select("beast.size", Object.keys(BEASTS).map(k => [k, L(`SAGA.Size.${k}`)]), b.size))}
      ${line(G("beast.habitat"), select("beast.habitat", Object.keys(HABITAT).map(k => [k, k || G("beast.anywhere")]), b.habitat))}
      ${line(G("beast.move"), select("beast.move", [["", G("beast.onFoot")], ...["climb", "fly", "swim"].map(k => [k, L(`SAGA.SpeedMode.${k}`)])], b.move))}
      ${line(G("beast.sense"), select("beast.sense", ["", "lowLightVision", "darkvision", "heatSense", "motionVision", "limitedVision"].map(k => [k, k ? L(`SAGA.Sense.${k}`) : G("beast.ordinary")]), b.sense))}
      ${line(G("beast.armor"), number("beast.armor", b.armor, 0, b.level))}
      ${line(G("beast.skill"), select("beast.skill", BEAST_SKILLS.map(k => [k, skillName(k)]), b.skill))}
      <h4>${esc(G("beast.weapons"))}</h4><div class="chips">${Object.entries(NATURAL).map(([w, [d]]) => chip(b.weapons.includes(w), `data-weapon="${w}"`, `${w} ${BEASTS[b.size][d]}`)).join("")}</div>
      <h4>${esc(G("beast.qualities"))}</h4><div class="chips">${Object.keys(QUALITIES).filter(q => I.mayHave(b, q)).map(q => chip(b.qualities.includes(q), `data-quality="${esc(q)}"`, q)).join("")}</div>
      <h4>${esc(G("beast.feats", { n: I.featsAt(b.level) }))}</h4><div class="chips">${Object.keys(BEAST_FEATS).filter(f => b.feats.includes(f) || I.mayLearn(b, f)).map(f => chip(b.feats.includes(f), `data-feat="${esc(f)}"`, f)).join("")}</div>
      ${tiles([[s.cl ?? Math.max(0, b.level - 1), G("cl")], [s.hp.max, L("SAGA.HP")], ...["reflex", "fortitude", "will"].map(k => [s.defenses[k].total, L2(k)]), [s.threshold.total, L("SAGA.Threshold")], ...(blade ? [[signed(bonus), G("beast.hits", { what: blade })]] : [])])}
      <footer>${act("beast", G("beast.roll"), "fa-dice-d20")}<button type="button" class="primary" data-do="makeBeast">${esc(G("beast.make"))}</button></footer>`;
  }

  #hazard() {
    const h = this.s.hazard, n = I.hazardNumbers(h), hows = SAGA.challenge.difficulties, skills = Object.keys(SAGA.skills).filter(k => k !== "initiative").map(k => [k, skillName(k)]).sort((a, b) => a[1].localeCompare(b[1])), flag = (k, label) => chip(h[k], `data-flag="${k}"`, label);
    return `${text("hazard.name", h.name, G("hazard.name"))}
      <div class="chips">${chip(!h.made, 'data-made=""', G("hazard.natural"))}${chip(h.made, 'data-made="1"', G("hazard.artificial"))}</div>
      ${line(G("cl"), number("hazard.cl", h.cl, 1, 20) + ((h.cl > this.s.cl) ? `<small class="warn">${esc(G("hazard.above", { n: this.s.cl }))}</small>` : ""))}
      ${text("hazard.trigger", h.trigger, G("hazard.trigger"))}
      ${line(G("hazard.against"), `<div class="chips">${["reflex", "fortitude", "will"].map(k => chip(h.defense === k, `data-defense="${k}"`, G(`hazard.${k}`))).join("")}</div>`)}
      ${line(G("hazard.steps"), `<div class="chips">${[0, 1, 2].map(k => chip(h.steps === k, `data-steps="${k}"`, k ? `−${k}` : G("hazard.noSteps"))).join("")}${h.steps ? flag("persistent", G("hazard.persistent")) : ""}${flag("prone", G("hazard.prone"))}</div>`)}
      ${n.damage ? line(G("hazard.damage"), select("hazard.type", [["", G("hazard.plain")], ...SAGA.damageTypes.filter(k => k !== "stun").map(k => [k, L(`SAGA.DamageType.${k}`)])], h.type) + `<div class="chips">${[4, 6, 8, 10, 12].map(k => chip(h.die === k, `data-die="${k}"`, `d${k}`)).join("")}${flag("half", G("hazard.half"))}</div>`) : ""}
      ${line(G("hazard.area"), number("hazard.radius", h.radius, 0, 30) + `<small>${esc(G("hazard.areaHint"))}</small>`)}
      ${line(G("hazard.again"), select("hazard.recurs", ["", "turnStart", "initiative", "minute", "hour", "day"].map(k => [k, k ? L(`SAGA.Hazard.recursKind.${k}`) : G("hazard.once")]), h.recurs))}
      <h4>${esc(G("hazard.skills"))}</h4><ul class="board">${h.skills.map((s, i) => `<li>${select(`hazard.skills.${i}.skill`, skills, s.skill)}${select(`hazard.skills.${i}.how`, hows.map(k => [k, `${L(`SAGA.Challenge.how.${k}`)} (${I.fill(`{${k}}`, h.cl)})`]), s.how)}${text(`hazard.skills.${i}.text`, s.text, G("hazard.helps"))}${h.recurs ? chip(s.ends, `data-ends="${i}"`, G("hazard.ends")) : ""}${bin(`unskill.${i}`, G("hazard.unskill"))}</li>`).join("")}</ul><div class="chips">${act("skill", G("hazard.addSkill"), "fa-plus")}</div>
      ${tiles([[signed(n.attack), G("hazard.attack")], [n.damage || "–", G("hazard.damage")], [num(200 * h.cl), G("hazard.xp")]])}
      <footer><button type="button" class="primary" data-do="makeHazard">${esc(G("hazard.make"))}</button></footer>`;
  }

  #mission() {
    const [, what, done] = MISSIONS[this.s.mission];
    return `${line(G("mission.kind"), select("mission", Object.entries(MISSIONS).map(([k, m]) => [k, m[0]]), this.s.mission) + again("mission", G("mission.kind")))}
      <p class="says">${esc(what)}</p><h4>${esc(G("mission.success"))}</h4><p>${esc(done)}</p>
      <footer>${act("enlist", G("mission.add"), "fa-flag")}<button type="button" class="primary" data-do="mission">${esc(G("mission.roll"))}</button></footer>`;
  }

  #battle() {
    const b = kept().battle, st = I.battleStands(b.missions), over = b.missions.length && !st.open;
    return `<input type="text" data-battle="name" value="${esc(b.name)}" placeholder="${esc(G("battle.name"))}">
      <h4>${esc(G("battle.missions"))}</h4><ul class="board">${b.missions.map((m, i) => `<li><input type="text" data-battle="missions.${i}.title" value="${esc(m.title)}" placeholder="${esc(G("battle.mission"))}"><input type="text" class="goal" data-battle="missions.${i}.goal" value="${esc(m.goal)}" placeholder="${esc(G("battle.goal"))}">${["won", "lost"].map(k => chip(m.result === k, `data-result="${i}.${k}"`, G(`battle.${k}`))).join("")}${bin(`unmission.${i}`, G("battle.remove"))}</li>`).join("") || `<li class="none">${esc(G("battle.none"))}</li>`}</ul>
      <div class="chips">${act("newMission", G("battle.add"), "fa-plus")}</div>
      ${tiles([[st.won, G("battle.victory")], [st.lost, G("battle.defeat")], [st.open, G("battle.open")]])}${over ? `<p class="says">${esc(G(`battle.swing.${st.swing}`))}</p>` : ""}
      <h4>${esc(G("battle.outcomes"))}</h4>${["won", "lost", "even"].map(k => `<div class="row"><label>${esc(G(`battle.if.${k}`))}</label><textarea rows="2" data-battle="${k}" placeholder="${esc(G(`battle.hint.${k}`))}">${esc(b[k])}</textarea></div>`).join("")}
      <footer>${act("newBattle", G("battle.new"))}<button type="button" class="primary" data-do="tell"${(over && b[st.swing]) ? "" : " disabled"}>${esc(G("battle.tell"))}</button></footer>`;
  }

  /** @override */
  async _renderHTML() {
    if ( this.tab === "beast" ) this.made = await I.creatureItems(this.s.beast);
    const body = { job: () => this.#job(), bounty: () => this.#bounty(), contact: () => this.#contact(), bay: () => this.#bay(), law: () => this.#law(), world: () => this.#world(), beast: () => this.#beast(), hazard: () => this.#hazard(), mission: () => this.#mission(), battle: () => this.#battle() }[this.tab]();
    return `<nav>${Object.entries(TABS).map(([k, tabs]) => `<div><small>${esc(G(`group.${k}`))}</small><div class="chips">${tabs.map(t => chip(this.tab === t, `data-tab-to="${t}"`, G(`tab.${t}`))).join("")}</div></div>`).join("")}</nav><div class="idea">${body}</div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const box = content.querySelector(".idea"), top = (box?.dataset.tab === this.tab) ? box.scrollTop : 0;
    content.innerHTML = result;
    const now = content.querySelector(".idea"); now.dataset.tab = this.tab; now.scrollTop = top;
    content.onclick = event => { const b = event.target.closest("button"); if ( b && !b.disabled ) this.#press(b.dataset, b); };
    content.onchange = event => {
      const el = event.target, value = (el.type === "number") ? Math.clamp(Math.round(Number(el.value)) || 0, Number(el.min), Number(el.max)) : el.value.trim();
      if ( el.dataset.battle ) return this.#battleChange(b => foundry.utils.setProperty(b, el.dataset.battle, value));
      if ( !el.dataset.set ) return;
      const path = el.dataset.set, was = foundry.utils.getProperty(this.s, path);
      foundry.utils.setProperty(this.s, path, (typeof was === "number") ? Number(value) : value);
      if ( path === "job.kind" ) this.s.job = I.rollJob(value, { hold: this.s.hold });
      if ( path === "hold" ) this.s.job.cargo = I.rollCargo(value);
      if ( path === "beast.habitat" ) Object.assign(this.s.beast, { move: HABITAT[value].move ?? "", sense: HABITAT[value].sense ?? this.s.beast.sense });
      if ( path.startsWith("beast.") ) { this.s.beast.armor = Math.min(this.s.beast.armor, this.s.beast.level); I.settleBeast(this.s.beast); }
      const like = /^bounties\.(\d+)\.like$/.exec(path);
      if ( like ) this.s.bounties[like[1]].reward = WANTED.find(w => w[1] === value)?.[2] || (2000 * this.s.cl);
      if ( /^law\.(evidence|again)$/.test(path) || !["text", "textarea"].includes(el.type) ) this.render();
    };
  }

  #battleChange(fn) { return this.#busy = this.#busy.then(async () => { const st = kept(); fn(st.battle); await game.settings.set(ID, "ideas", st); this.render(); }); }
  async #portChange(port) { const st = kept(); st.port = port; await game.settings.set(ID, "ideas", st); return this.render(); }

  /** A button pressed: something to pick, or something to do. */
  async #press(d, button) {
    const s = this.s, flip = (list, x) => list.includes(x) ? list.filter(y => y !== x) : [...list, x], tidy = () => { s.job.snags.sort((a, b) => a - b); };
    if ( d.tabTo ) { this.tab = d.tabTo; return this.render(); }
    if ( d.aim ) s.job.aim = Number(d.aim);
    else if ( d.snag ) { s.job.snags = flip(s.job.snags, Number(d.snag)); tidy(); }
    else if ( "ally" in d ) s.contact.ally = !!d.ally;
    else if ( d.rank ) s.law.rank = d.rank;
    else if ( d.priors ) s.law.priors = Number(d.priors);
    else if ( d.watch ) s.law.watch = d.watch;
    else if ( d.how ) s.law.how = d.how;
    else if ( d.check ) { const [k, v] = d.check.split("."); s.law[k] = v; }
    else if ( d.weapon ) { s.beast.weapons = flip(s.beast.weapons, d.weapon); if ( s.beast.weapons.length > 3 ) s.beast.weapons.shift(); I.settleBeast(s.beast); }
    else if ( d.quality ) { s.beast.qualities = flip(s.beast.qualities, d.quality); if ( s.beast.qualities.length > 3 ) s.beast.qualities.shift(); }
    else if ( d.feat ) { if ( s.beast.feats.includes(d.feat) ) s.beast.feats = s.beast.feats.filter(f => f !== d.feat); else { while ( s.beast.feats.length >= I.featsAt(s.beast.level) ) s.beast.feats.pop(); s.beast.feats.push(d.feat); } }
    else if ( "made" in d ) s.hazard.made = !!d.made;
    else if ( d.defense ) s.hazard.defense = d.defense;
    else if ( d.steps ) s.hazard.steps = Number(d.steps);
    else if ( d.die ) s.hazard.die = Number(d.die);
    else if ( d.flag ) s.hazard[d.flag] = !s.hazard[d.flag];
    else if ( d.ends ) s.hazard.skills[d.ends].ends = !s.hazard.skills[d.ends].ends;
    else if ( d.result ) { const [i, k] = d.result.split("."); return this.#battleChange(b => { const m = b.missions[i]; m.result = (m.result === k) ? "" : k; }); }
    else if ( d.do ) return this.#do(d.do, button);
    else return;
    return this.render();
  }

  async #do(what, button) {
    const s = this.s, [verb, at] = what.split("."), Chat = foundry.documents.ChatMessage.implementation;
    switch ( verb ) {
      case "job": s.job = I.rollJob("", { hold: s.hold }); break;
      case "cargo": s.job.cargo = I.rollCargo(s.hold); break;
      case "space": { const { spaceHazard } = await import("./vehicle.mjs"); for ( let i = 0; i < Number(at); i++ ) await spaceHazard(); return; }
      case "bounties": s.bounties = s.bounties.length ? s.bounties.map(() => I.rollBounty(s.cl)) : [1, 2, 3].map(() => I.rollBounty(s.cl)); break;
      case "bounty": if ( at ) s.bounties[at] = I.rollBounty(s.cl); else s.bounties.push(I.rollBounty(s.cl)); break;
      case "unbounty": s.bounties.splice(at, 1); break;
      case "open": { const pack = game.packs.get(`${ID}.npcs`), e = (await pack.getIndex()).find(x => x.name === s.bounties[at].like); return e ? (await pack.getDocument(e._id)).sheet.render({ force: true }) : null; }
      case "contact": if ( at ) s.contact[at] = I.rollContact()[at]; else s.contact = { ...I.rollContact(), name: "", ally: s.contact.ally }; break;
      case "bay": if ( at ) s.bay[at] = I.rollBay()[at]; else s.bay = { name: "", ...I.rollBay() }; break;
      case "dock": return this.#portChange({ name: s.bay.name, bay: foundry.utils.deepClone(s.bay), ...I.bayPrices(s.bay) });
      case "undock": return this.#portChange(null);
      case "newday": { const p = portNow(), bay = { ...p.bay, ...I.stockToday() }; return this.#portChange({ ...p, bay, ...I.bayPrices(bay) }); }
      case "patrol": case "units": case "crisis": s.law.came = await this.#lawComes(verb); break;
      case "hear": {
        const r = await new foundry.dice.Roll(`1d20 + ${I.prosecutor(s.law.rank, s.law.again) + s.law.evidence}`).evaluate();
        s.trial = I.hearing(s.trial ?? { at: s.start, still: 0, log: [], verdict: "" }, s.law.defense, r.total);
        if ( s.trial.verdict === "minimum" ) s.law.how = "minimum"; else if ( s.trial.verdict === "guilty" ) s.law.how = "convicted"; else if ( s.trial.verdict === "lesser" ) s.law.how = "minimum";
        break;
      }
      case "retrial": s.trial = null; break;
      case "world": if ( at ) s.world[at] = I.rollWorld()[at]; else s.world = { name: s.world.name, ...I.rollWorld() }; break;
      case "beast": s.beast = { ...I.rollBeast(s.beast.level), name: s.beast.name }; break;
      case "makeBeast": { button.disabled = true; const b = s.beast, a = await foundry.documents.Actor.implementation.create(I.beastData(b, await I.creatureItems(b), b.name || G("beast.unnamed"))); this.render(); return a?.sheet.render({ force: true }); }
      case "skill": s.hazard.skills.push({ skill: "survival", how: "moderate", text: "", ends: false }); break;
      case "unskill": s.hazard.skills.splice(at, 1); break;
      case "makeHazard": { button.disabled = true; const i = await foundry.documents.Item.implementation.create(I.hazardData({ ...s.hazard, name: s.hazard.name || G("hazard.unnamed") })); this.render(); return i?.sheet.render({ force: true }); }
      case "mission": s.mission = I.rollMission(); break;
      case "enlist": { const [title, , goal] = MISSIONS[s.mission]; this.tab = "battle"; return this.#battleChange(b => b.missions.push({ title, goal, result: "" })); }
      case "newMission": return this.#battleChange(b => b.missions.push({ title: "", goal: "", result: "" }));
      case "unmission": return this.#battleChange(b => b.missions.splice(at, 1));
      case "newBattle": if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: G("battle.new") }, content: `<p>${esc(G("battle.sure"))}</p>`, rejectClose: false })) ) return; return this.#battleChange(b => Object.assign(b, { name: "", missions: [], won: "", lost: "", even: "" }));
      case "tell": { const b = kept().battle; return Chat.create({ speaker: { alias: b.name || G("tab.battle") }, content: `<p>${esc(b[I.battleStands(b.missions).swing])}</p>` }); }
      case "keep": return this.#keep();
    }
    return this.render();
  }

  /** How long the law takes to come. */
  async #lawComes(who) {
    const roll = async f => (await new foundry.dice.Roll(f).evaluate()).total, x = WATCH[this.s.law.watch], rounds = async () => Math.max(1, Math.round(await roll("1d4") * 10 * x));
    if ( who === "crisis" ) return G("law.crisisCame", { n: Math.max(1, Math.round(await roll("2d10+10") * x)) });
    if ( who === "patrol" ) return G("law.patrolCame", { n: await rounds(), few: await roll("1d2") });
    const times = []; for ( let i = await roll("1d4+1"); i > 0; i-- ) times.push(await rounds());
    return G("law.unitsCame", { n: times.length, times: times.sort((a, b) => a - b).join(", ") });
  }

  /** What is on this tab, as a page of the journal. */
  async #keep() {
    const s = this.s, li = list => `<ul>${list.filter(Boolean).map(x => `<li>${x}</li>`).join("")}</ul>`, said = (k, v) => `<b>${esc(k)}:</b> ${esc(v)}`;
    const page = {
      job: () => { const { job, cl } = s, j = JOBS[job.kind], p = I.jobPay(job, cl); return [j.name, `<p>${esc(j.text)}</p>${li([said(G("job.aim"), I.fill(j.aims[job.aim][1], cl)), said(G("job.together"), `${num(p.pay)}${p.ransom ? ` (${G("job.ransom")}: ${num(p.ransom)})` : ""}`), said(G("job.xp"), num(p.xp)), job.cargo.length && said(G("job.cargo"), job.cargo.map(([w, t]) => G("job.tons", { what: w, n: num(t) })).join(", "))])}<h3>${esc(G("job.snags"))}</h3>${li(job.snags.map(i => esc(I.fill(j.snags[i][1], cl))))}`]; },
      bounty: () => [G("bounty.board"), `<table><thead><tr><th>${esc(G("bounty.for"))}</th><th>${esc(G("bounty.target"))}</th><th>${esc(G("bounty.reward"))}</th></tr></thead><tbody>${s.bounties.map(b => `<tr><td>${esc(b.crime)}</td><td>${esc(b.like || G("bounty.special"))}</td><td>${num(b.reward)}</td></tr>`).join("")}</tbody></table>`],
      contact: () => { const c = s.contact, o = I.contactOf(c, s.cl); return [c.name || G(c.ally ? "contact.ally" : "contact.contact"), li([said(G("contact.theirLevel"), o.level), said(G("contact.feels"), L(`SAGA.Attitude.${c.attitude}`)), said(skillName(c.skill), signed(o.check)), said(G("contact.lends"), num(o.lends)), said(G("contact.asks"), c.ally ? G("contact.free") : o.refuses ? G("contact.refuses") : o.favor ? G(`contact.${o.favor}`) : num(o.fee))])]; },
      bay: () => { const b = s.bay, p = I.bayPrices(b); return [b.name || G("bay.unnamed"), li([...Object.keys(BAY).map(k => said(G(`bay.${k}`), `${BAY[k][b[k]][1].q}. ${BAY[k][b[k]][1].text}`)), said(G("bay.day"), p.docking), said(G("bay.fuelDay"), p.fuel), said(G("bay.foodDay"), p.supplies), said(G("bay.service"), p.maintenance)])]; },
      world: () => [s.world.name || G("world.unnamed"), li(Object.keys(WORLD).filter(k => I.asked(s.world, k)).map(k => said(WORLD[k].name, WORLD[k].rows[s.world[k]][1])))]
    }[this.tab]?.();
    if ( !page ) return;
    const F = foundry.documents.Folder.implementation, folder = game.folders.find(f => (f.type === "JournalEntry") && f.getFlag(ID, "ideas")) ?? await F.create({ name: G("title"), type: "JournalEntry", flags: { [ID]: { ideas: true } } });
    const entry = await foundry.documents.JournalEntry.implementation.create({ name: page[0], folder: folder.id, pages: [{ name: page[0], type: "text", text: { content: page[1], format: 1 } }] });
    ui.notifications.info(G("keptAs", { name: entry.name }));
    return entry.sheet.render({ force: true });
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); app = null; }
}

let app = null;
export function openIdeas() { if ( !game.user.isGM ) return null; app ??= new IdeasWindow(); app.render({ force: true }); return app; }

export function registerIdeas() {
  game.settings.register(ID, "ideas", { scope: "world", config: false, type: Object, default: {} });
  addTool("sagaIdeas", { group: "session", title: "SAGA.Ideas.title", icon: "saga-art saga-art-ideas", gm: true, open: () => openIdeas() });
}
