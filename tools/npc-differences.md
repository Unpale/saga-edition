# Ready-made NPCs: what differs from the printed statistics

Written 2026-12-25 from the sources in `packs/_source/npcs` (538 actors).

The sheets show the printed figures. Where the system works out another number for a defense, the Damage Threshold, a skill or
the base attack bonus, the difference is in that number's misc on the actor, and for a weapon's attack bonus in the weapon's own misc (`attackMisc`, a box on its row of the NPC sheet for the GM) (a beast's Reflex Defense: its natural armor): 190 actors
carry at least one such adjustment. They were worked out in the running game with `holdPrinted` of `module/npc-paste.mjs` over every
source as an unsaved actor; after a change to the system's arithmetic, measure again the same way.

What cannot be held, and so is said in the notes of the NPC itself:

- Three blocks print a base attack bonus their own attack lines do not use (Dark Lizard, Mercenary Heavy Infantry, Rakghoul): the
  rule's figure stays, so the attack lines come out as printed.
- Eight blocks print two different Initiative figures (the top line and the skill list): the skill list's is held (Beck-tori,
  Clone Trooper with Repeating Blaster, Cuy'val Dar Sergeant, Dark Lord of the Sith, Galactic Marine, Gray Fear Moss, Jedi Archivist,
  Neo-Crusader Mercenary).
- A skill a talent replaces with another (Sorcerer of Tund: Force Perception).

| NPC | In its notes |
|---|---|
| Dark Lizard | Base Attack: +4 here, +3 printed — the block's own attack lines are worked out with +4 |
| Mercenary Heavy Infantry | Base Attack: +4 here, +3 printed — the block's own attack lines are worked out with +4 |
| Rakghoul | Base Attack: +3 here, +2 printed — the block's own attack lines are worked out with +3 |
| Sorcerer of Tund | Perception: +19 here, +13 printed — Force Perception rolls Use the Force in its place |
