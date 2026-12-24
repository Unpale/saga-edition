/**
 * The window a capital ship fires from: its batteries down the side, whoever is targeted across the top, and in each
 * cell how many of that battery fire at that target. The crew fires them all, by its quality; what a seated character
 * mans is left to them. Every number is worked out by gunnery.mjs, which also rolls the plan.
 */
import { SAGA } from "./config.mjs";
import { crewWeapons, fireAll, shotNumbers, targeted } from "./gunnery.mjs";
import { vehicleView, rangeBand, squaresApart } from "./vehicle.mjs";
import { craftToken } from "./fleet.mjs";
import { armed } from "./refit.mjs";

const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const BANDS = ["pointBlank", "short", "medium", "long"];

export class BroadsideWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "saga-broadside-{id}", classes: ["saga", "saga-broadside", "themed", "theme-dark"], position: { width: 720, height: "auto" },
    window: { icon: "fa-solid fa-burst", resizable: true },
    actions: { more: BroadsideWindow.#more, less: BroadsideWindow.#less, all: BroadsideWindow.#all, spread: BroadsideWindow.#spread, fire: BroadsideWindow.#fire }
  };

  constructor(vehicle) {
    super({ id: `saga-broadside-${vehicle.id}` });
    this.vehicle = vehicle;
  }

  /** How many of each weapon at each target: "weapon|token" to a number; and the weapons set to spread. */
  #plan = new Map();
  #spreads = new Set();
  #hooks = [];

  get title() { return `${V("broadside.title")} – ${this.vehicle.name}`; }

  async _renderHTML() {
    const view = vehicleView(this.vehicle), mine = craftToken(this.vehicle), targets = targeted().filter(t => t !== mine), list = crewWeapons(this.vehicle, view);
    for ( const key of [...this.#plan.keys()] ) if ( !targets.some(t => key.endsWith(`|${t.id}`)) ) this.#plan.delete(key);
    const used = id => [...this.#plan].filter(([key]) => key.startsWith(`${id}|`)).reduce((sum, [, n]) => sum + n, 0);
    const total = [...this.#plan.values()].reduce((sum, n) => sum + n, 0);
    const cell = (x, t) => {
      const w = armed(x.weapon), distance = (mine?.parent === t.parent) ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...t._source, width: t.width, height: t.height }, mine.parent.grid.size) : null;
      const band = rangeBand(distance, x.wv.ranges);
      if ( band === -1 ) return `<td class="beyond">${escape(V("broadside.far"))}</td>`;
      const small = !!view.size.capital && !w.pointDefense && !(SAGA.vehicleSizes[t.actor.system.size]?.threshold >= SAGA.vehicleSizes.colossal.threshold);
      const shot = shotNumbers(this.vehicle, x.weapon, x.wv, t, { band: band ?? 0, guns: x.wv.guns, capital: small, spread: this.#spreads.has(x.weapon.id) });
      const bonus = x.wv.attack.total + shot.fixed.reduce((sum, f) => sum + f.value, 0), n = this.#plan.get(`${x.weapon.id}|${t.id}`) ?? 0, free = x.left - used(x.weapon.id);
      return `<td><span class="saga-chip step${n ? " on" : ""}" data-weapon="${x.weapon.id}" data-token="${t.id}" data-tooltip="${escape([V(`band.${BANDS[band ?? 0]}`), ...shot.fixed.map(f => `${f.label} ${signed(f.value)}`)].join("<br>"))}">
        <button type="button" data-action="less" aria-label="${escape(V("broadside.less"))}" ${n ? "" : "disabled"}>−</button><b>${n}</b><button type="button" data-action="more" aria-label="${escape(V("broadside.more"))}" ${((free > 0) && !x.wv.blocked) ? "" : "disabled"}>+</button></span><small>${signed(bonus)}</small></td>`;
    };
    const row = x => {
      const left = x.left - used(x.weapon.id), pips = Array.from({ length: x.all }, (unused, i) => `<i class="${(i < left) ? "ready" : (i < x.left) ? "aimed" : "spent"}"></i>`).join("");
      return `<tr><th scope="row"><b>${escape(x.weapon.name)}</b><span class="pips" data-tooltip="${escape(V("severalLeft", { left: x.left, n: x.all }))}">${pips}</span><small>${escape(x.wv.blocked ? V(`blocked.${x.wv.blocked}`) : x.wv.damageText)}</small>
        ${((x.wv.guns > 1) && (this.vehicle.system.scale === "starship")) ? `<button type="button" class="${this.#spreads.has(x.weapon.id) ? "active" : ""}" data-action="spread" data-weapon="${x.weapon.id}" aria-pressed="${this.#spreads.has(x.weapon.id)}" data-tooltip="${escape(V("fire.spreadHint"))}">${escape(V("fire.spread"))}</button>` : ""}</th>${targets.map(t => cell(x, t)).join("")}</tr>`;
    };
    const foes = targets.map(t => `<th scope="col"><img src="${escape(t.texture.src)}" alt=""><span>${escape(t.name)}</span><button type="button" data-action="all" data-token="${t.id}">${escape(V("broadside.all"))}</button></th>`).join("");
    return `<p class="headline"><span>${escape(V(`qualities.${this.vehicle.system.quality}`))}</span></p>
      ${targets.length ? `<div class="scroll"><table><thead><tr><td></td>${foes}</tr></thead><tbody>${list.map(row).join("")}</tbody></table></div>` : `<p class="empty">${escape(V("broadside.noTarget"))}</p>`}
      <footer class="form-footer"><button type="button" class="primary" data-action="fire" ${total ? "" : "disabled"}>${escape(V(total === 1 ? "broadside.fireOne" : "broadside.fire", { n: total }))}</button></footer>`;
  }

  _replaceHTML(result, content) { content.innerHTML = result; }

  /** It follows whom the user targets. */
  _onFirstRender() {
    const draw = foundry.utils.debounce(() => { if ( this.rendered ) this.render(); }, 60);
    for ( const hook of ["targetToken", "updateToken", "updateItem", "updateActor", "updateCombat"] ) this.#hooks.push([hook, Hooks.on(hook, () => draw())]);
  }

  _onClose() { for ( const [hook, id] of this.#hooks ) Hooks.off(hook, id); }

  #change(target, by) {
    const { weapon, token } = target.closest("[data-weapon]").dataset, key = `${weapon}|${token}`, n = Math.max(0, (this.#plan.get(key) ?? 0) + by);
    if ( n ) this.#plan.set(key, n); else this.#plan.delete(key);
    return this.render();
  }

  static #more(event, target) { return this.#change(target, 1); }
  static #less(event, target) { return this.#change(target, -1); }

  /** Everything not yet aimed, at this one: whatever reaches it. */
  static #all(event, target) {
    const id = target.dataset.token, mine = craftToken(this.vehicle), t = targeted().find(x => x.id === id);
    for ( const x of crewWeapons(this.vehicle) ) {
      if ( x.wv.blocked || !t ) continue;
      const distance = (mine?.parent === t.parent) ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...t._source, width: t.width, height: t.height }, mine.parent.grid.size) : null;
      if ( rangeBand(distance, x.wv.ranges) === -1 ) continue;
      const used = [...this.#plan].filter(([key]) => key.startsWith(`${x.weapon.id}|`)).reduce((sum, [, n]) => sum + n, 0), key = `${x.weapon.id}|${id}`;
      if ( x.left > used ) this.#plan.set(key, (this.#plan.get(key) ?? 0) + x.left - used);
    }
    return this.render();
  }

  static #spread(event, target) {
    const id = target.dataset.weapon;
    if ( this.#spreads.has(id) ) this.#spreads.delete(id); else this.#spreads.add(id);
    return this.render();
  }

  static async #fire() {
    const scene = canvas.scene?.id;
    const plan = [...this.#plan].map(([key, n]) => { const [weapon, token] = key.split("|"); return { weapon, n, target: { scene, token }, spread: this.#spreads.has(weapon) }; });
    this.#plan.clear();
    await this.close();
    return fireAll(this.vehicle, plan);
  }
}
