# Saga Edition: how the interface looks

The look was settled on the attack dialog and is the standard for every window of the system: sheets, dialogs,
chat cards. Read this before adding or restyling anything. The rule behind all of it: **things of the same kind look
the same everywhere.** If you need a new kind of thing, add it here first.

The reference implementation is the block "The attack dialog" at the end of `styles/saga.css` and
`attackContent()` in `module/rolls.mjs`. On sheets the same parts are set in the block "Shared parts on sheets" in
`styles/saga.css`, which comes after the older sheet rules and overrides them.

Every window of the system now follows it: the three actor sheets, the item sheet and its editor, every dialog,
and the workshop, calendar, ledger, skill uses and build windows. The block "Every other window of the system" in
`styles/saga.css` sets the parts for any window with the class `saga`, and a `renderDialogV2` hook in `saga.mjs`
gives every dialog the class `saga-dialog`, so a new window or dialog gets the look without new rules.

The chat follows it too (see "The chat card" below): a roll's card, and a shared shell for every other message.

## Words

A heading is a real title, one a designer would put there: short, a noun with some life in it, Title Case ("Battle Forecast", "The Opposition", "Dice Records").
Never a clause that explains itself ("What it costs them"). Labels are what a player would say aloud ("Health lost", "Biggest threat"). A line of text is one
natural sentence that tells the reader what it means for them. Buttons say what happens ("Award 400 XP each").

## Toolbar

A button that opens a window goes in the system's own menu in the left toolbar ("GM Tools", "Party Tools" for players) with `addTool` from
`module/toolbar.mjs`. Never among the token controls: those are for what is done to tokens on the map.
The call names the tool's part of the menu (`group`: session, encounter, downtime, space, scene); the menu shows every tool by its icon and its name.
A short list (the players') is one menu; a long one (the GM's) is a toolbar button for each part with a short list of its own, never one list that runs down the screen.
What is set up once and then left alone (Sound Effects) is a button in the game settings instead, with `game.settings.registerMenu`.

## Colours and type (CSS variables)

| Variable | Value | Use |
|---|---|---|
| `--saga-hull` | `#18202c` | window background |
| `--saga-panel` | `#222c3b` | the face of a control (chip, button, row) |
| `--saga-well` | `#10161f` | sunken areas: fields, readouts |
| `--saga-line` | `#36435a` | rules and dividers (decoration only) |
| `--saga-text` | `#e9e4d4` | text |
| `--saga-dim` | `#9eabbf` | labels, hints, secondary text |
| `--saga-edge` | `#647590` | the border of anything you can press or type in |
| `--saga-amber` | `#f0a83a` | the one accent: on, primary action, focus |
| `--saga-cyan` | `#6ad3e6` | read-outs: numbers the system worked out, and "does it now" marks |
| `--saga-alert` | `#f07a66` | warnings and errors only |
| `--saga-ok` | `#5fb3a1` | "read off the map / known" marks |

- Display face `--saga-display` ("Bruno Ace"): headings, the big numbers, the primary button. Never body text.
- Body face `--saga-body` ("Signika"): everything else. 12px in dense areas, 13px for a lone line.
- One control height everywhere: `--ctl` = 26px (22px for round chips). Only the primary button has notched corners.
- Amber means "on" or "do it". Cyan means "this is a result". Do not use either for decoration elsewhere, and do not
  introduce other colours.

## The parts

**Heading** (`h4` in a dialog, `.block-head h3` on a sheet). Display face, 10px, wide tracking, upper case, dim.
A 3×10px amber tick in front, a line fading out behind. Every section of every window uses it. No subtitles or
explanations beside a heading.

**Floating panel** (`#saga-clock`). The one thing that sits on the map rather than in a window: the game clock. Hull
face, a line border, no window header. A grip to drag it by (kept per user), a fold arrow, the read-out in the display face
in cyan, and below it ordinary chips. It starts bottom left, just above the players list, and never covers more than it must:
folded it is one line.

**Charges bar** (`#saga-charges`). Sits on top of the clock and moves with it, only while something is armed. A row per charge: its name, then a countdown in the display
face, or a guarded button: a striped cover that lifts on the first press and falls shut again after five seconds. The only red button in the system.

**Console screen** (`.saga-console`). The one window everybody watches at once. Left, the seal: four rings whose gaps line up one by one as the
computer trusts them more, in the tone of its attitude (alert, dim, text, cyan, amber), with the attitude in the display face. Right, the talk:
the computer in that tone, the player in amber on the right, a roll small and dim with its total in cyan, a file in a sunken box. While a
command is typed, suggestions open above the field: the command, its argument in cyan, what it does in dim. The GM's own column is ordinary parts.
Looking through a camera (`#saga-camera`), the map is the screen: corner brackets, and one bar at the bottom with the name and the arrows;
a dead one is a dark screen with "No signal". The Station panel (`#saga-stationpanel`) is a floating panel like the clock.

**Lightsaber Construction** (`.saga-saber`). The one picture in it is the lightsaber itself, drawn above the choices in its own color and length and changing with them; everything below is
ordinary chips, with the numbers in readout tiles beside the button.

**Sound Effects** (`.saga-sounds`). A row for each moment, one group at a time: its name (dim until it has a sound), its files as sunken tags with a cross, a quiet
"Add a sound", then volume, "GM only" and a play button once there is something to play. The same rows, without "GM only", are the Sounds tab
of an item and the Sounds section of an actor, under chips from the widest to the narrowest:
"All blasters" (weapons only), "Every Blaster Rifle", "Only this one".

**Scene** (`.saga-scene`). What everybody looks at while a skill challenge is played: the picture across the top (almost half the window for players, a strip for
the GM), what the heroes want in the display face at its foot, the score, the portraits, and the story beside them. Players press nothing until the GM calls for a roll.
People play over voice: a player's screen never asks them to type what they have just said.

**Location caption** (`#saga-caption`). One line in the display face over the lower part of the map for a few seconds: no box, only a close dark edge and a soft shade.

**Contacts** (`.saga-contacts`). A card for each person: portrait, name, where they were met. The GM's cards also say how they feel about the party: five small steps from Hostile to Helpful with theirs lit, in
the tones of the console's attitudes (alert, dim, text, cyan, amber), always with its word.

**Holographic table** (`.saga-briefing`). A picture as blue light over a dark table: its dark parts let the table through, its outlines are brighter, fine scan lines, a rare
flicker, one lens below. A marker on it is a sign in thin lines with its number in it and its word below; each kind has a shape of its own, and only danger has the alert colour.
**Session Briefing** (`.saga-session`). What everybody is shown when a session begins. Left, a report: "Last Time" in the display face with the amber rule
under it, the party's five sums as readout tiles, then a line for each hero with their picture and their own figures; the one who did most of
something has a cyan figure and a diamond. Right, the news screen: a sunken face with scan lines from top to bottom, where each headline has who
it is from in small cyan capitals, the first one large, and a bar at the foot. The only things pressed are two small chips with a drawn arrow beside
the session's number and date, for earlier and later sessions; the one with nowhere to go is dashed. In a narrow
window the news goes under the report.

**Chip** (`.saga-chip`). Every choice is a chip: a tick, one of a few, an amount. A square box 26px high with two
corner brackets (top left, bottom right), panel face, faint line border, 12px text, optional dim `small` for a
figure (`−5`, `2 swift`). This is the **bracket chip**; attack, damage and Use buttons on a sheet share its shape.
- On: amber brackets, amber edge and tint, lighter text. The same for check boxes and radios.
- Unavailable: dashed border, dim, no hover. Never hidden if the reason is only "not now".
- One-of-a-few is a row of the same chips (`.chips.set`), not a segmented control, not radio buttons.
- Never a bare check box or radio button for a choice.

**Action chip** (`button.saga-chip.act`). Something that happens at once when pressed. The same chip with a cyan
mark in front and a small arrow behind.

**Amount chip** (`.saga-chip.step`). The same chip with its number between − and +. Lit like any chip when above 0.

### On a sheet: each kind of thing you can press has its own look

A control's look says what it is, not only that it can be pressed. Do not give two kinds the same look, and do not
make a list of many things into a list of buttons.

**Check line** (`button.roll.skill`, ability rolls). A skill or ability in a list: plain text, no box, no marker
(a marker costs width and makes long names fold). The name turns amber and is underlined when pointed at; a trained
skill is bold. Dozens of these must read as a list.

**Attack and damage** (`rollWeaponAttack`, `rollAttack`, `rollWeaponDamage`). A weapon's pair: one shape, one size,
side by side, notched, panel face. The attack's figure is amber, the damage's is plain text colour. They must look
like two halves of one thing.

**Use** (`button.spend.apply`). Something done now: an ability, a power, an effect. Panel face, a cyan arrow in
front, upper-case 10px label, small notch.

**Lamp** (`button.spend` that flips a state). Ready or spent, on or off: a small round light and a word, no box.
Green and filled when ready, a dim hollow ring when spent; amber when it is a switch that is on.

**Add** (`button.add`). Puts something on the sheet. A quiet tool at the end of a heading: dim text or icon, no box
until pointed at.

**Utility** (reload, second wind, rest, recover). A small plain key: line border, 2px corners, upper-case 10px.

**Steps** (`button.step`, the condition track). A row of arrow-shaped cells pointing down the track, coloured by how
bad the step is, the current one filled. This is the one place small arrow shapes are used: they show direction.
Leave it as it is.

**Readout tile** (`.readout`, a creature's `.stat`). A number the system shows: a plain sunken box, square, hairline
border, no brackets, the figure in the display face and an 11px label under it. The damage threshold has an alert
coloured rule along its bottom. A tile you can roll from (Initiative, Perception, Use the Force) is a control, not a
readout: amber figures and amber corner brackets.

**Tick box** (`input[type=checkbox]` on a sheet). A yes or no that is part of the character: trained, Skill Focus,
persistent, a sheet setting. A 15px square with the edge colour; amber fill with a dark tick when on. Not for
choices made in a dialog: those are chips.

**Setting row** (`label.setting`). A sheet setting: a panel row with its tick box, name and what it does; an amber
bar along its left edge when on.

**In force** (`.effect-chip`). An effect on the character: a tag (green diamond, name, a small cross to end it).

**Name tag** (a feat or talent in a creature's list). A word tag you can press to open the item; amber when pointed
at.

**Buttons in a window that is not a character sheet.** A plain `button` there is a bracket chip. The one that is on
(a filter, a view) is amber like any chip. A name in a list or on a card is a name in the body face, never a
heading.

**Primary button** (one per window). In a dialog it is the footer button that confirms (`ok`, `yes`, `roll`, or the
one marked `primary`/`default`); in a window with no footer, a button classed `primary`. Amber fill, dark text, display face, wide tracking, notched corners, a chevron
after the label. Says what it does ("Roll 3 attacks"), not "OK".

**Field** (number, text, select). `--ctl` high, well background, line border, 2px radius, amber border and ring on
focus. All the same height in one row.

**Word tag** (`.tag`). A word about an item ("Dark Side", "Broken"): a small bordered rectangle, 10px, dim. Alert
colour only for a fault.

**Tag** (`.saga-known span`). Something read or worked out, not set: a small diamond in `--saga-ok` and plain text.
It must not look clickable. A dim `small` may follow for a qualifier ("first attack only").

**Switch** (`.saga-tick`). A yes or no inside a folded list of circumstances. Only there; a choice that matters is
a chip.

**More** (`details > summary`). A folded part: 11px dim text with a small chevron that turns when open. Use it for
what is rarely changed ("Set it manually", "Rules to remember").

**Readout** (`.readout`, `.preview`). Where the system shows what something comes to. Well background with faint
scan lines, a cyan rule on the box's left edge, no brackets, the figures in the display face (cyan for the roll bonus), small
upper-case column labels. A breakdown is a row of small bordered boxes, each "**+2** label".

**Row** (`.item-row`). One line per item: its lesser buttons, icon, name, tags, then controls at the right edge.
What an item can do in more than three ways goes on a second line under its name, never in front of it.

**Pips** (`.pips`, the batteries window). One small light for each thing that can be used once: green ready, amber spoken for, hollow
spent. With a tooltip that says it in words.

**Crate** (`.crate`, the vendors' workbench). A ready-made pack that is emptied into what is being built: a wooden face, its name and how much of
it is there already; a green edge when all of it is. Only for packs.

**Stamp** (`.stamp`, a shop's bill). The outcome of something that cannot be tried again: a double outline in the display face, slightly turned, green or
alert coloured, always with its word. It lands once when it happens. Only on a bill.

**Round chip** (a minor control). A weapon's setting, reload, fold the stock, second wind, rest: a fully rounded
outline 22px high, no face. Amber outline and text when pointed at; amber tint when it is the setting in use.
Round means minor: never use it for a choice that changes a roll's numbers by itself, except a weapon's setting.

## Decoration

Allowed, and already in use: the amber tick before headings, the fading rule, a short amber rule under a window's
main name, corner brackets on controls (edge colour, amber when on or rollable), faint scan lines behind a readout,
and the notched corners of the primary button alone. Small controls are never notched. Keep it to these. No glows,
gradients on controls or drop shadows.

**Corner brackets mean "you can press this".** They are only ever on controls. A number or a box that is merely
shown (a defense, the attack preview) never has them: a readout is a plain sunken box, with a cyan rule on its left
edge where it needs marking out.

## The chat card

One card holds one roll and everything that follows from it (`module/card.mjs`). It is drawn from the roll's data
each time it is shown, so each viewer gets their own version.

- **Layout for one target:** title; a verdict band across the card (a mark, the word, the target's name); two
  readout cells side by side, the check or attack and the damage; tags for what is plain to see about the target
  and what was done to the roll; the row that applies the damage; then the ways to change the roll.
- **Layout for an area:** the two cells, then one line per creature with its share of the damage and its own
  Apply, then "Apply to all".
- **Damage is rolled into the card.** Until then the damage cell holds its roll button. A reroll or a Force Point
  changes the same card and the verdict is judged again; nothing posts a second card.
- **What each viewer sees.** A target's defense and the margin: the GM only. What a total is made of (die, bonus,
  reasons, rules to remember): the GM and whoever owns the creature that rolled. Everyone else: the totals, the
  verdict, the tags.
- **Parts:** the cells are readouts (sunken, no brackets, the roll in cyan). "Apply" is the card's one primary
  button (amber, notched); once given, or on a miss, it is a bracket chip too ("Apply again" with a check mark). Roll damage, Half and an area's Apply are bracket chips. Reroll and Force Point are round
  chips. Breakdown is a folded part.
- **A Force power** uses the same card: its check, what the result gives in words, and its damage rolled into the
  damage cell. No second card for the outcome or for an effect the roll itself put in place.
- **A hazard** (`drawHazard`), **a vehicle weapon's shot** and **a request for a check** are the same card: cells,
  a line per creature, the same buttons.
- **Every other message** (damage taken, a vehicle's manoeuvres, notes, a plain die roll) gets the shell by class
  `saga-note-message`: the same header, faces and type; a button in it is a bracket chip; a banner is an amber
  band; a die roll's total is a readout. New messages need no styling of their own.
- **A message not everyone sees** (a whisper, a private or blind roll) has a crossed-out eye and the word "Private"
  or "Blind" in its header, a dashed amber edge, and a tooltip naming who sees it.
- **A verdict never relies on colour:** it has its word, and a diamond for good or a bar for bad.

## The fight on the screen

The turn order, the action bar and the slip lie over the map (`styles/hud.css`, everything inside `#saga-hud`). They are the one
place where light, slants and movement beyond the list under "Decoration" are allowed, because they have to be read at a glance
over any map. None of it is used in windows, sheets or chat cards.

- **Two looks**, the GM's choice: *ship plating* (dark metal, faces in their own colours) and *dark glass* (smoked panes, lit edges, a
  sweep of light now and then). Anything new is drawn in both.
- **Three bars**: console keys, plasma cells, energy blades. An action is the same four elements in each (`.bk` housing, `.fl` light,
  `.ov` strip, the word); only the drawing differs.
- **Colour:** amber is the turn being played and an action left; cyan is something given on top or near you; red (alert) is something done to
  you or an action blocked; each side has its edge. A state also has its word: "Used", "Force Grip", "Unaware".
- **Slants:** both ends of a piece slant the same way in the list; the bar narrows downward.
- **Every piece has a grip** (six dots): drag, arrow keys, Home or a double-click to put it back.
- **Reactions that wait for no moment** sit behind one "Reactions" key on the bar and open in the same panel as the many answers,
  under "Any Time". A reaction tied to a moment is never listed there as well.
- **No room is no reason to cut.** When the action bar cannot hold all its keys, those that are no action of the turn drop to a second,
  smaller bar under it (same plate, 28px high, 12px words); a line of answers names as many as fit (3, 2 or 1) and keeps the rest behind
  its "more" key, which opens the box with all of them.
- Text is 11px or more, over a dark face of its own, never straight on the map without a shadow.
- Under `prefers-reduced-motion` nothing moves.

## Accessibility

These are requirements, checked the same way as the rest.

- **Text contrast at least 4.5:1** against the face it sits on. Measured: text 11–14:1, dim 5–7:1, amber 7–9:1,
  cyan 8–10:1, ok 5.7–7.3:1, alert 5.2–6.6:1, dark text on amber 9:1. Never put dim text on a tinted face
  without checking; never lower contrast with `opacity` on text.
- **A control's edge at least 3:1** against the faces around it: use `--saga-edge`, not `--saga-line`, for the
  border of anything pressed or typed in.
- **Nothing smaller than 11px.**
- **Never colour alone.** A state also has a word, a shape or a weight: the lamp says "Ready", a chip that is on has
  its bar, a trained skill is bold, a warning has its triangle.
- **Keyboard focus is always visible**: a 2px amber outline, 2px off the control. A notched control drops its notch
  while focused so the outline is not cut.
- **Everything works without the pointer**: real `button`, `input`, `select`, `summary` elements; an icon-only
  control has an `aria-label` or tooltip.
- **Motion** is short (0.12s) and stops under `prefers-reduced-motion`.
- **Nothing spills.** A sheet is squeezed when the Foundry window is small. Text wraps or ends in an ellipsis inside
  its own box, rows fold, two columns become one (container queries on `.window-content`). Check every tab at the
  drawn width and at about 80% of it; `setPosition({ width })` and a scan for elements wider than their box finds
  what the eye misses.
- Calm on the eyes: dark faces, one warm accent, one cool read-out colour, no pure white, no saturated fills
  except the primary button.

## Words

- No explanations of what a section is. A label, not a sentence.
- A control says what happens. "Set it manually", "Roll the attack".
- Plain and literal: not "say it by hand", not "bonuses that apply only if you say so".
- Show only what bears on what the user is doing: a question nothing of the character depends on is not asked.
- Amounts of credits carry the credit sign before the number (`creditText`), never "cr" or "credits" after it. Several of a
  thing are named by its plural ("3 Medpacs"), not "3 × Medpac" where a plural exists.
- A question asks only what is new: not what the user knows will follow ("Sell Medpac for ⁊50?", not "…? It is gone").

## At a gaming table

The parts of `.saga-gamble`. **Playing card**: a cut-corner card in the light text colour, green for plus and red for minus with the sign always written; face down it is panel coloured. A picked card
stands up with an amber outline. A card with only a number (Kessel Sabacc, pazaak) has a
coloured band on top that says its deck or its sign. Chips are small round dots, one at risk only a ring; sets won are small diamonds. **Payout stairs**: six steps, higher for a better result, with portraits standing on the one they reached. **Chance**: small marks that are lit, always
with the words beside them. **Portrait card** (`.who`): who takes part, amber when in. The best hand or the winner is the one large amber box. **Side card** (`#saga-gametable`): what goes on
without its window, top right: name, how it stands, Open or Close; amber edge when it is your turn. **"?"**: an amber square in the title bar, for rules that players may want to look up.

## Choosing a thing

Anything that is in the compendiums or the world (a vehicle, a droid, a tradition, a feat, an item) is chosen by
searching for it, never by typing its name: nobody can know how a name was written down. The one window for it
is `module/picker.mjs` (`pickFrom`, `pickName`): a search box that narrows the list as it is typed, matching the
name and what the thing is (its kind, group, size), with Enter taking the first. A field of an item's editor that
holds the names of other things has a small search key beside it (`addFinders`, the list `FINDERS`): a new such
field is added to that list.

## When adding something

1. Find its kind in the list above and use that part's classes.
2. If it is a new kind, add it here and to the "Shared parts" block before using it.
3. Check it beside an existing example of the same kind in a screenshot.

**Small windows.** A sheet with tabs goes through `ScrollingSheet` (module/sheets/scrolling.mjs): its top stays in view while the open tab still
has about half the window; in a smaller one the whole sheet scrolls and only the tabs stay.

## On the map

Things drawn over tokens look like projections: thin glowing lines, see-through, scanlines and corner brackets, a slow pulse; the token under them stays in
sight. Pictures of objects are shaded and realistic, never cartoon icons with outlines. Between turns things hold their place; they move when something in the game moves. (What is in flight, such as a missile, drifts a little and corrects itself.) Movement stops for people who ask for less of it.
