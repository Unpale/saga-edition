/**
 * Location caption: the place and the time of day, in one line at the bottom of the screen for a few seconds when a scene comes up.
 *
 *     flags.saga-edition.caption on the scene; empty: nothing is shown.
 *     flags.saga-edition.captionTime on the scene: the calendar's day and time stand before it ("Day 14 · 08:30 · Mos Eisley Spaceport"),
 *         while the game clock is in use (the world setting "gameClock").
 *
 * A scene that comes up at the end of a hyperspace jump (module/jump.mjs) keeps its line back until the arrival has played: `captionWaits`.
 *
 * Players have it whenever a scene comes up for them (activated for all, brought there, or gone there by themselves). The GM, who looks
 * through scenes while preparing them, has it only for the active one.
 */
import { dayWord } from "./calendar.mjs";
const ID = "saga-edition";

/** What a scene says about itself: its caption, or "". */
export const captionOf = scene => String(scene?.flags?.[ID]?.caption ?? "").trim();

/**
 * The line with the day and the time before it.
 * @param {string} text            the scene's caption
 * @param {number|null} seconds    the world's time; null: no day and time
 * @param {string} [day]           the word for a day, "Day {day}"
 */
export function withTime(text, seconds, day = "Day {day}") {
  if ( (seconds === null) || !Number.isFinite(seconds) ) return text;
  const s = Math.max(0, Math.floor(seconds)), rest = s % 86400, two = n => String(n).padStart(2, "0");
  return [day.replace("{day}", Math.floor(s / 86400) + 1), `${two(Math.floor(rest / 3600))}:${two(Math.floor((rest % 3600) / 60))}`, text].filter(Boolean).join(" · ");
}

/** What is shown for a scene now: its caption, with the day and time where the scene asks for them and the clock is in use. */
export function captionText(scene) {
  const text = captionOf(scene), timed = !!scene?.flags?.[ID]?.captionTime && !!game.settings.get(ID, "gameClock");
  return timed ? withTime(text, game.time.worldTime, dayWord(Math.floor(Math.max(0, game.time.worldTime) / 86400) + 1, true)) : text;
}

/** A scene whose line is kept back: something else (a jump's arrival) shows it when it is done. "": none. */
let waits = "";
export function captionWaits(id = "") { waits = id ?? ""; }

/** How long the line stays lit, in milliseconds: a longer one takes longer to read. */
export const holdFor = text => Math.min(7500, 3600 + (45 * text.length));

/**
 * Whether the map that is now drawn is a scene coming up.
 * @param {string} was   The scene drawn before: the same one drawn again (another level, a changed grid) has not come up
 */
export const comesUp = ({ scene, was = "", gm = false }) => !!scene && (scene.id !== was) && (!gm || !!scene.active);

const BEFORE = 500, FADE_IN = 1500, FADE_OUT = 1900;
let line = null, timer = null;

export function clearCaption() { clearTimeout(timer); line?.remove(); line = null; }

/** Show a line now, on this screen only. */
export function showCaption(text) {
  clearCaption();
  if ( !text ) return;
  const hold = holdFor(text);
  line = document.createElement("div");
  line.id = "saga-caption";
  line.setAttribute("role", "status");
  line.append(Object.assign(document.createElement("span"), { textContent: text }));
  for ( const [name, ms] of Object.entries({ before: BEFORE, in: FADE_IN, out: FADE_OUT, leave: BEFORE + FADE_IN + hold }) ) line.style.setProperty(`--${name}`, `${ms}ms`);
  document.body.append(line);
  timer = setTimeout(clearCaption, BEFORE + FADE_IN + hold + FADE_OUT);
}

/** Called at init. */
export function registerCaption() {
  let was = "";
  Hooks.on("canvasReady", canvas => {
    const scene = canvas.scene, up = comesUp({ scene, was, gm: game.user.isGM });
    if ( scene?.id !== was ) clearCaption();
    was = scene?.id ?? "";
    if ( up && (waits !== scene.id) ) showCaption(captionText(scene));
  });
  // Activated while it is on the screen already: nothing is drawn anew, but it comes up for the table now.
  Hooks.on("updateScene", (scene, changed) => { if ( changed.active && canvas.ready && (canvas.scene?.id === scene.id) && (waits !== scene.id) ) showCaption(captionText(scene)); });
  Hooks.on("renderSceneConfig", (app, html) => {
    const root = (html instanceof HTMLElement) ? html : html?.[0], L = key => foundry.utils.escapeHTML(game.i18n.localize(`SAGA.Caption.${key}`));
    if ( !root || root.querySelector(".saga-scene-caption") ) return;
    const box = document.createElement("fieldset"), tab = root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector("form") ?? root, first = tab.querySelector(":scope > fieldset"), id = `${app.id}-caption`;
    box.className = "saga-scene-caption";
    box.innerHTML = `<legend>${L("title")}</legend><div class="form-group"><label for="${id}">${L("label")}</label><div class="form-fields"><input type="text" id="${id}" name="flags.${ID}.caption" placeholder="${L("example")}"></div></div>`;
    box.querySelector("input").value = captionOf(app.document);
    // The day and the time before it, where the game clock is in use.
    if ( game.settings.get(ID, "gameClock") ) {
      box.insertAdjacentHTML("beforeend", `<div class="form-group"><label for="${id}-time">${L("time")}</label><div class="form-fields"><input type="checkbox" id="${id}-time" name="flags.${ID}.captionTime"></div></div>`);
      box.querySelector(`[name="flags.${ID}.captionTime"]`).checked = !!app.document.flags?.[ID]?.captionTime;
    }
    // Next to the scene's name.
    if ( first ) first.after(box); else tab.append(box);
  });
}
