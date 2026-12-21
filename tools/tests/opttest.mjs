import { pathToFileURL } from "node:url"; import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2];
const { collectModifiers, rollOptions, rollModifiers } = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const load = (pack, n) => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, n + ".json"), "utf8")); return { name: d.name, system: { ...d.system } }; };
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL", m); } };
const assured = load("talents", "superior-skills--assured-skill"); assured.system.chosenSkill = "stealth";
const exceptional = load("talents", "superior-skills--exceptional-skill"); exceptional.system.chosenSkill = "stealth";
const wookiee = load("species", "wookiee");
const comp = { name: "Gear", system: { modifiers: [{ target: "skill.stealth", value: 2, type: "competence", condition: "" }, { target: "skill.stealth", value: 2, condition: "in darkness" }] } };
const items = [assured, exceptional, wookiee, load("talents", "awareness--improved-initiative"), load("talents", "awareness--acute-senses"), comp];
const mods = collectModifiers(items, () => 0);
const st = rollOptions(mods.reminders, ["skill.stealth", "skill.all"]);
ok(st.twice.length === 1 && st.twice[0].keep === "either" && st.twice[0].dropCompetence, "assured on stealth");
ok(st.floor?.as === 8 && st.floor.from === 2 && st.floor.to === 7, "exceptional floor");
ok(st.bonuses.length === 1 && st.bonuses[0].value === 2, "conditional bonus");
ok(mods.competence["skill.stealth"] === 2, "competence part");
const pe = rollOptions(mods.reminders, ["skill.perception", "skill.all"]);
ok(pe.twice.length === 0 && !pe.floor, "assured not on perception");
ok(pe.rerolls.length === 1 && pe.rerolls[0].keep === "second", "acute senses reroll");
const cl = rollOptions(mods.reminders, ["skill.climb", "skill.all"]);
ok(cl.take10.length === 1 && cl.take20.length === 0, "wookiee take 10 on climb");
// The reroll is tied to the Intimidate use: it is offered on that use and not on any other Persuasion roll.
const pr = rollOptions(mods.reminders, ["skill.persuasion", "skill.all"], "", { when: ["use:persuasion-intimidate"] });
ok(pr.rerolls.length === 1, "wookiee intimidate reroll");
ok(rollOptions(mods.reminders, ["skill.persuasion", "skill.all"]).rerolls.length === 0, "and not on plain persuasion");
ok(rollModifiers(mods.reminders, ["skill.stealth"], "", { skipPlain: true }).notes.length === 0, "skipPlain silences plain reminders");
ok(rollModifiers(mods.reminders, ["skill.stealth"], "").notes.length >= 2, "without it they are listed");
// across everything: nothing should be lost
const all = [];
for (const pack of ["talents", "feats", "species"]) for (const f of fs.readdirSync(path.join(sys, "packs/_source", pack))) { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, f))); d.system.chosenSkill ||= "stealth"; d.system.weaponGroup ||= "Rifles"; d.system.activatable = false; all.push({ name: d.name, system: d.system }); }
const every = collectModifiers(all, () => 1);
const keys = [...new Set(every.reminders.map(r => r.target))].filter(t => /^(skill|ability)\./.test(t));
const sum = { bonuses: 0, notes: 0, take10: 0, take20: 0, twice: 0, rerolls: 0 };
for (const k of keys) { const o = rollOptions(every.reminders, [k]); for (const key of Object.keys(sum)) sum[key] += o[key].length; }
console.log(fail ? "roll option tests FAILED" : "roll option tests passed", "|", JSON.stringify(sum));
const o = rollOptions(every.reminders, ["skill.all"]); console.log("twice:", o.twice.map(t => t.label).join(" || ").slice(0, 300));
{
  // Options come from fields alone: wording that sounds like a reroll or a limit does nothing by itself.
  let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
  const mk = (id, name, limit, mods, effects = []) => ({ id, name, system: { limit, effects, modifiers: mods } });
  const hand = collectModifiers([
    mk("a1", "Worded Only", "", [{ target: "skill.stealth", value: 0, condition: "once per encounter: may reroll and keep the better result" }]),
    mk("a2", "Fielded", "", [{ target: "skill.stealth", value: 0, condition: "", kind: "reroll", keep: "better", per: "encounter", max: 2 }]),
    mk("a3", "Shares", "day", [{ target: "skill.stealth", value: 0, condition: "bluffing", kind: "take20", per: "item", max: 1 }]),
    mk("a4", "Low Die", "", [{ target: "skill.stealth", value: 0, condition: "", kind: "minDie", dieFrom: 2, dieTo: 5, dieAs: 6 }]),
    mk("a5", "Twice", "", [{ target: "skill.stealth", value: 0, condition: "", kind: "rollTwice", keep: "second", dropCompetence: true, per: "round", max: 1 }])
  ], () => 0);
  const o = rollOptions(hand.reminders, ["skill.stealth"]);
  t(o.notes.length === 1 && o.notes[0].source === "Worded Only" && !o.notes[0].per, "wording alone is only a note, with no limit");
  t(o.rerolls.length === 1 && o.rerolls[0].keep === "better" && o.rerolls[0].per === "encounter" && o.rerolls[0].max === 2 && o.rerolls[0].item === "a2" && o.rerolls[0].index === 0, "a reroll with no text works from its fields");
  t(o.take20.length === 1 && o.take20[0].per === "item" && o.take20[0].span === "day", "shares the item's uses");
  t(o.floor?.from === 2 && o.floor.to === 5 && o.floor.as === 6, "low die from fields");
  t(o.twice.length === 1 && o.twice[0].keep === "better" && o.twice[0].dropCompetence && o.twice[0].span === "round", "roll twice from fields");
  const per = {}; const kinds = {};
  for (const it of all) for (const m of it.system.modifiers ?? []) { if (m.kind) kinds[m.kind] = (kinds[m.kind] ?? 0) + 1; if (m.per) per[m.per] = (per[m.per] ?? 0) + 1; }
  const src = fs.readFileSync(path.join(sys, "module/modifiers.mjs"), "utf8") + fs.readFileSync(path.join(sys, "module/rolls.mjs"), "utf8") + fs.readFileSync(path.join(sys, "module/effects.mjs"), "utf8");
  t(!/\/[^\n]*(reroll|take 10|take 20|roll twice|once|encounter)[^\n]*\/i?\.(test|exec)/.test(src), "no rule wording is pattern-matched at runtime");
  console.log(bad ? "field tests FAILED" : "field tests passed", "| in the packs:", JSON.stringify(kinds), JSON.stringify(per));
}
{
  // Aimed attacks and weapon groups
  let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
  const ld = n => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats", n + ".json"), "utf8")); return { id: n, name: d.name, system: d.system }; };
  const own = collectModifiers([ld("careful-shot"), ld("deadeye"),
    { id: "g", name: "Rifle Trick", system: { modifiers: [{ target: "attack.ranged", value: 2, condition: "braced", group: "Rifles" }, { target: "attack.ranged", value: 0, condition: "", group: "Rifles", kind: "reroll", keep: "better" }] } }], () => 0);
  const plain = rollModifiers(own.reminders, ["attack.ranged"], "Rifles", { skipPlain: true });
  const aimed = rollModifiers(own.reminders, ["attack.ranged"], "Rifles", { skipPlain: true, when: ["aim"] });
  t(plain.bonus === 0 && plain.notes.length === 0, "Careful Shot does nothing on an attack that was not aimed");
  t(aimed.bonus === 1 && aimed.notes.some(n => n.startsWith("Careful Shot")), "Careful Shot adds +1 by itself on an aimed attack");
  const dmg = rollModifiers(own.reminders, ["damage.ranged"], "Rifles", { when: ["aim"], sources: new Set(["Deadeye"]) });
  t((dmg.dice === 1) && (rollModifiers(own.reminders, ["damage.ranged"], "Rifles", { sources: new Set(["Deadeye"]) }).dice === 0) && (rollModifiers(own.reminders, ["damage.ranged"], "Rifles", { when: ["aim"] }).dice === 0), "Deadeye adds its die when it is ticked on an aimed attack, and not otherwise");
  const rifle = rollOptions(own.reminders, ["attack.ranged"], "Rifles"), pistol = rollOptions(own.reminders, ["attack.ranged"], "Pistols");
  t(rifle.bonuses.length === 1 && rifle.rerolls.length === 1 && pistol.bonuses.length === 0 && pistol.rerolls.length === 0, "weapon-group options are offered only with that group");
  t(!rifle.bonuses.some(b => b.source === "Careful Shot") && !rifle.notes.some(b => b.source === "Careful Shot"), "aim-triggered modifiers are not tick boxes");
  console.log(bad ? "aim tests FAILED" : "aim tests passed");
}
{
  let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
  const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats/point-blank-shot.json"), "utf8"));
  const own = collectModifiers([{ id: "p", name: d.name, system: d.system }], () => 0);
  const at = when => rollModifiers(own.reminders, ["attack.ranged"], "Pistols", { skipPlain: true, when }).bonus;
  const dm = when => rollModifiers(own.reminders, ["damage.ranged"], "Pistols", { when }).bonus;
  t(at(["pointBlank"]) === 1 && dm(["pointBlank"]) === 1, "Point-Blank Shot adds +1 to attack and damage within point-blank range");
  t(at(["beyondPointBlank"]) === 0 && dm([]) === 0, "and nothing beyond it");
  t(rollOptions(own.reminders, ["attack.ranged"], "Pistols").bonuses.length === 0, "it is not a tick box");
  const code = ["module/rolls.mjs", "module/data/actor.mjs", "module/sheets/actor-sheet.mjs", "module/damage.mjs", "module/cover.mjs", "module/area.mjs", "module/range.mjs"]
    .map(f => fs.readFileSync(path.join(sys, f), "utf8")).join("\n").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
  t(!/lightsabers\?|\/exotic\/|"Rifles"|"Lightsabers"|"Pistols"|"Heavy Weapons"/.test(code), "no weapon group is named in the code");
  const w = n => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/weapons", n + ".json"), "utf8")).system;
  t(w("lightsaber").lightsaber && w("lightsaber").ignoresDR && !w("vibroblade").lightsaber && w("bowcaster").exotic && !w("blaster-rifle").exotic, "lightsaber and exotic are fields on the weapons");
  t(w("amphistaff").forms.length >= 3 && w("amphistaff").forms.every(f => f.label) && w("blaster-pistol").forms.length === 0, "forms are stored on the weapons that have them");
  console.log(bad ? "circumstance and weapon field tests FAILED" : "circumstance and weapon field tests passed");
}
{
  // states of the character, and options that carry over to damage
  let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
  const items = [
    { id: "n", name: "Light Step", system: { modifiers: [{ target: "defense.reflex", value: 1, condition: "Light Step", state: ["armorLightOrNone"] }] } },
    { id: "r", name: "Rapid Shot", system: { modifiers: [{ target: "attack.ranged", value: -2, condition: "two shots", confirm: true }, { target: "damage.ranged", value: 0, dice: 1, condition: "two shots", confirm: true }] } },
    { id: "s", name: "Saber Edge", system: { modifiers: [{ target: "damage.melee", value: 2, condition: "Saber Edge", when: ["lightsaber", "twoHanded"] }] } },
    { id: "d1", name: "DWM I", system: { modifiers: [{ target: "attack.ranged", value: 5, type: "dual weapon", condition: "DWM I", when: ["twoWeapons"] }] } },
    { id: "d2", name: "DWM II", system: { modifiers: [{ target: "attack.ranged", value: 8, type: "dual weapon", condition: "DWM II", when: ["twoWeapons"] }] } },
    { id: "f", name: "Flank Strike", system: { modifiers: [{ target: "attack.melee", value: 2, condition: "Flank Strike", when: ["flanking"] }] } }
  ];
  const light = collectModifiers(items, () => 0, { states: new Set(["armorLightOrNone", "armorNone"]) });
  const heavy = collectModifiers(items, () => 0, { states: new Set(["armorHeavy", "armorAny"]) });
  t(light.totals["defense.reflex"] === 1 && !heavy.totals["defense.reflex"], "a state-tied bonus is on the sheet only in that state");
  const R = light.reminders;
  t(rollOptions(R, ["attack.ranged"], "", { when: ["ranged"] }).bonuses.some(b => b.source === "Rapid Shot" && b.value === -2), "an attack option is offered as a tick");
  t(rollModifiers(R, ["damage.ranged"], "", {}).dice === 0, "its damage does not count unasked");
  const dmg = rollModifiers(R, ["damage.ranged"], "", { sources: new Set(["Rapid Shot"]) });
  t(dmg.dice === 1, "ticked on the attack, its extra die counts on the damage");
  t(rollModifiers(R, ["damage.melee"], "", { when: ["melee", "lightsaber", "oneHanded"] }).bonus === 0, "all circumstances must hold");
  t(rollModifiers(R, ["damage.melee"], "", { when: ["melee", "lightsaber", "twoHanded"] }).bonus === 2, "and then it counts by itself");
  t(rollModifiers(R, ["attack.ranged"], "", { when: ["ranged", "twoWeapons"], skipPlain: true, twoWeaponPenalty: -10 }).bonus === -2, "of two masteries the better counts against the two-weapon penalty");
  t(rollModifiers(R, ["attack.melee"], "", { when: ["melee"] }).bonus === 0 && rollModifiers(R, ["attack.melee"], "", { when: ["melee", "flanking"] }).bonus === 2, "flanking");
  console.log(bad ? "state and option tests FAILED" : "state and option tests passed");
}
{
  // Sneak Attack's range, ability-score conditions, and penalties for several attacks
  let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };
  const ld = (pack, n) => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", pack, n + ".json"), "utf8")); return { id: n, name: d.name, system: d.system }; };
  const sneak = ld("talents", "misfortune--sneak-attack"), improved = ld("talents", "misfortune--improved-sneak-attack");
  const dmg = (items, ctx) => rollModifiers(collectModifiers(items, () => 0).reminders, ["damage.ranged"], "", ctx).extra;
  t("Sneak Attack: nothing against a ready target", dmg([sneak], { when: ["ranged"], distance: 4 }), []);
  t("Sneak Attack: 1d6 against a flat-footed target within 6", dmg([sneak], { when: ["ranged", "targetFlatFooted"], distance: 6 }), ["1d6"]);
  t("Sneak Attack: not at 7 squares", dmg([sneak], { when: ["ranged", "targetFlatFooted"], distance: 7 }), []);
  t("Sneak Attack taken three times: 3d6", dmg([sneak, sneak, sneak], { when: ["ranged", "targetFlatFooted"], distance: 3 }), ["1d6", "1d6", "1d6"]);
  t("Improved Sneak Attack: 12 squares", dmg([sneak, improved], { when: ["ranged", "targetFlatFooted"], distance: 11 }), ["1d6"]);
  t("Improved Sneak Attack: not at 13", dmg([sneak, improved], { when: ["ranged", "targetFlatFooted"], distance: 13 }), []);
  t("Sneak Attack in melee has no distance limit", rollModifiers(collectModifiers([sneak], () => 0).reminders, ["damage.melee"], "", { when: ["melee", "targetFlatFooted"], distance: 9 }).extra, ["1d6"]);
  // Rapid Shot: ticked, a weak character takes -5 in all, a strong one -2
  const rapid = ld("feats", "rapid-shot");
  const att = scores => { const r = collectModifiers([rapid], () => 0, { scores }).reminders; return -2 + rollModifiers(r, ["attack.ranged"], "", { when: ["ranged"], skipPlain: true, riders: new Set(["Rapid Shot"]) }).bonus; };
  t("Rapid Shot with Strength 14", att({ str: 14 }), -2);
  t("Rapid Shot with Strength 12", att({ str: 12 }), -5);
  t("the extra penalty is never asked about", rollOptions(collectModifiers([rapid], () => 0, { scores: { str: 12 } }).reminders, ["attack.ranged"], "", { when: ["ranged"] }).bonuses.length, 1);
  const strike = ld("feats", "rapid-strike");
  const st = (scores, when) => rollModifiers(collectModifiers([strike], () => 0, { scores }).reminders, ["attack.melee"], "", { when, skipPlain: true, riders: new Set(["Rapid Strike"]) }).bonus;
  t("Rapid Strike, Dexterity 10, heavy weapon: extra -3", st({ dex: 10 }, ["melee"]), -3);
  t("Rapid Strike, Dexterity 10, light weapon: no extra", st({ dex: 10 }, ["melee", "light"]), 0);
  // several attacks
  const mk = (name, mods) => ({ id: name, name, system: { modifiers: mods } });
  const dbl = ld("feats", "double-attack"); dbl.system.weaponGroup = "Rifles";
  const map = ld("talents", "carbineer--multiattack-proficiency-rifles");
  const dw1 = ld("feats", "dual-weapon-mastery-i"), dw2 = ld("feats", "dual-weapon-mastery-ii");
  const full = (items, ctx) => rollModifiers(collectModifiers(items, () => 0).reminders, ["attack.ranged"], "Rifles", { skipPlain: true, sources: new Set(["Double Attack"]), ...ctx }).bonus;
  // Double Attack is chosen on the full attack: it counts when picked (here always), and only on a full attack.
  t("Double Attack on a full attack: -5", full([dbl], { when: ["ranged", "fullAttack"] }), -5);
  t("Double Attack on a single attack: nothing", full([dbl], { when: ["ranged"] }), 0);
  t("Double Attack not picked: nothing", full([dbl], { when: ["ranged", "fullAttack"], sources: new Set() }), 0);
  t("with Multiattack Proficiency once: -3", full([dbl, map], { when: ["ranged", "fullAttack"] }), -3);
  t("taken three times: it cannot turn into a bonus", full([dbl, map, map, map], { when: ["ranged", "fullAttack"] }), 0);
  t("Multiattack Proficiency with no penalty to reduce: nothing", full([map], { when: ["ranged", "fullAttack"] }), 0);
  t("two weapons, untrained: -10", full([], { when: ["ranged", "twoWeapons"], twoWeaponPenalty: -10 }), -10);
  t("two weapons with Dual Weapon Mastery I and II: -2", full([dw1, dw2], { when: ["ranged", "twoWeapons"], twoWeaponPenalty: -10 }), -2);
  t("two weapons, mastery II, and Double Attack: -7", full([dw1, dw2, dbl], { when: ["ranged", "twoWeapons", "fullAttack"], twoWeaponPenalty: -10 }), -7);
  t("mastery without two weapons gives nothing", full([dw1, dw2], { when: ["ranged", "twoWeapons"] }), 0);
  console.log(bad ? `attack rule tests: ${bad} FAILED` : "attack rule tests passed");
}
{
  let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };
  const mk = (name, mod) => ({ id: name, name, system: { modifiers: [{ target: "attack.melee", value: 2, condition: name, ...mod }] } });
  const hit = (item, ctx) => rollModifiers(collectModifiers([item], () => 0, { states: ctx.states ?? null }).reminders, ["attack.melee"], "", ctx).bonus;
  const either = mk("Channel Aggression", { whenAny: ["flanking", "targetFlatFooted"] });
  t("either/or: neither", hit(either, { when: ["melee"] }), 0);
  t("either/or: one", hit(either, { when: ["melee", "targetFlatFooted"] }), 2);
  t("either/or: both", hit(either, { when: ["melee", "flanking", "targetFlatFooted"] }), 2);
  const named = mk("Warrior Heritage", { weaponNames: ["Atlatl", "Cesta"] });
  t("named weapons: another weapon", hit(named, { when: ["melee"], weaponNames: ["vibroblade", "advanced melee weapons"] }), 0);
  t("named weapons: the cesta", hit(named, { when: ["melee"], weaponNames: ["cesta", "cesta"] }), 2);
  const byGroup = mk("Rifle Drill", { weaponNames: ["rifles"] });
  t("a weapon group counts as a name", hit(byGroup, { when: ["melee"], weaponNames: ["blaster rifle", "rifles"] }), 2);
  const st = { id: "x", name: "Blade Guard", system: { modifiers: [{ target: "defense.reflex", value: 1, condition: "Blade Guard", stateAny: ["holdingLightsaber", "holdingMelee"] }] } };
  t("either/or states: one holds", collectModifiers([st], () => 0, { states: new Set(["holdingMelee"]) }).totals["defense.reflex"], 1);
  t("either/or states: none holds", collectModifiers([st], () => 0, { states: new Set(["holdingRanged"]) }).totals["defense.reflex"] ?? 0, 0);
  const ally = mk("Pack Tactics", { when: ["allyNearTarget"] });
  t("an ally next to the target", [hit(ally, { when: ["melee"] }), hit(ally, { when: ["melee", "allyNearTarget"] })], [0, 2]);
  console.log(bad ? `either/or and named weapon tests: ${bad} FAILED` : "either/or and named weapon tests passed");
}
{
  let bad = 0; const t = (m, got, want) => { if (got !== want) { bad++; console.log("FAIL", m, got, want); } };
  const swarm = (() => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats/swarm.json"), "utf8")); return { id: "s", name: d.name, system: d.system }; })();
  const hit = allies => rollModifiers(collectModifiers([swarm], () => 0).reminders, ["attack.melee"], "", { when: allies ? ["melee", "allyNearTarget"] : ["melee"], allies: { allyNearTarget: allies, allyAdjacent: 0 }, skipPlain: true }).bonus;
  t("Swarm with no ally next to the target", hit(0), 0);
  t("Swarm with one", hit(1), 1);
  t("Swarm with three", hit(3), 3);
  console.log(bad ? "per-ally tests FAILED" : "per-ally tests passed");
}
{
  let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, got, want); } };
  const ld = f => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8")); return { id: f, name: d.name, system: d.system }; };
  const hit = (item, target, ctx) => rollModifiers(collectModifiers([ld(item)], () => 0).reminders, [target], ctx.group ?? "", { skipPlain: true, ...ctx }).bonus;
  t("Prime Shot: short range, nobody closer", hit("feats/prime-shot", "attack.ranged", { when: ["ranged", "shortOrCloser", "noAllyCloser"] }), 1);
  t("Prime Shot: an ally is closer", hit("feats/prime-shot", "attack.ranged", { when: ["ranged", "shortOrCloser"] }), 0);
  t("Prime Shot: medium range", hit("feats/prime-shot", "attack.ranged", { when: ["ranged", "noAllyCloser"] }), 0);
  const hold = { group: "Pistols", weaponNames: ["hold-out blaster pistol", "pistols"] };
  t("Pistoleer: target has not attacked", hit("feats/pistoleer", "attack.ranged", { ...hold, when: ["ranged", "targetNotAttacked"] }), 2);
  t("Pistoleer: target acted but has not attacked", hit("feats/pistoleer", "attack.ranged", { ...hold, when: ["ranged", "targetNotAttacked"] }), 2);
  t("Pistoleer: target has attacked", hit("feats/pistoleer", "attack.ranged", { ...hold, when: ["ranged"] }), 0);
  t("Pistoleer: another pistol", hit("feats/pistoleer", "attack.ranged", { group: "Pistols", weaponNames: ["blaster pistol", "pistols"], when: ["ranged", "targetNotAttacked"] }), 0);
  // who is nearer the target
  const { alliesNear } = await import(pathToFileURL(path.join(sys, "module/cover.mjs")).href);
  const scene = { grid: { size: 100 }, tokens: [] };
  const tok = (x, y, disposition) => { const k = { parent: scene, x: x * 100, y: y * 100, width: 1, height: 1, disposition, hidden: false, actor: { system: {} } }; scene.tokens.push(k); return k; };
  const me = tok(0, 0, 1), foe = tok(5, 0, -1);
  t("no allies: nobody closer", alliesNear(me, foe).closer, 0);
  const friend = tok(3, 0, 1);
  t("an ally two squares from the target is closer", alliesNear(me, foe).closer, 1);
  friend.x = 600; friend.y = 600;
  t("an ally farther away is not", alliesNear(me, foe).closer, 0);
  me.x = 400; friend.x = 600; friend.y = 0;
  t("both next to the target: equally close, not closer", alliesNear(me, foe).closer, 0);
  // natural weapons
  const claws = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/weapons/claws.json"), "utf8"));
  t("claws are a natural weapon that takes no hand", [claws.system.natural, claws.system.hands, claws.system.damage, claws.system.damageType], [true, 0, "1d6", "slashing"]);
  const names = new Set(fs.readdirSync(path.join(sys, "packs/_source/weapons")).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/weapons", f), "utf8")).name));
  const missing = fs.readdirSync(path.join(sys, "packs/_source/species")).flatMap(f => (JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/species", f), "utf8")).system.naturalWeapons ?? []).filter(n => !names.has(n)));
  t("every species' natural weapon exists", missing, []);
  const savrip = collectModifiers([ld("species/mantellian-savrip")], () => 0).reminders;

  console.log(bad ? "rule fix tests FAILED" : "rule fix tests passed");
}
{
  let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, got, want); } };
  const blank = { target: "attack.melee", value: 0, formula: "", type: "", condition: "", group: "", useSkill: "" };
  const item = mods => ({ id: "x", name: "Test", system: { modifiers: mods.map(m => ({ ...blank, ...m })) } });
  const near = item([{ value: 2, allyWithin: 6, condition: "with an ally near" }]);
  const hit = (it, target, ctx, opt) => rollModifiers(collectModifiers([it], () => 0, opt).reminders, [target], "", { skipPlain: true, ...ctx }).bonus;
  t("ally within 6: one 4 squares off", hit(near, "attack.melee", { when: ["melee"], allies: { nearest: 4 } }), 2);
  t("ally within 6: nearest is 9 off", hit(near, "attack.melee", { when: ["melee"], allies: { nearest: 9 } }), 0);
  t("ally within 6: no map, not ticked", hit(near, "attack.melee", { when: ["melee"], allies: null }), 0);
  // the defender's side: Reflex Defense against a kind of attack
  const dodge = item([{ target: "defense.reflex", value: 2, when: ["opportunity"], condition: "against attacks of opportunity" }]);
  t("defender: +2 against an attack of opportunity", hit(dodge, "defense.reflex", { when: ["melee", "opportunity"] }), 2);
  t("defender: nothing against an ordinary attack", hit(dodge, "defense.reflex", { when: ["melee"] }), 0);
  t("defender: it is not on the sheet all the time", collectModifiers([dodge], () => 0).totals["defense.reflex"] ?? 0, 0);
  // states that come from statuses
  const rage = item([{ target: "damage.melee", value: 2, state: ["raging"] }]);
  t("while raging", collectModifiers([rage], () => 0, { states: new Set(["raging"]) }).totals["damage.melee"] ?? 0, 2);
  t("not raging", collectModifiers([rage], () => 0, { states: new Set() }).totals["damage.melee"] ?? 0, 0);
  const { alliesNear } = await import(pathToFileURL(path.join(sys, "module/cover.mjs")).href);
  const scene = { grid: { size: 100 }, tokens: [] };
  const tok = (x, y, d) => { const k = { parent: scene, x: x * 100, y: y * 100, width: 1, height: 1, disposition: d, hidden: false, actor: { system: {} } }; scene.tokens.push(k); return k; };
  const me = tok(0, 0, 1); tok(4, 0, 1);
  t("nearest ally is 4 squares away", alliesNear(me, null).counts.nearest, 4);
  console.log(bad ? "round 4 check tests FAILED" : "round 4 check tests passed");
}
