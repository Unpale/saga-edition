/**
 * Who is surprised when a fight opens (Core Rulebook: Surprise; Perception: Avoid Surprise, Notice Targets; Stealth: Sneak).
 *
 *   - The GM says who lies in wait, by side or one by one. Each of those makes a Stealth check.
 *   - Everyone of another side makes one Perception check. Against somebody in hiding it must reach their Stealth result;
 *     against somebody who makes no effort to hide it must reach a DC by their size (5 for Medium, the size's Stealth
 *     modifier added). The check takes -5 for every 10 squares between the two, -5 where the other has cover or
 *     concealment, -10 where that is total. Whoever notices at least one opponent is aware.
 *   - Somebody of Medium size or larger who is not hiding, within 10 squares and with nothing in the way, is in plain view:
 *     whoever looks at them is aware without a check.
 *   - Those in hiding are aware. The GM may set any row by hand before the fight begins.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The DC to notice somebody who makes no effort to hide: 5 for Medium, and what their size gives to Stealth. */
export const noticeDc = (sizeStealth = 0) => 5 + (Number(sizeStealth) || 0);

/**
 * What a Perception check to notice somebody loses to where they are.
 * @param {object} o
 * @param {number|null} [o.distance]   Squares between the two (null: not on a map together)
 * @param {string} [o.cover]           none, cover, improved, total
 * @param {string} [o.concealment]     none, concealment, total
 * @returns {{far: number, hid: number, total: number, whole: boolean, distance: number|null}}
 */
export function noticePenalty({ distance = null, cover = "none", concealment = "none" } = {}) {
  const far = (distance > 0) ? -5 * Math.floor(distance / 10) : 0;
  const whole = (cover === "total") || (concealment === "total");
  const some = whole || ((cover ?? "none") !== "none") || ((concealment ?? "none") !== "none");
  const hid = whole ? -10 : some ? -5 : 0;
  return { far, hid, total: far + hid, whole, distance };
}

/**
 * Whether somebody is aware of at least one of their opponents.
 * @param {number|null} check     Their Perception result (null: none made)
 * @param {object[]} others       Their opponents: { name, hiding, stealth (null: not rolled yet), dc, penalty }
 * @returns {{state: string, aware: boolean|null, best: object|null}}
 *   state: alone (no opponents), plain (one is in plain view), unrolled (a check is needed), noticed, missed,
 *   waiting (nothing noticed so far, and somebody's Stealth is still to come)
 */
export function judge(check, others) {
  if ( !others.length ) return { state: "alone", aware: true, best: null };
  const plain = others.find(o => !o.hiding && !o.penalty.total && (o.dc <= 5));
  if ( plain ) return { state: "plain", aware: true, best: plain };
  if ( (check === null) || (check === undefined) ) return { state: "unrolled", aware: null, best: null };
  const rows = others.map(o => { const against = o.hiding ? (o.stealth ?? null) : o.dc; return { ...o, against, reach: check + o.penalty.total, margin: (against === null) ? null : check + o.penalty.total - against }; });
  const known = rows.filter(r => r.margin !== null).sort((a, b) => b.margin - a.margin);
  if ( known.length && (known[0].margin >= 0) ) return { state: "noticed", aware: true, best: known[0] };
  if ( known.length < rows.length ) return { state: "waiting", aware: null, best: rows.find(r => r.margin === null) };
  return { state: "missed", aware: false, best: known[0] };
}

/** Which one choice the hiding of these rows amounts to: "none", a side, or "each" for a pick of their own. */
export function hidingChoice(rows) {
  const hid = rows.filter(r => r.hiding);
  if ( !hid.length ) return "none";
  const sides = [...new Set(hid.map(r => r.side))];
  return ((sides.length === 1) && rows.filter(r => r.side === sides[0]).every(r => r.hiding)) ? String(sides[0]) : "each";
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const L = (key, data) => game.i18n.format(`SAGA.Combat.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const minus = n => `\u2212 ${Math.abs(n)}`, figure = n => (n < 0) ? `\u2212${Math.abs(n)}` : String(n);

/** The mark of a check rolled for the window by the GM's client: such a roll is the GM's alone to see (made blind in combat.mjs). */
export const SURPRISE_MARK = "surprise:";

/**
 * Ask the GM who is aware as the fight opens, with the checks made for it.
 * @param {Combat} combat
 * @returns {Promise<Map<string, boolean>|null>}  Aware or not by combatant id; null when called off
 */
export async function askAwareness(combat) {
  const [{ SAGA }, { squaresApart }, { placeOf }, { coverForTokens }, { concealmentForTokens }] = await Promise.all([import("./config.mjs"), import("./threat.mjs"), import("./near.mjs"), import("./cover.mjs"), import("./concealment.mjs")]);
  const sideWord = side => { const key = Object.entries(CONST.TOKEN_DISPOSITIONS).find(([, v]) => v === side)?.[0]; return key ? game.i18n.localize(`TOKEN.DISPOSITION.${key}`) : String(side); };
  const sizeOf = actor => SAGA.sizes[actor?.system?.size] ?? (String(actor?.system?.size ?? "").startsWith("colossal") ? SAGA.sizes.colossal : SAGA.sizes.medium);
  const rows = combat.combatants.contents.map(c => ({ id: c.id, name: c.name, actor: c.actor, token: c.token ?? null, pc: c.hasPlayerOwner,
    side: c.token?.disposition ?? c.actor?.prototypeToken?.disposition ?? 0, dc: noticeDc(sizeOf(c.actor).stealth),
    hiding: false, stealth: null, check: null, askedStealth: false, askedCheck: false, hand: null }));
  const sides = [...new Set(rows.map(r => r.side))].sort((a, b) => b - a);
  const marks = { stealth: `${SURPRISE_MARK}${combat.id}:stealth`, check: `${SURPRISE_MARK}${combat.id}:check` }, calls = new Map([[marks.stealth, "stealth"], [marks.check, "check"]]);
  let busy = false, box = null, picking = false;

  // Where two of them stand to each other: read off the map once.
  const seen = new Map();
  const between = (w, t) => {
    const key = `${w.id}:${t.id}`;
    if ( seen.has(key) ) return seen.get(key);
    let facts = {};
    const a = w.token, b = t.token;
    if ( a && b && a.parent && (a.parent === b.parent) ) {
      try { facts.distance = squaresApart(placeOf(a), placeOf(b), a.parent.grid.size); } catch { /* not measurable */ }
      try { facts.cover = coverForTokens(a, b).level; } catch { /* no cover known */ }
      try { facts.concealment = concealmentForTokens(a, b).level; } catch { /* no concealment known */ }
    }
    const out = noticePenalty(facts);
    seen.set(key, out);
    return out;
  };
  const othersOf = r => rows.filter(o => o.side !== r.side).map(o => ({ id: o.id, name: o.name, hiding: o.hiding, stealth: o.stealth, dc: o.dc, penalty: between(r, o) }));
  const verdict = r => r.hiding ? { state: "hiding", aware: true, best: null } : judge(r.check, othersOf(r));
  const canCheck = (r, skill) => !!r.actor?.system?.skills?.[skill];
  /** What the row stands at: true, false, or null while a check asked for has not come. */
  const awareOf = r => { if ( r.hand !== null ) return r.hand; const v = verdict(r);
    if ( v.aware !== null ) return v.aware;
    return (v.state === "unrolled") ? (r.askedCheck ? null : true) : null; };
  const toRoll = () => ({
    // (A Stealth check is made where somebody has to look for the one in hiding: nobody does who has another opponent in plain view.)
    stealth: rows.filter(r => r.hiding && (r.stealth === null) && !r.askedStealth && canCheck(r, "stealth") && rows.some(w => !w.hiding && (w.side !== r.side) && (verdict(w).state !== "plain"))),
    check: rows.filter(r => !r.hiding && (r.check === null) && !r.askedCheck && canCheck(r, "perception") && (verdict(r).state === "unrolled")) });

  /** Why a row stands as it does, in a line. */
  const why = r => {
    const v = verdict(r), parts = [];
    if ( v.state === "hiding" ) parts.push((r.stealth !== null) ? L("aware.hiderStealth", { n: figure(r.stealth) }) : r.askedStealth ? L("aware.hiderWaiting") : L("aware.hider"));
    else if ( v.state === "plain" ) parts.push(L("aware.plain", { name: v.best.name }));
    else if ( v.state === "unrolled" ) parts.push(r.askedCheck ? L("aware.waitingCheck") : canCheck(r, "perception") ? L("aware.unrolled") : "");
    else if ( v.state === "waiting" ) parts.push(L("aware.waitingStealth", { n: figure(r.check), name: v.best.name }));
    else if ( v.best ) {
      const p = v.best.penalty, sum = [figure(r.check), ...(p.far ? [`${minus(p.far)} (${L("aware.penFar", { n: p.distance })})`] : []), ...(p.hid ? [`${minus(p.hid)} (${L(p.whole ? "aware.penTotal" : "aware.penCover")})`] : [])];
      const total = (sum.length > 1) ? `${sum.join(" ")} = ${figure(v.best.reach)}` : sum[0];
      parts.push(L(v.best.hiding ? "aware.whyStealth" : "aware.whyDc", { total, against: figure(v.best.against), name: v.best.name }));
    }
    if ( r.hand !== null ) parts.push(L("aware.byHand"));
    return parts.filter(Boolean).join(" ");
  };

  const chip = (name, value, label, on, more = "") => `<label class="saga-chip"><input type="radio" name="${name}" value="${value}"${on ? " checked" : ""}${more}><span>${escape(label)}</span></label>`;
  const draw = () => {
    const amounts = hidingChoice(rows), choice = ((amounts === "none") && picking) ? "each" : amounts, need = toRoll(), pending = need.stealth.length + need.check.length;
    const states = rows.map(awareOf), acting = rows.filter((r, i) => states[i] === true), caught = rows.filter((r, i) => states[i] === false);
    const outcome = states.includes(null) ? L("aware.outcomeWaiting", { names: rows.filter((r, i) => states[i] === null).map(r => r.name).join(", ") })
      : (acting.length && caught.length) ? L("aware.outcomeSurprise", { names: acting.map(r => r.name).join(", ") })
        : (!pending && rows.every(r => !r.hiding && (r.hand === null))) ? L("aware.outcomePlain") : L("aware.outcomeNone");
    return `<h4>${escape(L("aware.lying"))}</h4>
      <div class="chips set">${chip("lying", "none", L("aware.nobody"), choice === "none")}${sides.map(s => chip("lying", s, sideWord(s), choice === String(s))).join("")}${chip("lying", "each", L("aware.each"), choice === "each")}</div>
      <h4>${escape(L("aware.rows"))}</h4>
      <div class="sp-rows">${sides.map(s => rows.filter(r => r.side === s).map(r => { const a = awareOf(r);
        return `<div class="sp-row" data-id="${r.id}"><span class="sp-name"><b>${escape(r.name)}</b><small>${escape(sideWord(r.side))}</small></span>
          <label class="saga-chip"><input type="checkbox" data-hide${r.hiding ? " checked" : ""}><span>${escape(L("aware.hiding"))}</span></label>
          <div class="chips set">${chip(`aware.${r.id}`, "1", L("aware.aware"), a === true, " data-aware")}${chip(`aware.${r.id}`, "0", L("aware.surprised"), a === false, " data-aware")}</div>
          <p class="sp-why${a === null ? " waiting" : ""}">${escape(why(r))}</p></div>`; }).join("")).join("")}</div>
      <div class="sp-foot"><p class="sp-outcome">${escape(outcome)}</p>
        ${pending ? `<button type="button" class="saga-chip act" data-roll${busy ? " disabled" : ""}><i class="fa-solid fa-dice-d20" inert></i><span>${escape(L("aware.rollIt"))}</span><i class="fa-solid fa-angle-right go" inert></i></button>` : ""}</div>`;
  };
  const redraw = () => { if ( box?.isConnected ) box.innerHTML = draw(); };

  /** A check made for the window has come, or has changed. */
  const onMessage = message => {
    const r = message.flags?.[ID]?.roll, kind = r?.call ? calls.get(r.call) : null;
    if ( !kind || (typeof r.total !== "number") ) return;
    const asked = game.messages.get(r.call)?.flags?.[ID]?.call?.actors?.find(a => a.uuid === r.actor);
    const row = rows.find(x => x.actor && ((x.actor.uuid === r.actor) || (asked?.craft && (x.actor.uuid === asked.craft))));
    if ( !row ) return;
    if ( kind === "stealth" ) row.stealth = r.total; else row.check = r.total;
    redraw();
  };

  /** Every check still to be made: the players are asked for theirs, the others' are rolled here and now. */
  const rollIt = async () => {
    if ( busy ) return;
    busy = true;
    redraw();
    try {
      const { rollUse, findUse, postCall } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
      const round = async (kind, list, skill, key, against) => {
        if ( !list.length ) return;
        const theirs = list.filter(r => r.pc), mine = list.filter(r => !r.pc);
        for ( const r of list ) r[(kind === "stealth") ? "askedStealth" : "askedCheck"] = true;
        if ( theirs.length ) { const card = await postCall({ skill, use: key, dc: null, hidden: true, actors: theirs.map(r => r.actor), against }); if ( card ) calls.set(card.id, kind); }
        for ( const r of mine ) await rollUse(r.actor, skill, findUse(key, r.actor), { prompt: promptCheck, fast: true, call: { id: marks[kind], dc: null, hidden: true, against } });
      };
      const first = toRoll();
      await round("stealth", first.stealth, "stealth", "stealth-sneak", L("aware.againstWatch"));
      await round("check", first.check, "perception", "perception-avoid-surprise", rows.some(r => r.hiding) ? L("aware.againstStealth") : L("aware.againstNotice"));
    }
    finally { busy = false; redraw(); }
  };

  const onChange = event => {
    const t = event.target, row = rows.find(r => r.id === t.closest("[data-id]")?.dataset.id);
    if ( t.name === "lying" ) { picking = t.value === "each"; if ( !picking ) for ( const r of rows ) { const hid = String(r.side) === t.value; if ( r.hiding !== hid ) { r.hiding = hid; r.hand = null; } } }
    else if ( row && t.matches("[data-hide]") ) { row.hiding = t.checked; row.hand = null; }
    else if ( row && t.matches("[data-aware]") ) { row.hand = null; const said = t.value === "1"; if ( awareOf(row) !== said ) row.hand = said; }
    else return;
    redraw();
  };

  const hooks = [["createChatMessage", Hooks.on("createChatMessage", onMessage)], ["updateChatMessage", Hooks.on("updateChatMessage", onMessage)]];
  try {
    const began = await foundry.applications.api.DialogV2.wait({
      window: { title: L("awareTitle"), icon: "fa-solid fa-eye" }, classes: ["saga", "saga-roll-window"], position: { width: 560 }, rejectClose: false,
      content: `<div class="saga-roll-dialog saga-attack saga-surprise"></div>`,
      buttons: [{ action: "ok", label: L("begin"), default: true, callback: () => true }],
      render: (event, dialog) => {
        const found = dialog.element.querySelector(".saga-surprise");
        if ( !found || (found === box) ) return;
        box = found;
        redraw();
        box.addEventListener("change", onChange);
        box.addEventListener("click", e => { if ( e.target.closest("[data-roll]") ) rollIt(); });
        // A check that was asked for and has not come: the fight waits for it, or for the GM's own word on that row.
        dialog.element.addEventListener("click", e => {
          if ( !e.target.closest?.("button[data-action=ok]") ) return;
          const waiting = rows.filter(r => awareOf(r) === null);
          if ( !waiting.length ) return;
          e.preventDefault(); e.stopImmediatePropagation();
          ui.notifications.warn(L("aware.stillWaiting", { names: waiting.map(r => r.name).join(", ") }));
        }, true);
      }
    });
    if ( !began ) return null;
    return new Map(rows.map(r => [r.id, awareOf(r) !== false]));
  }
  finally { for ( const [name, id] of hooks ) Hooks.off(name, id); }
}
