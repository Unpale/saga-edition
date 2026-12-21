/**
 * What vendors are filled with: the services that can be bought, and the ready-made packs of stock.
 *
 * A pack says what it holds by rules, so it follows the compendiums as they grow. Each line of `pick` adds whatever
 * answers all of it; `not` takes things out again:
 *   from    the compendium ("weapons"), or "services"
 *   shelf   one shelf or several, as shop.mjs names them
 *   max, min   list price
 *   av      only with one of these licences ("" for none); no  with none of these
 *   names   exactly these; like  a part of the name (a regular expression)
 *   used    the second-hand price of a vehicle
 * A pack a GM has changed, and those they make, are kept as plain lists in the world's settings.
 */

/** Services, by the rules' table of prices. slug: [name, price, shelf, icon, words] */
export const SERVICES = {
  "meal-budget": ["Meal, budget", 2, "Food and lodging", "icons/svg/tankard.svg", "Filling, if nothing else."], "meal-average": ["Meal, average", 10, "Food and lodging", "icons/svg/tankard.svg", "Hot and plentiful."],
  "meal-upscale": ["Meal, upscale", 50, "Food and lodging", "icons/svg/tankard.svg", "Served at a table with a cloth on it."], "meal-luxurious": ["Meal, luxurious", 150, "Food and lodging", "icons/svg/tankard.svg", "Several courses and somebody to pour."],
  "room-budget": ["Room, budget (a day)", 20, "Food and lodging", "icons/svg/house.svg", "A bunk and a door."], "room-average": ["Room, average (a day)", 50, "Food and lodging", "icons/svg/house.svg", "Clean and quiet."],
  "room-upscale": ["Room, upscale (a day)", 100, "Food and lodging", "icons/svg/house.svg", "Space to spread out."], "room-luxurious": ["Room, luxurious (a day)", 200, "Food and lodging", "icons/svg/house.svg", "A suite with a view."],
  "medpac-treatment": ["Medpac treatment", 300, "Medical care", "icons/svg/heal.svg", "First aid from a trained hand, medpac included."], "bacta-hour": ["Bacta tank treatment (an hour)", 300, "Medical care", "icons/svg/heal.svg", "Time in a bacta tank."],
  "long-term-care": ["Long-term care (a day)", 300, "Medical care", "icons/svg/heal.svg", "A bed, and somebody watching over it."], "surgery-hour": ["Surgery (an hour)", 500, "Medical care", "icons/svg/heal.svg", "A surgeon and an operating table."],
  "treat-disease": ["Treat disease (a day)", 500, "Medical care", "icons/svg/heal.svg", "A day's care against a disease."], "treat-poison": ["Treat poison (an hour)", 100, "Medical care", "icons/svg/heal.svg", "An hour's care against a poison."],
  "treat-radiation": ["Treat radiation (a day)", 1000, "Medical care", "icons/svg/heal.svg", "A day's care against radiation."],
  "taxi": ["Taxi, local", 10, "Travel", "icons/svg/wing.svg", "Anywhere in the city."], "passage-steerage": ["Passage, steerage", 500, "Travel", "icons/svg/wing.svg", "Up to 5 days in a shared hold."],
  "passage-average": ["Passage, average", 1000, "Travel", "icons/svg/wing.svg", "Up to 5 days, with a bunk of your own."], "passage-upscale": ["Passage, upscale", 2000, "Travel", "icons/svg/wing.svg", "Up to 5 days in a private cabin."],
  "passage-luxurious": ["Passage, luxurious", 5000, "Travel", "icons/svg/wing.svg", "Up to 5 days in comfort."], "charter": ["Chartered space transport", 10000, "Travel", "icons/svg/wing.svg", "A whole ship and its crew for up to 5 days."],
  "upkeep-struggling": ["A month's upkeep, struggling", 500, "Upkeep", "icons/svg/coins.svg", "A month's food, lodging and the rest, at the bottom end."], "upkeep-average": ["A month's upkeep, average", 1000, "Upkeep", "icons/svg/coins.svg", "A month's ordinary living."],
  "upkeep-comfortable": ["A month's upkeep, comfortable", 2000, "Upkeep", "icons/svg/coins.svg", "A month with nothing to worry about."], "upkeep-wealthy": ["A month's upkeep, wealthy", 5000, "Upkeep", "icons/svg/coins.svg", "A month among people with money."],
  "upkeep-luxurious": ["A month's upkeep, luxurious", 10000, "Upkeep", "icons/svg/coins.svg", "A month of the very best."]
};

const MELEE = "Melee weapons", EXOTIC = "Exotic weapons", EXPLOSIVE = "Explosives", FREE = [""], CIVIL = ["", "licensed"], OPEN = ["", "licensed", "restricted"], HARD = ["military", "illegal"];

/** The packs, by the sort of shop they are for. */
export const PACKS = [
  { id: "arms-corner", group: "Weapons", name: "Corner arms counter", pick: [{ from: "weapons", shelf: ["Pistols", "Rifles", MELEE], av: CIVIL, min: 1, max: 600, no: ["rare"] }, { from: "equipment", names: ["Power Pack", "Energy Cell", "Holster (Hip)", "Holster (Concealed)", "Bandolier"] }] },
  { id: "arms-licensed", group: "Weapons", name: "Licensed arms dealer", pick: [{ from: "weapons", shelf: ["Pistols", "Rifles", MELEE], av: OPEN, min: 1, no: ["rare", ...HARD] }, { from: "equipment", names: ["Power Pack", "Energy Cell", "Holster (Hip)", "Bandolier"] }] },
  { id: "arms-pistols", group: "Weapons", name: "Pistol specialist", pick: [{ from: "weapons", shelf: "Pistols", no: ["illegal"] }, { from: "upgrades", shelf: "Weapon upgrades", max: 1000, min: 1, no: HARD }, { from: "equipment", names: ["Power Pack", "Energy Cell", "Holster (Hip)", "Holster (Concealed)"] }] },
  { id: "arms-hunter", group: "Weapons", name: "Hunter's outfitter", pick: [{ from: "weapons", like: "Sporting|Hunting|Slugthrower|Bow$|Crossbow|Knife|Spear|Snare|Net$|Scattergun|Sling|Tracker" }, { from: "equipment", names: ["Electrobinoculars", "Camouflage Poncho", "Camouflage Netting", "Ration Pack", "Field Kit", "Power Pack"] }, { from: "armor", names: ["Tracker Utility Vest", "Camo Scout Armor"] }] },
  { id: "arms-surplus", group: "Weapons", name: "Army surplus", pick: [{ from: "weapons", av: ["military"], max: 1500, no: ["rare"] }, { from: "armor", av: ["military"], max: 6500, min: 1, no: ["rare"] }, { from: "equipment", names: ["Field Kit", "Ration Pack", "Comlink, Long-Range", "Utility Belt (Standard)"] }] },
  { id: "arms-heavy", group: "Weapons", name: "Heavy weapons depot", pick: [{ from: "weapons", shelf: "Heavy weapons", min: 1 }, { from: "weapons", like: "Repeating|Heavy Assault|Heavy Blaster Rifle|Rail Detonator" }] },
  { id: "arms-back-room", group: "Weapons", name: "Back room arms", pick: [{ from: "weapons", av: ["illegal"], min: 1 }, { from: "weapons", names: ["Heavy Blaster Pistol", "Thermal Detonator", "Frag Grenade", "Sniper Blaster Rifle"] }, { from: "upgrades", names: ["Cheater", "Overload Switch", "Flash Suppressor/Silencer", "Rapid Recycler"] }] },
  { id: "arms-blades", group: "Weapons", name: "Blade smith", pick: [{ from: "weapons", shelf: MELEE, min: 1, no: ["illegal"] }, { from: "equipment", names: ["Energy Cell"] }] },
  { id: "arms-stun", group: "Weapons", name: "Peacekeeper's supplies", pick: [{ from: "weapons", like: "Stun|Snare|Electronet|Taser|Riot|Ion Pistol|Ion Carbine|Sonic Pistol" }, { from: "equipment", names: ["Binder Cuffs", "Comlink, Long-Range", "Surveillance Tagger"] }, { from: "armor", names: ["KZZ Riot Armor", "Blast Helmet and Vest", "Stun Cloak"] }] },
  { id: "arms-curios", group: "Weapons", name: "Curios from far away", pick: [{ from: "weapons", shelf: EXOTIC, min: 1, no: ["illegal"] }, { from: "weapons", names: ["Gaderffii", "Wan-Shen", "San-Ni Staff", "Black-Powder Pistol", "Mythosaur Axe"] }] },
  { id: "boom-mining", group: "Explosives", name: "Mining charges", pick: [{ from: "equipment", names: ["Detonite", "Detonite Cord", "Explosive Charge", "Timer", "Manual Trigger", "Demolitions Sensor", "Fusion Lantern", "Breath Mask"] }] },
  { id: "boom-grenades", group: "Explosives", name: "Grenade crate", pick: [{ from: "weapons", shelf: "Grenades", no: ["illegal"] }] },
  { id: "boom-mines", group: "Explosives", name: "Mine layer's stock", pick: [{ from: "equipment", shelf: EXPLOSIVE, like: "Mine|Wire|Trigger|Timer|Inhibitor" }] },
  { id: "boom-everything", group: "Explosives", name: "Everything that goes off", pick: [{ from: "equipment", shelf: EXPLOSIVE, min: 1 }, { from: "weapons", shelf: "Grenades" }] },
  { id: "armor-traveller", group: "Armor", name: "Traveller's protection", pick: [{ from: "armor", av: CIVIL, max: 4500, min: 1, no: ["rare"] }] },
  { id: "armor-shields", group: "Armor", name: "Personal shields", pick: [{ from: "armor", like: "Energy Shield|Shield Gauntlet" }, { from: "upgrades", like: "^Shield Generator" }] },
  { id: "armor-guards", group: "Armor", name: "Bodyguard's tailor", pick: [{ from: "armor", shelf: ["Light armor", "Medium armor"], av: OPEN, min: 1, no: ["rare", "military"] }, { from: "upgrades", names: ["Armorplast", "Climbing Claws", "Cloaked", "Secret Compartment", "Mesh Underlay"] }] },
  { id: "armor-war", group: "Armor", name: "War armorer", pick: [{ from: "armor", av: ["military", "restricted"], min: 1, no: ["rare"] }] },
  { id: "armor-sealed", group: "Armor", name: "Sealed suits", pick: [{ from: "armor", like: "Space Suit|Flight Suit|Pressure|Vacuum|Biohazard|Microbe|Seatrooper|Thinsuit" }, { from: "equipment", shelf: "Life support" }, { from: "upgrades", like: "Vacuum Seals|Environmental S|Radiation" }] },
  { id: "upg-gunsmith", group: "Workshops", name: "Gunsmith's bench", pick: [{ from: "upgrades", shelf: "Weapon upgrades", min: 1, no: HARD }, { from: "equipment", names: ["Tool Kit", "Power Pack", "Energy Cell", "Power Recharger"] }] },
  { id: "upg-armor", group: "Workshops", name: "Armor workshop", pick: [{ from: "upgrades", shelf: "Armor upgrades", min: 1, max: 5000, no: HARD }] },
  { id: "upg-universal", group: "Workshops", name: "Tinkerer's trays", pick: [{ from: "upgrades", shelf: "Universal upgrades", min: 1, max: 4000, no: HARD }, { from: "equipment", names: ["Tool Kit", "Personal Multitool", "Mesh Tape"] }] },
  { id: "upg-shady", group: "Workshops", name: "Modifications, no questions", pick: [{ from: "upgrades", av: HARD.concat("restricted"), min: 1 }, { from: "upgrades", names: ["Secret Compartment", "Cloaked", "Flash Suppressor/Silencer", "Miniaturized"] }] },
  { id: "droid-parts", group: "Droids", name: "Droid parts", pick: [{ from: "droid-systems", av: CIVIL, min: 1, max: 1000 }, { from: "equipment", names: ["Tool Kit", "Droid Diagnostic", "Power Recharger"] }] },
  { id: "droid-senses", group: "Droids", name: "Processors and sensors", pick: [{ from: "droid-systems", like: "Processor|Sensor|vision|Translator|Vocabulator|Holo|Memory|Comlink|Package", min: 1 }] },
  { id: "droid-bodies", group: "Droids", name: "Limbs and locomotion", pick: [{ from: "droid-systems", shelf: ["Droid locomotion", "Droid appendages"], min: 1 }] },
  { id: "droid-war", group: "Droids", name: "Armed droid refits", pick: [{ from: "droid-systems", av: ["restricted", "military", "illegal"], min: 1 }] },
  { id: "droid-lot", group: "Droids", name: "Droid lot: service models", pick: [{ from: "droids", max: 8000, min: 1, no: ["military", "illegal", "restricted"] }] },
  { id: "droid-lot-fine", group: "Droids", name: "Droid lot: specialists", pick: [{ from: "droids", min: 5000, max: 25000, no: ["military", "illegal"] }] },
  { id: "droid-lot-war", group: "Droids", name: "Droid lot: security and war", pick: [{ from: "droids", av: ["restricted", "military", "illegal"], min: 1 }] },
  { id: "bio-street", group: "Bionics", name: "Street cutter", pick: [{ from: "equipment", shelf: ["Cybernetics", "Advanced cybernetics", "Bio-implants"], min: 1, max: 2000 }, { from: "services", names: ["Medpac treatment", "Surgery (an hour)"] }] },
  { id: "bio-clinic", group: "Bionics", name: "Prosthetics clinic", pick: [{ from: "equipment", shelf: ["Cybernetics", "Advanced cybernetics"], min: 1, max: 12000 }, { from: "services", shelf: "Medical care" }] },
  { id: "bio-implants", group: "Bionics", name: "Implant laboratory", pick: [{ from: "equipment", shelf: "Implants", min: 1 }, { from: "services", names: ["Surgery (an hour)", "Long-term care (a day)"] }] },
  { id: "bio-living", group: "Bionics", name: "Living augments", pick: [{ from: "equipment", shelf: "Bio-implants", min: 1 }, { from: "services", names: ["Surgery (an hour)"] }] },
  { id: "bio-elite", group: "Bionics", name: "Augments for the rich", pick: [{ from: "equipment", shelf: ["Cybernetics", "Advanced cybernetics", "Implants", "Bio-implants"], min: 2000 }, { from: "services", shelf: "Medical care" }] },
  { id: "med-field", group: "Medicine", name: "Field medic's supplies", pick: [{ from: "equipment", shelf: "Medical", min: 1, max: 700 }] },
  { id: "med-hospital", group: "Medicine", name: "Hospital supplier", pick: [{ from: "equipment", shelf: "Medical", min: 1 }] },
  { id: "med-clinic", group: "Medicine", name: "Clinic, treatments only", pick: [{ from: "services", shelf: "Medical care" }] },
  { id: "med-poison", group: "Medicine", name: "Poisoner's cabinet", pick: [{ from: "equipment", shelf: "Poisons" }, { from: "equipment", names: ["Antitoxin Patch", "Antidote Synthesizer", "Toxin Detector", "Hypoinjector Wristband"] }] },
  { id: "gen-kiosk", group: "General goods", name: "Spaceport kiosk", pick: [{ from: "equipment", max: 100, min: 1, no: ["restricted", ...HARD], notShelf: [EXPLOSIVE, "Poisons"] }] },
  { id: "gen-store", group: "General goods", name: "General store", pick: [{ from: "equipment", max: 600, min: 1, no: ["restricted", ...HARD], notShelf: [EXPLOSIVE, "Poisons", "Implants", "Cybernetics", "Advanced cybernetics", "Bio-implants"] }, { from: "weapons", names: ["Knife", "Stun Baton", "Club/Baton"] }] },
  { id: "gen-wild", group: "General goods", name: "Wilderness outfitter", pick: [{ from: "equipment", shelf: "Survival", min: 1 }, { from: "equipment", names: ["Glow Rod", "Fusion Lantern", "Electrobinoculars", "Medpac", "Comlink, Long-Range", "Breath Mask", "Fire Paste"] }, { from: "weapons", names: ["Survival Knife", "Knife", "Bow"] }] },
  { id: "gen-gadgets", group: "General goods", name: "Gadget shop", pick: [{ from: "equipment", shelf: ["Communications", "Computers and storage"], min: 1, no: HARD }, { from: "equipment", names: ["Personal Translator", "Glow Rod", "Recording Unit, Holorecorder"] }] },
  { id: "gen-spy", group: "General goods", name: "Eyes and ears", pick: [{ from: "equipment", shelf: "Detection and surveillance", min: 1 }, { from: "equipment", names: ["Com Scrambler", "Pocket Scrambler", "ABC Scrambler", "Security Kit", "Code Cylinder", "Computer Spike"] }] },
  { id: "gen-tools", group: "General goods", name: "Mechanic's tools", pick: [{ from: "equipment", shelf: "Tools", min: 1, max: 3000 }] },
  { id: "gen-thief", group: "General goods", name: "Things for opening things", pick: [{ from: "equipment", names: ["Security Kit", "Lock Breaking Kit", "Computer Spike", "Plasma Cutter", "Antisecurity Blades", "Code Cylinder", "Com Scrambler", "Syntherope (45 meters)", "Liquid Cable Dispenser (15 meters)", "Climbing Harness", "Vox-Box"] }, { from: "weapons", names: ["High-Speed Cutting Torch", "Datadagger"] }] },
  { id: "veh-speeders", group: "Vehicles", name: "Speeder showroom", pick: [{ from: "vehicles", shelf: "Speeders", min: 1, no: HARD }, { from: "vehicles", shelf: "Ground vehicles", min: 1, no: HARD }] },
  { id: "veh-speeders-used", group: "Vehicles", name: "Second-hand speeders", pick: [{ from: "vehicles", shelf: ["Speeders", "Ground vehicles", "Airspeeders"], used: true, no: HARD }] },
  { id: "veh-freighters", group: "Vehicles", name: "Freighter sales", pick: [{ from: "vehicles", shelf: "Space transports", min: 1, max: 400000, no: HARD }] },
  { id: "veh-freighters-used", group: "Vehicles", name: "Second-hand starships", pick: [{ from: "vehicles", shelf: ["Space transports", "Starfighters"], used: true, no: HARD }] },
  { id: "veh-fighters", group: "Vehicles", name: "Fighter broker", pick: [{ from: "vehicles", shelf: ["Starfighters", "Airspeeders"], min: 1 }] },
  { id: "veh-motor-pool", group: "Vehicles", name: "Motor pool sell-off", pick: [{ from: "vehicles", shelf: ["Ground vehicles", "Speeders", "Airspeeders"], av: ["military", "restricted"], min: 1 }] },
  { id: "ship-chandler", group: "Ship parts", name: "Ship chandler", pick: [{ from: "vehicle-systems", shelf: "Ship fittings", min: 1, max: 10000, no: HARD }] },
  { id: "ship-engines", group: "Ship parts", name: "Engines and hyperdrives", pick: [{ from: "vehicle-systems", shelf: "Engines and hyperdrives", min: 1, no: HARD }] },
  { id: "ship-shields", group: "Ship parts", name: "Shields and plating", pick: [{ from: "vehicle-systems", shelf: "Ship shields and armor", min: 1, max: 25000 }] },
  { id: "ship-guns", group: "Ship parts", name: "Ship's guns", pick: [{ from: "vehicle-systems", shelf: "Ship weapons", min: 1, no: ["illegal"] }] },
  { id: "ship-smuggler", group: "Ship parts", name: "Smuggler's refits", pick: [{ from: "vehicle-systems", av: ["illegal"], min: 1 }, { from: "vehicle-systems", like: "Jam|Baffl|Decoy|Concealed|Cargo Jettison|Transponder" }] },
  { id: "svc-cantina", group: "Services", name: "Cantina", pick: [{ from: "services", like: "^Meal, (budget|average)|^Room, budget" }] },
  { id: "svc-inn", group: "Services", name: "Inn", pick: [{ from: "services", like: "^Meal, (budget|average|upscale)|^Room, (budget|average|upscale)" }] },
  { id: "svc-hotel", group: "Services", name: "Grand hotel", pick: [{ from: "services", like: "^(Meal|Room), (upscale|luxurious)|^Taxi" }] },
  { id: "svc-port", group: "Services", name: "Passage and charter", pick: [{ from: "services", shelf: "Travel" }] },
  { id: "svc-living", group: "Services", name: "A month's living", pick: [{ from: "services", shelf: "Upkeep" }] }
];
