/**
 * The system's own menus in the toolbar on the left. Whatever opens a window goes in here, never among the token controls. A short
 * list is one menu ("GM Tools" for the GM, "Party Tools" for the players); a long one is a button for each part (menusFor).
 *
 *     addTool("sagaTime", { group: "downtime", title: "SAGA.Time.title", icon: "saga-art saga-art-time", open: () => openTime(), gm: true })
 *         group: which part of the menu it stands in (GROUPS; one that names none goes under "more")
 *         gm: only the GM has it; when: asked each time the toolbar is made, false leaves it out
 *
 * It is a control of Foundry's like any other: its tools are Foundry's own buttons. While it is the open control, the column of
 * buttons is dressed as a list (dress): each button carries its name beside its icon, the groups have captions, and a line at the
 * top narrows the list as one types. Nothing else about the buttons changes, so the keyboard and Foundry's own handling still work.
 */
const MENU = "saga";
/** The parts of the menu, in the order a session goes: what is opened at its start, in a fight, between adventures, in space, on the map. */
export const GROUPS = ["session", "encounter", "downtime", "space", "scene", "more"];
/** The order inside the parts: what is used together stands together, the most used first. */
const ORDER = ["sagaSessionBegin", "sagaSession", "sagaBriefing", "sagaContacts", "sagaOrg", "sagaIdeas", "sagaDice",
  "sagaEncounter", "sagaCallCheck", "sagaChallenge", "sagaChallengeNow", "sagaLoot", "sagaNpcPaste",
  "sagaTime", "sagaDowntime", "sagaShop", "sagaWorkstation", "sagaGamble", "sagaChips",
  "sagaGalaxy", "sagaJump", "sagaSpaceHazard", "sagaCentre",
  "sagaConsoles", "sagaObjects", "sagaBackdropMove"];
/** From how many tools on the menu has its line to search in. */
const SEARCH_FROM = 9;
const added = new Map();

export function addTool(name, { title, icon, open, gm = false, when = null, group = "more" }) { added.set(name, { title, icon, open, gm, when, group: GROUPS.includes(group) ? group : "more" }); }

/** The tools of the menu for this user, in their order: part by part, and within a part as ORDER has them (the rest after, as they were added). */
export function toolsFor(isGM) {
  const place = ([name, t]) => GROUPS.indexOf(t.group) * 1000 + ((ORDER.indexOf(name) + 1) || 999);
  return [...added].filter(([, t]) => (isGM || !t.gm) && (t.when?.() !== false)).sort((a, b) => place(a) - place(b));
}

/**
 * The menu as it is shown: its parts with their tools. A part with nothing in it is left out; with a single part there are no captions.
 * @returns {{ captions: boolean, search: boolean, groups: { group: string, tools: string[] }[] }}
 */
export function menuFor(isGM) {
  const groups = [];
  for ( const [name, t] of toolsFor(isGM) ) { if ( groups.at(-1)?.group !== t.group ) groups.push({ group: t.group, tools: [] }); groups.at(-1).tools.push(name); }
  const count = groups.reduce((n, g) => n + g.tools.length, 0);
  return { captions: groups.length > 1, search: count >= SEARCH_FROM, groups };
}

/** From how many tools on the menu is no longer one list: each part then has a button of its own in the toolbar, with a short list. */
const SPLIT_FROM = 9;
/** A part's own button. */
const GROUP_ICONS = { session: "group-session", encounter: "group-encounter", downtime: "group-downtime", space: "group-space", scene: "group-scene", more: "gm-tools" };

/**
 * The buttons the system puts in the toolbar for this user: one menu with everything while that is a short list, otherwise one for each part.
 * @returns {{ name: string, title: string, icon: string, tools: string[] }[]}
 */
export function menusFor(isGM) {
  const plan = menuFor(isGM), count = plan.groups.reduce((n, g) => n + g.tools.length, 0);
  if ( !count ) return [];
  if ( count < SPLIT_FROM ) return [{ name: MENU, title: isGM ? "SAGA.Toolbar.gm" : "SAGA.Toolbar.party", icon: isGM ? "saga-art saga-art-gm-tools" : "saga-art saga-art-party-tools", tools: plan.groups.flatMap(g => g.tools) }];
  return plan.groups.map(g => ({ name: `${MENU}-${g.group}`, title: `SAGA.Toolbar.group.${g.group}`, icon: `saga-art saga-art-${GROUP_ICONS[g.group] ?? "gm-tools"}`, tools: g.tools }));
}
const isMenu = name => (name === MENU) || String(name ?? "").startsWith(`${MENU}-`);

/** Whether a tool's name answers what was typed: every word typed is found in it. */
export function answers(name, typed) {
  const words = String(typed ?? "").toLowerCase().split(/\s+/).filter(Boolean), text = String(name ?? "").toLowerCase();
  return words.every(w => text.includes(w));
}

let typed = "";

/**
 * Room for the list beside whatever floats over its column (the game clock stands there, and can be dragged anywhere). If the whole
 * list fits above it, it stays where it is; if not, it stands to the right of it and may run down past the players' list, nearly to
 * the foot of the window. Too long for that, it scrolls: it never lies under the clock and is never cut off.
 */
function room(menu) {
  const left = document.getElementById("ui-left");
  menu.style.maxHeight = ""; menu.style.marginLeft = ""; left?.style.removeProperty("--saga-tools-shift");
  const mine = menu.getBoundingClientRect();
  let top = Infinity, right = 0;
  for ( const el of document.querySelectorAll("#saga-clock, #saga-charges") ) {
    const r = el.getBoundingClientRect();
    if ( r.width && r.height && (r.left < mine.right) && (r.right > mine.left) && (r.top < mine.bottom) && (r.bottom > mine.top) ) { top = Math.min(top, r.top); right = Math.max(right, r.right); }
  }
  if ( !right ) return;
  const above = Math.floor(top - mine.top - 8);
  if ( above >= menu.scrollHeight ) return;
  const shift = Math.ceil(right - mine.left + 8);
  // Beside it, unless that would push the list off a narrow window: then the room above it has to do.
  if ( mine.left + shift + mine.width <= window.innerWidth - 8 ) { menu.style.marginLeft = `${shift}px`; left?.style.setProperty("--saga-tools-shift", `${shift}px`); menu.style.maxHeight = `${Math.max(160, Math.floor(window.innerHeight - mine.top - 96))}px`; }
  else menu.style.maxHeight = `${Math.max(96, above)}px`;
}

/** Dress Foundry's column of tool buttons as the menu's list, while this menu is the open control. */
function dress(app, element) {
  const menu = element?.querySelector?.("#scene-controls-tools > menu") ?? element?.querySelector?.("menu#scene-controls-tools") ?? element?.querySelector?.("#scene-controls-tools");
  if ( !menu ) return;
  const on = isMenu(app.control?.name);
  menu.classList.toggle("saga-tools", on);
  if ( !on ) return;
  const loc = k => game.i18n.localize(k), esc = foundry.utils.escapeHTML, mine = new Map(toolsFor(game.user.isGM)), here = Object.keys(app.control.tools ?? {}).filter(n => mine.has(n)),
    plan = { captions: new Set(here.map(n => mine.get(n).group)).size > 1, search: here.length >= SEARCH_FROM };
  let last = null;
  for ( const button of menu.querySelectorAll("button.tool[data-tool]") ) {
    const name = button.dataset.tool, t = mine.get(name), li = button.closest("li"), label = loc(t?.title ?? app.control.tools?.[name]?.title ?? name);
    // Its name stands beside it, so it needs no tooltip to say it.
    button.insertAdjacentHTML("beforeend", `<span class="saga-tool-name">${esc(label)}</span>`);
    button.removeAttribute("data-tooltip"); button.setAttribute("aria-label", label);
    li.dataset.name = label; li.dataset.group = t?.group ?? "";
    if ( t && plan.captions && (t.group !== last) ) li.insertAdjacentHTML("beforebegin", `<li class="saga-tools-caption" data-group="${t.group}" role="presentation">${esc(loc(`SAGA.Toolbar.group.${t.group}`))}</li>`);
    if ( t ) last = t.group;
  }
  if ( !plan.search ) { typed = ""; room(menu); return; }
  menu.insertAdjacentHTML("afterbegin", `<li class="saga-tools-search"><input type="search" value="${esc(typed)}" placeholder="${esc(loc("SAGA.Toolbar.find"))}" aria-label="${esc(loc("SAGA.Toolbar.find"))}" autocomplete="off" spellcheck="false"></li>`);
  const box = menu.querySelector(".saga-tools-search input");
  const narrow = () => {
    typed = box.value;
    const rows = [...menu.querySelectorAll("li[data-name]")];
    for ( const li of rows ) li.hidden = !!li.dataset.group && !answers(li.dataset.name, typed);
    for ( const cap of menu.querySelectorAll(".saga-tools-caption") ) cap.hidden = !rows.some(li => (li.dataset.group === cap.dataset.group) && !li.hidden);
  };
  box.addEventListener("input", narrow);
  // Enter opens the first one left; Escape clears the line.
  box.addEventListener("keydown", event => {
    if ( event.key === "Enter" ) { event.preventDefault(); menu.querySelector("li[data-group]:not([data-group='']):not([hidden]) button.tool")?.click(); }
    else if ( event.key === "Escape" ) { event.stopPropagation(); box.value = ""; narrow(); }
    else event.stopPropagation();
  });
  if ( typed ) narrow();
  room(menu);
}

export function registerToolbar() {
  Hooks.on("getSceneControlButtons", controls => {
    const all = new Map(toolsFor(game.user.isGM)), select = controls.tokens?.tools?.select;
    menusFor(game.user.isGM).forEach((menu, at) => {
      // Tokens are picked and moved as ever while it is open: it has the token layer's own way of selecting.
      const tools = select ? { select: { ...select, order: 0 } } : {};
      menu.tools.forEach((name, i) => { const t = all.get(name); tools[name] = { name, title: t.title, icon: t.icon, order: i + 1, button: true, visible: true, onChange: () => t.open() }; });
      controls[menu.name] = { name: menu.name, title: menu.title, icon: menu.icon, order: 90 + at, visible: true, activeTool: select ? "select" : null, tools,
        onChange: (event, active) => {
          if ( !active || !canvas.ready || canvas.tokens.active ) return;
          // The token layer brings its own menu along: this one is put back.
          canvas.tokens.activate();
          ui.controls.activate({ control: menu.name });
        } };
    });
  });
  Hooks.on("renderSceneControls", (app, element) => dress(app, element));
  window.addEventListener("resize", () => { const menu = document.querySelector("#scene-controls .saga-tools"); if ( menu ) room(menu); });
}
