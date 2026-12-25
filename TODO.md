# Saga Edition system: to do

Things decided on but not built yet.


## Station dangers

- **A sonic sensor's range.** Galaxy at War gives a sonic sensor "its range and sensitivity" and no figure (wiki page Sonic Sensors). Each one on the
  map has its own Reach, set by the GM, or reads a region; a new one starts at 6 squares, the reach of a camera.
- **Droids masked from detectors.** A droid detector lets by the station's own droids when set so; a droid built to be masked from detectors
  (Galaxy at War, droid detectors, names no item for it) is let by with the GM's hand: no field says a droid is masked.

## Workstation: what is still open

- Not tested: assistants with the calendar off (the calendar is a world setting of the owner's world); the planning windows at a narrow width.
- The opening crawl has been run with one player, not with several on separate computers (it needs several computers).
- A class's prerequisites (feats, talents, systems needed) are not on its sheet in a form that takes a search
  key, so those names are still typed.
- The chat lines a project posts are not told apart by project when cleaning up after one.

## Skills

- **Conditional skill modifiers.** Still a choice in the roll window, because nothing on the table holds the fact (20 lines on 13 items): Screech (whether the check needs concentration), Surface Camouflage (whether the scene is out in a desert: scenes and regions carry no kind of ground), Alien Appearance, Faulty System and Paranoid (the quirk's moment, the GM's call), Communication Scanner's +5 (that the message came through it), Xcalq Stealth Pack (whose computer system it is), Croke (which species a piece of gear was made for), Signature Item (which item an opposed check is made with), Electrum Detail (what the listener knows), Stygian-Triprismatic armor (whether the searcher uses sensors), and aboard a craft Hardpoint (-10 with more loaded arrays than the ship's cost modifier: neither number is a field of the craft), Personalized Controls (whom a station was fitted to), Tactical Fire: Battle Standard (inside its area). Poor Vision, Visual Impairment and Audio Glitch are a choice only on Notice Targets and Avoid Surprise.
- **Rules of gear and talents that stay the GM's call** (the rest of the 51 lines taken off the skills in round 9 are fields now: `tools/authoring/gen-cond-skill-3.mjs`). Force Veil (sensed only within 10 km: no distance in kilometres is held anywhere). Burst Transfer's doubled Binary data (no rule gives an amount of data a round; its half time on Access Information is a field). Watch This (nothing calls a collision for flying through a capital ship's space, so there is nothing to waive). Improved Attack Run (nobody's attack run is checked for a straight line; the card says which rule the pilot flies by). Commander's Prerogative (that turn must use Share Talent or a talent of three trees: what was used in a turn is not recorded; the effect's text says it). Informer's half time (whether conditions are favorable). Droid Socket (the pilot's leave; repairs at the GM's discretion). Anti-Boarding Systems (its doors, turrets and cameras are things the GM puts on a deck map; the craft has the switch). The disguised transponder's two checks before fitting and the IFF transponder without codes (ordinary uses the GM calls for; a forged code is no object).
- **DCs the rules do not give.** Modify Poison, Refit Antiquated Vehicle or Weapon and Avoid Surprise have no difficulty in their text: the GM names it (on the request for the check, or by rolling it for the character); a player is shown no box to type one in. Question for the owner: should Avoid Surprise be set against the Stealth of the other side by itself when a fight opens (Core Rulebook, Perception, Avoid Surprise; wiki: Perception) — today the GM ticks who is aware in the window that opens the fight.
- **Aid Another.** Long-Range Spotter does not check that the ally helped can hear and understand the spotter (the 50 squares are measured). A droid of a command station's pool with no comlink or Remote Processor is said so when it is picked, not refused.

## NPCs and creatures

- **Combat gloves on a ready-made NPC.** Their damage is rolled as the unarmed strike's, so a weapon's damage Misc cannot hold
  it: the Anjiliac Thug's is 1 short of its block (1d4+7 for 1d4+8). The other 16 with gloves come out as printed.
- **A weapon that deals no damage, rerolled.** What follows a hit with it (the Prehensile Tongue's grab, the Sarlacc's
  tentacle) is set off by the attack as first rolled: a reroll that turns a miss into a hit does not set it off, and the
  card still offers a damage roll for it.
- **Mnggal-Mnggal Seed, before it hits.** Its attack every 4 hours is made by using the seed again from the creature's sheet,
  and its +10 after 12 hours is typed into the seed's attack bonus (the hours are not counted: the owner's ruling on long
  time-tracking).

## Combat

- **Hazards.** What a hazard does beyond its damage is fields (`tools/authoring/gen-hazard-riders.mjs` prints the table and the list). Left in
  words, each with its reason in that script's output: a black hole's weapon rules and Enclosed Terrain's protrusions (which of a craft's weapons
  are lasers, missiles or torpedoes, and the squares a Pilot check is made next to, are in gunnery.mjs and fleet.mjs); the cover a square of
  space objects gives against attacks into or through it (cover.mjs knows walls and creatures, not regions; the cost of entering is built); a
  fixed explosive's "whatever it is attached to", and linked mines (explosives.mjs); a falling Gargantuan or Colossal object forced downward
  (no size two above is printed). By the owner's ruling nothing counts minutes, hours or days or the air a mask holds: such a hazard stays on
  the creature with the GM's "comes back now". A trap room's ground (difficult, or flowing one way) is worked out by the active GM's page when
  the room's hazards change; "arctic" and "grip on ice" are rules a creature or its gear is given (no pack entry carries them yet).
- **Biotech that takes training.** The -5 for using biotech one is not at home with is a rule of its own (a weapon carrying the tag
  "biotech training"; Yuuzhan Vong are spared it). A ruling is wanted: which devices carry it, and which feats and talents spare their
  owner. Legacy Era Campaign Guide, Biotech General Template (wiki page "Biotech General Template"): "some Biotech devices may rely on
  natural power supplies or require specialized training ... Those without such knowledge must apply a -5 penalty to any skill checks or
  attacks made when using unfamiliar Biotech devices." Today no item of the packs carries the tag, so nobody takes the penalty, and a
  skill check made with such a device is not touched.
- **A Bantha Rush in zero gravity.** The rules call it easier and give no number (Core Rulebook, Gravity; wiki page "Gravity"), so nothing
  is added. All else of `tools/authoring/worded-left.md` applies itself now.

## Weapons and ammunition

- **The tether of the Ascension Gun and the Heavy Variable Blaster.** Fired at a point up to 30 squares away, ridden 12 squares at a time, let go
  (`module/tether.mjs`). Needs a ruling: the rules give the line's speed (12 squares a round) and no action for firing the dart in Ascension mode
  or for riding the line; today neither takes an action of the turn. The 720 kg the line lifts is not set against what its rider weighs.

## Gear

- **Droids and vehicles at the workstation.** A droid or a craft whose work is under way cannot be moved on the map; nothing stops its rolls.
  Escape pods taken out fail the ship's inspection for its Operating License; the fines for being noticed (the rule says "might") are the GM's.
- **Calendar.** A Force regimen put on the calendar is performed by the GM's client when its day ends: its player does not make the roll.
  A jump opens its period on the calendar for the party's ship only.
- **Shops.** A vendor pays the world's sell rate for anything, whatever it trades in; of a stack sold nothing goes on its shelf.
- **Tech Specialist and Superior Tech modifications.** The yard's before-and-after table does not show the figures of Superior Tech's traits.
- **An item attacked.** QUESTION for the owner (Core Rulebook, Attack an Object; wiki: Attack an Object): a held, carried or worn object has
  "a Reflex Defense equal to 10 + the object's size modifier + the Reflex Defense of the holder (not counting armor bonus or natural armor
  bonus, if any)". Built as written: 10 + size + the holder's whole Reflex Defense less armor and natural armor (a pistol held by somebody
  of Reflex 14 with +2 armor: 23). The other reading adds only the holder's bonuses to Reflex Defense (13 for that pistol). Which is meant?
  (`SAGA.objects.reflex`, `itemReflex` in module/itemtargets.mjs.) An overloaded weapon two sizes larger than its wielder cannot be
  thrown: that it goes off where it is at the end of the turn is a line in its description.
- **Placed devices.** A plasma bridge's power generator is not a thing on the map: switching the bridge off is its own Use. A cage's or a trap's
  remote (a portable computer to slice) is words.

## Backgrounds and destinies

- **Backgrounds.** Imprisoned's black market goods in half the usual time is a line of words: nothing counts the days black market
  goods take, by the owner's ruling on rules that only track time. Humans are barred from no planet of origin (their species has no one
  home world); Bakura and Corellia name species the compendium does not have (Kurtzen, Selonian, Drall).

- **Languages.** Reading and writing are not kept apart from speaking: two species entries still say "(spoken only)" in the language's
  name. A language no species in the compendium or the world knows is added to a species' own list first: the search offers nothing typed.

## Destiny

- **Starship-linked destiny.** "A Pilot check succeeds at its best" makes the die of the next Pilot check count as a 20, from that check's
  card. Where even that would not reach the DC, giving the best outcome is the GM's.

## Droids

- **For the owner.** Overprotective's origin is not in the quirk table: it is read as software. A space or gravity mine "has Stealth +5"
  (Starships of the Galaxy, wiki "Space Mines"): the mines in the compendium are found at DC 15 (the mine taking 10 on its die); say if
  it should be an opposed roll each time.
- **Stock droid models.** What a block names that has no rules of its own stays in the droid's notes: the loose tools of a tool kit
  (circular saw, arc welder), one-off weapons given as "as X with Y". The LON-29's block gives base attack +7 where the Officer's rules give +8.

## Vehicles

- **For the owner.** A craft with a firing mode (AV-7 Antivehicle Cannon, MPTL-2a): the statistics give the two modes and no action for
  changing between them (wiki "AV-7 Antivehicle Cannon"). Today the pilot's or gunner's Firing mode key costs no action: say what it should cost.
- **Atmospheric thrusters** add their share at character scale, taken as "in atmosphere"; a fight at character scale in space counts them too.
- **For the owner.** The A519 Invader's twin laser cannons (Legacy Era Campaign Guide, wiki "A519 Invader Close Support Starfighter"): anyone may
  fire a burst with them at point-blank or short range, and one who has Burst Fire does so at -2. The page goes on: "Pilots with Burst Fire can
  also use it for attacks at greater Ranges, but do not benefit from the additional damage indicated below." Today a pilot with the feat fires
  the feat's own burst beyond short range as with any weapon (-5, two dice more): say if that burst should add no dice there.
- **A craft's own crew** (the feats and talents its statistics give its crew: "What its own crew knows" on the Crew tab). At a seat nobody
  sits in they count for a shot's numbers, more attacks, a burst, the critical multiplier and what the damage ignores. What such a crew has
  as a check of its own (the 181st's Battle Analysis) and a reroll after the dice (Dark Squadron's Assured Attack) come only with a
  character who has them at that seat.
- **A harpoon's hold** (Core Rulebook, wiki "Harpoon Gun") has no end in the rule: the effect on the snared walker stays until someone takes it off.

## The Force

- **Force techniques and secrets.** Improved Dark Rage: Dark Rage bars "skills and tasks that need patience or concentration" and nothing
  says which skills those are, so neither the bar nor the technique that lifts it is enforced (a ruling is wanted: which skills).
- **Lightsaber-form powers.** Rising Whirlwind's two attacks are not held to two different targets. High Ground Defense knows difficult
  terrain and a low object only as a region of the map that costs more to cross; a low object nobody marked is the GM's to allow.
- **Networked Mind and the like.** The network holds only while droid and commander each carry a working comlink and neither is jammed.
  Jammed is: something on the creature says so (the rule "Its communications are jammed"), it is aboard a craft a com jammer reaches, or
  it stands on the scene of a droid whose Communications Jammer is switched on (1 km: farther than any map; a creature with no token
  anywhere is not counted).


## Prestige classes

- **Contraband's hour.** The hour of work that obtaining Contraband takes is a line of words, by the owner's ruling on rules that only
  track time.
- **A copy made earlier.** A character's own copy of a class made before a change keeps its old fields until the class is dragged on again.


## Content not in the compendiums

Nothing: every rules entry of the index of missing names is in a compendium. Left out on purpose: fan-made entries, names that were
only another spelling, and the personal gear of named characters.

## What the added content leaves in words

- **An armor's own condition track.** A suit that takes a hit for its wearer (Bronzium cast) has hit points and stops working at none; the
  rule also has it move down a condition track of its own, with penalties to its wearer's Reflex Defense alone (Knights of the Old Republic
  Campaign Guide; wiki "Bronzium Cast Armor Template"). The system keeps no condition track for an item.
- **A natural 1 that is rerolled.** A blade put out or a weapon left not working by a natural 1 stays so when a reroll replaces the die.
- **For the owner.** (1) An Arkanian weapon "used with an ability that consumes more than one shot in a round (such as Rapid Shot or Double
  Attack)" overheats (wiki "Arkanian General Template"): the system counts the shots that leave it in one turn, autofire among them, and not an
  attack of opportunity later in the round. Should it count the whole round, or leave autofire out? (2) A trapped grip burns whoever lit the
  blade "at the start of each of their turns until it is disarmed" (Jedi Academy Training Manual; wiki "Trapped Grip"): the system goes on
  until the trap is disarmed, also after the blade is switched off or the weapon let go; the GM ends the effect by hand. Should letting go end
  it? (3) Confusing a Baktoid droid (Scavenger's Guide to Droids; wiki "Baktoid Combat Automata") names no action: the use counts none.
  Which action is it? (4) A Krath weapon counts its bearer's Dark Side Score as 1 higher while it is carried on the body; the rule says
  "wielding". (5) A Pressure Grip does nothing of its own here: every blade goes out as it leaves the hand unless a Blade Lock holds it.
- **Maintenance of advanced, refitted and prototype craft** by the week and the month is a note on the template, by the ruling on long
  time-tracking.

<!-- npc-gaps:start -->
## Lists from the ready-made NPCs and creatures

- **Possessions that stay names in the notes (111).** Each is a line "Carries: ..." in the notes of whoever has it. None is gear
  with a rule of its own:
  - Clothing: Jedi Robes (16); Officer's Uniform (9); Uniform (5); Loincloth (4); Dark Clothing (3); Wing Guard Uniform
    (3); Sith Robes (3); Cloak (2); Tattered Clothes (2); Inquisitor's Robes (2); Joruba Consortium Uniform (2);
    Fine Clothing (2); Robes (2); Primitive Clothing (2); Dark Robes (2); Dark Jedi Robes (2); Inquisitorius
    Uniform; Tattered Clothing; Black Robes; Tough-Looking Clothes; Mercenary Uniform; SpecForce Uniform; Rebel
    Commando Uniform; Coveralls; Corellian Security Uniform; Ragged and Stained Clothing; Blood-Spattered Robes;
    Dark-Colored Jedi Robes; Traveler's Garb; Diplomat's Robes; Handmaiden's Robes; Eeook Security Uniform;
    Shadow Guard Robes; Leather Garments; Alliance Uniform; Expensive Clothes; Casual Clothes; Basic Clothing;
    Imperial Army Uniform; Imperial Medical Uniform; Researcher's Robes; Imperial Missionary Uniform; ISB
    Uniform or Street Clothes; ISB Uniform; Jawa Robes; Padawan Robes; Loose-Fitting Clothes; Paramilitary
    Uniform; Nightsister Robes; Native Garb; Lab Coat; Prison Garb; Ceremonial Uniform; Handmaiden's Outfit;
    Dirty Robes; Sector Ranger Uniform; Orange Cloak; Laborer's Clothing; Desert Garb and Mask; Slave Garb;
    Worker's Clothes; Work Coveralls; Spacer's Clothes; Fine Robes; Bespin Guard Uniform
  - Bags, belts and sheaths (the rules give them no cost, weight or use; the Backpack's page has none either):
    Satchel (2); Satchel for Ore Samples; Belt with Pouches containing random bits of Technology; Baldric;
    Sheath; Backpack; Pack with Assorted Electronic and Mechanical Equipment; Belt; Belt Pouch
  - Craft, droids and followers of no named model (a named one is a link to its compendium entry):
    Enforcers (4); Space Transport (3); Starfighter (2); Astromech Droid; Swoop Bike; Dathomiri Rancor
    Companion; Space Transport or Capital Ship; Personal Speeder Bike; Capital Ship; Vehicle or Starship; R-4
    Recon Droid
  - Papers, keepsakes and goods: Various Personal Belongings (15); Warning Horn (2); Credits of no stated sum; Rank Insignia (2); Infra-Goggles (2: the low-light vision they give is on the actor); Sith
    Mask (2); Agricultural Tools; Bounty Hunter's License; Forged ID Ships and Badges; Mining Equipment;
    Security ID; Access Datacards; ISB ID; Various Trophies of Battle; Company Insignia; Fetish; Pouches of
    Strange Powders; Anti-Jedi Propaganda; Security Pass; Beads and Bones; Illicit Cargo; Assorted Junk; Trade
    Goods; Various Items of Value; Personal Belongings; Various personal belongings
<!-- npc-gaps:end -->
