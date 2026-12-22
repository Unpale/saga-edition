// Lightsaber blades: whose colour counts, how far they glow, and when one is lit.   node tools/tests/bld.mjs
import { bladeOf, isLit, isOut, glowOf } from "../../module/blades.mjs";
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const red = { bladeColor: "red" }, bright = { bladeColor: "silver", bladeGlow: 6, activatable: true };
eq("no crystal: the usual colour, 2 squares", [bladeOf({}).key, bladeOf({}).glow], ["blue", 2]);
eq("the crystal's colour", bladeOf({ bladeColor: "" }, [{ bladeColor: "" }, red]).key, "red");
eq("the colour picked on the weapon comes first", bladeOf({ bladeColor: "green" }, [red]).key, "green");
eq("a brighter crystal not switched on glows as any", bladeOf({}, [bright]).glow, 2);
eq("a brighter crystal switched on", bladeOf({}, [{ ...bright, active: true }]).glow, 6);
const saber = (lit, carry, more = {}) => ({ id: "a", system: { lightsaber: true, lit, carry, ...more } });
eq("lit only in hand", [isLit(saber(true, "held")), isLit(saber(true, "carried")), isLit(saber(false, "held"))], [true, false, false]);
eq("out only in hand", [isOut(saber(false, "held")), isOut(saber(false, "carried")), isOut(saber(true, "held"))], [true, false, false]);
eq("no glow with none lit", glowOf({ itemTypes: { weapon: [saber(false, "held")] } }), null);
console.log(fails ? `${fails} FAILED` : "all pass"); process.exitCode = fails ? 1 : 0;
