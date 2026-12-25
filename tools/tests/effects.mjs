// Squads named for a fight, actions put into one thing turn after turn, poison of one's own making, offers that need something left, and bonuses given with no type.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k } };
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
const A = await load("allies.mjs"), P = await load("poison.mjs"), T = await load("triggers.mjs"), E = await load("effects.mjs"), G = await load("grapple.mjs");
let bad = 0; const eq = (name, got, want) => { if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const had = { fight: "f", who: ["a", "b"] };
eq("a squad is for one fight", [A.namedIn(had, "f"), A.namedIn(had, "g"), A.namedIn(had, ""), A.namedIn(undefined, "f")], [["a", "b"], [], [], []]);
const one = A.nextInRow(undefined, { fight: "f", round: 2 }), two = A.nextInRow(one, { fight: "f", round: 3 });
eq("turns running", [one.n, two.n, A.nextInRow(two, { fight: "f", round: 3 }), A.nextInRow(two, { fight: "f", round: 5 }).n, A.nextInRow(two, { fight: "g", round: 4 }).n], [1, 2, null, 1, 1]);
const msg = f => ({ flags: { "saga-edition": f } });
const hit = msg({ roll: { verdict: { kind: "attack", target: "me" }, damageRoll: { total: 14 } } }), dealt = msg({ undo: { actor: "me" }, dealt: { amount: 9 } });
eq("the last damage", [A.lastHurt({ uuid: "me" }, [hit, dealt]), A.lastHurt({ uuid: "me" }, [dealt, hit]), A.lastHurt({ uuid: "you" }, [hit, dealt])], [9, 14, 0]);
const poison = P.poisonOf({ poisonAttack: "@heroicLevel", poisonDamage: "1d6 + floor(@heroicLevel / 2)", poisonDc: "10 + @heroicLevel" }, "Mine", "", { heroicLevel: 9 });
eq("a poison's numbers", [poison.system.attack, poison.system.steps, poison.system.skills[0].dc, poison.system.damage.includes("@")], [9, -1, 19, false]);
const used = P.asUsedBy(poison, { attack: 2, dc: 5, deniesDex: true });
eq("as a poisoner uses it", [used.system.attack, used.system.skills[0].dc, used.system.carries, poison.system.attack], [11, 24, ["noDexterity"], 9]);
eq("nothing else is changed", P.asUsedBy({ system: { kinds: ["fire"], attack: 3 } }, { attack: 2 }).system.attack, 3);
const blade = (damageType, more = {}) => P.takesPoison({ system: { carry: "held", damageType, damageTypeAlt: "", ...more } });
eq("what it goes on", [blade("slashing"), blade("energy", { damageTypeAlt: "slashing" }), blade("bludgeoning"), blade("piercing", { carry: "stowed" })], [true, false, false, false]);
const mind = { itemTypes: { forcePower: [{ name: "Farseeing", system: { spent: true } }, { name: "Surge", system: { spent: false } }] } };
eq("a power still to be used", [T.unspentPower(mind, "farseeing"), T.unspentPower(mind, "Surge")?.name, T.unspentPower(mind, "*")?.name], [null, "Surge", "Surge"]);
eq("a choice, or not", [T.isOffer({ landsOn: "ally" }), T.isOffer({ grants: "charge" }), T.isOffer({ takesFor: "linked" }), T.isOffer({ turnTempHp: "10" })], [true, true, true, false]);
eq("held, a size larger", [G.mayHold("medium", "large"), G.mayHold("medium", "huge"), G.mayHold("medium", "huge", 1)], [true, false, true]);
const giver = { items: [{ flags: { "saga-edition": { untypes: "Born Leader" } }, system: { effects: [{ untypes: "Leadership" }] } }], system: { level: 1, abilities: {}, modifiers: { reminders: [] } } };
const def = { applies: "allies", duration: "encounter", modifiers: [{ target: "attack.all", value: 1, type: "morale" }] };
const type = name => { try { return E.effectData({ name, img: "", uuid: "u", system: {} }, def, { uuid: "x", name: "X", ...giver, itemTypes: {} }, {}).flags["saga-edition"].modifiers[0].type; } catch ( err ) { return String(err); } };
eq("bonuses with no type", [type("Born Leader"), type("Other")], ["", "morale"]);
// What a roll uses up: an effect put on a creature by another is spent by its carrier's own roll when it changes that roll, and by the giver's when it opens the carrier to them.
eq("opens its carrier", [E.opensCarrier({ applies: "target", modifiers: [{ target: "attack.all", value: 1 }] }, "attack"), E.opensCarrier({ applies: "target", modifiers: [] }, "attack"), E.opensCarrier({ applies: "target", flatFootedTo: "x", modifiers: [{ target: "attack.all" }] }, "attack"),
  E.opensCarrier({ applies: "target", modifiers: [{ target: "skill.useTheForce", value: -2 }] }, "damage"), E.opensCarrier({ applies: "target", modifiers: [{ target: "damage.all" }] }, "damage"), E.opensCarrier({ applies: "allies", modifiers: [] }, "attack"),
  E.opensCarrier({ applies: "enemies", modifiers: [{ target: "ignore.dex", marked: true }] }, "attackAction"), E.opensCarrier({ applies: "self", openToTarget: true }, "attack")], [false, true, true, true, false, false, false, true]);
// The fight a creature is in, whichever one is in view.
{ const fight = (id, started, ids) => ({ id, started, getCombatantsByActor: a => ids.includes(a.id) ? [{}] : [] }), a = { id: "a" }, was = [game.combat, game.combats];
  game.combat = fight("seen", true, ["b"]); game.combats = [game.combat, fight("off", false, ["a"]), fight("mine", true, ["a"])];
  eq("the fight a creature is in", [E.fightOf(a)?.id, E.fightOf({ id: "b" })?.id, E.fightOf({ id: "z" }), E.fightOf(null)], ["mine", "seen", null, null]);
  [game.combat, game.combats] = was; }
// Whom an effect for one side leaves out, and conditions that stand by themselves.
{ const tok = (name, disposition) => ({ name, document: { disposition } }), aimed = [tok("friend", 1), tok("foe", -1), tok("bystander", 0)];
  eq("the wrong side", [E.wrongSide(aimed, 1, "allies").map(t => t.name), E.wrongSide(aimed, 1, "enemies").map(t => t.name), E.wrongSide(aimed, undefined, "allies")], [["foe", "bystander"], ["friend"], []]);
  const fx = [{ name: "plain", statuses: new Set(["flatFooted"]) }, { name: "carried", statuses: new Set(["flatFooted"]), flags: { "saga-edition": { from: "X" } } }, { name: "other", statuses: new Set(["prone"]) }];
  eq("a condition by itself", E.ownStatusEffects(fx, "flatFooted").map(e => e.name), ["plain"]); }
// Upkeep: bonus hit points that go with their effect, the same effect put on again, a bonus that is a choice.
eq("bonus hit points left", [E.tempLeft(14, 24), E.tempLeft(30, 24), E.tempLeft(0, 24), E.tempLeft(10, 0)], [0, 6, 0, 10]);
{ const on = [{ id: 1, origin: "i", name: "N", flags: { "saga-edition": { fromActor: "a" } } }, { id: 2, origin: "i", name: "N", flags: { "saga-edition": { fromActor: "b" } } }, { id: 3, origin: "i", name: "N (2)", flags: { "saga-edition": { fromActor: "a" } } }];
  eq("the same effect again", [E.sameEffects(on, { origin: "i", name: "N", flags: { "saga-edition": { fromActor: "a" } } }).map(e => e.id), E.sameEffects(on, { name: "N", flags: { "saga-edition": { fromActor: "a" } } }), E.sameEffects(on, { origin: "i", name: "N", flags: {} })], [[1], [], []]); }
{ const pick = [{ target: "skill.all", value: 5, confirm: true }], plainOne = [{ target: "skill.stealth", value: 2 }];
  eq("used up by a check", [E.spentByCheck(pick, "perception", false), E.spentByCheck(pick, "perception", true), E.spentByCheck(plainOne, "stealth", false), E.spentByCheck(plainOne, "perception", false), E.spentByCheck([...pick, ...plainOne], "stealth", false)], [false, true, true, false, true]); }
// The action of a Use: a line for uses, or one for activating that very thing by name.
{ const lines = [{ target: "action.switch", action: "free", onlyFor: ["lightsaber defense"], source: "Shoto Master" }, { target: "action.switch", action: "free", source: "Any switch" }, { target: "action.effect", action: "move", onlyFor: ["safe passage"], source: "S" }];
  eq("a Use's action", [E.useAction(lines, "swift", ["lightsaber defense"]).kind, E.useAction(lines, "swift", ["block"]).kind, E.useAction(lines, "standard", ["safe passage"]).kind, E.useAction([], "swift", ["x"]).kind], ["free", "swift", "move", "swift"]); }
// A note about an attitude that still waits.
{ const note = (them, toward, done, timestamp, to = "friendly") => ({ timestamp, flags: { "saga-edition": { attitudeNote: { them, toward, done, to } } } }), list = [note("t", "u", false, 1000), note("t", "u", true, 5000), note("t", "v", false, 6000), { flags: {} }];
  eq("a note still waiting", [E.pendingAttitude(list, "t", "u", 20000)?.timestamp, E.pendingAttitude(list, "t", "u", 90000), E.pendingAttitude(list, "t", "v", 20000)?.timestamp, E.pendingAttitude(list, "x", "u", 20000)], [1000, null, 6000, null]); }
// A move undone: the move actions of its stretch come back, the last taken first, and nothing is charged.
{ const one = { standard: 1, move: 0, swift: 1, moving: true, moved: 3, raw: 3, gifted: 0, segStart: 0, segMoves: 1, movedFrom: ["move"] }, two = { standard: 0, move: 0, swift: 1, moving: true, moved: 9, raw: 9, gifted: 0, segStart: 0, segMoves: 2, movedFrom: ["move", "standard"] };
  const short = p => [p.standard, p.move, p.swift, p.moved, p.segMoves, p.movedFrom, p.moving];
  eq("a move undone", [short(E.movementUndone(one, 0, 6)), short(E.movementUndone(two, 3, 6)), short(E.movementUndone(E.movementUndone(two, 3, 6), 0, 6)), short(E.movementUndone({ ...one, moving: false, swift: 0 }, 0, 6)), short(E.movementUndone(two, 9, 6))],
    [[1, 1, 1, 0, 0, [], false], [1, 0, 1, 3, 1, ["move"], true], [1, 1, 1, 0, 0, [], false], [1, 1, 0, 0, 0, [], false], [0, 0, 1, 9, 2, ["move", "standard"], true]]);
  const shared = { standard: 1, move: 0, swift: 1, moving: true, moved: 12, raw: 12, segStart: 0, segMoves: 2, movedFrom: ["move"] }, run = { standard: 0, move: 0, swift: 0, running: true, runFrom: 0, moved: 20, raw: 20 };
  eq("a shared walk and a run undone", [short(E.movementUndone(shared, 6, 6)), short(E.movementUndone(shared, 0, 6)), [E.movementUndone(run, 0, 6).standard, E.movementUndone(run, 0, 6).running, E.movementUndone(run, 8, 6).standard]], [[1, 1, 1, 6, 1, [], true], [1, 1, 1, 0, 0, [], false], [1, false, 0]]); }
// Sight lent to droids: a droid's, and their commander's.
{ const S = await load("sharedsight.mjs"); eq("whose eyes are lent", [S.lendsSight({ system: { hasDroidSystems: true } }), S.lendsSight({ system: { rules: new Set(["droidsShareSight"]) } }), S.lendsSight({ system: { rules: new Set() } }), S.lendsSight(null)], [true, true, false, false]); }
// Round 2: taken in place of another, what a target must be, what ends on moving or standing, a line added to a near-limited bonus.
{ const fx = [{ id: 1, name: "Arrogant Bluster: Bluster", flags: { "saga-edition": { of: "Arrogant Bluster", fromActor: "a" } } }, { id: 2, name: "Arrogant Bluster: Bluster", flags: { "saga-edition": { of: "Arrogant Bluster", fromActor: "b" } } },
    { id: 3, name: "Impose Hesitation: Hesitating", flags: { "saga-edition": { of: "Impose Hesitation", fromActor: "a", endsWhen: ["moves", "stands"] } } }, { id: 4, name: "Prone" }];
  eq("in place of", [E.inPlaceOf(fx, "Bluster", "a").map(e => e.id), E.inPlaceOf(fx, "hesitating", "a").map(e => e.id), E.inPlaceOf(fx, "Impose Hesitation", "a").map(e => e.id), E.inPlaceOf(fx, "", "a"), E.inPlaceOf(fx, "Bluster", "z")], [[1], [3], [3], [], []]);
  eq("what the target is not", [E.targetLacks(["flanked", "darkSide"], { flanked: true, darkSide: false }), E.targetLacks(new Set(["living"]), { living: true }), E.targetLacks([], {}), E.targetLacks(["ally"], null)], [["darkSide"], [], [], ["ally"]]);
  eq("over when it moves or stands", [E.endingWhen(fx, "moves").map(e => e.id), E.endingWhen(fx, "stands").map(e => e.id), E.endingWhen(fx, "falls"), E.endingWhen(null, "moves")], [[3], [3], [], []]);
  eq("still standing", [E.stillStands({ system: { hp: { value: 5 } } }), E.stillStands({ system: { hp: { value: 0 } } }), E.stillStands({ statuses: new Set(["dead"]), system: { hp: { value: 5 } } }), E.stillStands(null)], [true, false, false, false]);
  const own = [{ target: "attack.all", value: 1, type: "insight", nearSquares: 6, nearWho: "ally", nearOnly: "giver" }], add = [{ target: "attack.all", value: 1, type: "insight" }, { target: "damage.all", value: 1, type: "insight" }, { target: "attack.all", value: 1, type: "morale" }];
  eq("a line added to a bonus that holds only near", [E.joinedLines(own, add).map(m => m.nearSquares ?? 0), E.joinedLines([{ target: "attack.all", value: 1, type: "insight" }], add).map(m => m.nearSquares ?? 0), E.joinedLines(own, [{ ...add[0], nearSquares: 2 }])[1].nearSquares], [[6, 6, 0, 0], [0, 0, 0, 0], 2]); }
{ const FP = await load("forcepoints.mjs"), it = (name, target, more = {}) => ({ id: name, name, system: { modifiers: [{ target, value: 1 }], ...more } });
  eq("the Force Point's die at its most", [FP.darkMostOf({ items: [it("A", "skill.all"), it("B", "force.darkMost", { limit: "encounter", used: false })] })?.name ?? null, FP.darkMostOf({ items: [it("B", "force.darkMost", { limit: "encounter", used: true })] }), FP.darkMostOf({ items: [] }), FP.darkMostOf(null)], ["B", null, null, null]); }
console.log(bad ? "effects FAILED" : "effects passed"); process.exit(bad ? 1 : 0);
