/**
 * Dark side sites: places where the dark side is strong. The GM says so for a whole scene (its settings) or for one region of it (the region's),
 * in flags.saga-edition.darkSite: "minor", "major" or "extreme". Where both hold, or two regions meet, the stronger one counts.
 *
 *     A Force-sensitive who spends a Force Point or a Destiny Point there pays for it: the choice is offered in chat (features.mjs, as for one
 *     who is tempted).
 *     Whoever is dark enough adds the site's bonus to dark side powers (data/actor.mjs, as gravity's modifiers are), and may let the site pay for
 *     a talent of SAGA.darkSideTrees that takes a Force Point (forcepoints.mjs), which makes them darker.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const S = (key, data) => data ? game.i18n.format(`SAGA.DarkSite.${key}`, data) : game.i18n.localize(`SAGA.DarkSite.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The strongest of some sites; "" for none. */
export const strongest = kinds => kinds.reduce((best, k) => ((SAGA.darkSites[k] ?? 0) > (SAGA.darkSites[best] ?? 0)) ? k : best, "");

/** Dark enough to draw on such a place: half their Wisdom or more. */
export const darkEnough = (score, wisdom) => (score > 0) && (score * 2 >= wisdom);

/** The site a creature stands in: "minor", "major", "extreme" or "". */
export function siteOf(actor) {
  const token = actor?.token ?? actor?.getActiveTokens?.(false, true)?.find(t => t.parent === globalThis.canvas?.scene) ?? null, scene = token?.parent;
  if ( !scene ) return "";
  return strongest([scene.flags?.[ID]?.darkSite, ...[...(scene.regions ?? [])].filter(r => r.flags?.[ID]?.darkSite && r.tokens?.has(token)).map(r => r.flags[ID].darkSite)].filter(Boolean));
}

/** What a character's sheet and rolls take from the site: the bonus, for one dark enough. */
export const siteBonus = (site, score, wisdom) => (site && darkEnough(score, wisdom)) ? (SAGA.darkSites[site] ?? 0) : 0;

/** Whether the site would pay for this talent's Force Point. */
export function sitePays(actor, item) {
  return (item?.type === "talent") && SAGA.darkSideTrees.includes(item.system?.tree) && !!siteBonus(siteOf(actor), actor.system.darkSide ?? 0, actor.system.abilities?.wis?.value ?? 10);
}

/** Whether they can pay the Force Point something of theirs takes. */
export const canPayForce = (actor, item = null) => !actor?.system?.rules?.has?.("noForcePoints") && (((actor?.system?.forcePoints?.value ?? 0) > 0) || sitePays(actor, item));

/**
 * Who pays for a dark side talent: their own Force Point, or the site.
 * @returns {Promise<"point"|"site"|null>}   null: called off
 */
export async function whoPays(actor, item) {
  const have = actor.system.forcePoints?.value ?? 0;
  return foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><p>${esc(S("offer"))}</p></div>`,
    buttons: [{ action: "site", label: S("sitePays", { score: (actor.system.darkSide ?? 0) + 1 }), icon: "fa-solid fa-fire-flame-curved" }, ...(have ? [{ action: "point", label: S("ownPoint", { n: have }), icon: "fa-solid fa-star" }] : [])] }) ?? null;
}

/** What the sheet of one who feels it says about the place; "" for anybody else. */
export function siteText(actor) {
  const site = actor.system.darkSite, n = siteBonus(site, actor.system.darkSide ?? 0, actor.system.abilities.wis.value);
  return (site && actor.system.rules?.has("forceSensitivity")) ? S(n ? "sheetDark" : "sheet", { name: S(site), n }) : "";
}

/* -------------------------------------------- */

const again = scene => { for ( const t of scene?.tokens ?? [] ) refresh(t.actor); };
function refresh(actor) { if ( !actor ) return; actor.reset(); if ( actor.sheet?.rendered ) actor.sheet.render(); }

/** The choice of site, in the settings of a scene or a region. */
function choice(app, html, where) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], now = app.document?.flags?.[ID]?.darkSite ?? "";
  if ( !root || root.querySelector(".saga-dark-site") ) return;
  const box = document.createElement("fieldset");
  box.className = "saga-dark-site";
  box.innerHTML = `<legend>${esc(S("title"))}</legend><div class="form-group"><label>${esc(S(where))}</label><div class="form-fields"><select name="flags.${ID}.darkSite">
    <option value="">${esc(S("none"))}</option>${Object.entries(SAGA.darkSites).map(([k, n]) => `<option value="${k}"${k === now ? " selected" : ""}>${esc(S("choice", { name: S(k), n }))}</option>`).join("")}</select></div></div>`;
  (root.querySelector(where === "scene" ? '.tab[data-tab="basics"]' : '.tab[data-tab="appearance"]') ?? root.querySelector("form") ?? root).append(box);
}

/** Called at init. */
export function registerDarkSites() {
  Hooks.on("renderSceneConfig", (app, html) => choice(app, html, "scene"));
  Hooks.on("renderRegionConfig", (app, html) => choice(app, html, "region"));
  // Those there are worked out again when the place changes, or they walk in or out. (A scene's own flags: ground.mjs.)
  Hooks.on("canvasReady", c => { if ( c.scene?.flags?.[ID]?.darkSite || c.scene?.regions.some(r => r.flags?.[ID]?.darkSite) ) again(c.scene); });
  Hooks.on("updateRegion", (region, changed) => { if ( region.flags?.[ID]?.darkSite || foundry.utils.hasProperty(changed, `flags.${ID}.darkSite`) ) again(region.parent); });
  for ( const hook of ["createRegion", "deleteRegion"] ) Hooks.on(hook, region => { if ( region.flags?.[ID]?.darkSite ) again(region.parent); });
  Hooks.on("updateToken", (token, changed) => { if ( ("_regions" in changed) && token.parent?.regions.some(r => r.flags?.[ID]?.darkSite) ) refresh(token.actor); });
}
