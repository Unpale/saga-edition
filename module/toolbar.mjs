/**
 * The system's own menu in the toolbar on the left: "GM Tools" for the GM, "Party Tools" for the players. Whatever opens a window
 * goes in here, never among the token controls.
 *
 *     addTool("sagaTime", { title: "SAGA.Time.title", icon: "fa-solid fa-clock", open: () => openTime(), gm: true })
 *         gm: only the GM has it; when: asked each time the toolbar is made, false leaves it out
 */
const MENU = "saga";
const ORDER = ["sagaEncounter", "sagaCallCheck", "sagaChallenge", "sagaChallengeNow", "sagaIdeas", "sagaConsoles", "sagaTime", "sagaDowntime", "sagaShop", "sagaOrg", "sagaWorkstation", "sagaGamble", "sagaDice"];
const added = new Map();

export function addTool(name, { title, icon, open, gm = false, when = null }) { added.set(name, { title, icon, open, gm, when }); }

/** The tools of the menu for this user, in their order. */
export const toolsFor = isGM => [...added].filter(([, t]) => (isGM || !t.gm) && (t.when?.() !== false)).sort(([a], [b]) => ((ORDER.indexOf(a) + 1) || 99) - ((ORDER.indexOf(b) + 1) || 99));

export function registerToolbar() {
  Hooks.on("getSceneControlButtons", controls => {
    const mine = toolsFor(game.user.isGM), select = controls.tokens?.tools?.select;
    if ( !mine.length ) return;
    // Tokens are picked and moved as ever while it is open: it has the token layer's own way of selecting.
    const tools = select ? { select: { ...select, order: 0 } } : {};
    mine.forEach(([name, t], i) => { tools[name] = { name, title: t.title, icon: t.icon, order: i + 1, button: true, visible: true, onChange: () => t.open() }; });
    controls[MENU] = { name: MENU, title: game.user.isGM ? "SAGA.Toolbar.gm" : "SAGA.Toolbar.party", icon: game.user.isGM ? "fa-solid fa-toolbox" : "fa-solid fa-people-group", order: 90, visible: true, activeTool: select ? "select" : null, tools,
      onChange: (event, active) => {
        if ( !active || !canvas.ready || canvas.tokens.active ) return;
        // The token layer brings its own menu along: this one is put back.
        canvas.tokens.activate();
        ui.controls.activate({ control: MENU });
      } };
  });
}
