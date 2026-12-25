/** The session's tally and its screen: what is counted, for whom, and what is shown. node tools/tests/ses.mjs */
import * as S from "../../module/session-tally.mjs";
let pass = 0, fail = 0;
const ok = (what, cond) => { if ( cond ) pass++; else { fail++; console.log("FAIL", what); } };
const eq = (what, a, b) => ok(`${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`, JSON.stringify(a) === JSON.stringify(b));

// A card's critical hit: said by the card, as long as the attack still hits.
const card = (o = {}) => ({ roll: { actor: "Actor.a", natural: 20, total: 31, verdict: { kind: "attack", defense: 18 }, card: { attack: true, crit: true }, ...o } });
eq("crit", S.critBy(card()), "Actor.a");
eq("no crit flag", S.critBy(card({ card: { attack: true, crit: false } })), "");
eq("not an attack", S.critBy(card({ card: { attack: false, crit: true } })), "");
eq("rerolled to a miss", S.critBy(card({ natural: 4, total: 12 })), "");
eq("rerolled to a 1", S.critBy(card({ natural: 1, total: 30 })), "");
eq("widened range still hits", S.critBy(card({ natural: 19, total: 25 })), "Actor.a");
eq("area attack has no single verdict", S.critBy(card({ verdict: null })), "Actor.a");
eq("a craft's gunner", S.critBy({ vehicleShot: { crit: true, gunner: "Actor.g", vehicle: "Actor.v" } }), "Actor.g");
eq("a craft without a gunner", S.critBy({ vehicleShot: { crit: true, gunner: "", vehicle: "Actor.v" } }), "Actor.v");
eq("a shot that is none", S.critBy({ vehicleShot: { crit: false, gunner: "Actor.g" } }), "");
eq("nothing", S.critBy(undefined), "");

// A damage note's defeat.
const note = (outcome, o = {}) => ({ came: { outcome }, undo: { actor: "Scene.s.Token.t.Actor.x" }, dealt: { opts: { source: { actor: "Actor.a" } } }, ...o });
eq("dead", S.defeatIn(note("dead")), { victim: "Scene.s.Token.t.Actor.x", by: "Actor.a" });
eq("down", S.defeatIn(note("down"))?.by, "Actor.a");
eq("disabled craft, gunner first", S.defeatIn(note("disabled", { dealt: { opts: { source: { actor: "Actor.v", gunner: "Actor.g" } } } }))?.by, "Actor.g");
eq("only hurt", S.defeatIn(note("")), null);
eq("immune", S.defeatIn(note("immune")), null);
eq("undone", S.defeatIn(note("dead", { undone: true })), null);
eq("no source", S.defeatIn(note("dead", { dealt: { opts: {} } }))?.by, "");

// Force Points and credits.
eq("spent", S.spentBy(5, 4, { sagaSpent: true }), 1);
eq("lost, not spent", S.spentBy(5, 4, { sagaTempted: true }), 0);
eq("set by a rest", S.spentBy(5, 2, {}), 0);
eq("gained", S.spentBy(4, 5, { sagaSpent: true }), 0);
eq("earned", S.earnedBy(100, 600, {}, ["Ann"]), 500);
eq("paid out", S.earnedBy(600, 100, {}, ["Ann"]), 0);
eq("from one of the party", S.earnedBy(100, 600, { sagaPartyName: "Ann" }, ["Ann", "Bo"]), 0);
eq("from a vendor", S.earnedBy(100, 600, { sagaPartyName: "Scrap Dealer" }, ["Ann", "Bo"]), 500);

// The running tally.
let t = S.blankTally();
t = S.withHero(t, { id: "a", name: "Ann", img: "a.png" }); t = S.withHero(t, { id: "b", name: "Bo", img: "b.png" });
t = S.withDefeat(t, "foe1", "a", "m1"); t = S.withDefeat(t, "foe1", "b", "m2");       // once, for whoever was first
t = S.withDefeat(t, "foe2", "b", "m3"); t = S.withDefeat(t, "foe3", "", "m4");          // nobody in particular
t = S.withDefeat(t, "foe4", "a", "m5"); t = S.withoutDefeat(t, "m5");                   // taken back
t = S.withCrit(t, "c1", "a"); t = S.withCrit(t, "c1", "a"); t = S.withCrit(t, "c2", "b"); t = S.withCrit(t, "c2", ""); // a card counts once; a reroll takes it away
t = S.withGain(t, "a", "force", 1); t = S.withGain(t, "a", "force", 1); t = S.withGain(t, "a", "credits", 500); t = S.withGain(t, "b", "credits", 250);
t = S.withGain(t, "a", "xp", 1000); t = S.withGain(t, "b", "xp", 1000); t = S.withGain(t, "b", "xp", -200);
const same = S.withGain(t, "a", "xp", 0); ok("nothing gained changes nothing", JSON.stringify(same) === JSON.stringify(t));
eq("xp taken back never goes under nothing", S.withGain(S.blankTally(), "a", "xp", -50).gains.a.xp, 0);
const c = S.closed(t, { n: 4, began: 10, ended: 20 });
eq("rows", c.rows.map(r => [r.name, r.defeated, r.crits, r.force, r.credits, r.xp]), [["Ann", 1, 1, 2, 500, 1000], ["Bo", 1, 0, 0, 250, 800]]);
eq("party", c.party, { defeated: 3, crits: 1, force: 2, credits: 750, xp: 1800 });
eq("kept", [c.n, c.began, c.ended, c.rows[0].img], [4, 10, 20, "a.png"]);
eq("order given", S.closed(t, { order: ["b", "a"] }).rows.map(r => r.id), ["b", "a"]);
eq("a hero who did nothing has no row", S.closed(S.withHero(t, { id: "z", name: "Zed" })).rows.length, 2);
eq("leaders", S.leaders(c.rows), { crits: "a", force: "a", credits: "a", xp: "a" });  // defeated is shared: nobody
eq("one hero leads nobody", S.leaders(c.rows.slice(0, 1)), {});
ok("deeds", S.hasDeeds(c)); ok("no deeds", !S.hasDeeds(S.closed(S.blankTally()))); ok("no record", !S.hasDeeds(null));
ok("an old tally with parts missing still closes", S.closed({ gains: { a: { xp: 5 } } }).party.xp === 5);

// A session begins.
const b = S.begin({ n: 4, began: 10, shown: 10, last: null }, t, 99);
eq("record", [b.record.n, b.record.began, b.record.shown, b.record.last.n, b.record.last.began, b.record.last.ended, b.record.last.party.defeated], [5, 99, 99, 4, 10, 99, 3]);
eq("fresh tally", b.tally, S.blankTally());
const b0 = S.begin(null, null, 5);
eq("the first ever", [b0.record.n, b0.record.last.n, S.hasDeeds(b0.record.last)], [1, 0, false]);

// The sessions on record.
const e4 = b.entry;
eq("the closed session is kept short", e4, [4, 10, 99, [3, 1, 2, 750, 1800], [["a", "Ann", "a.png", 1, 1, 2, 500, 1000], ["b", "Bo", "b.png", 1, 0, 0, 250, 800]], []]);
eq("and reads back the same", (({ news, ...c }) => c)(S.unpack(e4)), b.record.last);
eq("with the headlines it began with", S.unpack(S.pack(c, [{ from: "Trade", text: "Ore" }, { text: " " }])).news, [{ from: "Trade", text: "Ore" }]);
eq("a broken entry reads as nothing", S.unpack(null).rows, []);
// Three sessions: each begins with its own headlines.
let rec = null, list = [], run = S.blankTally();
const play = (headline, at, deed) => { const x = S.begin(rec, run, at, [], headline ? [{ from: "", text: headline }] : []); list = S.archived(list, x.entry); rec = x.record; run = deed ? S.withGain(S.withHero(x.tally, { id: "a", name: "Ann" }), "a", "xp", deed) : x.tally; };
play("One", 100, 100); play("Two", 200, 200); play("Three", 300, 300);
eq("kept oldest first, the time before the first session too", list.map(e => e[0]), [0, 1, 2]);
eq("the same session twice is kept once", S.archived(list, list[1]).length, 3);
eq("headlines kept with the session they opened", list.map(e => e[5].map(h => h[1])), [[], ["One"], ["Two"]]);
const pg = S.pages(rec, list, [{ from: "", text: "Three, edited" }]);
eq("pages, newest first", pg.map(p => [p.n, p.last?.n ?? null, p.last?.party.xp ?? null, p.news[0]?.text ?? ""]), [[3, 2, 200, "Three, edited"], [2, 1, 100, "Two"], [1, 0, 0, "One"]]);
eq("no record yet: one page", S.pages(null, undefined, []).map(p => [p.n, p.last]), [[0, null]]);
eq("a world from before the record was kept", S.pages({ n: 5, last: c }, [], []).map(p => [p.n, p.last.n]), [[5, 4]]);
eq("a gap in the record is skipped", S.pages({ n: 9, last: null }, [list[1]], []).map(p => p.n), [9, 2, 1]);

// Headlines.
eq("news", S.cleanNews([{ from: " Trade ", text: " Ore is short " }, { from: "x", text: "  " }, { text: "Two" }, { text: "Three" }, { text: "Four" }, null]), [{ from: "Trade", text: "Ore is short" }, { from: "", text: "Two" }, { from: "", text: "Three" }]);
eq("no news", S.cleanNews(undefined), []);

// The screen.
const words = { t: (k, d) => d ? `${k}:${Object.values(d).join("|")}` : k, esc: x => String(x).replace(/</g, "&lt;"), figure: (k, n) => (k === "credits" ? "cr" : "") + n };
const html = S.briefingHTML({ n: 5, date: "1 May", last: b.record.last, news: [{ from: "Trade", text: "Ore <b>" }, { from: "", text: "Two" }], faces: { a: { name: "Ann the Bold", img: "new.png" } } }, words);
ok("names as they are now", html.includes("Ann the Bold") && html.includes("new.png") && html.includes(">Bo<"));
ok("party sums", html.includes("<b>3</b><small>total.defeated") && html.includes("<b>cr750</b>"));
ok("session line", html.includes("when:4|1 May") && html.includes("session:5"));
ok("the one who did most is marked, in words too", html.includes(`class="top" data-tooltip="most.force"`) && !html.includes("most.defeated"));
ok("nothing is a dash", html.includes(`<td class="zero">–</td>`));
ok("headlines escaped, first one leads", html.includes(`class="lead"><small>Trade</small><p>Ore &lt;b></p>`) && html.includes(`<article class=""><p>Two</p>`));
ok("one page: nothing to turn", !html.includes("data-turn"));
ok("the game's date stands by the news", S.briefingHTML({ n: 5, today: "21/03/13", last: b.record.last, news: [{ from: "", text: "x" }] }, words).includes("<span>21/03/13 · "));
ok("with no news it stands by the session line", S.briefingHTML({ n: 5, today: "21/03/13", last: b.record.last, news: [] }, words).includes(`<span class="ss-today">21/03/13</span>`));
const turned = S.briefingHTML({ n: 2, last: b.record.last, news: [], turn: { older: true, newer: false } }, words);
ok("pages: earlier and later, the end one off", turned.includes(`data-turn="older" data-tooltip="older" aria-label="older"`) && turned.includes(`data-turn="newer" disabled`));
const bare = S.briefingHTML({ n: 1, last: null, news: [] }, words);
ok("first session, no news", bare.includes("first") && bare.includes("ss-body alone") && !bare.includes("ss-news") && !bare.includes("ss-tiles"));
ok("what was counted before the first session has no number", S.briefingHTML({ n: 1, last: S.closed(t, { n: 0 }), news: [] }, words).includes("<span>before</span>"));
ok("an older page with nothing before it", S.briefingHTML({ n: 1, last: S.closed(S.blankTally(), { n: 0 }), news: [], turn: { older: false, newer: true } }, words).includes(`ss-none">nothing<`));
ok("a quiet session", S.briefingHTML({ n: 2, last: S.closed(S.blankTally(), { n: 1 }), news: [] }, words).includes("quiet"));
ok("defeats nobody is named for: sums without a row", (() => { const h = S.briefingHTML({ last: S.closed(S.withDefeat(S.blankTally(), "f", "", "m")), news: [] }, words); return h.includes("<b>1</b>") && !h.includes("ss-crew"); })());

console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
