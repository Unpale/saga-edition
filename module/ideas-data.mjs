/**
 * What the GM's Adventure Ideas are rolled from. A table is a list of [highest roll, what it is]; the die is its last number.
 * In a text, {cl}, {cl+2} is the adventure's challenge level and what is added, {easy} to {heroic} a DC at that level, {credits:300} so much for each level.
 */

/* ---- Fringe life ---- */

/** What gets in the way of a job: [how hard, what it is]. space: rolls on the space travel hazards. */
const T = {
  guards: ["easy", "Security team: 4 opponents of CL {cl}, with blaster pistols and stun grenades."],
  aides: ["easy", "The target's assistants: 5 opponents of CL {cl}, with hold-out blasters."],
  witness: ["medium", "Witnesses (nonheroic 1). Stealth DC {medium} to go unnoticed. If seen, any guards come in 1d4+1 rounds, the police in 1d4×10."],
  soldiers: ["moderate", "Security team: 6 soldiers of CL {cl}, with blaster rifles and stun grenades."],
  secured: ["moderate", "Secured building: Gather Information DC {medium} to find it, Mechanics DC {moderate} to get in."],
  layers: ["hard", "Layers of security: 8 bodyguards or troopers of CL {cl} in two groups, with blaster rifles, stun grenades and combat jumpsuits."],
  fortress: ["hard", "High security: Gather Information DC {moderate} to find it, Mechanics DC {hard} to get in."],
  space1: ["moderate", "Trouble on the way through space: one space travel hazard.", 1],
  space2: ["hard", "A rough passage through space: two space travel hazards.", 2],
  weather: ["hard", "Dangerous ground: extreme temperatures, radiation, high gravity or air that hides everything."],
  citizen: ["easy", "An ordinary citizen: nonheroic, level {cl}."],
  famous: ["moderate", "Somebody famous, such as an official or a holovid star: heroic, level {cl}."],
  freighter: ["easy", "A Colossal freighter or transport."],
  frigate: ["moderate", "A Colossal (Frigate) starship."]
};

/**
 * The jobs. pay: credits for each challenge level, for the whole party; ransom: what the target brings in instead (dice and credits for each level),
 * of which the party keeps a cut. aims: the target or the objective; snags: what may get in the way.
 */
export const JOBS = {
  abduction: { name: "Abduction", text: "Take somebody alive and hold them until the ransom is paid.", ransom: { dice: "3d6", each: 1000 }, cut: 0.2, aims: [["easy", "A nonheroic character, level {cl}."], ["moderate", "A heroic character, level {cl}."]], snags: [T.guards, T.witness, T.soldiers, T.fortress] },
  assassination: { name: "Assassination", text: "Somebody wants a rival dead, and nobody left who can say who did it.", pay: 2000, aims: [["moderate", "A heroic character, level {cl}."], ["hard", "A heroic character, level {cl}, Force-sensitive and with Force Training."]],
    snags: [T.guards, T.aides, T.witness, T.soldiers, T.secured, T.layers, T.fortress] },
  assault: { name: "Assault", text: "Send somebody a message they will feel in the morning.", pay: 1000, aims: [T.citizen, T.famous], snags: [T.witness, T.secured, T.soldiers] },
  burglary: { name: "Burglary", text: "Get in, take it, and be gone before anyone knows.", pay: 450, aims: [["easy", "Something easy to carry: computers, datapads, small works of art."], ["moderate", "Something awkward: furniture, statues, heavy weapons, or a great many things."]], snags: [T.witness, T.secured, T.soldiers, T.fortress] },
  espionage: { name: "Espionage", text: "Bring back a secret without its owner finding out.", pay: 250, aims: [["easy", "Passwords, bank records and other papers of limited use."], ["moderate", "Access codes, company records, or plans for something not built yet."], ["hard", "Secret plans, government projects, classified files."]],
    snags: [T.witness, ["moderate", "The files are on a secure computer, Unfriendly, with a Will Defense of {moderate}."], ["hard", "The files are on a secure computer, Hostile, with a Will Defense of {moderate}."], T.secured, T.soldiers, T.fortress] },
  exploration: { name: "Exploration", text: "Go where the charts stop, and come back with better ones.", pay: 1000, aims: [["easy", "An uncharted region whose dangers are known."], ["moderate", "An uncharted region whose dangers come looking for you."]],
    snags: [["medium", "A patrol of locals on the ground: 5 opponents of CL {cl}."], T.space1, ["hard", "A patrol of locals in space: 6 opponents in starfighters or transports, CL {cl+3}."], T.space2] },
  hijacking: { name: "Hijacking", text: "Take over a passenger ship, hold it until somebody pays, and get away.", ransom: { each: 10000 }, cut: 0.2, aims: [T.freighter, T.frigate],
    snags: [T.guards, ["medium", "Frightened hostages: Persuasion DC {medium} to calm them, or they riot."], ["medium", "The ship has to change course safely: Pilot DC {medium}."], T.soldiers, T.secured, ["hard", "A ship built to be held: 5 to 8 ways in, each sealed with Mechanics DC {hard}."]] },
  investigation: { name: "Investigation", text: "Find out what really happened, and who did it.", pay: 1400, aims: [["easy", "A small mystery: a petty crime, a missing person."], ["moderate", "A big one: a murder, an abduction."]],
    snags: [["medium", "Cold trail: Gather Information DC {medium} for each clue."], ["moderate", "The local law does not want help: 4 scouts of CL {cl}, with blaster rifles and stun grenades."], ["hard", "Somebody wants it left alone: 6 soldiers or scoundrels of CL {cl}, with blaster pistols and frag grenades."]] },
  repair: { name: "Repair", text: "Something is broken, and nobody else will go out there to fix it.", pay: 500, aims: [["easy", "A vehicle somewhere known and safe."], ["moderate", "A vehicle somewhere unknown or unsafe."]],
    snags: [["medium", "It is badly damaged: two Mechanics checks, DC {medium}."], ["moderate", "It needs a rare part: Gather Information DC {moderate} to find one."], ["moderate", "It needs expensive parts: {credits:300} credits out of the heroes' own pockets."], T.weather] },
  rescue: { name: "Rescue", text: "Reach somebody in trouble before the trouble finishes them.", pay: 1500, aims: [["medium", "A stranger in a tight spot: nonheroic, CL {cl-2}."], ["moderate", "Somebody well known, in real danger, and everybody is watching."]],
    snags: [["medium", "They are somewhere full of hazards: radiation, bad air, extreme temperatures."], T.space1, ["moderate", "Time is short: they have 2d4 days."], ["hard", "Something has them: 2 beasts of CL {cl+2}, or 4 scoundrels of CL {cl}."]] },
  robbery: { name: "Robbery", text: "Take it in broad daylight, with everybody looking.", pay: 2000, aims: [["moderate", "One heroic character, level {cl}."], ["hard", "A company or a business."]], snags: [T.guards, T.aides, T.witness, T.soldiers, T.secured, T.layers, T.fortress] },
  sabotage: { name: "Sabotage", text: "Get inside and make sure it stops working.", pay: 1250, aims: [["easy", "A sophisticated machine or computer."], ["moderate", "A complex machine or computer."]],
    snags: [T.witness, ["medium", "It takes some skill to break: Mechanics or Use Computer DC {medium}."], T.soldiers, T.secured, T.layers, ["hard", "It takes a master to break: Mechanics or Use Computer DC {hard}."], ["hard", "Nobody may ever know it was sabotage."]] },
  salvage: { name: "Salvage", text: "There is a wreck out there, and it still has parts worth having.", pay: 500, aims: [["easy", "A vehicle somewhere known and safe."], ["moderate", "A vehicle somewhere unknown or unsafe."]], snags: [["moderate", "The parts are delicate: Mechanics DC {moderate} to get them out whole."], T.space1, T.weather] },
  scam: { name: "Scam", text: "Talk somebody out of their money and be gone before they count it.", pay: 450, aims: [T.citizen, T.famous], snags: [T.witness, ["moderate", "The story has to hold: Deception DC {moderate}."], ["moderate", "Undercover law: 2 scouts of level {cl+2} mean to spoil it and arrest everyone."]] },
  shipjacking: { name: "Shipjacking", text: "Find a badly guarded ship, get rid of its crew, and fly it to a buyer.", ransom: { each: 10000 }, cut: 0.2, aims: [T.freighter, T.frigate],
    snags: [T.guards, ["medium", "The ship is locked: Use Computer DC {medium} to get in."], ["medium", "The port wants to hear all is well: Persuasion DC {medium}."], T.soldiers, T.secured, ["hard", "A ship built to be held: 5 to 8 ways in, each sealed with Mechanics DC {hard}."]] },
  smuggling: { name: "Smuggling", text: "Move something from here to there, and do not let anyone look inside.", pay: 1000, cargo: true, aims: [["easy", "Through an uncharted region whose dangers are known."], ["moderate", "Through an uncharted region whose dangers come looking for you."]],
    snags: [["medium", "A patrol on the ground, law or pirates: 5 opponents of CL {cl}."], ["moderate", "Customs are curious: Deception DC {moderate} to hide it, or Persuasion DC {hard} to have them look away."], T.space1, ["hard", "A patrol in space, law or pirates: 6 opponents in starfighters or transports, CL {cl+3}."], T.space2] }
};
export const JOB_ROLL = [[1, "abduction"], [2, "assassination"], [4, "assault"], [5, "burglary"], [6, "espionage"], [7, "exploration"], [8, "hijacking"], [9, "investigation"], [10, "repair"], [11, "rescue"], [12, "robbery"], [13, "sabotage"], [15, "salvage"], [16, "scam"], [17, "shipjacking"], [20, "smuggling"]];
/** What each difficulty adds to the challenge level it is worth XP for. */
export const WORTH = { easy: -2, medium: -1, moderate: 0, hard: 1, heroic: 2 };

export const CARGO = ["Common animals or livestock", "Exotic animals", "Works of art", "Bacta", "Droids", "Food", "Fuel or ship's supplies", "Gems or precious metals", "Machinery", "Luxuries", "Medical supplies", "Common metals", "Raw materials", "Scrap", "Spare parts", "Narcotics", "Technology", "Textiles", "Water", "Weapons"];
export const CARGO_TONS = [0.5, 1, 2, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 150, 200];

/** Bounties: [highest roll, wanted for, what they are like (a stock character), reward]. No reward: somebody heroic, and an adventure of their own. */
export const CRIMES = [[2, "Assault and battery"], [5, "Assault and larceny"], [6, "Corruption"], [8, "Espionage"], [10, "Grand larceny"], [11, "Kidnapping"], [13, "Murder"], [14, "Piracy"], [15, "Racketeering"], [16, "Smuggling"], [17, "Terrorism"], [19, "Trafficking"], [20, "Treason and sedition"]];
export const WANTED = [[2, "Brawler", 5000], [5, "Thug", 1000], [6, "Security Specialist", 5000], [8, "Data Slicer", 7000], [10, "Charlatan", 8000], [11, "Bounty Hunter", 7000], [13, "Assassin", 5000], [14, "Blockade Runner", 8000], [15, "Crime Lord", 8000], [16, "Space Transport Pilot", 7000], [17, "Notorious Outlaw", 8000], [19, "Fixer", 7000], [20, "", 0]];

/** Allies and contacts, all of them on one d20: level against the heroes', key ability modifier, circumstance modifier, how they feel about the heroes. */
export const CONTACT = [[2, -3, 0, 0, "friendly"], [5, -2, 0, 0, "indifferent"], [8, -1, 1, 0, "indifferent"], [12, 0, 2, 0, "indifferent"], [15, 1, 3, 2, "indifferent"], [18, 2, 4, 2, "unfriendly"], [20, 3, 4, 2, "hostile"]];
export const FAVORS = ["deception", "gatherInformation", "knowledge", "mechanics", "perception", "pilot", "stealth", "survival", "treatInjury", "useComputer"];
/** What a contact asks, against 500 credits a level: more, the same, or a favor instead. */
export const FEES = { hostile: null, unfriendly: 1.5, indifferent: 1, friendly: "minor", helpful: "major" };

/** Docking bays. stock: the highest d20 that finds none today; each: the price that takes the place of the usual one. */
export const BAY = {
  security: [[5, { q: "Poor", day: 10, text: "Mechanics DC 10 to break in. One attendant (nonheroic 2) by day." }], [13, { q: "Average", day: 20, text: "Mechanics DC 15 to break in. 1d2 attendants (nonheroic 2) at all times, and a guard with a blaster pistol at night." }],
    [17, { q: "Good", day: 30, text: "Mechanics DC 20 to break in. 1d3 attendants (nonheroic 2) and a security officer with a blaster pistol at all times." }], [19, { q: "Superior", day: 50, text: "Mechanics DC 25 to break in. 1d4 attendants (nonheroic 3) and 1d3 security officers with blaster pistols at all times." }],
    [20, { q: "Excellent", day: 100, text: "Mechanics DC 30 to break in. 1d4+1 attendants (nonheroic 3) and 1d4+1 security officers with blaster pistols at all times." }]],
  fuel: [[5, { q: "Poor", each: 75, stock: 10, text: "Fuel is scarce, and there is none on half the days." }], [13, { q: "Average", each: 50, stock: 2, text: "Now and then it has run out." }], [17, { q: "Good", each: 50, text: "Better fuel at 60 makes routine maintenance 10% cheaper." }],
    [19, { q: "Superior", each: 50, text: "Better fuel at 60 or 80 makes routine maintenance 10% or 20% cheaper." }], [20, { q: "Excellent", each: 50, text: "Better fuel at 60, 80 or 100 makes routine maintenance 10%, 20% or 30% cheaper." }]],
  food: [[5, { q: "Poor", each: 15, stock: 10, text: "Supplies are scarce, and there are none on half the days." }], [13, { q: "Average", each: 10, stock: 2, text: "Now and then they have run out." }], [17, { q: "Good", each: 10, text: "Better food at 20 adds 10% to natural healing." }],
    [19, { q: "Superior", each: 10, text: "Better food at 20 or 50 adds 10% or 20% to natural healing." }], [20, { q: "Excellent", each: 10, text: "Better food at 20, 50 or 100 adds 10%, 20% or 50% to natural healing." }]],
  mechanic: [[5, { q: "Poor", each: 300, stock: 10, text: "No mechanic. The parts for routine maintenance are missing on half the days." }], [13, { q: "Average", each: 200, text: "A mechanic (nonheroic 3) for routine maintenance, 200 credits an hour." }],
    [17, { q: "Good", each: 300, text: "A mechanic (nonheroic 3) who also repairs and fits systems, 300 credits an hour." }], [19, { q: "Superior", each: 400, text: "A mechanic (nonheroic 4) who also repairs and fits systems, 400 credits an hour." }], [20, { q: "Excellent", each: 500, text: "A mechanic (nonheroic 5) who also repairs and fits systems, 500 credits an hour." }]],
  parts: [[3, { q: "Poor", text: "Up to 1,000 credits. Unmodified licensed vehicles only." }], [10, { q: "Average", text: "Up to 2,000 credits. Licensed vehicles." }], [13, { q: "Good", text: "Up to 5,000 credits. Licensed vehicles, and unmodified restricted ones." }], [16, { q: "Superior", text: "Up to 10,000 credits. Licensed and restricted vehicles." }],
    [18, { q: "Excellent", text: "Up to 20,000 credits. Licensed and restricted vehicles, and unmodified military ones." }], [20, { q: "Universal", text: "Any price, any vehicle." }]]
};

/** The law, from the lightest offence to the heaviest: what counts as one, and the fine and time for a first, second and third conviction. */
export const LAW = {
  citation: { name: "Citation", what: ["Disorderly conduct", "Traffic, parking or safety violation", "Licensed goods without a license", "Selling or transporting legal goods without papers"], fine: [200, 500, 1000], time: [null, null, null] },
  minorMisdemeanor: { name: "Minor misdemeanor", what: ["Brawling", "Harassment", "Theft, slicing or damage under 100 credits", "Restricted goods without a license", "Selling or transporting licensed goods without papers"], fine: [500, 1000, 2000], time: [[1, "week"], [1, "month"], [2, "month"]] },
  majorMisdemeanor: { name: "Major misdemeanor", what: ["Assault", "Lying to or hindering the law", "Resisting arrest", "Stalking", "Theft, slicing or damage under 1,000 credits", "Trespassing", "Military goods without a license", "Selling or transporting restricted goods"], fine: [1000, 2000, 5000], time: [[2, "month"], [5, "month"], [1, "year"]] },
  minorFelony: { name: "Minor felony", what: ["Aggravated assault", "Burglary", "Causing an accidental death", "Kidnapping", "Robbery", "Theft, slicing or damage under 10,000 credits", "Illegal goods", "Selling or transporting military goods"], fine: [2000, 5000, 10000], time: [[1, "year"], [2, "year"], [5, "year"]] },
  majorFelony: { name: "Major felony", what: ["Arson", "Murder", "Racketeering", "Theft, slicing or damage of 10,000 credits or more", "Selling or transporting illegal goods"], fine: [5000, 10000, 20000], time: [[5, "year"], [10, "year"], [20, "year"]] },
  capital: { name: "Capital felony", what: ["Armed rebellion", "Murder of an official, or of several people", "Piracy", "Terrorism", "Treason"], fine: [20000, 20000, 20000], time: ["life", "life", "life"] }
};
export const COURT = ["hostile", "unfriendly", "indifferent", "friendly", "helpful"];
/** How quickly the law comes: times the usual, by how well the area is watched. */
export const WATCH = { none: 5, light: 2, usual: 1, heavy: 0.5, constant: 0.2 };

/* ---- New worlds ---- */

const list = (...rows) => rows.map((text, i) => [i + 1, text]);
/** A world, a table at a time. skip: when a table does not apply, from what was rolled before it (by the place in its table). */
export const WORLD = {
  star: { name: "Star system", rows: [[1, "Binary star"], [2, "Black hole"], [5, "Nebula or dust cloud"], [14, "Single star"], [18, "Double star"], [19, "Triple star"], [20, "Four stars or more"]] },
  planets: { name: "Other planets", rows: [[1, "None"], [2, "1"], [3, "2"], [4, "3"], [6, "4"], [8, "5"], [10, "6"], [13, "7"], [16, "8"], [18, "9"], [19, "10 or more"], [20, "It drifts outside any system"]] },
  type: { name: "Kind of world", rows: [[1, "Space station or artificial world"], [2, "Asteroid field"], [3, "Dwarf planet"], [4, "Gas giant"], [5, "Planetoid"], [6, "Moon of a larger planet"], [10, "Rocky planet"]] },
  moons: { name: "Moons", skip: w => [1, 4].includes(w.type), rows: [[4, "None"], [7, "1"], [10, "2"], [11, "3"], [12, "4"], [13, "5"], [14, "6 or more"], [17, "Rings"], [19, "A cluster of asteroids"], [20, "A field of wreckage"]] },
  air: { name: "Atmosphere", rows: [[2, "None"], [11, "Breathable"], [15, "Needs a breath mask"], [18, "Needs an environment suit"], [20, "Needs a hazardous environment suit"]] },
  day: { name: "Length of day", rows: [[1, "4 to 8 hours"], [5, "9 to 12 hours"], [8, "13 to 20 hours"], [12, "21 to 24 hours"], [15, "25 to 30 hours"], [18, "31 to 35 hours"], [19, "36 to 40 hours"], [20, "41 hours or more"]] },
  year: { name: "Length of year", rows: [[2, "100 to 200 days"], [4, "201 to 250 days"], [7, "251 to 300 days"], [10, "301 to 350 days"], [13, "351 to 400 days"], [15, "401 to 450 days"], [17, "451 to 500 days"], [18, "501 to 600 days"], [19, "601 to 700 days"], [20, "701 days or more"]] },
  climate: { name: "Climate", rows: [[1, "Arid"], [3, "Temperate"], [4, "Tropical"], [5, "Subarctic"], [6, "Superheated"]] },
  land: { name: "Land", skip: w => w.type === 3, rows: [[1, "Arctic: glaciers, ice shelves, snow"], [2, "Sky: clouds, fog, fumes or steam"], [3, "Barren: canyons, boulders, badlands"], [4, "Craters, one over another"], [6, "Desert: sand, dust or bare rock"], [7, "Forest"], [8, "Islands"], [9, "Jungle"], [10, "Mountains: jagged peaks or worn hills"], [11, "Ocean"], [13, "Plains: grass, salt or steppe"], [14, "Underground: caves, sinkholes, buried canyons"], [15, "Swamp"], [17, "City, from edge to edge or in walled cores"], [19, "Volcanoes and lava"], [20, "Vacuum"]] },
  gravity: { name: "Gravity", rows: [[1, "Low"], [5, "Standard"], [6, "High"]] },
  people: { name: "Population", rows: [[2, "None"], [3, "A few hundred"], [4, "A few thousand"], [5, "Tens of thousands"], [6, "Hundreds of thousands"], [7, "Millions"], [8, "Billions"]] },
  tech: { name: "Technology", peopled: true, rows: list("Atomic", "Computers", "Industrial", "Middle ages", "Stone age", "As advanced as anywhere") },
  rule: { name: "Government", peopled: true, rows: [[2, "Part of the great power of the day"], ...list("", "", "None at all", "Authoritarian", "Confederation", "Run by companies", "Democracy", "Dictatorship", "Federation", "Feudal lords", "An empire of its own", "The military", "Monarchy", "A few powerful families", "A crime syndicate", "Republic", "Socialist", "Run by experts", "Run by priests", "Tribes or clans").slice(2)] },
  trade: { name: "Lives on", peopled: true, rows: [[2, "Nothing: it is abandoned"], [3, "Learning"], [5, "Farming"], [7, "Being a colony"], [8, "Entertainment"], [10, "Exploration"], [11, "Being a seat of government"], [12, "A hidden base"], [13, "High technology"], [14, "Industry"], [15, "Visitors at leisure"], [16, "Medicine"], [17, "The military"], [18, "Mining"], [19, "Being an outpost"], [20, "Trade"]] },
  sight: { name: "Famous for", peopled: true, rows: [[1, "Lights that dance across the whole sky"], [2, "A volcano the size of a continent"], [4, "A crater hundreds of kilometers deep"], [5, "A city that is one solid block, 20 kilometers on a side"], [6, "Whole mountain ranges carved by hand"], [8, "Waterfalls that drop for kilometers"], [9, "Ground that hardly ever stops shaking"], [10, "A thunderstorm that never ends"], [11, "A place where the Force is strong, light or dark"], [13, "Ion storms, again and again"], [14, "Ancient ruins as large as a city"], [17, "A battlefield, old or new"], [18, "A huge proving ground for weapons or machines"], [19, "The tomb of a dark side master"], [20, "A colony stranded here ages ago"]] },
  quirk: { name: "Strange custom", peopled: true, rows: list("Any violence is punished by death", "Protocol droids are thought to be evil spirits", "Coming to a formal dinner unarmed insults the host", "Laws and contracts are always sung", "Guests show thanks by eating as messily as they can", "Droids are citizens, and the living are their slaves", "Something the heroes carry every day is a treasure here", "Friends seal it by trading locks of hair", "Ships are treated as living beings", "Nobody boards a ship with their shoes on",
    "No machine may enter a holy place", "Allies are given a pet, and the alliance lasts as long as it lives", "Nobody owns anything: whoever wants a thing takes it", "Visitors must wear one particular garment at all times", "They speak the common tongue with a twist, such as backward", "Meeting somebody's eyes is an insult", "A gift must be refused three times before it is taken", "Half the people may not speak in public", "Visitors are taken for dead relatives come back", "The ruler spends each winter in the home of a citizen drawn by lot") },
  family: { name: "Family life", peopled: true, rows: list("Only the unmarried may carry weapons", "Second, fourth and sixth children rule; the rest raise families", "The groom duels his best man, and the winner is married", "The old are given a small ship and may never come back", "Each year, families trade one child with another family", "An engagement is sealed with the family's oldest weapon", "A widower must join a monastery", "A widow must leave and live among the stars", "Orphans are raised as mystics", "Only an outsider can marry two people",
    "The dead are buried where they were married, and the unmarried in space", "A child's earlobes are removed at birth", "Each child gets a bottle at birth, to be drunk before their first battle", "The dead are buried with a bride's flowers, and brides wear the jewels of the dead", "The youngest is raised by the older children", "The eldest child is whoever wins the title in a fistfight, at any time", "The eldest daughter must come home every year or never again", "In a feud nobody eats or sleeps, and the first to faint is guilty", "Only married couples may own a starship", "The lights go out at every jump, for those lost in space") },
  city: { name: "Cities", peopled: true, rows: list("Each kind of building has a shape of its own", "Built on top of giant plants", "Built on great barges, and the land left alone", "The more important a building, the more mirrors on it", "Every home is underground", "Every building has a weapon built in", "Every building shows a figure from history", "The junkyard is also the prison", "No repulsorlifts: beasts carry everything", "Each has an artificial landscape at its heart, nothing like the world outside",
    "Buildings come apart and are moved", "Each building is named for somebody's great deed", "One city, inside a sphere, with a deadly world outside", "Buildings are grown like gardens", "The city exists only as data, visited from orbit", "No furniture touches the floor", "Every wall is transparent", "Restaurants are made of food", "Only natives may touch the ground; visitors use raised walkways", "Airlocks and old ships, all joined together") }
};

/** Beasts, by size: abilities, the ways it may move, dice of its natural weapons ([small dice, large dice]). */
const beast = (str, dex, con, int, wis, cha, walk, climb, fly, swim, big, less) => ({ abilities: { str, dex, con, int, wis, cha }, speed: { walk, climb, fly, swim }, big, less });
export const BEASTS = {
  fine: beast(4, 20, 6, 2, 12, 8, 4, 1, 6, 4, "1", "1"), diminutive: beast(6, 18, 8, 2, 12, 8, 6, 1, 6, 6, "1d2", "1"), tiny: beast(8, 16, 10, 2, 11, 8, 6, 1, 6, 6, "1d3", "1d2"), small: beast(10, 14, 12, 2, 10, 8, 8, 2, 8, 8, "1d4", "1d3"), medium: beast(14, 12, 15, 2, 10, 8, 8, 2, 8, 8, "1d6", "1d4"),
  large: beast(17, 10, 18, 2, 10, 8, 6, 1, 8, 6, "1d8", "1d6"), huge: beast(26, 10, 26, 2, 10, 8, 6, 1, 8, 6, "2d6", "1d8"), gargantuan: beast(34, 10, 34, 2, 10, 8, 4, 1, 6, 4, "3d6", "2d6"), colossal: beast(42, 10, 42, 2, 10, 8, 4, 1, 6, 4, "4d6", "3d6")
};
/** Natural weapons: which dice, what kind of damage. */
export const NATURAL = { Bite: ["big", "piercing"], Claw: ["less", "slashing"], Gore: ["big", "piercing"], Slam: ["less", "bludgeoning"], Sting: ["less", "piercing"], "Tail Slam": ["less", "bludgeoning"], "Tail Slap": ["less", "bludgeoning"] };
/** Where it lives: the trait it has for it, how it moves there, and the sense that comes with it. */
export const HABITAT = { "": {}, Airborne: { move: "fly" }, Aquatic: { move: "swim", sense: "lowLightVision" }, Arctic: {}, Desert: {}, Subterranean: { sense: "darkvision" }, "Space-Dwelling": { move: "fly" } };
/** Special qualities, by the name of the ability, with what it takes: a habitat, natural armor, one of some weapons. (made: put together for the beast, see ideas.mjs.) */
export const QUALITIES = {
  "Surface Camouflage": {}, "Fast Healing 5": { most: "huge" }, "Fast Healing 10": { least: "gargantuan" }, Roar: {}, Scent: {}, Screech: {}, Ambush: {}, Constrict: { made: true }, Devour: { weapon: ["Bite"], made: true }, Ferocious: {}, "Pack Hunter": {}, Poison: { weapon: ["Bite", "Claw", "Sting"], made: true }, Pounce: {}, Rend: { weapon: ["Claw"] }, Tremorsense: {},
  "Bony Plates": { armor: true }, "Dense Hair or Fur": { armor: true }, "Hardened Exoskeleton (DR 1)": { armor: true, most: "small" }, "Hardened Exoskeleton (DR 2)": { armor: true, least: "medium", most: "large" }, "Hardened Exoskeleton (DR 5)": { armor: true, least: "huge" }, "Leathery Scales": { armor: true }, "Metallic Scales": { armor: true }, "Spiked Skin": { armor: true }, "Thickened Hide": { armor: true },
  Aerobatics: { habitat: "Airborne" }, "Diving Attack": { habitat: "Airborne" }, Electroshock: { habitat: "Aquatic" }, "Ink Cloud": { habitat: "Aquatic" }, "Icy Shock": { habitat: "Arctic" }, Dustball: { habitat: "Desert" }, Burrowing: { habitat: "Subterranean" }, Rumble: { habitat: "Subterranean" }, Undertow: { habitat: "Subterranean" }
};
/** Feats beasts are given, with what each takes: abilities, base attack bonus, another feat, how large it is. */
export const BEAST_FEATS = { "Power Attack": { str: 13 }, Pin: { bab: 1 }, Crush: { bab: 1, feat: "Pin" }, Trip: { bab: 1 }, Toughness: {}, "Improved Defenses": {}, "Improved Damage Threshold": {}, "Running Attack": { dex: 13 }, "Powerful Charge": { bab: 1, least: "medium" }, "Bantha Rush": { str: 13, bab: 1 }, Cleave: { str: 13, feat: "Power Attack" }, "Weapon Finesse": { bab: 1 } };
export const BEAST_SKILLS = ["acrobatics", "climb", "endurance", "initiative", "jump", "perception", "stealth", "survival", "swim"];

/* ---- War stories ---- */

/** Missions: [what they are, when they have succeeded]. */
export const MISSIONS = {
  ambush: ["Ambush", "Lie in wait near or behind enemy lines, and strike what comes past.", "The enemy came, was fought, and lost at least half its force."],
  assault: ["Assault", "Attack an enemy position and clear out whoever holds it.", "The position is taken or destroyed, and its defenders are captured, dead or gone."],
  capture: ["Capture", "Take an enemy position or resource in one piece, so that it can be used.", "It is in friendly hands, and still works."],
  cover: ["Cover", "Protect another unit while it does its own job.", "At least three quarters of that unit survives."],
  defense: ["Defense", "Hold a place against attack, and keep it from being wrecked.", "It is neither taken nor destroyed."],
  delay: ["Delay or Hold", "Keep the enemy busy, or hold a place, for just long enough.", "They held out for the time that was asked, and then got away."],
  demolition: ["Demolition or Denial", "Destroy a target behind enemy lines, or something the enemy is about to take.", "The target is completely destroyed."],
  escort: ["Escort", "See people, vehicles or cargo safely from one place to another.", "At least three quarters of it arrives."],
  observation: ["Forward Observation", "Get close to an enemy position and call in its coordinates for the guns.", "The coordinates reached their own side."],
  interdiction: ["Interdiction", "Get in the way of something the enemy is doing: a patrol, a supply run, a machine at work.", "What the enemy was doing has been disrupted."],
  peacekeeping: ["Peacekeeping", "Keep order among civilians, or keep two sides apart.", "The peace held, with as few hurt as could be."],
  recon: ["Reconnaissance", "Scout an area quietly and see what the enemy is up to.", "They finished the patrol and reported back, even if there was nothing to see."],
  reinforcement: ["Reinforcement", "Reach a friendly unit in trouble, in time to help it.", "At least half of what that unit has left survives."],
  rescue: ["Rescue", "Find a hostage, a downed pilot or a stranded friend, and bring them home.", "They were found and brought back, with fewer than a quarter lost."],
  retreat: ["Retreat or Withdrawal", "Leave a position and reach the next one, perhaps under fire.", "They reached the new position with no more than a quarter lost."],
  search: ["Search and Destroy", "Find an enemy target nobody can place on a map, and destroy it.", "It was found and completely destroyed."]
};
export const MISSION_ROLL = [[1, "ambush"], [3, "assault"], [4, "capture"], [5, "cover"], [7, "defense"], [8, "delay"], [9, "demolition"], [10, "escort"], [11, "observation"], [12, "interdiction"], [13, "peacekeeping"], [15, "recon"], [16, "reinforcement"], [17, "rescue"], [18, "retreat"], [20, "search"]];
