/**
 * The setting a weapon is on: single shots, autofire or stun.
 *
 *     A weapon is on one setting at a time. Which ones it has comes from its own fields (single, autofire, stun);
 *     which one it is on is kept on the weapon (autofireOn, stunOn), so the switch on its row, the attack dialog
 *     and a roll made with no dialog all agree. Changing the setting is a swift action.
 */

import { SAGA } from "./config.mjs";

const ICONS = { single: "fa-circle", normal: "fa-circle", autofire: "fa-ellipsis", stun: "fa-bolt" };

/**
 * The settings a weapon can be switched between. Fewer than two is no switch at all.
 * @param {object} s   the weapon's system data
 * @returns {string[]} of "single", "autofire", "stun"
 */
export function fireModes(s) {
  if ( !s ) return [];
  const usual = (s.autofire && !s.single) ? "autofire" : "single";
  const modes = [usual];
  if ( s.autofire && s.single ) modes.push("autofire");
  if ( s.stun === "setting" ) modes.push("stun");
  return modes.length > 1 ? modes : [];
}

/** The setting a weapon is on now. */
export function currentMode(s) {
  const modes = fireModes(s);
  if ( !modes.length ) return "";
  if ( s.stunOn && modes.includes("stun") ) return "stun";
  if ( s.autofireOn && s.autofire && s.single ) return "autofire";
  return modes[0];
}

/** What to write on the weapon to put it on a setting. */
export function modeUpdate(s, mode) {
  if ( !fireModes(s).includes(mode) ) return null;
  return { "system.stunOn": mode === "stun", "system.autofireOn": (mode === "autofire") && !!s.single };
}

/** The dialog's answer as the two things the attack asks about. */
export function modePicked(mode) {
  return { fire: mode === "autofire" ? "autofire" : "single", stun: mode === "stun" };
}

/** The switch for a sheet: each setting, its label and whether it is the one the weapon is on. */
export function modeView(item) {
  const s = item?.system, modes = fireModes(s);
  if ( !modes.length ) return null;
  const now = currentMode(s);
  // With no autofire to tell it from, the usual setting is just the normal one.
  const name = key => (key === "single" && !modes.includes("autofire")) ? "normal" : key;
  // What each setting uses of the weapon's ammunition: said in the setting's tooltip.
  // Only where shots are counted at all: the world's ammunition setting on, and a weapon that holds some.
  const counts = (SAGA.options?.ammunitionTracking !== false) && ((s.ammoCapacity ?? 0) > 0);
  const shotsOf = key => counts ? ((key === "autofire") ? SAGA.autofireShots : 1) : 0;
  const said = n => n ? game.i18n.format(n === 1 ? "SAGA.Mode.shot" : "SAGA.Mode.shots", { n }) : "";
  return { now, modes: modes.map(key => ({ key, on: key === now, icon: ICONS[name(key)], label: game.i18n.localize(`SAGA.Mode.${name(key)}`), shots: shotsOf(key), shotsText: said(shotsOf(key)),
    tip: [game.i18n.localize(`SAGA.Mode.tip.${name(key)}`), said(shotsOf(key))].filter(Boolean).join(" ") })) };
}

export function modeSwitchHTML(view, { mini = false } = {}) {
  if ( !view?.modes ) return "";
  const e = text => foundry.utils.escapeHTML(String(text ?? ""));
  return `<span class="saga-modes${mini ? " mini" : ""}" role="radiogroup" aria-label="${e(game.i18n.localize("SAGA.Mode.title"))}">${view.modes.map(m =>
    `<a class="${m.key}${m.on ? " on" : ""}" role="radio" aria-checked="${m.on}" data-action="setMode" data-mode="${m.key}" data-tooltip="${e(m.on ? m.tip : `${m.tip} ${game.i18n.localize("SAGA.Area.switchMode")}`)}"><i class="fa-solid ${m.icon}" inert></i>${mini ? "" : `<span>${e(m.label)}</span>`}</a>`).join("")}</span>`;
}

/** Put a weapon on another setting: a swift action for whoever holds it. */
export async function switchMode(actor, item, mode) {
  const s = item?.system, change = modeUpdate(s, mode);
  if ( !change || (currentMode(s) === mode) ) return false;
  if ( actor ) {
    const { takeAction } = await import("./turn.mjs");
    if ( !(await takeAction(actor, "swift", { what: game.i18n.format("SAGA.Mode.switching", { weapon: item.name, mode: game.i18n.localize(`SAGA.Mode.${mode}`) }), deed: "mode" })) ) return false;
  }
  await item.update(change);
  return true;
}

export function registerFireModes() {
  Handlebars.registerHelper("sagaModes", (view, mini) => new Handlebars.SafeString(modeSwitchHTML(view, { mini: mini === true })));
}
