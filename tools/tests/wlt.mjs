// The rules built for the modifiers that were still words: typed bonuses raised, kills against a doubled threshold, marked and
// Force-Point rerolls, damage-die rerolls, a concealed weapon that threatens, lighter armor penalties, anybody near.
const B = new URL("../../module/", import.meta.url).href + "";
const M = await import(B + "modifiers.mjs"), D = await import(B + "damage.mjs"), Th = await import(B + "threat.mjs"), A = await import(B + "armor.mjs"), N = await import(B + "near.mjs");
const t = (n, got, want) => console.log(JSON.stringify(got) === JSON.stringify(want) ? "pass" : "FAIL", n, JSON.stringify(got), JSON.stringify(want));
const item = (name, modifiers) => ({ name, system: { modifiers } });

// A morale bonus received one higher; an untyped one not.
const got = M.collectModifiers([item("Kissai", [{ target: "bonus.more", value: 1, type: "morale" }]), item("Inspire", [{ target: "attack.all", value: 2, type: "morale" }]), item("Plain", [{ target: "defense.will", value: 1 }])]);
t("morale received is higher", got.totals["attack.melee"], 3);
t("untyped is not", got.totals["defense.will"], 1);
t("in a roll too", M.rollModifiers([...got.reminders, { target: "attack.melee", value: 2, type: "morale", when: ["charge"], source: "Rally" }], ["attack.melee"], "", { when: ["charge"] }).bonus, 3);

// Killed only by damage that meets the threshold twice over.
const hit = { amount: 25, hp: 20, threshold: 20, condition: 0 };
t("dies at the plain threshold", D.resolveDamage(hit).outcome, "dead");
t("only down when it counts twice", D.resolveDamage({ ...hit, killTimes: 2 }).outcome, "down");
t("dies when twice over", D.resolveDamage({ ...hit, amount: 45, killTimes: 2 }).outcome, "dead");

// A reroll tied to a marked creature is offered when that creature is aimed at.
const juyo = { target: "attack.melee", kind: "reroll", keep: "better", marked: true, source: "Juyo", markSource: "Juyo", condition: "" };
t("not offered with no mark", M.rollOptions([juyo], ["attack.melee"]).rerolls.length, 0);
t("offered against the marked one", M.rollOptions([juyo], ["attack.melee"], "", { marks: ["Juyo"] }).rerolls.length, 1);
// One that waits for a Force Point is offered, marked so.
const instinct = { target: "attack.melee", kind: "reroll", keep: "better", when: ["forceSpent"], source: "Instinctive Attack", condition: "" };
t("waits for a Force Point", M.rollOptions([instinct], ["attack.melee"]).rerolls.map(r => r.needsForce), [true]);
// Damage dice rolled again: kept apart from the roll's other options.
const lowest = { target: "damage.melee", kind: "rerollLowest", source: "Assured Attack", condition: "" };
t("damage die reroll", M.rollOptions([lowest], ["damage.melee"]).dieRerolls.map(r => r.kind), ["rerollLowest"]);
t("adds nothing to the roll", M.rollModifiers([lowest], ["damage.melee"]).bonus, 0);

// A concealed melee weapon threatens for one who knows how.
const hidden = [{ held: false, hidden: true, ranged: false }];
t("a carried knife does not threaten", Th.threatens({ weapons: hidden }), false);
t("with Knife Trick it does", Th.threatens({ rules: ["concealedThreatens"], weapons: hidden }), true);

// Armor worn without proficiency: its check penalty a step lighter.
const heavy = { armor: { type: "heavy", reflex: 9, fortitude: 0, maxDex: 0 }, proficiencies: new Set(), rules: new Set(), level: 1, dexMod: 0, speed: 6 };
t("heavy unproficient", A.armorEffects(heavy).checkPenalty, -10);
t("one step lighter", A.armorEffects({ ...heavy, lighter: 1 }).checkPenalty, -5);
t("light becomes none", A.armorEffects({ ...heavy, armor: { ...heavy.armor, type: "light" }, lighter: 1 }).checkPenalty, 0);

// Anybody near: friend or foe.
const me = { space: { x: 0, y: 0, w: 100, h: 100 }, side: 1 }, foe = { space: { x: 100, y: 0, w: 100, h: 100 }, side: -1, has: () => false };
t("an enemy counts as anybody", N.countNear({ nearWho: "any", nearSquares: 1 }, "x", me, [foe], 100), 1);
t("not as an ally", N.countNear({ nearWho: "ally", nearSquares: 1 }, "x", me, [foe], 100), 0);
