/**
 * Organizations: the tables. What each line does is in organizations.mjs; the words are under SAGA.Org in the language file.
 */

/** The kinds of organization, and the Knowledge that tells about each. */
export const TYPES = { business: "knowledgeBureaucracy", tribe: "knowledgeGalacticLore", crime: "knowledgeSocialSciences", enforcement: "knowledgeBureaucracy", force: "knowledgeGalacticLore",
  government: "knowledgeBureaucracy", military: "knowledgeGalacticLore", noble: "knowledgeSocialSciences", religion: "knowledgeSocialSciences" };

/**
 * What moves a member's standing. how: what is read off the sheet, or "deed": the GM says when it happens.
 *     by     so much, up or down
 *     pick   what is chosen for it, by the kind of thing: a species, a class, a skill, a feat ...
 *     n      a number it needs
 *     not    counts for whoever does not have it
 *     per    a deed's size: "cl" (a quarter of the enemy's), "credits" (one for each 5,000), "ask" (from by to most)
 *     once   a fact about somebody, true or not, rather than something that can happen again
 *     equal  only an enemy whose CL is at least the hero's level
 */
export const CRITERIA = {
  level: { how: "level", by: 1 }, species: { how: "species", by: 1, pick: "species" }, class: { how: "class", by: 1, pick: "class" }, charisma: { how: "ability", ability: "cha", n: 13, by: 1 }, bab: { how: "bab", by: 1 },
  skill: { how: "skill", by: 1, pick: "skill" }, focus: { how: "focus", by: 2, pick: "skill" }, feat: { how: "feat", by: 1, pick: "feat" }, talent: { how: "talent", by: 1, pick: "talent" }, forceful: { how: "force", by: 1 },
  power: { how: "power", by: 1, pick: "forcePower" }, knight: { how: "class", by: 2, pick: "class", picks: ["Jedi Knight", "Sith Apprentice"] }, prestige: { how: "class", by: 1, pick: "class" }, dark: { how: "dark", by: 1 }, wealth: { how: "wealth", by: 1 }, item: { how: "item", by: 2, pick: "gear" },
  destiny: { how: "deed", by: 1, once: true }, planet: { how: "deed", by: 1, once: true }, family: { how: "deed", by: 2, once: true }, years10: { how: "deed", by: 1, once: true }, years30: { how: "deed", by: 2, once: true }, years100: { how: "deed", by: 5, once: true },
  recommended: { how: "deed", by: 2, once: true }, partner: { how: "deed", by: 1, once: true },
  mission: { how: "deed", by: 1 }, discovery: { how: "deed", by: 1 }, defeats: { how: "deed", by: 1, per: "cl", equal: true }, justice: { how: "deed", by: 1, per: "cl" }, battle: { how: "deed", by: 1 }, razes: { how: "deed", by: 8 }, saves: { how: "deed", by: 3 }, recruits: { how: "deed", by: 1 },
  donation: { how: "deed", by: 1, per: "credits" }, ritual: { how: "deed", by: 1 },
  hated: { how: "species", by: -2, pick: "species" }, charismaLow: { how: "abilityLow", ability: "cha", n: 8, by: -2 }, lacksBab: { how: "babBelow", n: 5, by: -3 }, untrained: { how: "skill", by: -2, pick: "skill", not: true }, lacksFeat: { how: "feat", by: -3, pick: "feat", not: true },
  lacksTalent: { how: "talent", by: -3, pick: "talent", not: true }, noForce: { how: "force", by: -2, not: true }, darkBad: { how: "dark", by: -1 },
  company: { how: "deed", by: -1, once: true }, foeFriend: { how: "deed", by: -2, most: -10, per: "ask", once: true }, wanted: { how: "deed", by: -2, once: true }, deathMark: { how: "deed", by: -5, most: -10, per: "ask", once: true },
  failed: { how: "deed", by: -2 }, beaten: { how: "deed", by: -4 }, loses: { how: "deed", by: -1, per: "credits" }, steals: { how: "deed", by: -10 }, informs: { how: "deed", by: -10 }, bounty: { how: "deed", by: -10 }, kills: { how: "deed", by: -20 },
  // In an army or a large mercenary company.
  officer: { how: "classLevels", by: 1, pick: "class", picks: ["Officer"], army: true }, specialist: { how: "skillAt", n: 15, by: 1, army: true }, tree: { how: "tree", by: 1, pick: "tree", picks: ["Leadership"], army: true },
  majorFoe: { how: "deed", by: 1, per: "cl", army: true }, valor: { how: "deed", by: 2, army: true }, veteran: { how: "deed", by: 1, army: true },
  captured: { how: "deed", by: -1, army: true }, record: { how: "deed", by: -1, once: true, army: true }, badClass: { how: "class", by: -1, pick: "class", picks: ["Scoundrel"], army: true }, missionLost: { how: "deed", by: -1, army: true }, minor: { how: "deed", by: -1, army: true }, gearLost: { how: "deed", by: -2, army: true }, fled: { how: "deed", by: -2, army: true },
  major: { how: "deed", by: -5, army: true }, comrades: { how: "deed", by: -10, army: true }, secrets: { how: "deed", by: -20, army: true }, grievous: { how: "deed", by: -20, army: true }
};

const general = (cls, skill, more = ["charisma"]) => [["level"], ["class", [cls]], ...more.map(k => [k]), ["skill", [skill]], ["focus", [skill]], ["mission"], ["defeats"], ["saves"], ["recruits"], ["donation"], ["failed"], ["steals"], ["informs"], ["kills"]];
/** What a new organization of each kind goes by, until the GM changes it. */
export const START = {
  business: general("Noble", "persuasion"), tribe: general("Scout", "survival", ["bab"]), crime: general("Scoundrel", "deception"), enforcement: general("Soldier", "gatherInformation", ["bab"]), force: general("Jedi", "useTheForce", ["forceful"]),
  government: general("Noble", "knowledgeBureaucracy"), noble: general("Noble", "persuasion"), religion: general("Noble", "knowledgeSocialSciences"),
  military: [["bab"], ["level"], ["class", ["Noble"]], ["class", ["Soldier"]], ["officer"], ["prestige", ["Elite Trooper"]], ["skill", ["knowledgeTactics"]], ["specialist"], ["focus", ["knowledgeBureaucracy"], 1], ["focus", ["knowledgeTactics"], 1], ["tree"], ["majorFoe"], ["valor"], ["veteran"],
    ["captured"], ["record"], ["missionLost"], ["badClass"], ["minor"], ["untrained", ["knowledgeTactics"], -1], ["gearLost"], ["fled"], ["major"], ["comrades"], ["secrets"], ["grievous"]]
};

/**
 * What a rank brings. tier: the score it is meant for. do: "ask" (the member asks the GM for it), "stipend", "order" (gear for so many credits,
 * for a Force Point), "" (it simply holds). item: what is put on the member's sheet for it, in the fields of a special ability.
 */
const sworn = (target, value, more = {}) => ({ modifiers: [{ target, value, confirm: true, ...more }] });
export const GAINS = {
  aid: { tier: 10, item: { effects: [{ applies: "self", duration: "round", modifiers: [{ target: "aid.given", value: 2 }] }] } }, will: { tier: 10, item: { modifiers: [{ target: "defense.will", value: 2, condition: "foe" }] } }, forceSkill: { tier: 10, item: { modifiers: [{ target: "skill.@mine", value: 1, kind: "forceDie" }] } },
  stipend: { tier: 10, do: "stipend" }, droid: { tier: 10, do: "ask" }, safehouse: { tier: 10, do: "ask" }, starfighter: { tier: 10, do: "ask" }, agent4: { tier: 10, do: "ask" }, order1000: { tier: 10, do: "order", worth: 1000, allows: [""] }, travel: { tier: 10 }, freeLicensed: { tier: 10, fees: ["licensed"] },
  attack: { tier: 20, item: sworn("attack.all", 1, { type: "circumstance", condition: "foe" }) }, discount: { tier: 20, discount: 10 }, meeting: { tier: 20, do: "ask" }, persuade: { tier: 20 }, informant: { tier: 20 }, helpers: { tier: 20, do: "ask" },
  agent8: { tier: 20, do: "ask" }, transport: { tier: 20, do: "ask" }, starfighters4: { tier: 20, do: "ask" }, modify: { tier: 20, do: "ask" }, medical: { tier: 20 }, freeRestricted: { tier: 20, fees: ["restricted"] },
  capitalShip: { tier: 30, do: "ask" }, ownTransport: { tier: 30, do: "ask" }, starfighters12: { tier: 30, do: "ask" }, aide: { tier: 30, do: "ask" }, order10000: { tier: 30, do: "order", worth: 10000, allows: ["", "licensed", "restricted", "military", "illegal"] }, rival: { tier: 30, do: "ask" }, agent12: { tier: 30, do: "ask" }, freeMilitary: { tier: 30, fees: ["military"] },
  // What the ranks of an army bring, each once an encounter.
  forward: { tier: 0, item: { limit: "encounter", action: "swift", effects: [{ applies: "self", duration: "manual", grantTo: "allies", givesAction: "move" }] } },
  insight: { tier: 0, item: { limit: "encounter", effects: [{ applies: "self", duration: "encounter", endsOn: "check", modifiers: ["knowledgeBureaucracy", "knowledgeGalacticLore", "knowledgeLifeSciences", "knowledgePhysicalSciences", "knowledgeSocialSciences", "knowledgeTactics", "knowledgeTechnology", "mechanics", "useComputer"].map(k => ({ target: `skill.${k}`, value: 5, type: "insight" })) }] } },
  fieldDroid: { tier: 0, do: "ask" },
  teamwork: { tier: 0, item: { limit: "encounter", effects: [{ applies: "allies", duration: "round", modifiers: [{ target: "aid.given", value: 5 }] }] } },
  steady: { tier: 0, item: { limit: "encounter", effects: [{ applies: "allies", duration: "round", modifiers: [{ target: "attack.all", value: 1 }] }] } },
  press: { tier: 0, item: { limit: "encounter", effects: [{ applies: "allies", duration: "round", modifiers: [{ target: "attack.all", value: 2 }] }] } },
  seize: { tier: 0, item: { limit: "encounter", effects: [{ label: "standard", applies: "self", duration: "manual", grantTo: "ally", givesAction: "standardNext" }, { label: "move", applies: "self", duration: "manual", grantTo: "ally", givesAction: "moveNext" }] } }
};
/** What a new organization of each kind gives at 10, 20 and 30. */
export const START_GAINS = { business: ["stipend", "discount", "ownTransport"], tribe: ["safehouse", "medical", "rival"], crime: ["safehouse", "helpers", "order10000"], enforcement: ["aid", "informant", "aide"], force: ["forceSkill", "persuade", "aide"],
  government: ["travel", "meeting", "capitalShip"], noble: ["stipend", "meeting", "ownTransport"], religion: ["will", "medical", "agent12"] };

/** The ranks of an army: from what score, the bonus, how many special orders (minor, major, command), and what it brings. */
export const ARMY = [
  ["recruit", 1, 0, [0, 0, 0]], ["private", 4, 0, [0, 0, 0]], ["corporal", 6, 0, [0, 0, 0]], ["sergeant", 7, 1, [1, 0, 0], ["forward"]], ["warrant", 8, 2, [2, 0, 0], ["insight"]], ["chief", 10, 2, [2, 0, 0]], ["master", 11, 3, [2, 0, 0], ["fieldDroid"]],
  ["second", 12, 4, [1, 1, 0], ["teamwork"]], ["first", 16, 5, [1, 1, 0], ["steady"]], ["captain", 19, 6, [2, 1, 0]], ["commander", 21, 7, [2, 1, 1], ["press"]], ["major", 24, 8, [2, 2, 1]], ["colonel", 26, 9, [3, 2, 1], ["seize"]], ["general", 28, 10, [3, 2, 2], ["capitalShip"]]
];
/** The most an enlisted soldier's score comes to; the least an officer by class has, where the GM says so. */
export const ENLISTED_MOST = 11, OFFICER_LEAST = 12;

/** What is asked of members in return. worth: so many credits for each of their levels. more: an enemy's CL above their level. */
export const DUTIES = { danger: {}, hunt: { more: 1 }, tithe: { worth: 1000 }, supplies: { worth: 2000 }, sabotage: { worth: 5000 }, fight: {}, bringIn: {}, teach: {}, treasure: {} };

export const TIERS = ["minor", "major", "command"];
const GROUND = ["speeder", "wheeled", "tracked", "walker"];
/** Special orders. rounds: how long a barrage goes on (0: until it is called off). troops: so many for each level of the commander, and so many more. */
export const ORDERS = {
  mortar: { tier: "minor", does: "strike", attack: 10, damage: "4d6", radius: 2, rounds: 0, icon: "fa-solid fa-explosion" }, airstrike: { tier: "major", does: "strike", attack: 15, damage: "10d6 * 2", radius: 4, rounds: 10, icon: "fa-solid fa-jet-fighter" }, orbital: { tier: "command", does: "strike", attack: 20, damage: "5d6 * 5", radius: 4, rounds: 10, icon: "fa-solid fa-satellite" },
  basicIntel: { tier: "minor", does: "intel", bonus: 5, icon: "fa-solid fa-file-lines" }, detailedIntel: { tier: "major", does: "intel", bonus: 10, icon: "fa-solid fa-file-lines" }, sensitiveIntel: { tier: "command", does: "intel", bonus: 20, icon: "fa-solid fa-file-shield" },
  groundRide: { tier: "minor", does: "ride", kinds: GROUND, icon: "fa-solid fa-truck" }, shuttle: { tier: "major", does: "ride", kinds: ["spaceTransport"], icon: "fa-solid fa-shuttle-space" }, starship: { tier: "command", does: "ride", kinds: ["starfighter", "spaceTransport", "capitalShip"], icon: "fa-solid fa-rocket" },
  squad: { tier: "minor", does: "troops", cl: 1, each: 0.5, plus: 0, icon: "fa-solid fa-users" }, veterans: { tier: "major", does: "troops", cl: 5, each: 1, plus: 0, icon: "fa-solid fa-users" }, company: { tier: "command", does: "troops", cl: 5, each: 1, plus: 5, icon: "fa-solid fa-users" },
  override1: { tier: "minor", does: "override", bonus: 10, icon: "fa-solid fa-terminal" }, override2: { tier: "major", does: "override", bonus: 15, icon: "fa-solid fa-terminal" }, override3: { tier: "command", does: "override", bonus: 20, icon: "fa-solid fa-terminal" },
  // rations: days of food for each hero.
  drop1: { tier: "minor", does: "drop", icon: "fa-solid fa-parachute-box", crates: [{ items: [["Medical Kit", 1], ["Medpac", 4]] }, { items: [["Tool Kit", 1]], rations: 1 }] },
  drop2: { tier: "major", does: "drop", icon: "fa-solid fa-parachute-box", crates: [{ items: [["Surgery Kit", 1], ["Medical Kit", 1]] }, { items: [["Tool Kit", 1], ["Medpac", 8]], rations: 10 }] },
  drop3: { tier: "command", does: "drop", icon: "fa-solid fa-parachute-box", crates: [{ items: [["Medpac", 10], ["Tool Kit", 2]], rations: 30, droid: "2-1B Medical Droid" }] }
};
export const RATION = "Ration Pack";

/** What a soldier's levels are worth in issued gear; and in gear and ships, when the mission has ships. */
export const ISSUE = { each: 2000, withShips: 500, ships: 10000 };
export const STARSHIPS = ["Starfighters", "Space transports", "Capital ships"];
/** Ready-made kits for four, by the credits they are put together for. */
const P = "Blaster Pistol", H = "Heavy Blaster Pistol", C = "Blaster Carbine", R = "Blaster Rifle", HR = "Heavy Blaster Rifle", F = "Frag Grenade", I = "Ion Grenade", S = "Stun Grenade", TD = "Thermal Detonator", LR = "Light Repeating Blaster", B = "Utility Belt (Standard)", M = "Medpac", MK = "Medical Kit", TK = "Tool Kit", SK = "Surgery Kit", FK = "Field Kit", E = "Electrobinoculars",
  near = "Comlink, Short-Range", far = "Comlink, Long-Range", V = "Blast Helmet and Vest", J = "Combat Jumpsuit", A = "Battle Armor", HP = "Personal Holoprojector", GL = "Grenade Launcher";
export const KITS = [
  ["onFoot", 8000, { [P]: 1, [C]: 1, [R]: 2, [F]: 4, [I]: 2, [near]: 4, [E]: 1, [B]: 4, [M]: 2 }], ["mounted", 8000, { "X-34 Landspeeder": 1, [P]: 2, [C]: 1, [R]: 1, [F]: 2, [near]: 4, [B]: 4, [M]: 1 }],
  ["onFoot", 16000, { [H]: 2, "Ion Rifle": 1, [HR]: 1, [F]: 4, [I]: 2, [J]: 4, [far]: 4, [E]: 1, [B]: 4, [M]: 4 }], ["mounted", 16000, { "74-Z Speeder Bike": 4, [H]: 2, [C]: 1, [LR]: 1, [F]: 4, [V]: 4, [far]: 4, [E]: 1, [B]: 4, [MK]: 1, [M]: 2 }],
  ["onFoot", 32000, { [R]: 3, "Heavy Repeating Blaster": 1, [F]: 5, [I]: 4, [S]: 4, [J]: 4, [far]: 4, [E]: 1, [FK]: 4, [B]: 4, [MK]: 1, [M]: 4 }], ["mounted", 32000, { "74-Z Speeder Bike": 4, [P]: 4, [C]: 2, [HR]: 1, "2-1B Medical Droid": 1, [F]: 5, [V]: 4, [far]: 4, [E]: 1, [B]: 4, [MK]: 1, [M]: 5 }],
  ["onFoot", 64000, { [H]: 4, [R]: 2, [LR]: 1, [HR]: 1, [GL]: 1, [F]: 8, [I]: 5, [TD]: 2, [A]: 4, [far]: 4, [E]: 1, [FK]: 4, [B]: 4, [TK]: 1, [SK]: 1, [MK]: 1, [M]: 6, [HP]: 1 }], ["mounted", 64000, { "TX-130T Fighter Tank": 1, [H]: 4, [C]: 2, [LR]: 1, [F]: 7, [I]: 5, [V]: 4, [far]: 4, [E]: 2, [FK]: 4, [B]: 4, [TK]: 1, [SK]: 1, [MK]: 1, [M]: 5, [HP]: 1 }],
  ["onFoot", 80000, { [H]: 3, "Ion Rifle": 1, [R]: 2, "Heavy Repeating Blaster": 1, [GL]: 2, "Missile Launcher": 1, [F]: 8, [I]: 8, [S]: 8, [TD]: 5, "Explosive Charge": 2, Timer: 2, [A]: 4, [far]: 4, [E]: 2, [FK]: 4, [B]: 4, [TK]: 1, [SK]: 2, [M]: 8, [HP]: 2, "Binder Cuffs": 2 }],
  ["mounted", 80000, { "TX-130T Fighter Tank": 1, [P]: 1, [H]: 3, [R]: 2, [HR]: 2, [GL]: 1, [F]: 4, [I]: 4, [S]: 4, [TD]: 5, "Explosive Charge": 2, Timer: 2, [V]: 4, [far]: 4, [E]: 1, [FK]: 4, [B]: 4, [TK]: 1, [MK]: 1, [M]: 6, [HP]: 2 }]
];
