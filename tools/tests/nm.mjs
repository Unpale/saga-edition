const B = new URL("../../module/", import.meta.url).href + "";
const M = await import(B + "modifiers.mjs"); const { SAGA } = await import(B + "config.mjs");
const core = SAGA.coreRules.map(r => ({ name: r.name.split(".").pop(), system: { modifiers: r.modifiers } }));
const c = M.collectModifiers(core, () => 0, { states: new Set() });
const r = M.rollModifiers(c.reminders, ["attack.melee"], "", { when: ["melee", "flanking", "targetProne", "targetHelpless"], skipPlain: true });
console.log(r.bonus === 7 ? "pass" : "FAIL", "bonus", r.bonus); console.log(r.notes.length === 2 ? "pass" : "FAIL", "notes", JSON.stringify(r.notes));
const one = M.rollModifiers(c.reminders, ["attack.melee"], "", { when: ["melee", "targetHelpless"], skipPlain: true }); console.log(one.notes.length === 1 ? "pass" : "FAIL", JSON.stringify(one.notes));
