import * as F from new URL("../../module/", import.meta.url).href + "forcepoints.mjs";
const t = (n, got, want) => console.log(JSON.stringify(got) === JSON.stringify(want) ? "pass" : "FAIL", n, got, want);
t("dice", [1,7,8,14,15,20].map(F.forceDice), [1,1,2,2,3,3]);
t("daily", [1,5,6,10,11,15,16,20].map(F.dailyForcePoints), [1,1,2,2,3,3,4,4]);
t("dark ok", F.mayCallDarkSide(5, 10), true); t("dark no", F.mayCallDarkSide(6, 11), false);
t("gain", F.levelGain(3, 4), { levels: 1, destiny: 1 }); t("regain none", F.levelGain(4, 4), { levels: 0, destiny: 0 }); t("gain two", F.levelGain(0, 2), { levels: 2, destiny: 2 });
