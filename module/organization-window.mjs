/**
 * The Organizations window. The GM's has every organization: who belongs and what they have done, the mission under way, and what the
 * organization is made of. A player's shows the one their character belongs to: their standing, what it brings, and the mission they are on.
 */
import { SAGA } from "./config.mjs";
import { addTool } from "./toolbar.mjs";
import { relay, onRelay } from "./relay.mjs";
import { pickFrom, pickName } from "./picker.mjs";
import { vendors, cr } from "./shop.mjs";
import { changeCredits } from "./ledger.mjs";
import { TYPES, CRITERIA, GAINS, DUTIES, ORDERS, TIERS } from "./organization-data.mjs";
import { T, esc, signed, organizations, organization, change, create, remove, startOf, stepFor, newCriterion, scaleOf, factsOf, actorOf, standing, gainsAt, owesCriteria, owesDuties, visible, criterionText, join, leave, putDown } from "./organizations.mjs";
import { missionView, startMission, orderText, giveOrder, mayDraw, openStores, kitsFor, issueKit, endMission, issuedNow, askFor } from "./missions.mjs";

const ID = "saga-edition";
const chip = (on, attrs, label, small = "", more = "") => `<button type="button" class="saga-chip${on ? " on" : ""}${more}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span>${small ? ` <small>${esc(small)}</small>` : ""}</button>`;
const act = (attrs, label, small = "") => `<button type="button" class="saga-chip act" ${attrs}><span>${esc(label)}</span>${small ? ` <small>${esc(small)}</small>` : ""}</button>`;
const cross = (attrs, label) => `<button type="button" class="fold" ${attrs} aria-label="${esc(label)}" data-tooltip="${esc(label)}"><i class="fa-solid fa-xmark" inert></i></button>`;
const options = (list, at) => list.map(([k, label]) => `<option value="${esc(k)}"${String(k) === String(at) ? " selected" : ""}>${esc(label)}</option>`).join("");
const title = name => name.charAt(0).toUpperCase() + name.slice(1);

class OrganizationWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-org", classes: ["saga", "saga-attack", "saga-org"], tag: "div", window: { icon: "fa-solid fa-people-roof", resizable: true, title: "SAGA.Org.title" }, position: { width: 940, height: 720 } };
  at = ""; tab = "members"; chosen = new Set(); open = "";

  get list() { return organizations().filter(visible); }
  get org() { const list = this.list; return list.find(o => o.id === this.at) ?? list[0] ?? null; }

  /** @override */
  async _renderHTML() {
    const gm = game.user.isGM, list = this.list, org = this.org;
    if ( !org ) return `<div class="org empty">${gm ? `<h4>${esc(T("firstTitle"))}</h4><p class="none">${esc(T("firstText"))}</p>${this.#kinds()}` : `<p class="none">${esc(T("none"))}</p>`}</div>`;
    const tabs = gm ? ["members", "mission", "setup"] : ["members", ...(org.mission?.heroes.some(u => actorOf(u)?.isOwner) ? ["mission"] : [])], tab = tabs.includes(this.tab) ? this.tab : "members";
    const body = (tab === "setup") ? this.#setup(org) : (tab === "mission") ? this.#mission(org) : gm ? this.#members(org) : this.#mine(org);
    return `<div class="org${(gm || list.length > 1) ? " many" : ""}">${(gm || list.length > 1) ? `<nav class="roster">${list.map(o => `<button type="button" class="one${o.id === org.id ? " on" : ""}" data-go="${o.id}"><img src="${esc(o.img)}" alt=""><span><b>${esc(o.name)}</b><small>${esc(T(`type.${o.type}`))}</small></span></button>`).join("")}${gm ? act("data-new", T("new")) : ""}${this.picking ? this.#kinds() : ""}</nav>` : ""}
      <section class="page"><header>${gm ? `<button type="button" class="face" data-face aria-label="${esc(T("picture"))}"><img src="${esc(org.img)}" alt=""></button><input type="text" data-set="name" value="${esc(org.name)}" aria-label="${esc(T("name"))}">` : `<img class="face" src="${esc(org.img)}" alt=""><h3>${esc(org.name)}</h3>`}
        ${tabs.length > 1 ? `<div class="chips">${tabs.map(t => chip(t === tab, `data-tab="${t}"`, T(`tab.${(!gm && (t === "members")) ? "standing" : t}`))).join("")}</div>` : ""}</header><div class="scrolls">${body}</div></section></div>`;
  }

  #kinds() { return `<div class="chips kinds">${Object.keys(TYPES).map(k => act(`data-make="${k}"`, T(`type.${k}`))).join("")}</div>`; }

  /* ------------ Who belongs, and what they have done ------------ */

  #members(org) {
    for ( const u of this.chosen ) if ( !org.members.some(m => m.uuid === u) ) this.chosen.delete(u);
    const rows = org.members.map(m => {
      const actor = actorOf(m.uuid), s = standing(org, m), on = this.chosen.has(m.uuid);
      if ( !actor ) return "";
      return `<li class="${on ? "on" : ""}" data-member="${esc(m.uuid)}"><button type="button" class="who" data-choose aria-pressed="${on}"><img src="${esc(actor.img)}" alt=""><span><b>${esc(actor.name)}</b><small>${esc(s.rank?.title ?? T("noRank"))}${s.next ? ` · ${esc(T("toNext", { n: s.next.at - s.total, title: s.next.title }))}` : ""}</small></span><em class="${s.total <= 0 ? "low" : ""}">${s.total < 0 ? `−${-s.total}` : s.total}</em></button>
        ${act("data-open", T(this.open === m.uuid ? "close" : "record"))}${this.open === m.uuid ? this.#record(org, m, s) : ""}</li>`;
    }).join("");
    const deeds = org.criteria.filter(c => CRITERIA[c.key].how === "deed"), one = org.members.filter(m => this.chosen.has(m.uuid)), none = !one.length;
    const deed = c => { const had = CRITERIA[c.key].once && one.length && one.every(m => m.log.some(e => e.crit === c.id)); return `<button type="button" class="saga-chip${had ? " on" : ""}" data-deed="${c.id}"${none ? " disabled" : ""}><span>${esc(criterionText(c))}</span> <small>${esc(this.#amount(c, org))}</small></button>`; };
    const paid = org.members.filter(m => gainsAt(org, standing(org, m).rank).includes("stipend"));
    return `<h4>${esc(T("members"))}</h4><ul class="people" data-drop>${rows || `<li class="none">${esc(T("noMembers"))}</li>`}</ul>
      <div class="chips">${act("data-join", T("addMember"))}${paid.length ? act("data-stipend", T("payStipends"), String(paid.length)) : ""}</div>
      ${org.members.length ? `<h4>${esc(T("deeds"))}</h4>${none ? `<p class="none">${esc(T("chooseFirst"))}</p>` : ""}<div class="chips">${deeds.filter(c => c.by > 0).map(deed).join("")}</div><div class="chips against">${deeds.filter(c => c.by < 0).map(deed).join("")}</div>` : ""}`;
  }
  /** What a deed is worth here, short. */
  #amount(c, org) {
    const t = CRITERIA[c.key], by = Math.sign(c.by) * Math.max(1, Math.floor(Math.abs(c.by) / org.step));
    return (t.per === "cl") ? T("perCl") : (t.per === "credits") ? T("perCredits", { n: (5000 * org.step / Math.abs(c.by)).toLocaleString("en-US") }) : signed(by);
  }
  #record(org, m, s) {
    const line = (label, by, gone = "") => `<li><span>${esc(label)}</span><b class="${by < 0 ? "low" : ""}">${signed(by)}</b>${gone}</li>`, gm = game.user.isGM, gains = gainsAt(org, s.rank);
    return `<div class="record"><ul>${s.start && !gm ? line(T("start"), s.start) : ""}${s.lines.map(l => line(criterionText(l.c), l.by, gm ? "<i></i>" : "")).join("")}${[...m.log].reverse().map(e => line(e.label, e.by, gm ? cross(`data-undo="${e.id}"`, T("takeOff")) : "")).join("")}</ul>
      ${gm ? `<div class="chips"><label>${esc(T("base"))} <input type="number" data-m="base" value="${m.base}"></label>${s.start !== m.base ? `<small>${esc(T("onTop", { n: signed(s.start - m.base) }))}</small>` : ""}${(org.type === "military") ? chip(m.enlisted, "data-enlisted", T("enlisted")) : ""}${factsOf(actorOf(m.uuid)).founds ? chip(org.founder === m.uuid, "data-founder", T("founder")) : ""}${act("data-leave", T("removeMember"))}</div>` : ""}
      ${gm && gains.includes("forceSkill") ? this.#skill(m) : ""}</div>`;
  }
  #skill(m) { return `<div class="chips"><label>${esc(T("forceSkill"))} <select data-skill="${esc(m.uuid)}">${options([["", T("chooseSkill")], ...Object.keys(SAGA.skills).map(k => [k, game.i18n.localize(`SAGA.Skill.${k}`)])], m.skill)}</select></label></div>`; }

  /* ------------ A player's own standing ------------ */

  #mine(org) {
    return org.members.filter(m => actorOf(m.uuid)?.isOwner).map(m => {
      const actor = actorOf(m.uuid), s = standing(org, m), gains = gainsAt(org, s.rank), ladder = [...org.ranks].sort((a, b) => a.at - b.at);
      return `<div class="stand"><div class="score"><b>${s.total}</b><small>${esc(T("score"))}</small></div><div><h4>${esc(actor.name)}</h4><p class="rank">${esc(s.rank?.title ?? T("noRank"))}</p>${s.next ? `<p class="none">${esc(T("toNext", { n: s.next.at - s.total, title: s.next.title }))}</p>` : ""}</div></div>
        <ol class="ladder">${ladder.map(r => `<li class="${r.id === s.rank?.id ? "now" : r.at <= s.total ? "past" : ""}"><b>${r.at}</b> ${esc(r.title)}</li>`).join("")}</ol>
        ${gains.length || s.rank?.bonus ? `<h4>${esc(T("rewards"))}</h4><ul class="gains">${s.rank.bonus ? `<li><b>${esc(T("bonusName", { bonus: signed(s.rank.bonus) }))}</b><span>${esc(T("bonusText", { bonus: signed(s.rank.bonus), name: org.name }))}</span></li>` : ""}${gains.map(k => `<li><b>${esc(T(`gain.${k}.name`))}</b><span>${esc(T(`gain.${k}.text`, { score: s.total, name: org.name }))}</span>${["ask", "order"].includes(GAINS[k].do) ? act(`data-ask="${k}" data-for="${esc(m.uuid)}"`, T((GAINS[k].do === "ask") ? "ask" : m.order ? "stores" : "spendForce")) : ""}</li>`).join("")}</ul>` : ""}
        ${gains.includes("forceSkill") ? this.#skill(m) : ""}
        ${org.duties.length ? `<h4>${esc(T("duties"))}</h4><ul class="plain">${org.duties.map(k => `<li>${esc(this.#duty(k, factsOf(actor).level))}</li>`).join("")}</ul>` : ""}
        <h4>${esc(T("record"))}</h4>${this.#record(org, m, s)}`;
    }).join("") + (org.text ? `<p class="about">${esc(org.text)}</p>` : "");
  }
  #duty(k, level) { const d = DUTIES[k]; return T(`duty.${k}`, { n: d.worth ? (d.worth * level).toLocaleString("en-US") : level + (d.more ?? 0) }); }

  /* ------------ The mission ------------ */

  #mission(org) {
    const gm = game.user.isGM, m = org.mission, v = missionView(org);
    if ( !m ) {
      const all = this.#fit(org);
      if ( !this.going ) this.going = new Set(all.filter(a => org.members.some(x => x.uuid === a.uuid)).map(a => a.uuid));
      return `<h4>${esc(T("whoGoes"))}</h4><div class="chips">${all.map(a => chip(this.going.has(a.uuid), `data-goes="${esc(a.uuid)}"`, a.name, T("level", { n: factsOf(a).level }))).join("") || `<p class="none">${esc(T("noMembers"))}</p>`}</div><div class="chips">${act(`data-start${this.going.size ? "" : " disabled"}`, T("startMission"))}</div>`;
    }
    const leads = v.lead && (gm || v.lead.actor.isOwner), any = TIERS.some(t => v.orders[t].of), level = v.lead?.level ?? 1;
    const pips = o => `<span class="pips" aria-label="${esc(T("ordersLeft", { n: o.left, of: o.of }))}">${Array.from({ length: o.of }, (_, i) => `<i class="${i < o.left ? "on" : ""}"></i>`).join("")}</span>`;
    const orders = !any ? (gm ? `<p class="none">${esc(T("noOrders"))}</p>` : "") : TIERS.filter(t => v.orders[t].of).map(t => `<div class="tier"><h5>${esc(T(`tier.${t}`))} ${pips(v.orders[t])}</h5><div class="orders">${Object.entries(ORDERS).filter(([, o]) => o.tier === t).map(([k, o]) => `<button type="button" class="order" data-order="${k}"${(!leads || !v.orders[t].left) ? " disabled" : ""}><i class="${o.icon}" inert></i><b>${esc(T(`order.${k}.name`))}${m.used[k] ? ` <small>${esc(T("used", { n: m.used[k] }))}</small>` : ""}</b><span>${esc(orderText(k, level))}</span></button>`).join("")}</div></div>`).join("");
    const bar = (left, of, label) => `<div class="pool"><b>${esc(cr(left))}</b> <small>${esc(T(label, { of: cr(of) }))}</small><span><i style="width:${of ? Math.round(100 * left / of) : 0}%"></i></span></div>`;
    const kits = gm ? kitsFor(v.left.gear) : [];
    return `${gm ? `<div class="chips"><label>${esc(T("leader"))} <select data-lead>${options(v.heroes.map(h => [h.uuid, `${h.actor.name}${h.s?.rank ? ` (${h.s.rank.title})` : ""}`]), m.lead)}</select></label>${(v.heroes.length > 1) ? `<small>${esc(T("ledWith", { names: v.heroes.filter(h => h !== v.lead).map(h => h.actor.name).join(", ") }))}</small>` : ""}</div>` : `<p>${esc(T("ledBy", { name: v.lead?.actor.name ?? "" }))}</p>`}
      ${orders ? `<h4>${esc(T("orders"))}</h4>${orders}` : ""}
      <h4>${esc(T("requisition"))}</h4><div class="pools">${bar(v.left.gear, v.pool.gear, "poolGear")}${m.ships ? bar(v.left.ships, v.pool.ships, "poolShips") : ""}</div>
      ${gm ? `<div class="chips"><label>${esc(T("upTo"))} <select data-most>${options([["", T("anyLegal")], ...["licensed", "restricted", "military", "illegal"].map(k => [k, title(game.i18n.localize(`SAGA.Shop.licence.${k}`))])], m.most)}</select></label>${chip(m.ships, "data-flip=\"ships\"", T("withShips"))}${chip(m.free, "data-flip=\"free\"", T("freeArmor"))}${chip(m.open, "data-flip=\"open\"", T("openStores"))}</div>` : ""}
      <div class="chips">${mayDraw(org) ? act("data-stores", T("stores")) : `<p class="none">${esc(T("storesShut"))}</p>`}${kits.map(k => act(`data-kit="${k.i}" data-tooltip="${esc(Object.entries(k.things).map(([n, c]) => `${c} × ${n}`).join(", "))}"`, k.name)).join("")}</div>
      ${m.issued.length ? `<ul class="plain">${m.issued.map(l => `<li>${l.n} × ${esc(l.name)} <small>${esc(actorOf(l.to)?.name ?? "")}</small></li>`).join("")}</ul>${gm ? `<p class="none">${esc(T("halfPay"))}</p>` : ""}` : ""}
      ${gm ? `<div class="chips end">${act("data-end", T("endMission"))}</div>` : ""}`;
  }
  /** Who can go: the members, and the players' other characters. */
  #fit(org) { return game.actors.filter(a => (a.type === "character") && (a.hasPlayerOwner || org.members.some(m => m.uuid === a.uuid))); }

  /* ------------ What it is made of ------------ */

  #setup(org) {
    const army = org.type === "military", founder = org.members.find(m => m.uuid === org.founder), f = founder ? factsOf(actorOf(founder.uuid)) : null, scale = scaleOf(org, f), more = owesCriteria(org), owed = owesDuties(org);
    const crit = c => { const t = CRITERIA[c.key]; return `<li data-crit="${c.id}"><span>${esc(T(`short.${c.key}`))}</span><span class="picks">${t.pick ? c.picks.map((p, i) => `<em>${esc((t.pick === "skill") ? game.i18n.localize(`SAGA.Skill.${p}`) : p)}${cross(`data-unpick="${i}"`, T("remove"))}</em>`).join("") + act("data-pick", T("choose")) : ""}</span><input type="number" data-by value="${c.by}" aria-label="${esc(T("worth"))}">${cross("data-drop-crit", T("remove"))}</li>`; };
    const group = (label, list) => list.length ? `<h5>${esc(T(label))}</h5><ul class="crits">${list.map(crit).join("")}</ul>` : "", sheet = org.criteria.filter(c => CRITERIA[c.key].how !== "deed"), told = org.criteria.filter(c => CRITERIA[c.key].how === "deed");
    const rank = r => `<li data-rank="${r.id}"><input type="number" data-r="at" value="${r.at}" aria-label="${esc(T("score"))}"><input type="text" data-r="title" value="${esc(r.title)}" aria-label="${esc(T("rankTitle"))}">${army ? `<input type="number" data-r="bonus" value="${r.bonus}" aria-label="${esc(T("rankBonus"))}">${TIERS.map((t, i) => `<input type="number" data-o="${i}" min="0" value="${r.orders[i]}" aria-label="${esc(T(`tier.${t}`))}">`).join("")}` : ""}<span class="picks">${r.gains.map(k => `<em data-tooltip="${esc(T(`gain.${k}.text`, { score: r.at, name: org.name }))}">${esc(T(`gain.${k}.name`))}${cross(`data-ungain="${k}"`, T("remove"))}</em>`).join("")}<button type="button" class="fold" data-gain aria-label="${esc(T("addReward"))}" data-tooltip="${esc(T("addReward"))}"><i class="fa-solid fa-plus" inert></i></button></span>${cross("data-drop-rank", T("remove"))}</li>`;
    const shops = vendors();
    return `<div class="fields"><label>${esc(T("kind"))}<select data-set="type">${options(Object.keys(TYPES).map(k => [k, T(`type.${k}`)]), org.type)}</select><small>${esc(T("knownBy", { skill: game.i18n.localize(`SAGA.Skill.${TYPES[org.type]}`) }))}</small></label>
        <label>${esc(T("scale"))}<select data-set="scale"${f?.founds ? " disabled" : ""}>${options(Array.from({ length: 20 }, (_, i) => [i + 1, `${i + 1}: ${T(`size.${i + 1}`)}`]), scale)}</select></label>
        <label>${esc(T("counts"))}<select data-set="step">${options([[1, T("step.1")], [2, T("step.2")], [4, T("step.4")]], org.step)}</select></label></div>
      <div class="chips">${chip(org.shown, "data-toggle=\"shown\"", T("shown"))}${army ? chip(org.officers, "data-toggle=\"officers\"", T("officers")) : ""}</div>
      <textarea data-set="text" rows="2" placeholder="${esc(T("aboutHint"))}">${esc(org.text)}</textarea>
      <h4>${esc(T("ranks"))}</h4><div class="ranks${army ? " army" : ""}"><div class="cols"><small>${esc(T("score"))}</small><small>${esc(T("rankTitle"))}</small>${army ? `<small>${esc(T("rankBonus"))}</small>${TIERS.map(t => `<small>${esc(T(`tier.${t}`))}</small>`).join("")}` : ""}<small>${esc(T("rewards"))}</small></div><ul>${[...org.ranks].sort((a, b) => a.at - b.at).map(rank).join("")}</ul></div><div class="chips">${act("data-add-rank", T("addRank"))}</div>
      <h4>${esc(T("duties"))}</h4>${owed ? `<p class="refused">${esc(T("owesDuties", { n: owed }))}</p>` : ""}<div class="chips">${Object.keys(DUTIES).map(k => chip(org.duties.includes(k), `data-duty="${k}"`, T(`dutyShort.${k}`))).join("")}</div>
      <h4>${esc(T("criteria"))}</h4>${more ? `<p class="refused">${esc(T("owesCriteria", { n: more }))}</p>` : ""}${group("fromSheet", sheet)}${group("fromDeeds", told)}<div class="chips">${act("data-add-crit", T("addCriterion"))}</div>
      ${shops.length ? `<h4>${esc(T("friendly"))}</h4><div class="chips">${shops.map(v => chip(org.vendors.includes(v.id), `data-vendor="${v.id}"`, v.name)).join("")}</div>` : ""}
      <div class="chips end">${act("data-remove", T("removeOrg"))}</div>`;
  }

  /* ------------ What is pressed ------------ */

  /** @override */
  _replaceHTML(result, content) {
    const tops = [...content.querySelectorAll(".scrolls")].map(e => e.scrollTop);
    content.innerHTML = result;
    content.querySelectorAll(".scrolls").forEach((e, i) => { e.scrollTop = tops[i] ?? 0; });
    const org = this.org, on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, event => fn(el, event))), edit = fn => change(org.id, fn);
    const who = el => el.closest("[data-member]").dataset.member, critOf = (o, el) => o.criteria.find(c => c.id === el.closest("[data-crit]").dataset.crit), rankOf = (o, el) => o.ranks.find(r => r.id === el.closest("[data-rank]").dataset.rank), member = (o, uuid) => o.members.find(m => m.uuid === uuid);
    const show = o => { Object.assign(this, o); this.render(); };
    on("[data-new]", () => show({ picking: !this.picking }));
    on("[data-make]", async el => { const id = await create(el.dataset.make); show({ picking: false, at: id, tab: "setup", going: null }); });
    if ( !org ) return;
    on("[data-go]", el => { this.chosen.clear(); show({ at: el.dataset.go, open: "", going: null }); });
    on("[data-tab]", el => show({ tab: el.dataset.tab }));
    on("[data-face]", () => new foundry.applications.apps.FilePicker.implementation({ type: "image", current: org.img, callback: path => edit(o => { o.img = path; }) }).render({ force: true }));
    // Members and deeds
    on("[data-choose]", el => { const u = who(el); this.chosen.has(u) ? this.chosen.delete(u) : this.chosen.add(u); this.render(); });
    on("[data-open]", el => show({ open: this.open === who(el) ? "" : who(el) }));
    on("[data-join]", async () => { const got = await pickFrom(game.actors.filter(a => ["character", "npc"].includes(a.type) && !org.members.some(m => m.uuid === a.uuid)).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: a.hasPlayerOwner ? T("player") : "" })), { title: T("addMember") }); if ( got ) this.#join(org, got.id); });
    on("[data-drop]", async (el, event) => { event.preventDefault(); const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event), doc = data?.uuid ? await fromUuid(data.uuid) : null; if ( (doc?.documentName === "Actor") && !doc.pack && doc.system.abilities ) this.#join(org, doc.uuid); }, "drop");
    on("[data-leave]", el => leave(org.id, who(el)));
    on("[data-undo]", el => edit(o => { const m = member(o, who(el)); m.log = m.log.filter(e => e.id !== el.dataset.undo); }));
    on("[data-m=base]", el => edit(o => { member(o, who(el)).base = Math.round(Number(el.value) || 0); }), "change");
    on("[data-enlisted]", el => edit(o => { const m = member(o, who(el)); m.enlisted = !m.enlisted; }));
    on("[data-founder]", el => edit(o => { o.founder = (o.founder === who(el)) ? "" : who(el); if ( o.founder ) { o.scale = scaleOf(o, factsOf(actorOf(o.founder))); o.step = stepFor(o.scale); } }));
    on("[data-skill]", el => relay("orgSkill", { org: org.id, uuid: el.dataset.skill, skill: el.value }), "change");
    on("[data-deed]", el => this.#deed(org, org.criteria.find(c => c.id === el.dataset.deed)));
    on("[data-stipend]", async () => {
      const due = org.members.map(m => ({ actor: actorOf(m.uuid), s: standing(org, m) })).filter(x => x.actor && gainsAt(org, x.s.rank).includes("stipend"));
      for ( const x of due ) await changeCredits(x.actor, 100 * x.s.total, T("stipendFrom", { name: org.name }));
      ui.notifications.info(due.map(x => `${x.actor.name}: ${cr(100 * x.s.total)}`).join(", "));
    });
    on("[data-ask]", el => askFor(actorOf(el.dataset.for), el.dataset.ask));
    // Mission
    on("[data-goes]", el => { const u = el.dataset.goes; this.going.has(u) ? this.going.delete(u) : this.going.add(u); this.render(); });
    on("[data-start]", async () => { await startMission(org.id, [...this.going]); this.going = null; });
    on("[data-lead]", el => edit(o => { o.mission.lead = el.value; }), "change");
    on("[data-most]", el => edit(o => { o.mission.most = el.value; }), "change");
    on("[data-flip]", el => edit(o => { o.mission[el.dataset.flip] = !o.mission[el.dataset.flip]; }));
    on("[data-order]", async el => { el.disabled = true; await giveOrder(org, el.dataset.order); this.render(); });
    on("[data-stores]", () => openStores(`issue:m:${org.id}`));
    on("[data-kit]", async el => { el.disabled = true; if ( !(await issueKit(org, Number(el.dataset.kit))) ) ui.notifications.warn(T("kitTooDear")); this.render(); });
    on("[data-end]", () => endMission(org.id));
    // Set-up
    on("[data-set]", el => edit(o => { const k = el.dataset.set; o[k] = ["scale", "step"].includes(k) ? Number(el.value) : el.value.trim() || (k === "name" ? T("unnamed") : "");
      if ( k === "scale" ) o.step = stepFor(o.scale);
      // Another kind starts out with that kind's own; what the GM has changed is kept once anybody has a record there.
      if ( (k === "type") && !o.members.length ) { const { step, ...s } = startOf(o.type); Object.assign(o, s); o.step = (o.type === "military") ? 1 : stepFor(o.scale); }
    }), "change");
    on("[data-toggle]", el => edit(o => { o[el.dataset.toggle] = !o[el.dataset.toggle]; }));
    on("[data-by]", el => edit(o => { const n = Math.round(Number(el.value) || 0); if ( n ) critOf(o, el).by = n; }), "change");
    on("[data-drop-crit]", el => edit(o => { const c = critOf(o, el); o.criteria = o.criteria.filter(x => x !== c); }));
    on("[data-unpick]", el => edit(o => { critOf(o, el).picks.splice(Number(el.dataset.unpick), 1); }));
    on("[data-pick]", async el => { const id = el.closest("[data-crit]").dataset.crit, got = await this.#pick(CRITERIA[org.criteria.find(c => c.id === id).key].pick); if ( got ) edit(o => { const c = o.criteria.find(x => x.id === id); if ( !c.picks.includes(got) ) c.picks.push(got); }); });
    on("[data-add-crit]", async () => {
      const got = await pickFrom(Object.entries(CRITERIA).filter(([k, t]) => t.pick || !org.criteria.some(c => c.key === k)).map(([k, t]) => ({ id: k, name: T(`short.${k}`), img: `icons/svg/${t.by > 0 ? "upgrade" : "downgrade"}.svg`, words: [signed(t.by), T((t.how === "deed") ? "fromDeeds" : "fromSheet")].join(" · ") })), { title: T("addCriterion") });
      if ( got ) edit(o => { o.criteria.push(newCriterion(got.id)); });
    });
    on("[data-r]", el => edit(o => { const r = rankOf(o, el), k = el.dataset.r; r[k] = (k === "title") ? el.value.trim() : Math.round(Number(el.value) || 0); }), "change");
    on("[data-o]", el => edit(o => { rankOf(o, el).orders[Number(el.dataset.o)] = Math.max(0, Math.round(Number(el.value) || 0)); }), "change");
    on("[data-ungain]", el => edit(o => { const r = rankOf(o, el); r.gains = r.gains.filter(k => k !== el.dataset.ungain); }));
    on("[data-gain]", async el => {
      const id = el.closest("[data-rank]").dataset.rank, has = new Set(org.ranks.flatMap(r => r.gains)), got = await pickFrom(Object.entries(GAINS).filter(([k]) => !has.has(k)).map(([k, g]) => ({ id: k, name: T(`gain.${k}.name`), img: "icons/svg/chest.svg", words: g.tier ? T("fitFor", { n: g.tier }) : T("fitArmy") })), { title: T("addReward") });
      if ( got ) edit(o => { o.ranks.find(r => r.id === id).gains.push(got.id); });
    });
    on("[data-drop-rank]", el => edit(o => { const r = rankOf(o, el); o.ranks = o.ranks.filter(x => x !== r); }));
    on("[data-add-rank]", () => edit(o => { o.ranks.push({ id: foundry.utils.randomID(8), at: Math.max(0, ...o.ranks.map(r => r.at)) + 5, title: T("newRank"), bonus: 0, orders: [0, 0, 0], gains: [] }); }));
    on("[data-duty]", el => edit(o => { const k = el.dataset.duty; o.duties = o.duties.includes(k) ? o.duties.filter(x => x !== k) : [...o.duties, k]; }));
    on("[data-vendor]", el => edit(o => { const k = el.dataset.vendor; o.vendors = o.vendors.includes(k) ? o.vendors.filter(x => x !== k) : [...o.vendors, k]; }));
    on("[data-remove]", async () => { if ( await foundry.applications.api.DialogV2.confirm({ window: { title: T("removeOrg") }, content: `<p>${esc(T("removeAsk", { name: org.name }))}</p>`, rejectClose: false }) ) { await remove(org.id); show({ at: "", tab: "members" }); } });
  }

  async #join(org, uuid) {
    const other = organizations().find(o => (o.id !== org.id) && o.members.some(m => m.uuid === uuid));
    if ( other && !(await foundry.applications.api.DialogV2.confirm({ window: { title: T("addMember") }, content: `<p>${esc(T("leavesOther", { name: actorOf(uuid)?.name, org: other.name }))}</p>`, rejectClose: false })) ) return;
    this.chosen.add(uuid);
    return join(org.id, uuid);
  }

  /** Something the chosen have done. Those that go by an enemy or by credits ask for it. */
  async #deed(org, c) {
    const t = CRITERIA[c.key], uuids = [...this.chosen];
    let size = 0, take = false;
    if ( t.per && !(t.once && uuids.every(u => org.members.find(m => m.uuid === u).log.some(e => e.crit === c.id))) ) {
      const got = await foundry.applications.api.DialogV2.prompt({ window: { title: criterionText(c) }, classes: ["saga", "saga-attack", "saga-roll-window"], position: { width: 360 }, rejectClose: false, ok: { label: T("putDown"), callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
        content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(T(`sizeAsk.${t.per}`))}</label><div class="form-fields"><input type="number" name="size" min="0" step="1" value="${(t.per === "ask") ? Math.abs(c.by) : (t.per === "credits") ? 5000 : ""}" autofocus></div></div>
          ${(c.key === "donation") ? `<div class="chips"><label class="saga-chip"><input type="checkbox" name="take" checked><span>${esc(T("takeCredits"))}</span></label></div>` : ""}</div>` });
      if ( !got ) return;
      size = Number(got.size) || 0; take = !!got.take;
    }
    if ( take ) {
      const short = uuids.map(actorOf).filter(a => (a.system.credits ?? 0) < size);
      if ( short.length ) return ui.notifications.warn(T("cannotGive", { names: short.map(a => a.name).join(", ") }));
      for ( const u of uuids ) await changeCredits(actorOf(u), -size, T("donated", { name: org.name }));
    }
    const out = await putDown(org.id, c.id, uuids, size), nothing = out.filter(x => !x.by && !t.once);
    if ( nothing.length ) ui.notifications.warn(T("tooSmall", { names: nothing.map(x => x.name).join(", ") }));
  }

  /** What a criterion is about, from everything there is of its kind. */
  async #pick(kind) {
    if ( kind === "skill" ) return (await pickFrom(Object.keys(SAGA.skills).map(k => ({ id: k, name: game.i18n.localize(`SAGA.Skill.${k}`), img: "icons/svg/d20-highlight.svg" })), { title: T("choose") }))?.id;
    if ( kind === "tree" ) { const trees = new Set((await game.packs.get(`${ID}.talents`).getIndex({ fields: ["system.tree"] })).map(e => e.system?.tree).filter(Boolean)); return (await pickFrom([...trees].map(n => ({ id: n, name: n, img: "icons/svg/book.svg" })), { title: T("choose") }))?.id; }
    return pickName((kind === "gear") ? ["weapon", "armor", "equipment"] : [kind]);
  }
}

let app = null;
export function openOrganizations({ id = "", tab = "" } = {}) {
  app ??= new OrganizationWindow();
  if ( id ) app.at = id;
  if ( tab ) app.tab = tab;
  app.render({ force: true });
  return app;
}

export function registerOrganizationWindow() {
  addTool("sagaOrg", { group: "session", title: "SAGA.Org.title", icon: "fa-solid fa-people-roof", open: () => openOrganizations(), when: () => game.user.isGM || organizations().some(visible) });
  onRelay("orgSkill", ({ org, uuid, skill }, user) => actorOf(uuid)?.testUserPermission(user, "OWNER") ? change(org, o => { const m = o.members.find(x => x.uuid === uuid); if ( !m ) return false; m.skill = skill; }) : false);
  let soon = null;
  Hooks.on("saga.orgChanged", () => { clearTimeout(soon); soon = setTimeout(() => { if ( app?.rendered ) app.render(); }, 40); });
}
export { organization, issuedNow };
