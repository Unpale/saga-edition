// The line drawings of the workshop's stage (behind the sockets) and of the yard: hardware drawn as an engineering schematic.
// Every drawing is built here from a few part-makers, so all of them share proportions, parts and line weights:
//   a strong outline with a faint face (the stage's own stroke), finer inner detail, hairlines for hatching and panel lines.
// Nothing is traced from anywhere: these are generic, plausible pieces of hardware. Which drawing an item gets is read from
// its own fields (schematicFor), never from its name.
//
// A weapon lies with its muzzle (or point, or emitter) to the left. The field is 400 x 220 for the workshop and 400 x 200 for the yard.
// "at" holds six points on the drawing, one for each socket in the order the sockets stand around the stage:
//   top left, top right, bottom right, bottom left, bottom middle, top middle.

const FIELD = "#0d2b3d";
const n = v => Math.round(v * 10) / 10;
/** The three line weights, as drawn on the field. A drawing that is enlarged divides them (thin), so every drawing has the same lines. */
const WEIGHT = { outline: 1.6, detail: 0.9, hair: 0.5 };
let thin = 1;
/** A drawing made to be shown small leaves its hairlines out and has fewer, bolder parts. */
let bold = false;
const sw = w => n(WEIGHT[w] / thin);
/** Outline: a strong line and a faint face. */
const O = d => `<path d="${d}"${thin === 1 ? "" : ` stroke-width="${sw("outline")}"`}/>`;
/** Detail: a finer line, no face. */
const D = d => `<path d="${d}" fill="none" stroke-width="${sw("detail")}"/>`;
/** Hairline: hatching, ribs, panel lines. */
const H = d => bold ? "" : `<path d="${d}" fill="none" stroke-width="${sw("hair")}" opacity="0.7"/>`;
/** A hole through the thing: the field shows. */
const K = d => `<path d="${d}" fill="${FIELD}" stroke-width="${sw("detail")}"/>`;
const circle = (x, y, r, kind = "d") => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}"${kind === "o" ? (thin === 1 ? "" : ` stroke-width="${sw("outline")}"`) : kind === "k" ? ` fill="${FIELD}" stroke-width="${sw("detail")}"` : kind === "h" ? ` fill="none" stroke-width="${sw("hair")}" opacity="0.7"` : ` fill="none" stroke-width="${sw("detail")}"`}/>`;
const box = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
/** A box with cut corners. */
const plate = (x, y, w, h, c = 2) => `M${n(x + c)} ${n(y)}h${n(w - 2 * c)}l${c} ${c}v${n(h - 2 * c)}l${-c} ${c}h${n(-(w - 2 * c))}l${-c} ${-c}v${n(-(h - 2 * c))}z`;
/** Upright hairlines across a band: cooling ribs, grip rings, rail notches. */
const ribs = (x, y, w, h, step) => { let d = ""; for ( let i = x; i <= x + w + 0.01; i += step ) d += `M${n(i)} ${n(y)}v${n(h)}`; return d; };
/** Slanted hairlines inside a box: hatching. */
function hatch(x, y, w, h, step = 4) {
  let d = "";
  for ( let k = step; k < w + h; k += step ) { const x1 = x + Math.min(k, w), y1 = y + Math.max(0, k - w), x2 = x + Math.max(0, k - h), y2 = y + Math.min(k, h); d += `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`; }
  return d;
}
/** The same drawing, moved; its points with it. */
const moved = ({ art, at, parts = [] }, dx, dy, k = 1) => ({ at: at.map(([x, y]) => [n(x * k + dx), n(y * k + dy)]), parts: parts.map(([x0, y0, x1, y1]) => [n(x0 * k + dx), n(y0 * k + dy), n(x1 * k + dx), n(y1 * k + dy)]),
  art: `<g transform="translate(${n(dx)} ${n(dy)})${k === 1 ? "" : ` scale(${k})`}">${art}</g>` });

/** Where the workshop's sockets sit around the drawing, in order (per cent of the stage: left, top). */
export const SOCKET_SPOTS = [[4, 6], [70, 6], [70, 70], [4, 70], [37, 78], [37, 0]];
/**
 * The room each socket takes on the 400 x 220 field, as [x0, y0, x1, y1]: 26 per cent wide and 44 pixels high on a stage some 272 high.
 * No part of a drawing lies under one (each drawing lists its "parts", coarse boxes around its pieces, and the test holds them to this).
 */
export const SOCKET_BOXES = SOCKET_SPOTS.map(([x, y]) => [x * 4, n(y * 2.2), x * 4 + 104, n(y * 2.2 + 36)]);
/** The band of the field free of sockets from edge to edge. */
const CLEAR = { top: 50, bottom: 153 };
/** Both halves of something drawn as its left half about the upright line x = 200. */
const mirrored = half => `${half}<g transform="translate(400 0) scale(-1 1)">${half}</g>`;

/* -------------------------------------------- */
/*  Blasters                                    */
/* -------------------------------------------- */

/**
 * A blaster in side view, from its parts. Lengths run along the bore; the bore's line is y = 0 while it is built.
 * @param {object} p
 * @param {number} p.muzzle       Length of the muzzle piece.
 * @param {number} p.barrel       Length of the bare barrel behind it.
 * @param {number} [p.bore=5]     Half the barrel's thickness.
 * @param {number} [p.forend=0]   Length of the handguard between barrel and receiver (long arms).
 * @param {number} p.receiver     Length of the receiver.
 * @param {number} [p.up=11]      Receiver's height above the bore.
 * @param {number} [p.down=13]    Receiver's depth below the bore.
 * @param {number} [p.stock=0]    Length of the shoulder stock (0: none).
 * @param {boolean} [p.skeleton]  A stock that is a frame.
 * @param {number} [p.scope=0]    Length of a scope on the rail (0: open sights).
 * @param {number} [p.grip=42]    Length of the grip.
 * @param {number} [p.pack=20]    Width of the power pack under the receiver (0: in the grip).
 * @param {number} [p.packDepth=18]
 * @param {boolean} [p.drum]      The pack is a round drum (a weapon that only fires bursts).
 * @param {boolean} [p.bipod]
 * @param {boolean} [p.fins]      Cooling fins on the barrel (a heavy barrel).
 */
function blaster(p) {
  const { muzzle, barrel, bore = 5, forend = 0, receiver, up = 11, down = 13, stock = 0, skeleton = false, scope = 0, grip = 42, pack = 20, packDepth = 18, drum = false, bipod = false, fins = false } = p;
  const out = [], xb = muzzle, xf = xb + barrel, xr = xf + forend, xe = xr + receiver, xs = xe + stock;
  // How large it can be drawn between the sockets, and its lines thinned to match.
  const left = 0, right = stock ? xs : xe + 11, top = -up - (scope ? 23 : 9), bottom = Math.max(down + grip + 5, bipod ? down + 38 : 0, drum ? down + 35 : 0);
  const k = n(Math.min(1.4, 336 / (right - left), (CLEAR.bottom - CLEAR.top) / (bottom - top)));
  thin = k;
  // Muzzle: a short nozzle and a thicker collar with two vents.
  out.push(O(box(0, -bore + 1.5, 5, 2 * bore - 3)), O(plate(5, -bore - 3, muzzle - 5, 2 * bore + 6, 2)), D(`M${n(muzzle * 0.45)} ${-bore - 1}v${2 * bore + 2}M${n(muzzle * 0.7)} ${-bore - 1}v${2 * bore + 2}`));
  // Barrel: a tube with rings; a heavy one carries fins.
  out.push(O(box(xb, -bore, barrel, 2 * bore)), H(`M${xb} ${-bore + 2.5}h${barrel}M${xb} ${bore - 2.5}h${barrel}`), H(ribs(xb + 4, -bore, barrel - 8, 2 * bore, fins ? 5 : 9)));
  if ( fins ) for ( let x = xb + 8; x < xf - 10; x += 10 ) out.push(O(box(x, -bore - 4, 5, 2 * bore + 8)));
  // Front sight.
  out.push(O(`M${n(xb + 6)} ${-bore}l2 -6h4l2 6z`));
  // Handguard.
  if ( forend ) {
    out.push(O(plate(xf, -up + 2, forend, up + down - 5, 3)), D(`M${xf + 5} ${n(down - 9)}h${forend - 10}`));
    for ( let x = xf + 8; x < xr - 16; x += 16 ) out.push(K(`M${x} -3h10a2 2 0 0 1 0 4h-10a2 2 0 0 1 0 -4z`));
    out.push(H(hatch(xf + 5, down - 8, forend - 10, 4, 3)));
  }
  // Receiver, with its port, selector and pins.
  out.push(O(plate(xr, -up, receiver, up + down, 3)), D(`M${xr + 4} ${n(-up + 6)}h${receiver - 8}`), K(box(xr + receiver * 0.18, -3, receiver * 0.3, 7)), H(ribs(xr + receiver * 0.18 + 3, -3, receiver * 0.3 - 6, 7, 3)));
  out.push(circle(xr + receiver * 0.62, 2, 3), D(`M${n(xr + receiver * 0.62)} 2l3 -3`), circle(xr + receiver * 0.82, down - 5, 1.6), circle(xr + 7, down - 5, 1.6), circle(xe - 6, -up + 11, 1.6));
  // Rail along the top, notched.
  const railX = xr - Math.min(forend * 0.45, 30), railW = xe - railX - 4;
  out.push(O(box(railX, -up - 4, railW, 4)), H(ribs(railX + 3, -up - 4, railW - 6, 4, 4)));
  if ( scope ) {
    const sx = railX + (railW - scope) / 2, sy = -up - 4;
    out.push(O(box(sx + scope * 0.2, sy - 5, 6, 5)), O(box(sx + scope * 0.68, sy - 5, 6, 5)));
    out.push(O(`M${n(sx)} ${sy - 17}h8l4 3h${n(scope - 26)}l4 -2h10v12h-10l-4 -2h${n(-(scope - 26))}l-4 3h-8z`), D(`M${n(sx + 3)} ${sy - 16}v12M${n(sx + scope - 4)} ${sy - 14}v8`));
    out.push(O(box(sx + scope * 0.45, sy - 19, 7, 5)), H(`M${n(sx + 12)} ${sy - 9.5}h${n(scope - 26)}`));
  }
  else out.push(O(`M${n(xe - 16)} ${-up - 4}v-5h4v3h4v-3h4v5z`));
  // The back: a stock, or a rounded cap.
  if ( stock ) {
    const top = -up + 3, bottom = down - 3, butt = stock * 0.22;
    out.push(O(`M${xe} ${top}h${n(stock - butt)}l${n(butt)} 3v${n(bottom - top + 9)}l${n(-butt)} 3h${n(-butt)}l${n(-(stock - 2 * butt))} ${n(-(bottom - top + 15 - (bottom - top) - 3))}z`));
    out.push(D(`M${n(xs - butt)} ${top + 1}v${n(bottom - top + 13)}`), H(ribs(xs - butt + 3, top + 4, butt - 4, bottom - top + 6, 3)));
    if ( skeleton ) out.push(K(`M${n(xe + 10)} ${top + 6}h${n(stock - butt - 22)}l4 ${n(bottom - top + 2)}h${n(-butt * 0.8)}z`));
    else out.push(D(`M${n(xe + 6)} ${top + 6}h${n(stock - butt - 14)}`), H(hatch(xe + 8, top + 9, stock - butt - 22, 6, 4)));
  }
  else out.push(O(`M${xe} ${-up + 2}h5q5 0 6 6v${n(up + down - 16)}q-1 6 -6 6h-5z`), D(`M${xe + 6} ${-up + 8}v${n(up + down - 16)}`));
  // Grip, raked back, with its hatched panel.
  const gx = xe - 30, gy = down, rake = grip * 0.3;
  out.push(O(`M${gx} ${gy}h24l${n(rake + 3)} ${n(grip)}l-3 5h-19l-4 -4z`));
  out.push(D(`M${gx + 5} ${gy + 7}h14l${n(rake * 0.72)} ${n(grip - 13)}h-13z`), H(hatch(gx + 7, gy + 9, 18 + rake * 0.4, grip - 17, 3.5)));
  // Trigger guard and trigger.
  out.push(D(`M${gx - 28} ${gy}q-2 17 8 19h${n(20 + rake * 0.3)}`), D(`M${gx - 9} ${gy}q-4 5 -2 12`));
  // Power pack: a box ahead of the guard, or a drum.
  let packAt;
  if ( drum ) { const cx = gx - 28 - 24, cy = gy + 17; out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="18"/>`, circle(cx, cy, 12), circle(cx, cy, 3), H(`M${n(cx - 12)} ${n(cy)}h24M${n(cx)} ${n(cy - 12)}v24`), O(box(cx - 8, gy - 1, 16, 4))); packAt = [cx, cy + 18]; }
  else if ( pack ) { const px = gx - 30 - pack - 2; out.push(O(`M${px} ${gy}h${pack}l-2 ${packDepth}h${-pack}z`), D(`M${px - 1.5} ${gy + packDepth - 4}h${pack}`), H(`M${px - 0.5} ${gy + 5}h${pack}`), K(box(px + 3, gy + 8, pack - 9, 3))); packAt = [px + pack / 2 - 1, gy + packDepth]; }
  else { out.push(D(`M${n(gx + rake + 3)} ${n(gy + grip + 5)}h16`), K(box(gx + rake + 7, gy + grip - 6, 8, 3))); packAt = [gx + rake + 10, gy + grip + 5]; }
  // Bipod, folded down.
  if ( bipod ) { const bx = xf + 10; out.push(O(box(bx - 4, down - 6, 12, 5)), D(`M${bx} ${down - 1}l-16 38M${bx + 4} ${down - 1}l12 38M${bx - 20} ${down + 37}h8M${bx + 12} ${down + 37}h8`)); }
  const under = forend ? [xf + forend * 0.5, down - 3] : [xb + barrel * 0.5, bore];
  const at = [[xb + barrel * 0.35, -bore], [xe - 20 - (scope ? scope * 0.1 : 0), scope ? -up - 21 : -up - 4], stock ? [xe + stock * 0.6, down + 6] : [gx + 20 + rake * 0.6, gy + grip * 0.6], under, packAt, [xr + receiver * 0.35, scope ? -up - 21 : -up - 4]];
  // Put it in the middle of the field.
  thin = 1;
  const parts = [[left, top, right, down + (stock ? 10 : 0)], [gx - 30, down, gx + 28 + rake, down + grip + 5]];
  if ( drum ) parts.push([gx - 70, down - 1, gx - 34, down + 35]); else if ( pack ) parts.push([gx - 34 - pack, down, gx - 30, down + packDepth]);
  if ( bipod ) parts.push([xf - 10, down - 6, xf + 30, down + 38]);
  return moved({ art: out.join(""), at, parts }, 200 - k * (left + right) / 2, (CLEAR.top + CLEAR.bottom) / 2 - k * (top + bottom) / 2, k);
}

/** A grenade: a body with its bands, a fuse head and a lever. */
function grenade() {
  const out = [], cx = 200, cy = 118;
  out.push(O(`M${cx - 34} ${cy - 30}q-14 30 0 60q34 12 68 0q14 -30 0 -60q-34 -12 -68 0z`), D(`M${cx - 40} ${cy - 10}q40 8 80 0M${cx - 40} ${cy + 10}q40 8 80 0`), H(ribs(cx - 30, cy - 4, 60, 12, 6)));
  out.push(O(plate(cx - 16, cy - 46, 32, 13, 2)), O(box(cx - 9, cy - 56, 18, 10)), H(ribs(cx - 6, cy - 56, 12, 10, 3)), circle(cx, cy - 39.5, 2.5));
  out.push(D(`M${cx + 9} ${cy - 52}h20q6 0 8 6l10 38`), O(`M${cx + 38} ${cy - 30}l12 -3l9 34l-8 3z`), circle(cx - 22, cy - 52, 6), D(`M${cx - 16} ${cy - 52}h8`));
  out.push(K(box(cx - 12, cy + 16, 24, 7)), H(ribs(cx - 9, cy + 16, 18, 7, 3)));
  return { art: out.join(""), parts: [[cx - 42, cy - 58, cx + 60, cy + 37]], at: [[cx - 14, cy - 44], [cx + 44, cy - 24], [cx + 36, cy + 22], [cx - 38, cy + 18], [cx, cy + 36], [cx, cy - 56]] };
}

/** A shoulder-fired launcher: a tube with a flared front, a sight unit, grips and a shoulder rest. */
function launcher() {
  const out = [], y = 96;
  out.push(O(`M36 ${y - 20}l14 5h250l12 -4h22v38h-22l-12 -4H50l-14 5z`), D(`M50 ${y - 15}v30M300 ${y - 15}v30M62 ${y - 15}v30`), H(`M62 ${y - 9}h238M62 ${y + 9}h238`), H(ribs(312, y - 19, 22, 38, 4)));
  out.push(K(`M36 ${y - 13}l8 3v20l-8 3z`), H(ribs(74, y - 15, 60, 30, 12)));
  out.push(O(plate(150, y - 40, 62, 25, 3)), K(box(156, y - 35, 20, 14)), circle(196, y - 27.5, 5), circle(196, y - 27.5, 1.5), D(`M176 ${y - 28}h8`), O(box(214, y - 22, 34, 7)), H(ribs(217, y - 22, 28, 7, 4)));
  out.push(O(`M118 ${y + 15}h20l3 34q0 5 -5 5h-12q-5 0 -5 -5z`), H(hatch(121, y + 20, 15, 28, 3.5)));
  out.push(O(`M196 ${y + 15}h24l10 40q1 5 -4 5h-16q-5 0 -6 -5z`), H(hatch(202, y + 22, 20, 30, 3.5)), D(`M168 ${y + 15}q-2 17 8 19h24`), D(`M187 ${y + 15}q-4 5 -2 12`));
  out.push(O(`M262 ${y + 15}h44l-4 20h-36z`), H(ribs(268, y + 18, 32, 14, 4)), O(plate(236, y + 15, 22, 12, 2)), K(box(240, y + 19, 14, 4)));
  return { art: out.join(""), parts: [[36, y - 20, 334, y + 18], [150, y - 40, 248, y - 15], [118, y + 15, 141, y + 54], [168, y + 15, 231, y + 60], [236, y + 15, 306, y + 35]], at: [[92, y - 15], [300, y - 15], [284, y + 35], [128, y + 52], [212, y + 58], [181, y - 40]] };
}

/** A crossbow seen from above: the bow across its front, the string drawn back to the lock, a bolt on the rail, a stock behind. */
function crossbow() {
  const out = [], y = 101, arm = s => `M92 ${y + s * 5}q-4 ${s * 24} 34 ${s * 43}l3 ${s * -4}q-26 ${s * -18} -25 ${s * -39}z`;
  // The string first, so that it lies under the rail.
  out.push(D(`M127 ${y - 46}L212 ${y}L127 ${y + 46}`));
  for ( const s of [-1, 1] ) out.push(O(arm(s)), H(`M98 ${y + s * 14}l7 ${s * -2}M102 ${y + s * 26}l7 ${s * -3}M112 ${y + s * 37}l5 ${s * -5}`));
  // Rail, stirrup and the block that holds the bow.
  out.push(D(`M76 ${y - 10}h-14q-8 0 -8 8v4q0 8 8 8h14`), O(box(76, y - 6, 136, 12)), O(plate(84, y - 11, 24, 22, 3)), circle(90, y - 7, 1.6), circle(90, y + 7, 1.6), circle(102, y - 7, 1.6), circle(102, y + 7, 1.6));
  // The bolt in its groove.
  out.push(K(`M66 ${y}l12 -4v8z`), D(`M78 ${y}h126M192 ${y - 4}l12 0M192 ${y + 4}l12 0`), H(ribs(116, y - 6, 66, 12, 11)));
  // The lock, the sight over it, and the stock.
  out.push(O(plate(206, y - 14, 60, 28, 4)), K(box(212, y - 5, 16, 10)), circle(240, y, 5), circle(240, y, 1.5), H(hatch(250, y - 9, 12, 18, 4)), O(box(214, y - 19, 34, 5)), H(ribs(217, y - 19, 28, 5, 4)));
  out.push(O(`M266 ${y - 10}h52q10 0 14 -6h14v32h-14q-4 -6 -14 -6h-52z`), D(`M336 ${y - 15}v30`), H(`M272 ${y - 4}h56M272 ${y + 4}h56`), H(ribs(338, y - 13, 6, 26, 3)));
  return { art: out.join(""), parts: [[54, y - 11, 212, y + 11], [84, y - 49, 130, y + 49], [206, y - 19, 346, y + 16]], at: [[106, y - 38], [250, y - 19], [300, y + 10], [106, y + 38], [228, y + 14], [180, y - 6]] };
}

/** A heavy weapon on its mount: a thick barrel with a recoil sleeve, a boxy receiver with twin grips, a cradle and legs. */
function cannon() {
  const out = [], y = 82;
  out.push(O(box(30, y - 5, 8, 10)), O(plate(38, y - 12, 26, 24, 3)), D(`M46 ${y - 10}v20M54 ${y - 10}v20`), O(box(64, y - 8, 96, 16)), H(`M64 ${y - 4}h96M64 ${y + 4}h96`));
  for ( let x = 72; x < 150; x += 11 ) out.push(O(box(x, y - 13, 6, 26)));
  out.push(O(plate(160, y - 15, 44, 30, 3)), H(ribs(166, y - 15, 32, 30, 5)), O(plate(204, y - 22, 96, 46, 4)), D(`M210 ${y - 14}h84`), K(box(218, y - 6, 34, 10)), H(ribs(222, y - 6, 26, 10, 4)), circle(270, y, 5), circle(270, y, 1.5), circle(288, y + 16, 1.8), circle(212, y + 16, 1.8));
  out.push(O(box(214, y - 28, 70, 6)), H(ribs(218, y - 28, 62, 6, 4)), O(plate(232, y - 44, 34, 16, 2)), K(box(237, y - 40, 14, 8)), circle(258, y - 36, 3));
  out.push(O(`M300 ${y - 14}h14v-10h20q6 0 6 6v36q0 6 -6 6h-20v-10h-14z`), H(hatch(318, y - 20, 18, 40, 4)), D(`M314 ${y - 14}v28`));
  out.push(O(`M222 ${y + 24}h44l-6 16h-32z`), circle(244, y + 32, 3.5), O(box(232, y + 40, 24, 8)));
  out.push(D(`M238 ${y + 48}l-40 22M250 ${y + 48}l22 22M244 ${y + 48}v22M186 ${y + 70}h24M260 ${y + 70}h18M234 ${y + 70}h20`), H(`M214 ${y + 61}h46`));
  out.push(O(plate(170, y + 24, 40, 20, 2)), H(ribs(175, y + 24, 30, 20, 5)), D(`M210 ${y + 34}h12`));
  return { art: out.join(""), parts: [[30, y - 15, 204, y + 15], [204, y - 28, 340, y + 24], [232, y - 44, 266, y - 28], [170, y + 24, 266, y + 48], [186, y + 48, 278, y + 71]], at: [[100, y - 13], [266, y - 44], [326, y + 24], [190, y + 44], [244, y + 48], [182, y - 15]] };
}

/* -------------------------------------------- */
/*  Lightsabers                                 */
/* -------------------------------------------- */

/**
 * A lightsaber's hilt, emitter to the left (the blade is not drawn).
 * @param {object} p
 * @param {number} p.length        Of the hilt.
 * @param {number} [p.r=13]        Half its thickness.
 * @param {boolean} [p.double]     An emitter at each end.
 * @param {number} [p.shaft=0]     Length of a plain shaft between grip and pommel (a pike).
 * @param {boolean} [p.crystal]    A crystal seated in the chamber behind the emitter (marked "crystal" for the one who colours it).
 * @param {number} [p.clamps=0]    Accessories fitted under the grip, as small clamped modules.
 */
function saber({ length, r = 13, double = false, shaft = 0, crystal = false, clamps = 0 }) {
  const out = [], y = 112, x0 = 200 - length / 2, x1 = 200 + length / 2;
  // One emitter with its shroud, drawn at the left end and turned for the right one.
  const emitter = x => [O(`M${x} ${y - r - 5}l10 3h14v${2 * r + 4}h-14l-10 3z`), K(`M${x} ${y - r + 1}l7 2v${2 * r - 6}l-7 2z`), D(`M${x + 16} ${y - r - 2}v${2 * r + 4}`), H(ribs(x + 18, y - r - 2, 6, 2 * r + 4, 2)),
    O(box(x + 24, y - r + 4, 16, 2 * r - 8)), H(ribs(x + 27, y - r + 4, 10, 2 * r - 8, 3.3)), O(plate(x + 40, y - r - 2, 12, 2 * r + 4, 2))].join("");
  out.push(emitter(x0));
  const bodyStart = x0 + 52, end = double ? x1 - 52 : x1 - 30 - shaft, body = end - bodyStart;
  if ( double ) out.push(`<g transform="translate(400 0) scale(-1 1)">${emitter(x0)}</g>`);
  // The body: a control section with its stud plate, then the grip with raised ribs.
  const ctl = Math.min(body * 0.3, 58), gripX = bodyStart + ctl + (double ? (body - ctl) * 0.12 : 6), gripW = (double ? body - 2 * ctl - (body - ctl) * 0.12 + ctl * 0.5 : body - ctl - 12);
  out.push(O(box(bodyStart, y - r, body, 2 * r)), H(`M${bodyStart} ${y - r + 3.5}h${n(body)}M${bodyStart} ${y + r - 3.5}h${n(body)}`));
  out.push(O(plate(bodyStart + 6, y - r - 6, ctl - 12, 8, 2)), circle(bodyStart + ctl * 0.34, y - r - 2, 2), circle(bodyStart + ctl * 0.62, y - r - 2, 2), K(box(bodyStart + 8, y - 3, ctl - 18, 6)), crystal ? "" : H(ribs(bodyStart + 11, y - 3, ctl - 24, 6, 3)));
  // The crystal in its chamber: a cut stone between two seats.
  if ( crystal ) { const cx = bodyStart + 8 + (ctl - 18) / 2; out.push(`<path class="crystal" d="M${n(cx - 7)} ${y}l4 -3h6l4 3l-4 3h-6z" stroke-width="${sw("hair")}"/>`, H(`M${n(bodyStart + 8)} ${y}h${n((ctl - 18) / 2 - 7)}M${n(cx + 7)} ${y}h${n((ctl - 18) / 2 - 7)}`)); }
  out.push(D(`M${n(bodyStart + ctl)} ${y - r}v${2 * r}`));
  for ( let i = 0; i < clamps; i++ ) { const mx = gripX + gripW - 22 - i * 26; out.push(O(plate(mx, y + r + 3, 18, 8, 2)), D(`M${n(mx + 4)} ${y + r + 3}v-3M${n(mx + 14)} ${y + r + 3}v-3`), circle(mx + 9, y + r + 7, 1.5)); }
  const rib = bold ? 11 : 7, pitch = bold ? 22 : 13;
  for ( let x = gripX; x < gripX + gripW - rib; x += pitch ) out.push(O(box(x, y - r - 3, rib, 2 * r + 6)), H(`M${n(x + rib / 2)} ${y - r - 3}v${2 * r + 6}`));
  if ( double ) out.push(D(`M${n(end - ctl * 0.5)} ${y - r}v${2 * r}`), circle(end - ctl * 0.25, y, 3), K(box(end - ctl * 0.42, y + r - 9, 8, 4)));
  else {
    // A pike's shaft, then the pommel: a stepped cap with vents and a belt ring.
    if ( shaft ) out.push(O(box(end, y - r + 4, shaft, 2 * r - 8)), H(`M${n(end)} ${y}h${shaft}`), H(ribs(end + 12, y - r + 4, shaft - 24, 2 * r - 8, 24)));
    const px = end + shaft;
    out.push(O(plate(px, y - r - 2, 12, 2 * r + 4, 2)), O(`M${px + 12} ${y - r + 2}h12l6 5v${2 * r - 14}l-6 5h-12z`), H(ribs(px + 15, y - r + 5, 9, 2 * r - 10, 3)), circle(px + 6, y + r + 7, 5), D(`M${px + 6} ${y + r + 2}v-4`));
  }
  const at = double
    ? [[x0 + 12, y - r - 2], [x1 - 12, y - r - 2], [end - ctl * 0.25, y + r], [gripX + 4, y + r + 3], [200, y + r + 3], [bodyStart + ctl * 0.5, y - r - 6]]
    : [[x0 + 12, y - r - 2], [end + shaft + 18, y - r + 2], [end + shaft + 6, y + r + 12], [x0 + 32, y + r - 4], [gripX + gripW * 0.5, y + r + 3], [bodyStart + ctl * 0.5, y - r - 6]];
  return { art: out.join(""), at, parts: [[x0, y - r - 7, x1, y + r + 13]] };
}

/**
 * The hilts the construction window can show, by the workshop's name for each: its build, how large it is drawn (k), and how long a blade
 * it carries, in hilt lengths. A hilt is some 25 to 30 cm and a blade a metre or more: about three and three quarter hilts. A short
 * lightsaber's blade is shorter; a pike is mostly haft, with a blade about as long again as its haft and a half. A double hilt and its
 * two blades are drawn whole, tip to tip, so the whole of it is drawn smaller: each blade is then a little over three single hilts long.
 */
const HILTS = {
  saber: { hilt: { length: 250 }, k: 0.46, blade: 3.75 },
  saberShort: { hilt: { length: 184, r: 11 }, k: 0.46, blade: 3.1 },
  saberDouble: { hilt: { length: 336, r: 12, double: true }, k: 0.3, blade: 3.1 },
  saberPike: { hilt: { length: 340, r: 10, shaft: 96 }, k: 0.46, blade: 1.9 }
};

/**
 * The picture of Lightsaber Construction: the hilt being built, in the workshop's hand but with fewer, bolder parts (it is small beside
 * its blade), with its blade. A 600 x 96 field; the hilt lies at the left with its emitter to the right (a double one in the middle).
 * Every blade is drawn whole, from the emitter to a rounded tip inside the picture, at full strength along its length: a bar of light
 * as thick as the emitter's bore. It is lit only when there is a crystal to light it; otherwise its place is a dashed outline. The crystal sits in its chamber, and each accessory chosen is a module under the grip.
 * Colour is the caller's: the blade and the crystal take it from the style (classes "blade lit", "blade unlit", "crystal").
 * @param {object} p
 * @param {"saber"|"saberShort"|"saberDouble"|"saberPike"} p.kind  As schematicFor names the hilt.
 * @param {boolean} [p.lit]      A crystal is chosen: the blade burns.
 * @param {boolean} [p.crystal]  Show the crystal in its chamber.
 * @param {number} [p.parts=0]   Accessories chosen.
 * @returns {string}             An <svg> element.
 */
export function saberPicture({ kind, lit = false, crystal = false, parts = 0 } = {}) {
  const spec = HILTS[kind] ?? HILTS.saber, k = spec.k, y = 46, L = spec.hilt.length * k, double = !!spec.hilt.double, left = 20;
  thin = k * 1.35; bold = true;
  const hilt = saber({ ...spec.hilt, crystal, clamps: Math.max(0, Math.min(3, Math.floor(parts))) });
  thin = 1; bold = false;
  // The part-maker draws about (200, 112) with the emitter to the left: a double hilt is set in the middle, a single one is turned to point right.
  const place = double ? `translate(${n(300 - 200 * k)} ${n(y - 112 * k)}) scale(${k})` : `translate(${n(left + L / 2 + 200 * k)} ${n(y - 112 * k)}) scale(${-k} ${k})`;
  // As thick as the emitter's bore.
  const bore = Math.max(double ? 6 : 7, n((2 * (spec.hilt.r ?? 13) - 6) * k)), margin = 14;
  const tips = double ? [[300 + L / 2 - 3, 1], [300 - L / 2 + 3, -1]] : [[left + L - 3, 1]];
  // A blade's length is counted in single hilts (a double one is two hilts long); it never passes the margin at the picture's end.
  const single = HILTS.saber.hilt.length * k, reach = n(double ? Math.min(spec.blade * single, 300 - L / 2 + 3 - margin) : Math.min(spec.blade * L, 600 - left - L + 3 - margin));
  const blades = tips.map(([x, way]) => { const x1 = n(Math.min(x, x + way * reach));
    return lit ? `<rect class="halo" x="${x1}" y="${n(y - bore)}" width="${reach}" height="${2 * bore}" rx="${bore}"/><rect class="core" x="${x1}" y="${n(y - bore / 2)}" width="${reach}" height="${bore}" rx="${n(bore / 2)}"/>`
      : `<rect x="${x1}" y="${n(y - bore / 2)}" width="${reach}" height="${bore}" rx="${n(bore / 2)}"/>`; }).join("");
  return `<svg viewBox="0 0 600 96" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g class="blade ${lit ? "lit" : "unlit"}">${blades}</g><g class="art" transform="${place}">${hilt.art}</g></svg>`;
}

/** How many hilts long a kind's blade is drawn (single hilts, for a double one). For the tests. */
export const bladeRatio = kind => HILTS[kind]?.blade ?? HILTS.saber.blade;

/* -------------------------------------------- */
/*  Blades, hafts and clubs                     */
/* -------------------------------------------- */

/**
 * A blade with its hilt, point to the left.
 * @param {object} p
 * @param {number} p.blade      Length of the blade.
 * @param {number} [p.width=22] Its width.
 * @param {number} [p.hilt=70]  Length of the hilt.
 * @param {boolean} [p.powered] A vibration unit in the guard and a cell in the pommel.
 */
function blade({ blade: bl, width = 22, hilt = 70, powered = false }) {
  const out = [], y = 110, total = bl + hilt + (powered ? 26 : 10), x0 = 200 - total / 2, gx = x0 + bl;
  // The blade: a straight back, a curved edge, a ground bevel and a fuller.
  out.push(O(`M${n(x0)} ${y - width / 2 + 3}l${n(bl * 0.22)} ${-3}h${n(bl * 0.78)}v${width}h${n(-bl * 0.62)}q${n(-bl * 0.26)} ${-2} ${n(-bl * 0.38)} ${n(-width + 3)}z`));
  out.push(D(`M${n(x0 + bl * 0.1)} ${n(y - width / 2 + 6)}q${n(bl * 0.2)} ${n(width * 0.52)} ${n(bl * 0.34)} ${n(width * 0.58)}h${n(bl * 0.56)}`), H(`M${n(x0 + bl * 0.3)} ${n(y - width / 2 + 5)}h${n(bl * 0.62)}`));
  out.push(H(hatch(x0 + bl * 0.5, y + width / 2 - 5, bl * 0.46, 4, 3)));
  let hx = gx;
  if ( powered ) {
    // The vibration unit: a housing across the root of the blade, with vents and its switch.
    out.push(O(plate(gx - 4, y - width / 2 - 7, 26, width + 14, 3)), H(ribs(gx + 1, y - width / 2 - 3, 10, width + 6, 3)), circle(gx + 16, y, 3), K(box(gx + 13, y - width / 2 - 3, 6, 4)));
    hx = gx + 22;
  }
  else { out.push(O(plate(gx - 2, y - width / 2 - 9, 9, width + 18, 2))); hx = gx + 7; }
  // Grip, wrapped; pommel.
  const gh = Math.min(width - 4, 16);
  out.push(O(`M${n(hx)} ${y - gh / 2}h${n(hilt - 12)}q4 ${gh / 2} 0 ${gh}h${n(-(hilt - 12))}z`), H(ribs(hx + 5, y - gh / 2, hilt - 22, gh, 4)));
  out.push(O(plate(hx + hilt - 12, y - gh / 2 - 3, 14, gh + 6, 3)));
  if ( powered ) out.push(K(box(hx + hilt - 8, y - 2, 6, 4)));
  else out.push(circle(hx + hilt - 5, y, 2));
  return { art: out.join(""), parts: [[x0, y - width / 2 - 9, x0 + total, y + width / 2 + 9]], at: [[x0 + bl * 0.35, y - width / 2], [hx + hilt - 5, y - gh / 2 - 3], [hx + hilt * 0.5, y + gh / 2], [x0 + bl * 0.45, y + width / 2], [gx + 8, y + width / 2 + (powered ? 7 : 9)], [gx + 8, y - width / 2 - (powered ? 7 : 9)]] };
}

/**
 * A long haft with a head at the left end, or at both.
 * @param {object} p
 * @param {"axe"|"spear"|"cap"|"prong"} p.head
 * @param {boolean} [p.both]     The same head at the other end too.
 * @param {boolean} [p.powered]  A power unit behind the head.
 */
function haft({ head, both = false, powered = false }) {
  const out = [], y = 110, x0 = 34, x1 = 366, t = 4;
  const heads = {
    axe: x => [O(`M${x + 14} ${y - 6}q-16 -34 12 -52q6 22 26 28v24z`), D(`M${x + 18} ${y - 12}q-10 -24 6 -38`), H(hatch(x + 30, y - 26, 20, 18, 3.5)), O(`M${x + 14} ${y + 4}l-12 6l12 6h38v-12z`), O(plate(x + 14, y - 8, 40, 16, 2)), circle(x + 34, y, 2.5)].join(""),
    spear: x => [O(`M${x} ${y}l34 -11h22v22h-22z`), D(`M${x + 8} ${y}h46`), H(hatch(x + 34, y - 9, 20, 7, 3)), O(box(x + 56, y - 6, 16, 12)), H(ribs(x + 59, y - 6, 10, 12, 3))].join(""),
    cap: x => [O(plate(x, y - 7, 30, 14, 3)), H(ribs(x + 4, y - 7, 22, 14, 4)), O(box(x + 30, y - 5.5, 10, 11))].join(""),
    prong: x => [O(`M${x} ${y - 9}h26v5h-20v8h20v5h-26z`), O(plate(x + 26, y - 9, 22, 18, 3)), H(ribs(x + 30, y - 9, 14, 18, 3.5)), circle(x + 37, y, 2.5, "k")].join("")
  };
  const headLen = { axe: 54, spear: 72, cap: 40, prong: 48 }[head];
  out.push(heads[head](x0));
  if ( both ) out.push(`<g transform="translate(400 0) scale(-1 1)">${heads[head](x0)}</g>`);
  const sx = x0 + headLen, ex = both ? x1 - headLen : x1 - 22;
  out.push(O(box(sx, y - t, ex - sx, 2 * t)), H(`M${sx} ${y}h${ex - sx}`));
  if ( powered ) out.push(O(plate(sx + 4, y - 8, 34, 16, 2)), K(box(sx + 9, y - 3, 12, 6)), circle(sx + 29, y, 2.5), H(ribs(sx + 11, y - 3, 8, 6, 2.5)));
  // Two wrapped grips.
  const grips = both ? [[176, 48]] : [[sx + (ex - sx) * 0.42, 44], [sx + (ex - sx) * 0.78, 40]];
  for ( const [gx, gw] of grips ) out.push(O(box(gx, y - t - 2, gw, 2 * t + 4)), H(ribs(gx + 3, y - t - 2, gw - 6, 2 * t + 4, 3.5)));
  if ( !both ) out.push(O(plate(ex, y - 6, 22, 12, 3)), circle(ex + 12, y, 2));
  const g0 = grips[0], g1 = grips.at(-1);
  const at = both
    ? [[x0 + 14, y - 9], [x1 - 14, y - 9], [x1 - headLen + 6, y + 8], [x0 + headLen - 6, y + 8], [200, y + t + 2], [200, y - t - 2]]
    : [[x0 + (head === "axe" ? 26 : 30), y - (head === "axe" ? 44 : 9)], [g1[0] + g1[1] / 2, y - t - 2], [ex + 12, y + 6], [x0 + (head === "axe" ? 30 : 40), y + (head === "axe" ? 16 : 9)], [g0[0] + g0[1] / 2, y + t + 2], [sx + 20, y - 8]];
  const parts = [[x0, y - 11, x1, y + 11]];
  if ( head === "axe" ) parts.push([x0, y - 58, x0 + 54, y + 16]);
  return { art: out.join(""), at, parts };
}

/** A club or baton: a weighted head tapering to a wrapped grip with a wrist ring. */
function club() {
  const out = [], y = 110;
  out.push(O(`M62 ${y - 13}q-10 13 0 26h130l70 -7v-12l-70 -7z`), D(`M74 ${y - 13}v26M186 ${y - 13}v26`), H(ribs(86, y - 13, 92, 26, 12)), H(`M62 ${y - 7}h130M62 ${y + 7}h130`));
  out.push(O(box(262, y - 8, 64, 16)), H(ribs(267, y - 8, 54, 16, 4)), O(plate(326, y - 10, 12, 20, 3)), circle(346, y, 7), D(`M338 ${y}h2`));
  return { art: out.join(""), parts: [[56, y - 13, 354, y + 13]], at: [[110, y - 13], [294, y - 8], [332, y + 10], [150, y + 13], [226, y + 10], [226, y - 10]] };
}

/* -------------------------------------------- */
/*  Armor                                       */
/* -------------------------------------------- */

/**
 * Armor from the front, on the faint outline of its wearer. Light is a padded vest with a collar, a shoulder cap and a
 * bracer; medium is a helmet, a breastplate, shoulder and belly plates and thigh guards; heavy closes the helmet, doubles
 * the shoulders, plates the arms and carries a chest unit and a pack.
 * @param {1|2|3} tier
 */
function armor(tier) {
  // Drawn from y = 22 to 203, then brought down to the room between the sockets above and below the middle; its lines thinned to match.
  const k = 0.73;
  thin = k;
  const L = [];   // the left half; the right is its mirror
  // The wearer: head, neck, shoulder, arm, flank and thigh, in hairline.
  L.push(H(`M200 26q-16 0 -16 19q0 15 9 21v8l-30 8q-20 4 -23 24l-8 64l14 4l6 -40M152 112q-2 26 8 44l-6 46M200 186l-6 16`));
  // Helmet.
  if ( tier >= 2 ) {
    L.push(O(`M200 22h-9q-15 2 -17 17v17l6 9h20z`), K(tier === 3 ? `M200 38h-19v8l4 5h15z` : `M200 36h-19v13h19z`), D(`M200 28h-8q-9 1 -11 8`), H(`M183 56l3 5h14`));
    if ( tier === 3 ) L.push(O(box(169, 36, 5, 14)), H(ribs(187, 54, 13, 8, 3.2)));
    else L.push(D(`M181 49q2 12 19 14`));
  }
  // Collar.
  L.push(O(`M200 67h-13l-5 8h18z`), H(ribs(188, 68, 12, 6, 3)));
  if ( tier === 1 ) {
    // The vest, its strap and pocket, quilted below; a shoulder cap; a bracer.
    L.push(O(`M200 78h-11l-6 -3l-21 8q-2 16 -4 28q5 22 4 44h38z`), D(`M183 76q-5 30 0 79`), O(plate(165, 98, 15, 17, 2)), H(hatch(166, 99, 13, 15, 3.5)), D(`M200 122h-17`), H(ribs(186, 126, 14, 26, 4.6)));
    L.push(O(`M161 81l-17 6l-7 14l19 3z`), D(`M141 98l14 2`), O(`M132 150l14 3l-3 28l-14 -3z`), H(`M131 158l14 3M130 166l14 3M129 174l14 3`));
  }
  else {
    // Breastplate and its lines; belly plates.
    L.push(O(`M200 77h-12l-22 8l-4 22l6 30l10 8h22z`), D(`M200 103h-15l-11 -9M200 137h-20`), H(hatch(184, 108, 15, 24, 4)));
    L.push(O(`M200 146h-26l-3 10h29z`), O(`M200 157h-29l2 10h27z`));
    // Shoulder plate (two layers when heavy), the arm's plates.
    L.push(O(tier === 3 ? `M166 76l-30 5l-14 18l4 15h30l10 -22z` : `M165 79l-24 6l-11 15l4 11h24l8 -19z`), D(tier === 3 ? `M124 104h32` : `M132 102h26`));
    if ( tier === 3 ) L.push(O(`M160 80l-22 4l-8 12h28z`), O(`M124 118h28l-3 30h-27z`), H(ribs(127, 122, 22, 22, 5.5)), O(`M120 152h27l-2 30h-27z`), D(`M119 162h27`));
    else L.push(O(`M130 150l15 3l-3 29l-15 -3z`), H(`M129 158l15 3M128 166l15 3M127 174l15 3`));
  }
  // Belt, and what hangs from it.
  const by = tier === 1 ? 156 : 168;
  L.push(O(box(tier === 1 ? 160 : 168, by, tier === 1 ? 40 : 32, 9)), K(box(193, by + 1.5, 7, 6)));
  if ( tier === 1 ) L.push(O(plate(162, 167, 15, 20, 2)), D(`M162 174h15`), O(box(182, 167, 9, 12)));
  else L.push(O(`M198 179h-33l-7 24h36z`), D(`M163 188h33`), tier === 3 ? H(ribs(166, 190, 28, 12, 5)) : "");
  // The heavy suit's chest unit and the pack behind its shoulders.
  if ( tier === 3 ) L.push(O(plate(185, 84, 15, 13, 2)), K(box(189, 88, 11, 4)), O(`M178 72l-8 -8h-14v12`), H(ribs(158, 66, 10, 8, 3)));
  if ( tier === 2 ) L.push(circle(191, 90, 2.5));
  const art = mirrored(L.join("")) + D(`M200 ${tier === 1 ? 78 : 77}v${tier === 1 ? 77 : 69}`);
  const at = tier === 1
    ? [[149, 86], [251, 86], [236, 172], [164, 172], [200, 165], [200, 67]]
    : [[tier === 3 ? 136 : 141, tier === 3 ? 81 : 85], [tier === 3 ? 264 : 259, tier === 3 ? 81 : 85], [232, 190], [168, 190], [200, 177], [200, 22]];
  thin = 1;
  return moved({ art, at, parts: [[118, 22, 282, 204]] }, 200 - 200 * k, 103.5 - 112.5 * k, k);
}

/* -------------------------------------------- */
/*  A device                                    */
/* -------------------------------------------- */

/** A hand-held unit: a case with a screen, a keypad, a dial, an aerial, a port and a strap lug. */
function device() {
  // A little smaller than drawn, to stand clear of the sockets at its corners.
  const k = 0.9;
  thin = k;
  const out = [];
  out.push(O(plate(118, 62, 164, 104, 8)), D(plate(124, 68, 152, 92, 6)), K(box(134, 78, 78, 46)), H(ribs(140, 78, 66, 46, 11)), H(`M134 93.3h78M134 108.6h78`), D(`M140 116l12 -14l10 8l14 -20l12 12l16 -6`));
  for ( let r = 0; r < 3; r++ ) for ( let c = 0; c < 3; c++ ) out.push(O(box(224 + c * 15, 80 + r * 13, 10, 8)));
  out.push(circle(246, 138, 11, "o"), circle(246, 138, 6), D(`M246 138l5 -8`), H(`M246 124v3M260 138h-3M246 152v-3M232 138h3`));
  out.push(O(box(134, 134, 46, 10)), H(ribs(138, 134, 38, 10, 4)), K(box(190, 136, 20, 6)), circle(142, 153, 2.5), circle(154, 153, 2.5), circle(166, 153, 2.5, "k"));
  out.push(O(box(150, 50, 12, 12)), D(`M156 50v-8`), circle(156, 40, 2), O(box(222, 54, 40, 8)), H(ribs(226, 54, 32, 8, 4)));
  out.push(O(box(282, 96, 8, 26)), D(`M286 102v14`), O(`M118 100h-8v24h8`), circle(106, 112, 5));
  thin = 1;
  return moved({ art: out.join(""), parts: [[118, 62, 282, 166], [100, 100, 118, 124], [282, 96, 290, 122], [150, 38, 162, 62], [222, 54, 262, 62]], at: [[156, 50], [242, 54], [286, 122], [118, 124], [200, 166], [200, 62]] }, 200 - 200 * k, 110 - 110 * k, k);
}

/* -------------------------------------------- */
/*  The drawings, and which one an item gets    */
/* -------------------------------------------- */

export const SCHEMATICS = {
  holdout: blaster({ muzzle: 16, barrel: 30, bore: 4, receiver: 62, up: 9, down: 11, grip: 34, pack: 0 }),
  pistol: blaster({ muzzle: 22, barrel: 58, receiver: 84, grip: 42, pack: 20 }),
  heavyPistol: blaster({ muzzle: 28, barrel: 66, bore: 6.5, receiver: 96, up: 13, down: 14, grip: 46, pack: 26, packDepth: 22, scope: 60, fins: true }),
  rifle: blaster({ muzzle: 22, barrel: 56, forend: 76, receiver: 86, stock: 74, grip: 40, pack: 24, packDepth: 24 }),
  marksman: blaster({ muzzle: 18, barrel: 96, bore: 4, forend: 62, receiver: 78, stock: 78, skeleton: true, scope: 92, grip: 38, pack: 16, packDepth: 14 }),
  heavyRifle: blaster({ muzzle: 30, barrel: 60, bore: 6.5, forend: 80, receiver: 92, up: 13, down: 15, stock: 68, grip: 40, pack: 30, packDepth: 26, bipod: true, fins: true }),
  repeater: blaster({ muzzle: 26, barrel: 74, bore: 6, forend: 62, receiver: 96, up: 13, down: 15, stock: 66, skeleton: true, grip: 40, drum: true, bipod: true, fins: true }),
  launcher: launcher(),
  crossbow: crossbow(),
  cannon: cannon(),
  grenade: grenade(),
  saber: saber({ length: 268 }),
  saberShort: saber({ length: 190, r: 11 }),
  saberDouble: saber({ length: 336, r: 12, double: true }),
  saberPike: saber({ length: 340, r: 10, shaft: 96 }),
  vibroblade: blade({ blade: 190, width: 24, hilt: 72, powered: true }),
  knife: blade({ blade: 120, width: 20, hilt: 62 }),
  polearm: haft({ head: "axe", powered: true }),
  spear: haft({ head: "spear" }),
  staff: haft({ head: "cap", both: true }),
  powerStaff: haft({ head: "prong", both: true, powered: true }),
  club: club(),
  armorLight: armor(1),
  armorMedium: armor(2),
  armorHeavy: armor(3),
  gear: device()
};

const SMALL = new Set(["fine", "diminutive", "tiny", "small"]);
/** What a weapon that throws energy is fed from; a heavy weapon fed anything else throws a thing. */
const POWERED = new Set(["Power Pack", "Power Generator", "Energy Cell"]);

/**
 * The drawing an item gets, from its own fields: what it is, its weapon group, size, whether it is ranged, a lightsaber,
 * double, burst-only, what it is fed, powered (advanced) or plain, and what kind of harm it does.
 * @param {{type: string, system: object}} item
 * @returns {keyof SCHEMATICS}
 */
export function schematicFor(item) {
  const s = item.system ?? {};
  if ( item.type === "armor" ) return { light: "armorLight", medium: "armorMedium", heavy: "armorHeavy" }[s.armorType] ?? "armorMedium";
  if ( item.type !== "weapon" ) return "gear";
  const group = s.group ?? "", size = s.size || "medium", small = SMALL.has(size), big = ["large", "huge", "gargantuan", "colossal"].includes(size), double = !!s.damage2;
  if ( s.lightsaber ) return double ? "saberDouble" : (s.reach > 0) ? "saberPike" : small ? "saberShort" : "saber";
  if ( !s.ranged ) {
    const powered = group === "Advanced Melee Weapons", blunt = s.damageType === "bludgeoning";
    if ( double ) return powered ? "powerStaff" : "staff";
    if ( blunt ) return big ? (powered ? "powerStaff" : "staff") : "club";
    if ( big ) return powered ? "polearm" : "spear";
    if ( (s.damageType === "piercing") && !small && !powered ) return "spear";
    return powered ? "vibroblade" : "knife";
  }
  if ( group === "Grenades" ) return "grenade";
  const burstOnly = !!s.autofire && (s.single === false);
  if ( group === "Heavy Weapons" ) return burstOnly ? "repeater" : POWERED.has(s.ammoType) ? "cannon" : "launcher";
  if ( group === "Pistols" ) return (size === "tiny") ? "holdout" : small ? "pistol" : "heavyPistol";
  if ( group === "Rifles" ) return burstOnly ? "repeater" : big ? "heavyRifle" : s.autofire ? "rifle" : "marksman";
  // One that needs no pack and lets fly something with a point: a bow, whichever way it is held.
  if ( (group === "Simple Weapons") && (s.damageType === "piercing") && !small && !POWERED.has(s.ammoType) ) return "crossbow";
  // Anything else that shoots: by its size alone.
  return (size === "tiny") ? "holdout" : small ? "pistol" : big ? "heavyRifle" : "rifle";
}

/* -------------------------------------------- */
/*  The yard: craft and droids                  */
/* -------------------------------------------- */

/** A craft seen from above, nose to the left, as its upper half mirrored about its middle line y = 100. */
const topView = half => `${half}<g transform="translate(0 200) scale(1 -1)">${half}</g>`;

export const YARD_ART = {
  // A single-seat fighter: a slim body, a canopy, swept wings with a cannon at each tip, two engines.
  starfighter: topView(
    O(`M40 100l40 -8h70l30 -6h70l26 6h40l14 4v4z`) + O(`M176 86l-22 -52h34l52 52z`) + D(`M168 66h44M162 50h34`) + H(hatch(170, 52, 26, 14, 5))
    + O(box(120, 30, 62, 5)) + O(box(108, 31, 12, 3)) + O(plate(258, 76, 62, 14, 3)) + H(ribs(264, 76, 50, 14, 6)) + O(`M320 78h14l4 4v6h-18z`)
    + D(`M96 100v-7M150 100v-8`))
    + K(`M104 100q4 -8 30 -8l10 8l-10 8q-26 0 -30 -8z`) + D(`M122 92v16`) + H(`M40 100h64M144 100h186`),
  // A light freighter: a broad hull, a bridge forward, cargo bays amidships, an engine block across the stern.
  transport: topView(
    O(`M52 100v-16l22 -22h66l14 -14h112l20 14h32l16 14v24z`) + O(plate(300, 62, 48, 38, 4)) + H(ribs(306, 66, 36, 34, 6)) + O(box(348, 72, 12, 10)) + O(box(348, 88, 12, 10))
    + D(plate(160, 56, 96, 40, 3)) + D(`M208 56v40M160 76h96`) + H(hatch(164, 60, 40, 12, 5)) + D(`M140 62v38M286 62v38`)
    + O(`M96 62l-10 -14h30l8 14z`) + circle(102, 54, 3))
    + K(`M58 100v-10l14 -8h22l8 8v10l-8 10h-22l-14 -8z`) + D(`M80 82v36M66 88l-8 12l8 12`) + circle(118, 100, 7) + circle(118, 100, 2.5) + H(`M126 100h174`),
  // A warship: a long armoured hull, a stepped superstructure aft, gun turrets along the back, hangar openings, engines.
  capital: topView(
    O(`M22 100v-6l60 -16h88l14 -12h150l22 10v24z`) + O(plate(250, 72, 60, 28, 3)) + O(plate(266, 82, 30, 18, 2)) + D(`M184 66v34M82 78v22`)
    + K(box(130, 84, 34, 6)) + H(ribs(134, 84, 26, 6, 4))
    + circle(110, 88, 4) + D(`M110 88h-10`) + circle(210, 76, 4) + D(`M210 76h-10`) + circle(234, 88, 4) + D(`M234 88h-10`)
    + O(box(356, 70, 14, 10)) + O(box(356, 86, 14, 12)) + H(ribs(360, 70, 8, 10, 3)) + H(ribs(360, 86, 8, 12, 3)) + H(hatch(190, 70, 50, 10, 6)))
    + H(`M22 100h334`) + K(box(276, 96, 12, 8)),
  // A ground speeder, from the side: a low hull, a canopy, a blade of a nose, repulsor housings beneath, a turbine aft.
  speeder: O(`M40 112l26 -14h60l26 -12h110l40 10h30l24 10v14l-20 10H74l-34 -8z`) + K(`M158 90h70l14 12h-98z`) + D(`M192 90v12M144 102h-74M242 102h100`)
    + O(plate(300, 72, 52, 22, 4)) + H(ribs(306, 72, 40, 22, 5)) + O(box(352, 76, 10, 14)) + D(`M300 94l-10 8`)
    + O(plate(94, 130, 62, 14, 4)) + H(ribs(100, 130, 50, 14, 5)) + O(plate(236, 130, 62, 14, 4)) + H(ribs(242, 130, 50, 14, 5)) + H(`M74 152h260`) + H(hatch(60, 108, 60, 8, 5))
    + O(box(26, 110, 16, 4)) + circle(176, 116, 3) + D(`M60 120h280`),
  // A walker, from the side: a long armoured cab on two back-jointed legs (the far one drawn finer), a gun under its chin.
  walker: O(`M112 30h150l26 16v34l-18 14H128l-26 -18V44z`) + K(`M112 42h40v16h-46z`) + D(`M160 36v52M236 36v52M160 62h76`) + H(hatch(166, 66, 64, 18, 5)) + O(box(250, 22, 30, 8)) + H(ribs(254, 22, 22, 8, 4))
    + O(box(56, 74, 50, 6)) + O(plate(92, 68, 22, 18, 3)) + O(box(48, 75, 8, 4)) + O(plate(160, 94, 92, 14, 3)) + H(ribs(166, 94, 80, 14, 8))
    + D(`M232 108l24 34l-28 34M240 108l26 34l-28 36`) + circle(261, 142, 4) + D(plate(206, 178, 56, 9, 3))
    + O(`M176 108h14l26 34l-9 6l-27 -32z`) + O(`M216 142l-30 32l-9 -6l28 -32z`) + circle(211, 143, 6, "o") + circle(211, 143, 2) + circle(183, 110, 5, "o")
    + O(`M176 168h14v8h-14z`) + O(plate(154, 176, 60, 11, 3)) + H(ribs(160, 176, 48, 11, 6)) + H(`M120 192h180`),
  // A droid, from the front: an angular head with a sensor slit, a plated chest over an open waist, jointed arms with three-fingered grippers, legs.
  droid: mirrored(
    O(`M200 12h-9l-5 5v17l5 6h9z`) + D(`M193 12v-7`) + O(box(195, 40, 5, 9)) + H(ribs(196, 41, 4, 7, 0.01 + 2))
    + O(`M200 49h-26l-12 8v10l6 26l8 6h24z`) + D(plate(180, 60, 20, 24, 3)) + H(ribs(184, 64, 16, 16, 4)) + D(`M200 92h-22`)
    + circle(159, 61, 6.5, "o") + circle(159, 61, 2.5) + O(`M156 68h-11l-4 34h11z`) + circle(146, 106, 5, "o") + O(`M151 111h-11l-2 32h11z`) + D(`M145 114l-1 26`) + O(box(137, 143, 13, 5)) + D(`M139 148l-3 12M143.5 148v13M148 148l3 12`)
    + O(box(190, 99, 10, 19)) + H(`M186 100q-4 9 0 18M182 100q-4 9 0 18M178 101q-3 8 0 16`)
    + O(`M200 118h-22l-6 8v10h28z`) + D(`M200 127h-24`) + circle(185, 141, 5, "o") + O(`M193 146h-16l2 26h12z`) + H(ribs(181, 150, 10, 18, 3.3)) + circle(185, 176, 5, "o") + O(`M192 181h-14l2 9h10z`) + O(plate(173, 190, 23, 7, 2)))
    + K(box(189, 21, 22, 6)) + H(`M189 24h22`) + circle(200, 34, 1.6) + D(`M200 49v43`) + circle(200, 108.5, 2)
};

/** Which of the yard's drawings a kind of craft gets (a droid when it is not a vehicle). */
export const YARD_KIND = { starfighter: "starfighter", airspeeder: "starfighter", spaceTransport: "transport", capitalShip: "capital", spaceStation: "capital", walker: "walker" };
