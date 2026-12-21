/**
 * The icon for the kind of action something takes. A turn has a standard, a move and a swift action: the
 * icon is those three as boxes, wide to narrow, with the one the action uses filled in. A full-round action
 * fills all three and a free action none; a reaction, being outside the turn, is a turned-back arrow.
 * Drawn by CSS from the files in icons/actions, in the colour of the text around it.
 */

import { SAGA } from "./config.mjs";

/**
 * @param {string} action   One of SAGA.actions; "" gives nothing
 * @param {number} [times]  How many of that action, when more than one ("two swift actions")
 * @returns {string} HTML
 */
export function actionIcon(action, times = 1) {
  if ( !action || !SAGA.actions.includes(action) ) return "";
  const name = game.i18n.localize(`SAGA.Action.${action}`);
  const tip = times > 1 ? game.i18n.format("SAGA.Action.several", { times, action: name }) : name;
  const count = times > 1 ? `<span class="saga-action-times">\u00d7${times}</span>` : "";
  return `<span class="saga-action-wrap" data-tooltip="${foundry.utils.escapeHTML(tip)}" aria-label="${foundry.utils.escapeHTML(tip)}"><span class="saga-action ${action}" inert></span>${count}</span>`;
}

/** Make the icon available to templates as {{{sagaAction action times}}}. */
export function registerActionHelper() {
  Handlebars.registerHelper("sagaAction", (action, times) => new Handlebars.SafeString(actionIcon(action, Number(times) || 1)));
}
