# Saga Edition system: to do

What the content itself can tell is not written here: `node packs/leftovers.mjs <file.md>` lists every rule that still stands in words, with a
verdict and the reason, and `tools/tests/leftovers.mjs` fails when a line has none. The ones marked "build" there are open work too.

## To build

- **A weapon that deals no damage, rerolled.** What follows a hit with it (the Prehensile Tongue's grab, the Sarlacc's tentacle) is set off by
  the attack as first rolled: a reroll that turns a miss into a hit does not set it off, and the card still offers a damage roll for it.
- **A class's prerequisites** (feats, talents, systems needed) are not on its sheet in a form that takes a search key, so those names are typed.
- **Reading and writing** are not kept apart from speaking: two species entries still say "(spoken only)" in the language's name.
- **The chat lines a project posts** are not told apart by project when cleaning up after one.
- **Superior Tech's traits** are not shown in the yard's before-and-after table.

## Not tested

- The opening crawl with several players on separate computers.
- Assistants with the calendar off; the planning windows at a narrow width.

## Figures the books do not give

The GM names them; nothing is invented.

- The reach of a sonic sensor (Galaxy at War): each has its own on the map, starting at 6 squares.
- The DC of Modify Poison and of Refit Antiquated Vehicle or Weapon.
- What zero gravity adds to a Bantha Rush (Core Rulebook, Gravity), and what a falling Gargantuan or Colossal object does when forced down.
- When a harpoon's hold ends (Core Rulebook, Harpoon Gun): the effect stays until someone takes it off.
- The amount of Binary data Burst Transfer doubles. Which item masks a droid from a droid detector.

## Left to the table on purpose

- **Time.** Nothing counts the air in a mask, black market waiting times, Contraband's hour, the weeks between maintenance, or a hazard's hours.
- **Judgement.** Force Veil's 10 km, Informer's favorable conditions, Droid Socket's repairs, fines for escape pods that are missing, a low object
  nobody marked (High Ground Defense), whether a Pilot check at its best is enough for a destiny.
- **Hazards.** Checks that are a move of the token or are made before or after the hazard; `tools/authoring/gen-hazard-riders.mjs` prints them.
- **Icy Ground** spares whoever has the rule "grip on ice": no published gear is of that kind, so an item is given it by hand.
- **An overloaded weapon** two sizes larger than its wielder cannot be thrown: its description says so.
- **A plasma bridge's generator** and the remote of a cage or trap are not things on the map.
- **A craft's own crew** (Crew tab) counts for shots; a check or a reroll of its own takes a character at that seat.
- **Atmospheric thrusters** count at character scale, in space as well.
- **Anti-Boarding turrets** do not count the shots of their backup power, and fire whether or not the craft's switch is on.
- **Stock droid models.** Loose tools and "as X with Y" weapons stay in the droid's notes. The LON-29's block gives base attack +7 where the
  Officer's rules give +8.
- **Backgrounds.** Bakura and Corellia name species the compendium does not have (Kurtzen, Selonian, Drall); Humans are barred from no planet.
- **Mnggal-Mnggal Seed.** Its attack every 4 hours is made from the creature's sheet, and its +10 after 12 hours is typed in.
- **A copy made earlier.** A character's own copy of a class keeps its old fields until the class is dragged on again.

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
