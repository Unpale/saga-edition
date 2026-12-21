/**
 * Things one player's client may not do to another's character (hand over an item, write in their ledger, pay
 * them) are done by the GM's client on request, as a query of Foundry's: the one who asks waits for it to be done and
 * hears what came of it. With no GM connected they cannot be done, and the player is told.
 */
const ID = "saga-edition", QUERY = `${ID}.relay`;
/** How long to wait for an answer. (An operation that asks the GM something may take longer: it goes on without us.) */
const PATIENCE = 10000;
const handlers = {};

/** Say what an operation does. It runs on the GM's client, and is told who asked. */
export function onRelay(op, fn) { handlers[op] = fn; }

/**
 * Ask for an operation: done here when this is the GM, sent to the GM otherwise.
 * @returns {Promise<*>}  false when it could not be done; otherwise what it answered, if that is a word, a number or a yes or no, or true
 */
export async function relay(op, data, { noGM = "SAGA.Relay.noGM" } = {}) {
  if ( game.user.isGM ) { const answer = await handlers[op]?.(data, game.user); return plain(answer) ?? true; }
  const gm = game.users.activeGM;
  if ( !gm ) { ui.notifications.warn(noGM, { localize: true }); return false; }
  const asked = gm.query(QUERY, { op, data: JSON.parse(JSON.stringify(data ?? {})) }).then(answer => answer ?? true)
    .catch(err => { console.error(`${ID} | ${op}`, err); return false; });
  return Promise.race([asked, new Promise(resolve => setTimeout(() => resolve(true), PATIENCE))]);
}

/** What can be sent back. A document it made is no answer. */
const plain = answer => ["string", "number", "boolean"].includes(typeof answer) ? answer : null;

/** Called at init. */
export function registerRelay() {
  CONFIG.queries[QUERY] = async ({ op, data } = {}, { user } = {}) => {
    if ( !game.users.activeGM?.isSelf ) return false;
    return plain(await handlers[op]?.(data, user));
  };
}
