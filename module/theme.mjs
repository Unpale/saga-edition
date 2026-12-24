// The whole of Foundry in the system's look: one class on the body, set by a setting of this computer. The look itself is styles/theme.css,
// every rule of which begins with that class, so with the setting off nothing of it applies.
const ID = "saga-edition", KEY = "foundryLook";
export const THEME_CLASS = "saga-theme";

/**
 * Whether the look is on, from what the browser has kept for this setting (a client setting is one line of JSON in localStorage).
 * On unless it was turned off: nothing kept, or something unreadable, means on.
 * @param {string|null|undefined} kept
 * @returns {boolean}
 */
export function lookFromKept(kept) {
  if ( kept == null ) return true;
  try { return JSON.parse(kept) !== false; }
  catch { return true; }
}

/** Put the class on the body of the game's window and of every window detached from it. */
function wear(on) {
  const bodies = [globalThis.document?.body];
  for ( const { window: win } of globalThis.foundry?.applications?.detached?.windows?.values?.() ?? [] ) bodies.push(win?.document?.body);
  for ( const body of bodies ) body?.classList.toggle(THEME_CLASS, !!on);
}

// As soon as this file is read, before the game has any settings: the interface is drawn in the look from its first frame.
try { wear(lookFromKept(globalThis.localStorage?.getItem(`${ID}.${KEY}`))); }
catch { /* no storage to read: the setting decides in a moment */ }

/** Called once from the init hook. */
export function registerTheme() {
  game.settings.register(ID, KEY, { name: "SAGA.Theme.name", hint: "SAGA.Theme.hint", scope: "client", config: true, type: Boolean, default: true, onChange: wear });
  wear(game.settings.get(ID, KEY));
}
