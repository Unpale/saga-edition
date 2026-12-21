# Saga Edition system: to do

Things decided on but not built yet.

## Waiting on the owner

- **Readings made for prestige classes, to confirm or change.** While the Dark Side Score is below Wisdom a Sith class loses its features and the talents taken at its levels, but keeps its base attack and defense bonuses;
  Contraband is paid for at its base price, as the rule says, while Resources are free; an officer without a level history may share any talent of the four trees; a weapon built on the spot may be one size larger than its builder;
  Unexpected Results is a button on the attack's card; a droid with Sapience is always open to mind-affecting effects from its own side, and never to an enemy's.
- **Readings made for the third round, to confirm or change.** Coordinated Barrage counts every ally whose help the attack carries; an attack sent to somebody else keeps its roll and is set against their own defense;
  a mount must be a living creature larger than its rider, on its side; everyone on the scene is in a fight begun by Surprise Strike; Protective Reaction works for any follower beside the attacker, not an akk dog alone; a creature that grows takes the space of its new size;
  Combat Trance ends when a round goes by without a melee attack; the larger squares of Force Storm (Acid Rain) lie half a square down and to the right where they cannot be centred; On-Board System Link counts as always plugged in.
- **Readings made for the last round of abilities, to confirm or change.** A creature denied its Dexterity bonus loses every dodge bonus too; Uncanny Luck's and Skill
  Confidence's dice count from the die as rolled; Spring the Trap looks at initiative once everybody has rolled; an increase to climb, swim or fly speed does nothing for one
  who has no such speed; Stalwart Subordinates goes on every ally within 12 squares when it is used and stays if they walk away; Improved Crucitorn answers any hit past the threshold.
- **Readings made for the second pass, to confirm or change.** Improved Healing Boost brings Vital Transfer to 2 more points per class level in all, not 3; Krath Surge's and Combustion's extra die is a d6;
  Flash and Clear's concealment is the target's -2 on attacks against you; Droid Shield Mastery's two swift actions are taken as a move action.
- **Readings made at the workstation, to confirm or change.** A Starship Designer customization tried again costs
  one and a half times the first try (the rule's "half again as much"); a designed ship is built by paying for
  its frame, with no time or check; a frame's trade that is real but rounds to no emplacement points is still
  offered, showing +0; a droid system that fails to go on is not lost and is tried again for nothing; giving up
  cargo or escape pods takes no time and no check.
- **Readings made in the added content, to confirm or change.** A mine with no attack bonus of its own attacks at +10,
  as every one that states a bonus does; "favorable" and "unfavorable circumstances" are +2 and -2; a liquid cable
  trap is set against Reflex Defense; spice affects only the living.
- **Readings made for followers, to confirm or change.** A human follower may take the full base attack progression as
  its one thing of another template; an akk dog's template bonus goes on top of its set ability scores; a follower
  with nothing to do fights defensively in the ordinary way (+2, or +5 trained in Acrobatics, and -5 on attacks of
  opportunity), not as a total defense.
- **Readings made for vehicle combat, to confirm or change.** Tactical Fire lasts to the start of the ship's next turn, and
  counts for whoever is inside at the moment, except where the ship's own rule speaks of beginning a turn there; the attack of an attack run is part
  of its one standard action; Fast Attack Specialist is a full attack by the pilot with a weapon that has Double Attack or the like;
  a gunner's maneuver can be used from the pilot's seat at the pilot's own weapons.

## Workstation: what is still open

- **Stock systems of craft.** 1,545 of 1,796 have the emplacement points and cost of the listed system they
  are, so taking one off frees its points and gives it a resale value. A weapon was matched from its name and
  damage (`tools/authoring/vehicles/stock-weapons.json`, each entry with how sure it is and why;
  `tools/authoring/stock-systems.cjs` applies it). Where a plural name deals a die or two more than any listed
  weapon it is read as fire-linked: an inference, and a four-gun fighter is priced as a linked pair. 26 more were given
  the price of a weapon with the same statistics under another name (`tools/authoring/stock-infer.cjs`). Left at nothing:
  74 weapons with no such twin or twins that disagree (`tools/vehicle-systems-unpriced.md`), and shields and
  hyperdrives of ratings and classes the list has none of. These cost 0 for the GM to set; their emplacement points are
  the nearest listed system's (`tools/authoring/stock-points.cjs`).
- Not tested at the workstation: assistants with the calendar off; the planning windows at a narrow width.
- The opening crawl has been run with one player, not with several on separate computers.
- A droid working on itself sees the plain DC in the shop; the 5 more shows in the plan and on the project.
- A player who may not make actors is told "that needs the GM: it changes another character" when starting a
  new droid, craft or design: the words do not fit.
- A craft's maker is not kept, so the rule that one maker's stock craft have five spare emplacement points is
  applied only to the craft named for it.
- Craft and droids already in a world keep the escape pods and spare points they had: only the compendium was
  given the new figures.
- Nothing stops an item's owner, a droid or a craft being used while it is on a project; hired workers on a
  craft cost nothing; salvaging takes no time on the calendar.
- A class's prerequisites (feats, talents, systems needed) are not on its sheet in a form that takes a search
  key, so those names are still typed.
- The chat lines a project posts are not told apart by project when cleaning up after one.

## Gear

- **Carrying.** The load is set against Strength and size: a heavy load, what can be lifted, what can be
  strained at. A heavy load's skill penalty, speed and running are applied; overloaded, the Dexterity bonus
  to Reflex Defense goes and speed is 1 square. Not applied: the 1 square being a full-round action, and a
  dragged load weighing less by the surface (half on normal ground, a fifth on wheels, a tenth with no
  friction).
- **Containers.** A container with a "holds (kg)" number refuses what would not fit and shows how full it
  is. What is stowed still counts toward the load.

## Skills

- **Skill uses.** 295 uses in the Skill Uses compendium: those anyone may make and those a talent, feat or species
  trait gives (listed on the item as "skill uses it gives"). A use's result is applied by its effects (hit points,
  the condition track, conditions put on or taken off, a persistent condition cleared, a carried poison, disease or
  radiation ended, damage, attitude), again after a Force Point or a reroll. An effect can be for one kind of target
  only (living, droid, vehicle). Still in words: what a result tells the character (information), movement, and
  objects as targets (they are not actors).
- **A DC from elsewhere** is the attack roll just made on the user (Block, Deflect and the like), a formula, or the
  DC the hazard carried by the target names for that skill (Treat Poison, Disease, Radiation). A surface's DC is
  still typed in.
- **Set against another's check.** With a target and a skill named, the other side is asked to roll and each answer
  settles the use against that creature; where either of two skills may answer, the request has a button for each.
  Deceive and Alternative Story are set against a check or a defense by the case: the two cases of Deceive are uses
  of their own.
- **Aid Another** is a use of every skill: 10 or more gives the creature targeted +2 on its next check of that
  skill. What a talent or feat changes about it (a larger bonus for some allies, no roll needed) is a note on that
  roll. Aiding an attack and suppressing an enemy are attacks and are not built.
- **Retries.** A failure is remembered where the use says when it may be tried again; a player is refused, the GM is
  told and may go on. A day is ended by the sheet's New day button, or by the clock.
- **What a use needs** must be owned (the GM may roll without); what it uses up is counted (First Aid, Critical Care).
- **Modifiers for one use.** About 430 are tied to their uses. About 700 conditional skill modifiers are about a
  circumstance (terrain, a kind of target, an ally near) or an activity no use covers (sensors, dogfights),
  and stay a choice or a note on that skill's rolls.
- **Shortcuts.** The combat block lists the uses made in a fight that something of the character's gives them, and the
  common ones (where a use needs training, with it), each only while it applies (the use's "on the combat block only
  while": prone, grappling, a lightsaber or weapon in hand, a free hand, riding, aboard a vehicle). Use the Force uses
  are on the Force tab. Which uses go where is a field on the use.
- **A skill rolled in another's place** (Force Perception) is rolled as that skill, and can be switched off in the
  sheet's settings.
- **Attitude** is a field on a creature; Change Attitude reads and moves it. Nothing else uses it yet.
## NPCs and creatures

- **The NPC sheet.** An NPC opens on a sheet of its own: its statistics stay in sight above three tabs (what it does
  in a fight, what it carries, its skills and the rest), and it is narrow enough to stand beside others. It is
  another view of the same actor: building one (classes, talents, feats) is done on the full character sheet,
  which its wrench opens. Feats and talents are added, opened and removed on the creature sheet itself, and each skill has its
  Trained and Skill Focus boxes and its misc number there. The Challenge Level comes from its classes, or is typed. Species and classes are there too, with a class's levels typed on its tag (shown but not editable for a creature built level by level, whose levels are counted from its history). Not done: no way to paste a statistics block in.
- **Ready-made NPCs and creatures.** A compendium of 531: 121 beasts (23 of them mounts) and 410 NPCs, each built from the system's own
  classes, species, feats, talents, powers and gear, with a creature's bite or claws as natural weapons. Hit points,
  defenses, damage threshold, skills and Challenge Level show the figures of each one's statistics block: where the
  system works out something else, the difference is in the "misc" of that number (a creature's Reflex difference is
  its natural armor). Damage reduction (also the kind that counts only against some damage, or even against a lightsaber), and flying,
  swimming, climbing and burrowing speeds, are on the actor. Not
  done: every figure is the system's own, with no hidden adjustments; checked against the blocks, 735 of 801 attack lines
  and 3,003 of 3,259 defenses and skills match, and what is left (the blocks' own mistakes, with their causes) is in
  `tools/npc-differences.md`; nine have a
  base attack bonus one off the block's; about 200 kinds of possession with no compendium entry (uniforms, robes,
  some armors) are named in the notes; named individuals and heroes are left out, as are fan-made pages, squads and
  droids (which have a compendium of their own). The class of beasts is in the Classes compendium.
- **Creature abilities.** 117 in the Creature Abilities compendium, on the creatures that have them. One that
  makes an attack of its own (a poison, a stench, a wail) is a hazard the creature owns: it follows the damage of
  the weapon it rides on, or attacks whoever starts a turn near, or is used on all within its reach, by its fields.
  The rest are special abilities: modifiers, effects with a button, hit points regained each turn. Still by hand:
  - **What follows a creature's grapple.** A bite that grabs, or grapples at once, does so (Improved Grab, Devour,
    Tentacle Grab, Prehensile Tongue, Web Snare), and Constrict sets the crush damage. Still by hand: what devouring
    or enveloping then deals each round, pulling a held creature closer, Drag Away, and Gray Fear Moss's hold.
  - **A cone or a square for a creature's own attack.** Sonic Blast and Web are set against whoever is targeted;
    an owned hazard's area is only a circle round the creature.
  - **Damage multiplied or halved by what it is.** Incredible Strength and Battering Rush double it; Semi-Corporeal
    halves it by the weapon's kind; Sonic Vulnerability adds a die to what it takes.
  - **A state that begins or ends by itself.** A rage that starts at a damage threshold or lasts so many rounds
    and then costs a persistent step; a cloak that ends when its wearer attacks or its turn ends; Regenerate from
    0 hit points; Light Susceptibility while in the light.
  - **An attack that waits.** Induce Raging Madness attacks at the start of the target's next turn, not when the
    damage is dealt.
  - **A rider on a hit that deals no damage.** Prehensile Tongue; it has a button.
  - **Auras.** One does not reach whoever acts first when a fight begins, does not check line of sight, and one
    creature under several of the same kind is attacked by each.
  - **What is counted in hours or minutes.** Mnggal-Mnggal Seed, Rakghoul Disease's five minutes.
  - **At the bottom of the track: immobilized, not unconscious.** Four poisons say so in words.
  - **Counting its own kind.** Overwhelm, Pack Lord and Swarm Attack count any ally near, not only its kind.
  - **A weapon's attack against another defense.** Attack the Mind (Will, energy damage, ignoring reduction and
    shields) is not set on the creature's weapon.
  - **Keeping others from the Force.** Nullify Force is a description only.
  What a prestige class gives the NPCs who have it (Delay Damage, Command Cover, Serenity, Familiar Foe and the
  like) is under Prestige classes.

## Combat

- **Amounts the player picks.** Power Attack, Power Blast, Melee Defense and Linked Defense ask how many points
  are traded and do the sum; a Beam Splitter doubles Power Blast's damage from a tick box on the attack. None of them can tell an object from a creature,
  since objects are not actors: only vehicles are left out.
- **The attack dialog.** A full attack rolls every attack it comes to. The second weapon of two has its own
  setting, range and options. A rolled-at-once attack (no dialog) is always a single one.
- **Turn reminders.** As a creature's turn begins a note says what it is under and how each thing ends. Statuses
  with no rule line yet are only named: squeezing, shut down, raging, has concealment, and Foundry's own (stunned,
  paralysed and the rest).
- **Force techniques and secrets.** Their effects are ways of using a power: those that always count are applied, the
  rest are chosen in the power's dialog, where their Force Point or Destiny Point is spent. Still only a reminder on
  their power's roll, because nothing they speak of is worked out by the system: Crucitorn, Dark Rage, Kinetic Combat,
  Phase, Rebuke, Shatterpoint, Force Trance, Language Absorption. A power's range is measured and a target beyond it is
  said on the card, never refused. Improved Energy Resistance and Resist Force go on whoever is targeted when chosen.
  Force Power Mastery and Force Power Adept are tied to every power until the chosen one is typed into them. A power's
  own square area is 2x2, except for one that stays on the map.
- **Shield Rating from a power.** Force Shield gives a Shield Rating that is worn down like an energy shield's and
  lasts until the start of its user's next turn; keeping the power going puts it up again at what the new check
  gives. With a worn energy shield as well, the better of the two stands; on a vehicle, the better of it and the
  vehicle's own generator.
- **A Force power's results.** A power's check puts in place what its result gives, and again after a Force Point
  or a reroll: by the total, and by how far each creature's defense was beaten. Set against several creatures, each
  is judged by itself and has its own line and share of the damage. Effects can knock prone, carry conditions, give
  hit points back, add dice to the power's damage, last a number of rounds and end on the target's turn. Still in
  words, because no field says it: limiting a creature's actions (said in the note at the start of its turn), what a lightsaber-form power does beyond its attack and that attack's numbers (a disarm, a push, movement; Makashi Riposte's attack dealing half damage on a miss), and Force Whirlwind's fall at the end. A power can be kept going (its action, a new check, a marker on its user that lapses at the end of the next turn); nothing checks that the user has not moved (Lightning Burst). Powers round their user take in whoever stands near enough when used; in a fight, damage that falls on a turn (Hatred, Force Light, Force Whirlwind) is rolled by itself on a card of its own when the turn comes, and applied with its button; out of a fight it is rolled from the power's card as before. Line of sight and hearing are not checked.
- **Tags on modifiers.** Modifiers about particular powers or uses are tied to them by tag, so they show only on
  those rolls. Force Power Adept is tied to every Force power: the power chosen for it is typed into the modifier's
  "only for" on the character's own copy. A skill use can cost more each time it is used since the last turn began
  (Block and Deflect, counted together, in a fight only).
- **Chat cards.** A check or attack, its damage, applying it, rerolls and Force Points are one card; a Force power's
  outcome and damage are on its check's card; a hazard, a vehicle weapon's shot with its damage, and a request for a
  check are cards of the same kind; every other message wears the same shell. Applied damage is undone from its note's right-click menu. Not done: a hit judged again after a reroll does not move what the encounter remembers of who hit
  whom; the many short notes (a vehicle's manoeuvres, recovery, crafting) are plain text in the shell.
- **Grabbing and grappling.** Grab and Grapple are buttons under a creature's attacks. A grab is an unarmed attack at
  -5 that leaves the target grabbed until it breaks the grab (a button, a standard action, one grabber for each
  of its levels). A grapple needs Pin or Trip: the attack, then opposed grapple checks rolled together, then what
  was chosen: hold, pin, pin and crush, trip, trip and throw, or a light weapon's damage. Held creatures cannot
  be moved by their players and have -2 on attacks unless with a natural or light weapon; a grapple is slipped
  with Escape Bonds against the grappler's check. Only one creature is held at a time, up to one size larger.
  Not done: the defender's check is rolled for it, with no Force Point or reroll of its own; a pinned creature is
  told it cannot act and is not stopped; a holder does not carry what it holds when it moves; an unarmed strike's
  damage is by size for Small, Medium and Large only, and Martial Arts' larger die is typed into the damage box;
  Pin and Trip in one round is not refused. A character's own copies of Pin, Crush, Trip and Throw made before
  this do nothing until the feat is dragged on again.
- **Reactions.** A creature may take only one reaction to any one action. The slip closes once one is taken; the list under the chat card still offers the rest.
- **Tumble.** A successful check means the movement after it provokes no attacks of opportunity until the next turn.
  (To withdraw, set the token's movement to Withdraw.)
- **Run.** Moving up to four times speed as a full-round action (three times in heavy armor) is shown on
  the sheet but is not an action the turn's movement knows about.
- **Tiny, Diminutive and Fine creatures.** They must enter a target's space to attack, and doing so
  provokes. Not handled.
- **A chosen target.** A talent that names one creature has an effect that marks it (its Use button, with the
  creature targeted), and what it or its allies get against that creature counts by itself when that creature
  is targeted. A class can mark too (the Assassin's Mark, from the Core tab). Giving the mark up takes it off and leaves the
  creature flat-footed against the assassin's next attack; a bonus on an ally's next attack ends with that
  attack (a damage bonus with the damage roll, so a miss leaves it until its time is up). Given up, the mark is not placed again that encounter. Not done: nothing checks the
  condition for marking (having damaged the creature, the Perception check made); and a bonus to speed or to
  a check that has no target (Jedi Quarry) is still a reminder.
- **Hazards.** A hazard is an item of its own type, with a compendium of 108 (fan-made pages left out; a few with
  damage the rules give as a multiplier or by the distance fallen have it in words). Used, it attacks a defense of each
  creature targeted, deals its damage and what else its fields say, and is applied at once. One that comes back
  each round attacks again by itself at the start of that creature's turn; one with a count of its own joins the
  turn order and asks for its targets. A suggested skill is a button on its card, and ends it where it says so. A
  dose of poison that is carried is used as the hazard of its name. Not done: one that comes back by the minute,
  hour or day is said and not counted; the air a breath mask or suit holds is not counted either, so it makes
  its wearer immune for as long as it is carried; a suit of armor that comes in a cold or a heat variant, and the
  upgrade that does the same, give no immunity until one is chosen by hand on the item;
  what a hazard does beyond damage, steps and being knocked prone is words on its card; only explosives and mines have an
  area on the map; for any other hazard, who is in it is whoever the GM targets.
- **The worded-only modifiers.** Five still depend on a sentence, each needing something the system has nothing of
  (doors and walls with hit points, damage split by type, a Dark Side Score shown to observers, an attack with another's
  weapon, a biotech penalty); a few more are partly words. All are in `tools/authoring/worded-left.md`.
- **Followers: what is still in words.** A follower moving at whoever
  attacks (Diversion Attack) and the squares Autofire Barrage adds are said and done by hand; so is whether an akk dog is next to the target. A follower who crews
  a vehicle with a turn of its own acts on its leader's turn only; its actions are not counted on the vehicle's.
- **Minions.** Attract Minion and Attract Superior Minion pick a nonheroic character from the compendium, up to the level
  they allow; it joins as a character of its own, owned with its master. Its species and the rest are the compendium's.

- **Feats and talents that could still be automated.** 3 are left, with the reason for each in `automation-review.md` outside the system folder:
  Breaching Explosive (doors and walls are not targets), Quick Modification (who built a lightsaber is not kept), Vahl's Brand (part of a hit's damage cannot have a type of its own).
- **Explosives.** A power pack bomb is made from a Power Pack or Energy Cell's Use: the packs of each die, a Mechanics check, then armed for a secret countdown and set off by the GM (an area attack at +10, a 2-square burst). Thrown like a grenade, where it lands is the GM's to place. Mine Mastery and Skilled Demolitionist change an action and stay in words.
- **Copies made before this.** A character's own copies of changed feats and talents keep their old fields until they are added again.

## Weapons and ammunition

- **Shots a weapon uses in a special way.** The Heavy Variable Blaster's Ascension mode (a tethered dart) is words.

## Gear

- **The workshop.** Gear is modified from a workshop window: a drawing with a socket for each slot, a shop,
  and a bill that is paid or applied. The drawing is one of five outlines by kind of item (pistol, long gun, blade, armor, device),
  not a picture of the item. The older list of upgrades on the Gear tab is still there beside it. A weapon's
  nickname shows on its attack and damage cards; the built name shows on the sheet only.
- **Workstation.** One shared window (a button in the token tools, and on the Crafting tab) where everything is
  built and modified: a project is an item bought, built or brought from a sheet, with the steps the workshop
  plans; a crafter and trained assistants roll; credits and salvage are paid into it; finished things go to a
  shared loot. Players own it, so it works with no GM connected, and credits owed to a character whose owner is
  away wait for them. A project takes one piece of salvage, and only while it still needs credits. Not done:
  salvaging takes no time on the calendar; a crafter's other work on the old calendar is not counted against
  the workstation's days; a tool kit is asked for building only (the one requirement the Build Object use
  names) and no rule in hand asks for a workshop, so there is none; taking 20 is not offered anywhere; the
  workshop opened from the workstation still shows its shop prices against no credits.
- **Droids and vehicles at the workstation.** A droid or a vehicle is a project like an item: dragged in from the
  Actors list, or bought, built (droids) or designed (starships, from a stock frame) through "Start project". Droid
  systems go on and off by the check for their kind; vehicle systems by emplacement points, cost by size and a
  work force; Tech Specialist gives its one modification; Starship Designer its customizations and designs.
  Readings made, each a number in the settings of the code: a customization tried again costs one and a half
  times the first try ("half again as much"); a droid system that fails to go on is not lost and is tried again
  for nothing; building a designed ship is paying for its frame, with no time or check, since none is given.
  More points are had by giving up cargo (so many tons a point, by size), by taking escape pods out of a
  Colossal or larger craft (a point for each tenth), and on a new design by what its frame gives up (crew, passengers, cargo, supplies), chosen in the
  design's own window beside the frame itself, each choice showing the number it comes to; the window says what the whole ship comes to (frame, what the
  project already holds, and the plan), and a design's cost grows by each system fitted; each is
  done at once, with no check or time, since none is given. Its planning window is the item workshop's, with a
  rail of emplacement points. A craft has a count of escape pods (space transports, capital ships and stations come with one for every
  eight aboard; it is a field of the sheet), and a tenth of them go for each point. Eighteen craft have the
  spare points their own page or the list by name gives them; the rest have 1. Not done: the five spare points
  of one maker's stock craft, since a craft's maker is not kept; that taking pods out is against the law is
  said and nothing more; who is "similar" for nonstandard is
  a mark set by hand; nothing stops a craft or droid being used while it is worked on; hired workers cost
  nothing; a new actor needs the GM connected unless the player may create actors.
- **Ledger.** Every change of a character's credits is a line in their ledger, and one character can pay another. A character sheet for a droid or an NPC has no ledger button
  unless it uses the character sheet's Equipment tab.
- **Calendar.** It is not only for downtime: the GM ends a day whenever they like. Work that takes a Mechanics check (a step of a job on the bench, hours on a project) is put
  on a shared calendar of eight working hours a day; others join as helpers, everyone rolls on the day it falls
  due, and it is decided and done when the GM ends the day. A GM setting switches it off, and help is then typed
  into the roll. Any activity can be put on it by hand, with a check of any skill or none: it takes the time and says how the
  check went, and what comes of it is for the table. Helpers join at any time; only one who has rolled cannot
  leave. Not done: nothing but crafting is carried out for you (healing, droid maintenance, research, regimens
  are activities typed in by hand); the
  days have no dates; a hyperspace period is opened by the GM by hand, not by the astrogation check. Fitting
  one's own gear from the workshop and scavenging go through it too.
- **Shops.** Vendors only sell. Characters sell their gear from its right-click on the sheet, to nobody in particular. A bought droid or ship part is fitted by dropping it on the craft, with no
  check or time; through the workstation it is still bought there. A droid part priced on the droid's own locomotion, and
  anything else the rules give no price, needs one from the GM before it can be sold.
- **Tech Specialist and Superior Tech modifications.** 24 of them are in the workshop under "Modifications",
  for weapons, armor and equipment. Not built: the droid and vehicle traits (those are actors, not items the
  workshop opens); the mastercraft bonus is words only (the device's Strength, durability and break DC are changed); Superior Tech does not check which kind of gear was chosen
  with the feat; helpers shortening the time and aiding the check are not counted; a weapon given single shots
  by Selective Fire no longer counts as autofire-only for bracing.
- **Equipment upgrades.** 70 upgrades, fitted to one item, with slots, stripping and enlarging. What an
  upgrade changes on its item (dice, shots, ranges, accuracy, settings, size, weight, critical range) is a
  list of lines on the upgrade that a GM can edit, and is made to the item while it is fitted. An upgrade can also give a weapon another
  form to switch to (the bayonet ring's "Mounted"); switching takes the action the upgrade says (a move action for the ring). Mounted, the
  bayonet is a second way to use the weapon it is on: that weapon is Large and has the blade as a form of its
  own, a melee attack that uses no shots. Items have statistics as objects (damage reduction, hit points,
  threshold, Strength, break DC) from their size, which upgrades change; nothing rolls an attack on an item or
  keeps its damage. Equipment has a size for it, set from its weight by the examples in the rules' table of objects (the rules
  list no size for equipment): a reading, which the GM changes where they see it differently. Still words: an
  overload switch's explosion; Characters'
  own copies of upgrades made before this have no such lines until bought again or edited. Powered
  upgrades (holoshroud, exoskeleton, repulsorlift unit, shockweb, shield generators) run down a round at
  the start of their owner's turn in combat and switch off when the cell is spent; out of combat nothing is
  counted. A new cell uses up an Energy Cell that is carried (and asks when there is none); a shockweb's
  discharge is a button that takes a minute off its cell. An internal generator stores four units; a new cell for an upgrade on the same armor draws on it first, and it
  fills up again when a day ends on the calendar (not hour by hour). An upgrade's limits are
  checked where they are fields (ranged or melee, weapon group, damage type, size, armor weight, named
  items); a limit only in words (slugthrowers, devices with an Intelligence score, held in one hand) is
  shown and not checked. Stripping and making larger take their credits; a failed fitting leaves the part loose and trying again costs half.
- **Worn or merely carried.** Equipment bonuses from a helmet package or a visor count while the item is
  carried; the system does not know it is being worn.
- **Charges and doses.** Gear switched on and off runs on its charges by the round (jet packs, the propulsion pack); gear used
  so many times counts each use, opens the next of a stack and is filled from what it names (fire paste's 5, a stealth field
  generator's 5 from a power pack, a hypoinjector's 8 doses). A contact poison can be put on a weapon for its next damaging hit.
  Medpacs are used up by First Aid, and a healing stimulant allows one more that day. The hypoinjector's dose is said, not
  chosen: what it holds is the table's to say.
- **Placed devices.** A force cage, a man trap and a shield cage are put down on the map from their Use button: crossing a
  cage's edge shocks, coming into a trap holds. Taking one down is deleting its region. A plasma bridge is words.

## Cybernetics and implants

- **No more advanced cybernetics for a body part** after one was rejected there: body parts are not tracked.
- **The Natural Weapon bio-implant** grows a weapon of 1d6, slashing or piercing; bludgeoning, which it also may be, is not offered.

## Backgrounds and destinies

- **Two world settings.** "Destinies" (on by default) and "Optional rule: backgrounds" (off by default): a world may
  use one, both or neither. With destinies off, the Destiny tab and Destiny Points are not shown, none are gained
  with a level, a fulfilled destiny's benefits do not count, and a destiny cannot be added. With backgrounds off,
  a background on a character does nothing and none can be added.
- **Backgrounds.** 46 in their compendium: 11 events, 11 occupations, 24 planets of origin. A character has one,
  on the Classes tab, and picks there which of its relevant skills become class skills (one, or two for a planet).
  An occupation's +2 on untrained checks with its skills is applied. Of the events: Crippled, Enslaved, Exiled's
  Skill Focus, Conspiracy's rerolls and Widowed's take 20 are applied; Marooned is a choice on the First Aid and
  Repair rolls; Bankrupt, Disgraced, Imprisoned, Orphaned, Scarred and Exiled's plotting time are words on the
  roll they touch. Not done: nothing checks that a planet of origin is not the home of the character's species.

- **Languages.** A character has those its species gives (a list on the species), its background's, and those
  chosen for it: one for each point of Intelligence bonus, and 1 + the Intelligence modifier more for each
  Linguist feat. The sheet says how many are chosen of how many allowed; nothing stops going over. Not done:
  speaking apart from understanding (a species that understands Basic and cannot speak it says so in its entry's
  name for the language); a droid's languages from its processor or a translator unit.

## Destiny

- **Starship-linked destiny.** Aboard its ship, the Destiny Point dialog offers the ship's uses by the stations held. "A Pilot
  check succeeds at its best" is said on the card, not applied to the next check.
- **The legacy destiny.** The named family legacies and what each gives on spending a Destiny Point are left out.

## Droids

- **Fitting a system.** Each kind of system has a button for its check on the droid tab (a processor has two): it
  is rolled by a character trained in the skill, the droid itself at -5. Nothing is fitted or removed by the roll.
- **Maintenance checks.** Running hours are not counted: the droid tab says the rule (a recharge every 100 hours, then an
  Endurance check each hour, DC 10 + the hours over) and has the check, at the DC the GM says. Failing moves the droid -1
  persistent step, which a recharge takes off.
- **Restraining bolt.** Switching it on holds the droid still. Attaching or removing it, and a heuristic droid
  working its own loose, are skill uses.
- **Reprogramming, memory wipes and moving a memory to a new chassis** are skill uses against the droid's Will
  Defense or a DC. What they change on the droid is done by hand.
- **Shutting down an unwilling droid** is a skill use that shuts it down. That it is grabbed is not checked.
- **Quirks, reactivating and salvaging** (optional rules, each a GM setting): a waiting quirk comes with the repair (rolled
  or chosen by the GM), a memory wipe takes software quirks away; reactivating and salvaging are Mechanics uses. Not done:
  a hardware quirk's own removal (the part replaced or repaired by 10 more than the DC) is the item taken off by hand, and
  a quirk that comes back 1d12 days after a poor repair is not counted. Overprotective's source is not in the table: read as software.
- **Stock droid models.** A few things the statistics blocks name have no compendium entry and are listed
  in the droid's notes instead: the loose tools of a tool kit (circular saw, arc welder), some one-off
  weapons and systems, and four prestige classes that are stand-ins with only attack and defense numbers
  (Elite Trooper, Officer, Melee Duelist, Commander). The first three are now the classes compendium's own; two
  droids still carry the Commander stand-in, which has no class of its own. The LON-29's block gives base attack +7
  where the Officer's rules give +8.
## Vehicles

- **Mounts.** A character can get on a beast, is carried along and gets off again; in a fight the mount takes its turn right
  after its rider's.
- **Vehicle Systems compendium.** 186 systems. Upgrades that change another weapon (double, quad,
  fire-linked, enhancements, point-defense) say what to change and are applied to the weapon by hand.
  Percentages (reinforced bulkheads, atmospheric thrusters), penetration, mines and jamming are reminders.
  Weapons whose source names no range table have none set.
- **Starship maneuvers.** 27 in their compendium, kept on the Starship tab and used from a seat. What each does is a field, and it is
  done: attacks and runs are made at once with their bonus, dogfights started and left, shields angled, a gunner's hits hamper the
  target until an engineer repairs them. Still words: where the craft moves, what action Counter gives, the attack of
  opportunity after Tallon Roll, and colliding after a failed check. The reaction maneuvers are offered at their moment. A Force Point does
  not buy one back; Combat Thrusters letting a space transport's pilot use them is not checked; a generic crew has none.
- **A whole ship.** Fire all batteries, Focused Fire, Tactical Fire and Battlefield Effects are orders at the top of the Crew tab and
  at the commander's seat. In words only: a Battlefield Effect that makes ground difficult, gives cover or concealment, or lets
  others aim faster (Ground Churner, Troop Carrier, Squad Leader, Smoker, Sniper Fire, Siege Breaker, Platoon Leader, Draw Enemy
  Fire), and Fleet Coordination's extra square. Shared Shields does not look whether the ship's own shields are up.
- **Talents and feats aboard.** Those that bear on a vehicle count by themselves or are offered when they can be used. In words only:
  Synchronized Fire, Make a Break for It, Squadron
  Tactics, Deep-Space Gambit, Fleet Deployment, It's a Trap!, Watch This, Improved Attack Run, Uncanny Dodge for a
  vehicle, and the stealth ones.
- **Craft and droids that differ from their blocks.** Checked 2026-12-21 against the rules: every figure is the system's
  own, and where a block is wrong its sheet's notes list the difference and, where known, why (a capital ship's grapple with
  the Colossal size bonus, the trained pilot's +2 left out, a droid's size or Hardened Systems left out of its threshold).
  Craft with a named ace keep a generic crew, so their blocks' attacks and initiative run higher.
- **Fighter groups.** Each weapon deals the worst damage of that weapon among the group's craft. Its craft share the leader's space.
- **Force Points on a generic crew's rolls.** An empty station's rolls are plain: a generic crew has none.
- **Vehicles compendium.** 451 craft: 119 planetary vehicles and 332 starships, each built from its statistics
  block, with its weapons, shields and hyperdrive as systems and a station for each crew member who fires. The
  block's own figures are kept on the actor (`flags.saga-edition.listed`); 407 agree with what the system works
  out for the listed crew, and 44 do not (named pilots, templates, blocks that contradict themselves) and were
  not fitted. Not done, each for the number of craft given:
  - **Several of one weapon.** A system of several ("Turbolaser Batteries (5)") fires that many times a round,
    counted in a fight, from any gunner's seat of its station's name. Craft with up to four of a weapon have a
    seat for each; a ship with more has one seat, and more are added by hand under the same name.
  - **What a block names beyond its numbers** is a line in the craft's notes: special actions (a vehicle's Battlefield Effect is chosen
    by the GM from the compendium, 107 name having one), attack options other than autofire (146), weapon properties (19).
  - **A second kind (36)**, such as an airspeeder that is also a speeder: one kind is stored.
  - **Weapon ranges (30).** Grenade and missile launchers, repeating blasters and the like have no range set.
  - **Missing from the block (47)**: fighting space at character scale (32: that of its size is used), crew quality where the crew is
    named (12), cover (7), armor (4). Left at the default, with a note.
  - **Other movement (10), vehicle templates (7), weaknesses and immunities**: no field.
## The Force

- **Force powers.** 89 powers. Using one rolls Use the Force, sets it against the target's defense where the
  power has one, shows the band reached and offers its damage. What a band does beyond damage (pushing,
  healing, conditions, flying) is shown and applied by hand or with the power's effect buttons. Powers set
  against something other than a defense (an attack roll, an opposed Strength check, the damage dealt) say so
  and are compared by hand. Maintaining a power, and what a Force Point or Destiny Point adds, are in its
  Special line. A Force Point is not blocked on a dark side power's check: the card says it may not be spent.
- **Techniques and secrets on a power.** The card for a power names the techniques and secrets the character
  has for it; they do not change its roll, range, action or damage. A secret's Use button spends the Force
  Point or Destiny Point and posts what it does.
- **Where techniques and secrets come from.** The Force tab shows how many the character's classes and feats give beside
  how many they have, in red when there are more; nothing is refused.
- **Regimens.** The band the check reaches gives its own modifiers and effects: bonuses, a talent or feat lent for the day,
  a use of a power put in the suite, Force Points kept for one kind of roll, a Force Point that is not counted toward the one
  a round. The cadences take the Dark Side Score off the check.
- **Traditions.** Joining is never refused: what the character lacks (Force Sensitivity, the species, the Dark Side Score)
  is said in red under the list. Anything else a tradition asks (being sworn to an empire) is words.
- **Force Point Recovery** gives the point back when the encounter is deleted from the tracker, to those
  who were in it from its start.

## Prestige classes

- **Conditions in words.** A class's "Needs, in words" line (membership of an organisation, having built a
  lightsaber) is shown and not checked.
- **Class features.** Every feature does what it says: modifiers, effects with a button on the Core tab (on an NPC's sheet too), goods a class may have, and a choice of its own in the level history (a medic's
  secret, an officer's shared talent). In words only: where Resources are delivered and the hour Contraband takes; what a prophetic vision shows; that a Shaper is expected to have a Shaper Hand; that a droid
  linked by Networked Mind counts as seen. The number of allies adjacent for Command Cover comes from the map.
  A character's own copy of a class made before this keeps its old fields until the class is dragged on again.

## Content not in the compendiums

The index of missing names was gone through against the rules pages: 309 entries were made (Unleashed Abilities, the
Elite Trooper's Squad Leader tree, lightsaber crystals and accessories, weapon and armor templates, hazards, mines,
Near-Humans, beast abilities, hyperdrive rings and sleds, a few NPCs). What was on it under another spelling, fan-made,
or a named character's own gear was left out. Still missing, each waiting on something the system does not have:

- **Templates.** In the Templates compendium, applied from a creature's right-click menu (sidebar or compendium):
  packs, swarms and squads; Chrysalis Beast, Sith Abomination, the five Shaped Beast alterations; Dark Side Spirit; the
  Advanced, Archaic, Antiquated, Living, Junker, Prototype and Refitted vehicle templates; the fifteen droid makers.
  Taking the trait off undoes it. Still words: maintenance and repair DCs, costs and availability; a Chrysalis beast
  already Colossal gets its +8 Strength and Constitution but not its +50 damage threshold; the junker's −5 Initiative;
  a prototype's rolled crew, passenger, cargo, carried-craft and weapon changes (said on its trait); a living craft's
  dovin basals; a dark side spirit's travel and possession; most droid makers' traits (the once-a-day and
  once-an-encounter ones are Use buttons). Area attacks by Force powers and hazards do not yet add a group's 2 dice.

## What the added content leaves in words

- **Lightsabers.** A crystal's change to the DC of building the weapon is in its description: building a lightsaber is
  not a process of its own, so the workshop asks its usual check. A crystal only its builder profits from is switched
  on by its owner; the Force Point for attuning is not taken. Fire damage from the Barab Ingot, extra dice on a critical
  hit and rerolled damage are reminders. A dual-phase lightsaber cannot hold its second crystal.
- **Weapon and armor templates.** A damage type added to a weapon is a reminder. Templates that make a weapon exotic
  offer the -5 as a choice on the attack.
- **Hazards.** Battlestation hazards are written for a station of challenge level 8 and say how to change them. What gravity stress does to a ship's Reflex Defense is set by hand. Periodic
  damage acts on count 10, which the GM sets in the tracker. A check that avoids a trap is rolled before it is used.
- **Mines.** Who steps on one is the GM's call: a mine is not placed on the map.
- **Near-Humans.** The climate, implant or cybernetic chosen with a trait is not a field.

<!-- npc-gaps:start -->
## Lists from the ready-made NPCs and creatures

Written by `tools/authoring/list-npc-gaps.mjs` from the 531 statistics blocks behind the NPCs and Creatures
compendium. A number in brackets is how many of them have it. On each actor these are only names in its notes.

- **Abilities the system has nothing for (8).** Attack options, special actions and species traits that are
  no feat, talent, power or skill use of the system's. Each needs making:
  Stealth Field Generator (2); Abominable Presence; Amphistaff Poison; Cooperative; Cover; Dark Baklash;
  Meditative Trace. (Mechanical Savant, Amorphous Nature and Illusionary Form are now traits of the Ugnaught, Ugor and
  Croke species; Tracless Tampering was Traceless Tampering misspelt.)
- **Abilities named after something the system has (227).** A feat, talent, power or skill use of that name
  exists and is on the actor where the block lists it as one. To check: that it does by itself what the block
  counts on (many are tick boxes or reminders):
  Point-Blank Shot (212); Precise Shot (94); Power Attack (74); Coordinated Attack (55); Devastating Attack
  (49); Rapid Strike (38); Rapid Shot (37); Weapon Finesse (36); Melee Defense (34); Double Attack (33);
  Careful Shot (29); Sneak Attack (24); Power of the Dark Side (23); Deadeye (21); Presence (21); Born Leader
  (20); Burst Fire (20); Mighty Swing (20); Quick Draw (20); Battle Analysis (19); Cleave (18); Dastardly
  Strike (16); Equilibrium (14); Inspire Confidence (14); Acrobatic Strike (13); Harm's Way (13); Coordinate
  (12); Assault Tactics (11); Sniper (11); Cover Fire (10); Hyperdriven (10); Indomitable (10); Knack (10);
  Share Talent (10); Stunning Strike (10); Far Shot (9); Fool's Luck (9); Keen Shot (9); Connections (8);
  Demolitionist (8); Deployment Tactics (8); Improved Disarm (8); Penetrating Attack (8); Swift Power (8);
  Force Focus (7); Gimmick (7); Redirect Shot (7); Starship Raider (7); Triple Crit (7); Channel Aggression
  (6); Controlled Burst (6); Demand Surrender (6); Disruptive (6); Draw Fire (6); Empower Weapon (6);
  Whirlwind Attack (6); Adept Negotiator (5); Dark Presence (5); Flurry (5); Skilled Advisor (5); Spacehound
  (5); Telekinetic Savant (5); Visions (5); Attract Minion (4); Battle Meditation (4); Gauge Force Potential
  (4); Gun Club (4); Hunter's Mark (4); Sith Military Training (4); Sprint (4); Surgical Expertise (4); Tech
  Specialist (4); Triple Attack (4); Trust (4); Weaken Resolve (4); Affliction (3); Ambush (3); Attune Weapon
  (3); Bolster Ally (3); Cybernetic Surgery (3); Force Haze (3); Hunter's Target (3); Inspire Fear I (3);
  Surveillance (3); Telekinetic Power (3); Temptation (3); Trample (3); Ataru (2); Charm Beast (2); Combat
  Reflexes (2); Command Beast (2); Commanding Presence (2); Cornered (2); Deceptive Shot (2); Electronic
  Sabotage (2); Flurry Attack (2); Focused Targeting (2); Friends in Low Places (2); Greater Devastating
  Attack (2); Impel Ally II (2); Inquisition (2); Inspire Fear III (2); Inspire Haste (2); Intimidator (2);
  Krath Surge (2); Natural Curiosity (2); Power Blast (2); Rend (2); Riposte (2); Scavenger (2); Stellar
  Warrior (2); Tough as Nails (2); Walk the Line (2); Accelerated Strike; Adept Spellcaster; Assured Attack;
  Attune Armor; Blind; Burning Assault; Cast Suspicion; Collective Visions; Combat Trickery; Combined Fire;
  Comrades in Arms; Concealed Weapon Expert; Counterpunch; Cover Bracing; Crush; Cunning Attack; Cunning
  Strategist; Dark Healing; Dark Preservation; Dark Side Savant; Dark Side Scourge; Defensive Circle;
  Desperate Gambit; Direct; Dirty Tactics; Dirty Tricks; Disciplined Strike; Dogfight Gunner; Drain Force;
  Dreadful Rage; Echani Training; Educated; Escort Fighter; Experienced Brawler; Expert Shaper; Fade Away;
  Fast Repairs; Find Openings; Fleet Deployment; Fleet Tactics; Flight; Fluster; Force Harmony; Force
  Talisman; Forceful Blast; Fortune's Favor; Gambler; Grazing Shot; Great Cleave; Greater Force Talisman;
  Grizzled Warrior; Hesitate; Ignite Fervor; Illusion; Impel Ally I; Improved Rapid Strike; Influential
  Friends; Innocuous; Inspire Fear II; Instinctive Attack; Intimidating Defense; Jedi Battle Commander; Juyo;
  Leading Feint; Lightsaber Throw; Lucky Shot; Malkite Techniques; Mandalorian Ferocity; Master Negotiator;
  Master of Elegance; Misplaced Loyalty; Noble Fencing Style; Oath of Duty; Personal Affront; Personalized
  Modifications; Pin; Precision Implant; Raider's Frenzy; Reactionary Attack; Relentless Attack; Republic
  Military Training; Resilience; Ruthless; Savage Attack; Scholarly Knowledge; Sentinel Strike; Sentinel's
  Gambit; Shared Notoriety; Shien; Silent Takedown; Single Weapon Flourish II; Skirmisher; Slowing Stun;
  Sniper Shot; Spontaneous Skill; Squad Brutality; Squad Superiority; Strafe; Strength Implant; Strike and
  Run; Suppression Fire; Tactical Superiority; Trailblazer; Trigger Work; Trip; Two-Faced; Unbalance Opponent;
  Vigilance; Warrior's Awareness; Wealth; Wicked Strike; Wild Sense; Withdrawal Strike; Zero Range
- **Senses (1).** Named in the notes; nothing is applied to what the creature can see or notice:
  Poor Vision
- **Other ways of moving (5).** Only the first speed of a block is on the actor; these are in the notes:
  Jet Pack (8); Jet Pack Mandalorian Battle Armor; Neo-Crusader Light Armor; Propulsion Pack; Running Attack
- **Possessions with no compendium entry (204).** Named in the notes of whoever carries them. Some are
  only clothing; some are armor or weapons the Equipment, Armor and Weapons compendiums lack:
  Jedi Robes (16); Various Personal Belongings (15); Clone Trooper Armor (12); Officer's Uniform (9); Baton
  (6); Holorecorder (6); Uniform (4); Enforcers (4); Datacards (4); Loincloth (4); Dark Clothing (3); Space
  Transport (3); Detonator (3); Wing Guard Uniform (3); Holster (3); Sith Robes (3); Sith Trooper Armor (3);
  Starfighter (2); Cloak (2); Tattered Clothes (2); Inquisitor's Robes (2); Joruba Consortium Uniform (2);
  Tools (2); Fine Clothing (2); Coruscant Guard Armor (2); Force Talisman (2); Warning Horn (2); Warrior Tunic
  (2); Shadow Guard Armor (2); Syntherope (2); Credits (2); Satchel (2); Krath Battle Armor (2); Military
  Guard Armor (2); Robes (2); Primitive Clothing (2); Villip (2); Dark Robes (2); Dark Jedi Robes (2); Blaster
  Pistol in Holster (2); Rank Insignia (2); Infra-Goggles (2); Sith Mask (2); Astromech Droid; Agricultural
  Tools; Blast Helmet and Vest (+4 Reflex) with Integrated Comlink; Datapad with Geographic Data; ARC Trooper
  Armor; Inquisitorius Uniform; Videorecorder; Tattered Clothing; Cobbled-Together Armor; Swoop Bike; Multiple
  Credit Chips; Black Robes; Bounty Hunter's License; Tough-Looking Clothes; Mercenary Uniform; Fire-Resistant
  Clone Trooper Armor; Clone Scout Trooper Armor; BARC Speeder; Commando Armor; SpecForce Uniform; Rebel
  Commando Uniform; Forged ID Ships and Badges; Mining Equipment; Satchel for Ore Samples; Coveralls;
  Corellian Security Uniform; Security ID; Large Club; Ragged and Stained Clothing; Light Ceremonial Armor;
  Blood-Spattered Robes; Dark-Colored Jedi Robes; Dathomiri Rancor Companion; Traveler's Garb; Diplomat's
  Robes; Handmaiden's Robes; Eeook Security Uniform; Blaster Rifle (Retractable Stock and Targeting Scope
  (Standard)) with Vibrobayonet; Shadow Guard Robes; Greater Force Talisman; Blank Datacards; EVO Trooper
  Armor; Small Axe; Leather Garments; Laser Scalpel; Alliance Uniform; Access Datacards; Clone Spacetrooper
  Armor; Expensive Clothes; Gamorrean Warmace; Datacard; Fused Blade; Casual Clothes; Makeshift Body Armor;
  Basic Clothing; Imperial Army Uniform; Imperial Medical Uniform; Researcher's Robes; Imperial Missionary
  Uniform; Royal Guard Armor; Royal Guard Armor (As Ceremonial Armor with Helmet Package (+7 Reflex; +2
  Perception, Low-Light Vision), Double Vibroblade, Heavy Blaster Pistol, Comlink (Encrypted, Long-Range,
  Miniaturized, Holo Capability), Utility Belt with Medpac; Droid Caller; 400 unmarked Credits; ISB Uniform or
  Street Clothes; ISB Uniform; ISB ID; Jawa Robes; Belt with Pouches containing random bits of Technology;
  Padawan Robes; Loose-Fitting Clothes; Tree Branch; Various Trophies of Battle; Credit Chip containing 1000
  credits; Mandalorian Light Armor; Paramilitary Uniform; Company Insignia; Miner's Suit; Fetish; Pouches of
  Strange Powders; Cybernetic Armor; Light Energy Shields; Repeating Blaster Carbine (Selective Fire; Stripped
  Stun Setting; Extra Power Source (2), Targeting Scope (Standard)) with Vibrobayonet and Halo Lamp; Baldric;
  Sheath; Basilisk War Droid; Whip; Nightsister Robes; Reinforced Stormtrooper Armor; Machete; Native Garb;
  Lab Coat; Anti-Jedi Propaganda; Dark Trooper Armor; Hold-Out Blaster Pistol Vibroblade; Space Transport or
  Capital Ship; Coufee; None; Prison Garb; Trident; Radtrooper Armor; Ceremonial Staff; Ceremonial Uniform;
  HX2 Antipersonnel Mine; T-65B X-Wing Starfighter; Handmaiden's Outfit; Scout Trooper Armor; Personal Speeder
  Bike; Harpoon; KnifeCategory:Humans; Security Pass; Shadow Trooper Armor; Capital Ship; Holoprojector; Sith
  Tremor Sword; Beads and Bones; Dirty Robes; Sith Talisman; Sith Interceptor; Sith Battle Suit; 10 Datacards;
  Corellian YT-1300 Transport; Illicit Cargo; Datapad with Maps; Wrist-Blades or Laser Cutters; SpecForce
  Armor; Sector Ranger Uniform; Assorted Junk; R2-Series Astromech Droid; Vehicle or Starship; Storm Commando
  Armor; Swamptrooper Armor; Flechette Launcher or Heavy Repeating Blaster; Rebreather; R-2000 Raptor Speeder
  Bike; Nebulon-Q Swoop Racer; Orange Cloak; Bodyguard Armor; Datapad with Inventory Disks; Trade Goods; Blast
  Vest; Backpack; Pack with Assorted Electronic and Mechanical Equipment; Laborer's Clothing; Desert Garb and
  Mask; Slave Garb; Worker's Clothes; Hydrospanner; Work Coveralls; Various Items of Value; Spacer's Clothes;
  Personal Belongings; Datapad with Datacards; Fine Robes; Swoop Biker's Garb; Viper Swoop Bike; Belt; Belt
  Pouch; Bespin Guard Uniform; R-4 Recon DroidCategory:Web Enhancements; Shaper Hand; Various personal
  belongings
<!-- npc-gaps:end -->
