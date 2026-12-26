/**
 * An item's fields in words, for its sheet, the workshop's basket and the destiny card: what a formula comes to, what a
 * modifier does and when it counts, the name behind a key. Only for reading; nothing here decides what anything does.
 */
import { SAGA } from "./config.mjs";

/** How a skill's use is found by its key: skilluse.mjs says so as it loads. (Not imported: this file is read where there are no windows.) */
let findUse = () => null;
export const usesFoundBy = find => { findUse = find; };

const L = key => game.i18n.localize(key);
const W = (key, data) => data ? game.i18n.format(`SAGA.Words.${key}`, data) : L(`SAGA.Words.${key}`);
const known = key => { const said = L(key); return (said === key) ? "" : said; };
const count = n => Number(n).toLocaleString("en-US");
/** A key made of joined words, as words: "lightsaberDefense", "block-deflect". */
export const plainWords = key => String(key ?? "").replace(/[-_]+/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
const titled = text => text.replace(/(^|[\s(-])(\p{L})/gu, (all, before, letter) => before + letter.toUpperCase());
export const capital = text => { const s = String(text ?? ""); return s.charAt(0).toUpperCase() + s.slice(1); };

/* -------------------------------------------- */
/*  Formulas                                    */
/* -------------------------------------------- */

/** A formula's parts as a tree: numbers, variables, + - * /, and floor, ceil, round, min, max, abs. Null when it is something else. */
export function parseFormula(text) {
  const parts = String(text ?? "").match(/\d+(?:\.\d+)?|@[\w.]+|[a-z]+|[-+*/(),]|\S/gi) ?? [];
  let i = 0;
  const expect = c => { if ( parts[i++] !== c ) throw new Error("formula"); };
  const atom = () => {
    const p = parts[i++];
    if ( p === undefined ) throw new Error("formula");
    if ( /^\d/.test(p) ) return { n: Number(p) };
    if ( p[0] === "@" ) return { v: p.slice(1) };
    if ( p === "-" ) return { op: "neg", a: atom() };
    if ( p === "(" ) { const e = sum(); expect(")"); return e; }
    if ( /^(floor|ceil|round|min|max|abs)$/.test(p) ) { expect("("); const args = [sum()]; while ( parts[i] === "," ) { i++; args.push(sum()); } expect(")"); return { fn: p, args }; }
    throw new Error("formula");
  };
  const product = () => { let a = atom(); while ( ["*", "/"].includes(parts[i]) ) { const op = parts[i++]; a = { op, a, b: atom() }; } return a; };
  const sum = () => { let a = product(); while ( ["+", "-"].includes(parts[i]) ) { const op = parts[i++], b = product(); a = ((op === "-") && (a.n === 0)) ? { op: "neg", a: b } : { op, a, b }; } return a; };
  try { const tree = sum(); return (i === parts.length) ? tree : null; } catch { return null; }
}

const isN = (e, n) => (e?.n !== undefined) && ((n === undefined) || (e.n === n));
const isFn = (e, name) => e?.fn === name;
/** What is left of a min or max of two when the number in it is taken out: [number, rest]. */
const split = e => (e.args?.length !== 2) ? null : isN(e.args[0]) ? [e.args[0].n, e.args[1]] : isN(e.args[1]) ? [e.args[1].n, e.args[0]] : null;

/** What a variable stands for: whose it is, and what. */
function variable(name) {
  const [head, ...rest] = name.split("."), whose = { recipient: "their", target: "target", host: "host" }[head];
  const path = whose ? rest : [head, ...rest], who = whose ?? "your", of = what => W(`of.${who}`, { what });
  const [a, b] = path, key = path.join(".");
  if ( (a === "abilities") && SAGA.abilities[b] ) return of(W((path[2] === "value") ? "score" : "modifier", { name: L(SAGA.abilities[b]) }));
  if ( a === "skills" ) return of(W("modifier", { name: known(`SAGA.Skill.${b}`) || plainWords(b) }));
  if ( (a === "defenses") || (!b && ["reflex", "fortitude", "will"].includes(a) && (who !== "host")) ) return of(W("defense", { name: L(`SAGA.Defense.${b ?? a}`) }));
  if ( a === "levels" ) return of(W("levels", { name: titled(plainWords(b)) }));
  return known(`SAGA.Words.var.${key.replaceAll(".", "_")}`) ? (["cost", "force", "amount", "damage", "total", "margin", "paid", "healed"].includes(a) ? W(`var.${a}`) : of(W(`var.${key.replaceAll(".", "_")}`))) : of(plainWords(key));
}
/** A talent, feat or power counted by how often one has it. */
const taken = e => /^(owned|active|powers)\./.test(e?.v ?? "") ? (known(`SAGA.Words.owned.${e.v.split(".")[1]}`) || titled(plainWords(e.v.split(".")[1]))) : "";

/** Something that is only ever 0 or 1: the words for when it is 1 ("" for: whenever there is anything at all). Null: not such a thing. */
function gate(e) {
  if ( (e?.op === "-") && isN(e.a, 1) ) {
    const s = isFn(e.b, "min") ? split(e.b) : null;
    if ( s?.[0] !== 1 ) return null;
    return taken(s[1]) ? W("without", { name: taken(s[1]) }) : (s[1].v === "darkSide") ? W("noDarkSide") : null;
  }
  const s = isFn(e, "min") ? split(e) : null;
  if ( s?.[0] !== 1 ) return null;
  const x = s[1];
  if ( taken(x) ) return W("with", { name: taken(x) });
  if ( (x.op === "+") && taken(x.a) && taken(x.b) ) return W("with", { name: W("or", { a: taken(x.a), b: taken(x.b) }) });
  if ( x.v === "darkSide" ) return W("darkSide");
  if ( x.v === "amount" ) return "";
  const inner = isFn(x, "max") && (split(x)?.[0] === 0) ? split(x)[1] : x;
  // From a result up: floor((@total - 15) / 5), floor(@total / 20).
  if ( isFn(inner, "floor") && (inner.args[0].op === "/") && isN(inner.args[0].b) ) {
    const top = inner.args[0].a, by = inner.args[0].b.n;
    if ( top.v === "total" ) return W("fromResult", { dc: by });
    if ( (top.op === "-") && (top.a.v === "total") && isN(top.b) ) return W("fromResult", { dc: top.b.n + by });
  }
  // Of one's own level or lower: @level - @recipient.level + 1.
  if ( (inner.op === "+") && isN(inner.b, 1) && (inner.a.op === "-") && (inner.a.a.v === "level") && (inner.a.b.v === "recipient.level") ) return W("noHigher");
  return null;
}

/** A piece of the tree in words. */
function say(e) {
  const g = gate(e);
  if ( g !== null ) return [count(1), g].filter(Boolean).join(" ");
  if ( isN(e) ) return count(e.n);
  if ( e.v ) return taken(e) ? W("eachTime", { n: count(1), name: taken(e) }) : variable(e.v);
  if ( e.op === "neg" ) return W("minus", { a: say(e.a) });
  if ( e.op === "*" ) {
    let { a, b } = e; if ( isN(b) ) [a, b] = [b, a];
    if ( isN(a, 1) ) return say(b);
    const gb = gate(b); if ( gb !== null ) return isN(a) ? [count(a.n), gb].filter(Boolean).join(" ") : [say(a), gb].filter(Boolean).join(", ");
    const ga = gate(a); if ( ga !== null ) return [say(b), ga].filter(Boolean).join(", ");
    if ( isN(a) ) {
      if ( taken(b) ) return W("eachTime", { n: count(a.n), name: taken(b) });
      const steps = everyStep(b, a.n); if ( steps ) return steps;
      return (a.n === 2) ? W("twice", { a: say(b) }) : W("times", { n: count(a.n), a: say(b) });
    }
    return W("product", { a: say(a), b: say(b) });
  }
  if ( e.op === "/" ) return isN(e.b, 2) ? W("half", { a: both(e.a) }) : isN(e.b) ? W("share", { n: count(e.b.n), a: both(e.a) }) : W("divided", { a: say(e.a), b: say(e.b) });
  if ( e.op === "+" ) return ((gate(e.b) !== null) || ((e.b.op === "*") && (gate(e.b.b) !== null))) ? W("and", { a: say(e.a), b: say(e.b) }) : W("plus", { a: say(e.a), b: say(e.b) });
  if ( e.op === "-" ) return W("less", { a: say(e.a), b: say(e.b) });
  if ( ["floor", "round", "abs"].includes(e.fn) ) return everyStep(e, 1) ?? say(e.args[0]);
  if ( e.fn === "ceil" ) return W("roundedUp", { a: say(e.args[0]) });
  if ( e.fn === "max" ) {
    const s = split(e);
    if ( (s?.[0] === 0) && (s[1].op === "-") && !isN(s[1].b) ) return W("above", { a: say(s[1].a), b: say(s[1].b) });
    return s ? W("atLeast", { a: say(s[1]), n: count(s[0]) }) : W("higher", { a: say(e.args[0]), b: say(e.args[1]) });
  }
  const s = split(e);
  return s ? W("atMost", { a: say(s[1]), n: count(s[0]) }) : W("lower", { a: say(e.args[0]), b: say(e.args[1]) });
}
/** Half of a sum is said as half of the whole. */
const both = e => ["+", "-"].includes(e.op) ? W("sum", { a: say(e) }) : say(e);
/** So many for every so many a check comes to: 2 * floor((@total - 10) / 5). */
function everyStep(e, n) {
  const x = isFn(e, "floor") ? e.args[0] : null;
  if ( (x?.op !== "/") || !isN(x.b) ) return null;
  if ( (x.a.op === "-") && (x.a.a.v === "total") && isN(x.a.b) ) return W("everyOver", { n: count(n), by: x.b.n, dc: x.a.b.n });
  return (x.a.v === "margin") ? W("everyMargin", { n: count(n), by: x.b.n }) : null;
}

/** A formula in words: "floor(@classLevel / 2)" reads "half your class level". */
export function formulaWords(text) {
  const tree = parseFormula(text);
  return tree ? say(tree) : W("workedOut");
}
/** The same as what is added or taken away: "+ half your class level", "- the number chosen". */
function signedWords(text, value = 0) {
  const tree = parseFormula(text);
  if ( !tree ) return `+ ${W("workedOut")}`;
  if ( !value && (tree.op === "neg") ) return `\u2212 ${say(tree.a)}`;
  if ( !value && (tree.op === "-") && (tree.a.op === "neg") ) return `\u2212 ${W("plus", { a: say(tree.a.a), b: say(tree.b) })}`;
  if ( !value && (tree.op === "*") && (tree.a.op === "neg") ) return `\u2212 ${say({ ...tree, a: tree.a.a })}`;
  if ( !value ) return `+ ${say(tree)}`;
  const both = say({ op: "+", a: { n: Math.abs(value) }, b: tree }), first = count(Math.abs(value));
  return `${value > 0 ? "+" : "\u2212"}${both.startsWith(first) ? both : `${first} ${both}`}`;
}

/** Extra damage as it is written, or in words where its dice are worked out: "(@classLevel)d6" reads "1d6 for each point of your class level". */
function damageWords(text) {
  if ( !text.includes("@") ) return text;
  const [, inner, die] = /^\((.+)\)d(\d+)$/.exec(text.trim()) ?? [];
  if ( !die ) return formulaWords(text);
  const tree = parseFormula(inner);
  return taken(tree) ? W("eachTime", { n: `1d${die}`, name: taken(tree) }) : W("diceFor", { die: `1d${die}`, a: tree ? say(tree) : W("workedOut") });
}

/* -------------------------------------------- */
/*  Names behind keys                           */
/* -------------------------------------------- */

/** A use of a skill by its key: "use-the-force-block" reads "Block". */
export const useName = key => findUse(key)?.name ?? "";
/** What a line is for, named by its use where it is one ("only for" holds names, tags and keys of uses). */
const lists = () => { const s = game.i18n.translations?.SAGA ?? {}; return [s.EffectKind, s.Skill, s.Defense, s.ForcePower?.descriptor]; };
const inList = key => { const low = key.toLowerCase(); for ( const list of lists() ) for ( const [k, said] of Object.entries(list ?? {}) ) if ( (k.toLowerCase() === low) && (typeof said === "string") ) return said; return ""; };
const forWhat = key => useName(key) || inList(key) || (key.startsWith("@chosen") ? W("chosenOne", { what: key.replace(/^@chosen\s*/, "").toLowerCase() }).trim() : "") || (/^[a-z\d]+(-[a-z\d]+)+$|[a-z][A-Z]/.test(key) ? titled(plainWords(key)) : key);
const statusName = key => { const s = CONFIG.statusEffects; const found = Array.isArray(s) ? s.find(x => x.id === key) : s?.[key]; return found?.name ? L(found.name) : known(`SAGA.Status.${key}`) || capital(plainWords(key).toLowerCase()); };
const stateName = key => {
  if ( key.startsWith("wears:") ) return W("shown.wearing", { name: titled(key.slice(6)) });
  if ( key.startsWith("holdsMarked:") ) return W("shown.marked", { name: titled(key.slice(12)) });
  return known(`SAGA.State.${key}`) || known(`SAGA.Words.shown.${key}`) || plainWords(key).toLowerCase();
};
/** A weapon by the name a list holds, written as its compendium has it. */
const weaponName = name => { const low = name.trim().toLowerCase(); return (low === "@chosen") ? W("chosenWeapon") : [...(game.packs?.get("saga-edition.weapons")?.index ?? [])].find(e => e.name.toLowerCase() === low)?.name ?? titled(name.trim()); };
const familiar = entry => {
  const [name, group] = String(entry).split("|").map(t => t.trim());
  if ( !group ) return W("weaponsOf", { name: weaponName(name) });
  return W("familiar", { name: weaponName(name), group: known(`SAGA.Words.asGroup.${group.toLowerCase().replace(/\s+(\w)/g, (all, c) => c.toUpperCase())}`) || group });
};

const NAMED = {
  grantsUses: v => useName(v) || forWhat(v), followsUses: v => useName(v) || forWhat(v), opposedUse: v => useName(v) || forWhat(v),
  tags: v => useName(v) || v,
  shownWhen: stateName, statuses: statusName, bottomStatus: statusName, servesOn: statusName,
  familiarWeapons: familiar,
  onlyWithRule: v => { const s = known(`SAGA.Settings.${v}.name`); return s ? capital(s.replace(/^[^:]*:\s*/, "")) : plainWords(v); },
  repeatGroup: v => [...String(v).split("-")].length === 2 && useName(`use-the-force-${v}`) ? useName(`use-the-force-${v}`) : v.split("-").map(w => titled(w)).join(` ${W("andWord")} `),
  dcFormula: formulaWords, price: v => /@/.test(v) ? formulaWords(v) : v,
  startingScores: v => String(v).replace(/\b(str|dex|con|int|wis|cha)\b/g, (all, key) => L(`SAGA.AbilityAbbr.${key}`)),
  picksFrom: v => (v === "@open") ? W("openTrees") : v
};
/** What a field of an item's own sheet says, given its raw value, where that is a key, a formula or a list of either. Null: say it plainly. */
export function namedValue(key, value) {
  const list = (value instanceof Set) || Array.isArray(value), all = list ? [...value] : [value];
  if ( !all.length || all.some(v => typeof v !== "string") || !all[0] ) return null;
  if ( NAMED[key] ) return [...new Set(all.map(v => NAMED[key](v)))].join(", ");
  if ( all.every(v => /^Compendium\./.test(v)) ) return all.map(v => { try { return fromUuidSync(v)?.name ?? v; } catch { return v; } }).join(", ");
  // ("One or another" is written with a bar between them.)
  if ( list && all.some(v => /\s\|\s/.test(v)) ) return all.map(v => v.split(/\s*\|\s*/).join(` ${W("orWord")} `)).join(", ");
  return null;
}

/** Words written for the one an effect goes on, read on the item itself: {source} is its owner, or whoever uses it. */
export function sourceWords(text, item = null) {
  const own = item?.parent?.name, who = own || W("user");
  return String(text ?? "").replace(/(^|[.!?]\s+)\{source\}/g, (all, before) => before + capital(who)).replaceAll("{source}", who);
}

/* -------------------------------------------- */
/*  Modifiers                                   */
/* -------------------------------------------- */

/** When a line counts, where it does not say so in its own words. */
function circumstances(m) {
  const When = key => L(`SAGA.When.${key}`), out = [], list = v => [...(v ?? [])], tied = k => !["withChosen", "usingChosen"].includes(k);
  const names = v => list(v).map(k => forWhat(k)).join(", ");
  if ( list(m.onlyFor).length ) out.push(W("only", { what: names(m.onlyFor) }));
  if ( list(m.notFor).length ) out.push(W("notFor", { what: names(m.notFor) }));
  if ( list(m.when).some(tied) ) out.push(list(m.when).filter(tied).map(When).join(", "));
  if ( list(m.whenAny).some(tied) ) out.push(list(m.whenAny).filter(tied).map(When).join(` ${W("orWord")} `));
  if ( list(m.unless).length ) out.push(W("unless", { what: list(m.unless).map(When).join(` ${W("orWord")} `) }));
  if ( list(m.state).length ) out.push(list(m.state).map(stateName).join(", "));
  if ( list(m.stateAny).length ) out.push(list(m.stateAny).map(stateName).join(` ${W("orWord")} `));
  if ( m.ability && m.abilityBelow ) out.push(W("abilityBelow", { name: L(SAGA.abilities[m.ability] ?? m.ability), score: m.abilityBelow }));
  if ( list(m.versusKinds).length ) out.push(W("against", { what: list(m.versusKinds).map(forWhat).join(", ") }));
  if ( list(m.against).length ) out.push(W("against", { what: list(m.against).map(k => L(`SAGA.DamageType.${k}`).toLowerCase()).join(", ") }));
  if ( list(m.targetIs).length ) out.push(W("against", { what: list(m.targetIs).map(k => titled(k.replace(/^\w+:/, ""))).join(", ") }));
  if ( list(m.weaponNames).length ) out.push(W("withThing", { name: list(m.weaponNames).map(weaponName).join(` ${W("orWord")} `) }));
  if ( list(m.holding).filter(k => k[0] !== "@").length ) out.push(W("holding", { name: list(m.holding).join(` ${W("orWord")} `) }));
  if ( m.goesWith ) out.push(W("withThing", { name: m.goesWith }));
  if ( m.marked ) out.push(W("marked"));
  else if ( m.versus === "target" ) out.push(W("thatTarget"));
  if ( m.on ) out.push(known(`SAGA.Edit.triggers.${m.on}`) || m.on);
  return out.filter(Boolean).join("; ");
}

/**
 * A modifier in one line: "Climb: may take 10 even when distracted", "Ranged attacks +2 circumstance: on autofire".
 * @param {object} m           The modifier
 * @param {(target: string) => string} labelFor   What it changes, by name
 * @returns {string}           "" for one with nothing to tell
 */
export function modifierWords(m, labelFor) {
  // (A thing that is simply so is kept as a 1: its label says that in brackets, for whoever sets it.)
  const full = labelFor(m.target), simply = /\(1[^)]*\)/.test(full);
  const label = full.replace(/\s*\((?:1[^)]*|onlyFor[^)]*|optional[^)]*|times|(?:for|from|of) the [^)]*|the uses in [^)]*)\)/gi, "");
  const number = n => `${n > 0 ? "+" : "\u2212"}${count(Math.abs(n))}`;
  const value = m.useSkill ? `= ${labelFor(`skill.${m.useSkill}`)}`
    : m.formula ? `${signedWords(m.formula, m.value)}${m.type ? ` (${m.type})` : ""}`
    : (simply && (m.value === 1)) ? "" : m.value ? `${number(m.value)}${m.type ? ` ${m.type}` : ""}` : "";
  const extra = [m.dice ? W(Math.abs(m.dice) === 1 ? "die" : "dice", { n: number(m.dice) }) : "", m.extraDamage ? `+${damageWords(String(m.extraDamage))}${m.extraType ? ` ${L(`SAGA.DamageType.${m.extraType}`).toLowerCase()}` : ""}` : ""];
  const group = m.group ? W("inGroup", { group: (m.group === "@chosen") ? W("chosenGroup") : m.group }) : "";
  const kind = m.kind && !m.condition ? [known(`SAGA.Words.kind.${m.kind}`), (m.kind === "reroll") ? known(`SAGA.Words.keep.${m.keep || "second"}`) : (m.kind === "minDie") ? game.i18n.format("SAGA.Edit.dieSays", { from: m.dieFrom, to: m.dieTo, as: m.dieAs }) : ""].filter(Boolean).join(", ") : "";
  const action = (m.action && !m.condition) ? W("asAction", { action: L(`SAGA.Action.${m.action}`).toLowerCase() }) : "";
  const limit = m.condition || !m.per ? "" : (m.per === "item") ? L("SAGA.Edit.periods.item") : game.i18n.format("SAGA.Edit.perSays", { max: m.max ?? 1, per: known(`SAGA.Edit.periodWords.${m.per}`) || m.per });
  const use = m.skillUse && !m.condition ? useName(m.skillUse) : "";
  const head = [`${label}${use ? ` (${use})` : ""}`, value, ...extra, group].filter(Boolean).join(" ");
  const tail = m.condition ? sourceWords(m.condition) : [kind, action, circumstances(m), limit].filter(Boolean).join("; ");
  if ( !simply && !value && !extra.some(Boolean) && !tail && !use ) return "";
  let line = (tail ? `${head}: ${tail}` : head).replace(/\s+/g, " ").trim();
  if ( m.atResult > 1 ) line = W("fromDc", { dc: m.atResult, line });
  if ( m.fromLevel ) line = W("fromLevel", { level: m.fromLevel, line });
  return line;
}
