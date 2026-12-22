// Consoles: what a line typed at one means, what the computer allows, what a try at access does, alarms, and every voice complete.
const B = new URL("../../module/", import.meta.url).href;
const S = await import(B + "slicing.mjs"), { VOICES } = await import(B + "data/voices.mjs");
const t = (n, got, want) => console.log(JSON.stringify(got) === JSON.stringify(want) ? "pass" : "FAIL", n, JSON.stringify(got), JSON.stringify(want));
const able = Object.keys(S.COMMANDS), doors = [{ id: "a", name: "cell 1" }, { id: "b", name: "cell 10" }, { id: "c", name: "lift" }];
const files = [{ name: "Prisoner transfers", how: "private" }, { name: "Vault plans", how: "secret" }];
const c = o => ({ able, attitude: 3, doors, files, ...o });

t("a command", S.readLine("/open cell 1", able), { cmd: "open", arg: "cell 1" });
t("plain words", S.readLine("please open the cell doors", able).cmd, "open");
t("one it does not know", S.readLine("/dance", able).cmd, null);
t("one this console has not", S.readLine("/cameras", ["open"]).cmd, null);
t("cell 1 is not cell 10", S.doorsMeant("cell 1", doors), ["a"]);
t("cell 10 is not cell 1", S.doorsMeant("cell 10", doors), ["b"]);
t("two doors", S.doorsMeant("cell 1 and the lift", doors), ["a", "c"]);
t("all of them", S.doorsMeant("all doors", doors), ["a", "b", "c"]);
t("which one", S.weigh("/open", c()).say, "which");
t("the only door", S.doorsMeant("", [doors[0]]), ["a"]);
t("refused by an Unfriendly one", S.weigh("/open cell 1", c({ attitude: 1 })).say, "no");
t("obeyed by a Friendly one", S.weigh("/open cell 1", c()).doors, ["a"]);
t("no check needed", S.weigh("/open cell 1", c()).check, undefined);
t("against an operator", S.weigh("/open cell 1", c({ operator: true })).check, "order");
t("raising an alarm", S.weigh("/alarm raise", c()).say, undefined);
t("silencing one needs Helpful", S.weigh("/alarm off", c()).say, "no");
t("and Helpful does", S.weigh("silence the alarm", c({ attitude: 4 })).off, true);
t("cameras need Helpful", S.weigh("/cameras", c()).say, "no");
t("and a moderate check", S.weigh("/cameras", c({ attitude: 4 })).dc, "moderate");
t("a file found by its words", S.weigh("who is in the prisoner list", c()).file, 0);
t("a secret one needs Helpful", S.weigh("/find vault", c()).say, "no");
t("one the GM must say", S.weigh("/find the governor", c()).ask, "the governor");
t("control room, in", S.accessResult("once", 1, 0).attitude, 3);
t("control room, failed", [S.accessResult("once", 1, -1).locked, S.accessResult("once", 1, -1).alarm], [true, 2]);
t("terminal, a step", S.accessResult("steps", 1, 3).attitude, 2);
t("terminal, just failed", S.accessResult("steps", 2, -4), { attitude: 2, ok: false, locked: false, alarm: 0, told: false });
t("terminal, failed by 5", S.accessResult("steps", 2, -5), { attitude: 1, ok: false, locked: false, alarm: 0, told: true });
t("made Hostile, it traces", S.accessResult("steps", 1, -5).alarm, 2);
t("Hostile, cut off", S.accessResult("steps", 0, -5).locked, true);
t("a panel loses nothing", S.accessResult("single", 1, -9), { attitude: 1, ok: false, locked: false, alarm: 0, told: false });
t("an alarm on alert is worse", [S.alarmLevel(2, 0), S.alarmLevel(2, 1), S.alarmLevel(3, 2)], [2, 3, 3]);
t("what it brings", [S.alertAfter(1, 0), S.alertAfter(2, 0), S.alertAfter(3, 0)], [0, 1, 2]);
t("offered commands", S.offers("/lo", c()).map(o => o.value), ["/lock "]);
t("offered doors", S.offers("/open cell", c()).map(o => o.label), ["cell 1", "cell 10"]);
t("none until it is Friendly", S.offers("/open ", c({ attitude: 1 })), []);

const keys = Object.keys(VOICES.clerk), wrong = [];
for ( const [k, v] of Object.entries(VOICES) ) {
  for ( const q of keys ) if ( !v[q]?.length ) wrong.push(`${k}.${q}`);
  if ( (v.hi.length !== 5) || (v.no.length !== 4) ) wrong.push(k);
}
t("every voice has every line", wrong, []);

// Downloads.
const dl = [{ name: "Vault plans", rounds: 5, how: "private" }, { name: "Menu", rounds: 0, how: "general" }, { name: "Codes", rounds: 3, how: "secret" }], d = o => c({ files: dl, ...o });
t("a download needs a check", [S.weigh("/download vault", d()).file, S.weigh("/download vault", d()).check], [0, "file"]);
t("not when already found", S.weigh("/download vault plans", d({ found: ["Vault plans"] })).check, undefined);
t("what is only read is no download", S.weigh("/download menu", d()).say, "none");
t("unless all of it is being wiped", S.weigh("/download menu", d({ wiping: true })).file, 1);
t("a secret one needs Helpful", S.weigh("/download codes", d()).say, "no");
t("how long one takes", [{ rounds: 5 }, { rounds: 2, unit: "minute" }, { rounds: 3, unit: "hour" }, { rounds: 5, unit: "open" }, { rounds: 0 }].map(S.downloadTime), [30, 120, 10800, null, 6]);
t("downloads offered", S.offers("/download ", d()).map(o => o.label), ["Vault plans"]);
t("a wiped file is gone", S.weigh("/find vault", d({ files: [{ ...dl[0], wiped: true }] })).say, "none");

// Cameras, and what the GM lets be activated.
const cams = [{ id: "k1", name: "Camera 1" }, { id: "k2", name: "Hangar" }], switches = ["Airlock 1", "Blaster turret", "Coffee machine"].map(name => ({ id: name, name })), q = o => c({ cameras: cams, switches, ...o });
t("the first camera when none is named", S.weigh("/watch", q()).camera, "k1");
t("one by name", S.weigh("/watch hangar", q()).camera, "k2");
t("plain words for it", S.weigh("show me the cameras", q()).cmd, "watch");
t("turning them off is another thing", S.weigh("turn off the cameras", q({ attitude: 4 })).cmd, "cameras");
t("cameras that are off", S.weigh("/watch", q({ dark: true })).say, "cameras");
t("activated by name", S.weigh("/activate coffee machine", q()).what, "Coffee machine");
t("in plain words", S.weigh("activate the blaster turret", q()).what, "Blaster turret");
t("which one", S.weigh("/activate", q()).which.length, 3);
t("lights are not activated", S.weigh("turn on the lights", q()).cmd, "lights");
t("not for strangers", S.weigh("/activate airlock 1", q({ attitude: 2 })).say, "no");
t("offered", S.offers("/activate a", q()).map(o => o.label), ["Airlock 1"]);
t("which way it looks", [S.wayTo({ x: 0, y: 0 }, { x: 5, y: 0 }), S.wayTo({ x: 0, y: 0 }, { x: 0, y: 5 }), S.wayTo({ x: 0, y: 0 }, { x: 0, y: -5 })], [0, 90, 270]);
