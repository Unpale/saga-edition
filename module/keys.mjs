/**
 * Keys under a keyboard layout of another alphabet. In some windows (a browser pane inside another program, a remote keyboard) a key
 * pressed with, say, the Greek layout on arrives with its letter but without the name of the physical key, and marked as held down.
 * Foundry goes by that name alone, so none of its keys would do anything. It is put back from the letter, before Foundry looks.
 */
const nameOf = key => /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : (key === " ") ? "Space" : "";

/** Called at init, before Foundry reads any key. */
export function configureKeys() {
  const name = event => {
    const code = (event.code || event.isComposing) ? "" : nameOf(event.key ?? "");
    if ( !code ) return;
    Object.defineProperty(event, "code", { value: code });
    // Held down only if it was down already.
    if ( event.type === "keydown" ) Object.defineProperty(event, "repeat", { value: !!game.keyboard?.downKeys.has(code) });
  };
  for ( const type of ["keydown", "keyup"] ) window.addEventListener(type, name, { capture: true });
}
