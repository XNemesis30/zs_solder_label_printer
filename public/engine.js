// Label engine: QR and Code 128 encoding, layout, TSPL output. Used by the browser preview AND the server,
// so what you see on screen is exactly what the printer gets.
import { qrEncode } from "./qr.js";

export const DOTS_PER_MM = 8;          // XP-365B is 203 dpi = 8 dots per mm
export const MIN_QUIET = 16;           // blank dots kept each side of a barcode (2 mm)
export const MAX_MODULE = 3;           // thickest bar tried, in dots
// Built-in printer fonts. cw = real width of one character on the XP-365B, in dots. Font 2 was measured
// from a printed label (about 13.4 dots, not the 12 in the manual). Font 1 is scaled by the same ratio.
const FONTS = { 2: { cw: 13.4, ch: 20 }, 1: { cw: 9, ch: 12 } };
const TEXT_MARGIN = 12;                // keep text at least this many dots from each edge

const PATTERNS = "212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,114131,311141,411131,211412,211214,211232,2331112".split(",");

export const SOURCES = ["serial", "model", "extra1", "extra2", "fixed"];

export function cleanValue(v) {
  return String(v ?? "").trim();
}

export function checkChars(text, what) {
  if (!text) throw new Error(`${what} is empty`);
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error(`${what} "${text}" has a character a barcode can't hold`);
    if (ch === '"') throw new Error(`${what} can't contain a double quote`);
  }
}

// Shortest Code 128 symbol list (start, data, check, stop) using sets B and C.
export function encode128(text) {
  const n = text.length;
  const dig = (i) => { const c = text.charCodeAt(i); return c >= 48 && c <= 57; };
  const val = (i) => text.charCodeAt(i) - 32;
  const B = new Array(n + 1).fill(null), C = new Array(n + 1).fill(null);
  B[0] = [104];
  C[0] = [105];
  const put = (arr, i, syms) => { if (!arr[i] || syms.length < arr[i].length) arr[i] = syms; };
  for (let i = 0; i <= n; i++) {
    if (B[i] && i < n) {
      put(B, i + 1, [...B[i], val(i)]);
      if (i < n - 1 && dig(i) && dig(i + 1)) put(C, i + 2, [...B[i], 99, +text.slice(i, i + 2)]);
    }
    if (C[i] && i < n) {
      if (i < n - 1 && dig(i) && dig(i + 1)) put(C, i + 2, [...C[i], +text.slice(i, i + 2)]);
      put(B, i + 1, [...C[i], 100, val(i)]);
    }
  }
  let syms = B[n] && C[n] ? (B[n].length <= C[n].length ? B[n] : C[n]) : (B[n] || C[n]);
  syms = [...syms];
  let sum = syms[0];
  for (let k = 1; k < syms.length; k++) sum += syms[k] * k;
  syms.push(sum % 103, 106);
  return syms;
}

// Bar/space widths in modules, alternating bar, space, bar ... (starts and ends with a bar)
const widthCache = new Map();     // the model code is the same on every label, so this saves most of the work
export function code128Widths(text) {
  let out = widthCache.get(text);
  if (out) return out;
  checkChars(text, "Barcode value");
  out = [];
  for (const s of encode128(text)) for (const ch of PATTERNS[s]) out.push(+ch);
  if (widthCache.size > 2000) widthCache.clear();
  widthCache.set(text, out);
  return out;                    // shared: callers must not change it
}

export function bestModule(text, W) {
  const n = code128Widths(text).reduce((a, b) => a + b, 0);
  for (let m = MAX_MODULE; m >= 1; m--) if (n * m + 2 * MIN_QUIET <= W) return m;
  return n + 16 <= W ? 1 : 0;     // last resort: 1 mm blank each side
}

// Thin barcodes: a serial that only fits with 1-dot bars can be widened by a fractional factor.
// The printer only makes whole dots, so bars come out 1 or 2 dots wide. Level 1, 2 and 3 are mild
// (1.4-1.6x), medium (1.6-1.8x) and wide (1.84x up to what fits with a 2 mm blank margin). Inside the
// band this picks the factor whose rounding distorts the bar widths least for this particular code.
const BANDS = { 1: [1.4, 1.6], 2: [1.6, 1.8], 3: [1.84, 9] };
const stretchCache = new Map();
function distortion(w, m) {
  const e = [0];
  for (const x of w) e.push(e[e.length - 1] + x);
  const r = e.map((c) => Math.round(c * m));
  let worst = 0;
  for (let k = 0; k + 2 < e.length; k++) {
    const ideal = (e[k + 2] - e[k]) * m;
    worst = Math.max(worst, Math.abs(r[k + 2] - r[k] - ideal) / ideal);
  }
  return worst;
}
export function stretchModule(text, W, level) {
  const key = `${text}|${W}|${level}`;
  let out = stretchCache.get(key);
  if (out !== undefined) return out;
  const w = code128Widths(text);
  const n = w.reduce((a, b) => a + b, 0);
  const fit = Math.floor(((W - 2 * MIN_QUIET) / n) * 100) / 100;     // widest that keeps a 2 mm margin
  let [lo, hi] = BANDS[level] || [0, 0];
  hi = Math.min(hi, fit);
  if (lo > hi) lo = 1.4;                                              // band does not fit: use what does
  out = 0;
  if (lo && hi >= 1.4) {
    let bestErr = Infinity;
    const cands = [];
    for (let m = lo; m < hi - 1e-9; m += 0.02) cands.push(Math.round(m * 100) / 100);
    cands.push(Math.floor(hi * 100) / 100);
    for (const m of cands) { const err = distortion(w, m); if (err < bestErr - 1e-9) { bestErr = err; out = m; } }
  }
  if (stretchCache.size > 2000) stretchCache.clear();
  stretchCache.set(key, out);
  return out;
}

// ---------- IDs ----------
export const ID_DIGITS = 6;
export function checkId(id) {
  if (!new RegExp(`^\\d{${ID_DIGITS}}$`).test(id)) throw new Error(`"${id}" is not a ${ID_DIGITS}-digit ID`);
}

// ---------- text ----------
const LINE_GAP = 4;
// Ways to print a text, best first: [font, size multiplier, most lines]. "big" is for the ID.
const TEXT_STYLES = {
  big: [[2, 2, 1], [2, 1, 1], [2, 1, 2], [1, 1, 1], [1, 1, 2]],
  normal: [[2, 1, 1], [2, 1, 2], [1, 1, 1], [1, 1, 2], [1, 1, 3], [1, 1, 4]],
};

// Word wrap. Returns null if a single word is longer than a line.
function wrap(text, perLine) {
  const lines = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (word.length > perLine) return null;
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= perLine) cur += " " + word;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  return lines;
}

// prefix: text put before the value ("Imported by:"). When the text needs more than one line, the
// break goes after the prefix, so the value (the importer's name) starts on a line of its own.
function textOptions(text, width, big, prefix) {
  const out = [];
  const splitWrap = (per) => {
    if (!prefix) return wrap(text, per);
    const a = wrap(prefix, per), b = wrap(text.slice(prefix.length + 1), per);
    return a && b ? a.concat(b) : null;
  };
  for (const [f, mul, maxLines] of TEXT_STYLES[big ? "big" : "normal"]) {
    const per = Math.floor(width / (FONTS[f].cw * mul));
    if (per < 1) continue;
    const lines = maxLines === 1 ? (text.length <= per ? [text] : null) : splitWrap(per);
    if (!lines || lines.length > maxLines || (maxLines > 1 && lines.length === 1)) continue;
    out.push({ font: f, mul, lines, h: lines.length * FONTS[f].ch * mul + (lines.length - 1) * LINE_GAP });
  }
  if (!out.length) throw new Error(`Text "${text}" is too long to print on this label`);
  return out;
}

function pickFont(text, width) {
  for (const f of [2, 1]) if (text.length * FONTS[f].cw <= width) return f;
  throw new Error(`Text "${text}" is too long to print on this label`);
}

export function labelSize(cfg) {
  return { W: Math.round(cfg.w * DOTS_PER_MM), H: Math.round(cfg.h * DOTS_PER_MM) };
}

const SRC_NAME = { serial: "ID", model: "Importer", extra1: "Extra field 1", extra2: "Extra field 2", fixed: "Fixed text" };
function resolve(el, data) {
  const v = cleanValue(el.source === "fixed" ? el.value : data[el.source]);
  if (!v) throw new Error(`${SRC_NAME[el.source]} is empty`);
  if (el.type === "qr") return (el.prefix || "") + v;               // e.g. a web address in front of the ID
  if (el.type === "text" && el.prefix) return el.prefix + " " + v;  // e.g. "Imported by: <name>"
  return v;
}

// ---------- QR ----------
const QR_QUIET = 2;        // blank modules kept round a QR code (the label edge adds more)

function qrFor(cfg, content) {
  checkChars(content, "QR content");
  return qrEncode(content, cfg.qrLevel || "M");
}
function qrModule(qr, target, warnings) {
  const m = Math.floor(target / (qr.size + 2 * QR_QUIET));
  if (m < 2) throw new Error("The QR code doesn't fit. Use a bigger label, a bigger QR size, or shorter QR content.");
  if (m === 2) warnings.push("The QR squares are only 2 dots (0.25 mm). Scan-test it before a big batch.");
  return m;
}
// Draw the QR as bars: one per run of dark modules, merged down the rows while the run repeats.
function drawQr(out, qr, m, x0, y0) {
  let open = new Map();
  for (let y = 0; y <= qr.size; y++) {
    const runs = new Map();
    if (y < qr.size) {
      const row = qr.modules[y];
      for (let x = 0; x < qr.size; x++) {
        if (!row[x]) continue;
        let e = x;
        while (e + 1 < qr.size && row[e + 1]) e++;
        runs.set(`${x},${e}`, [x, e]);
        x = e;
      }
    }
    for (const [k, bar] of open) if (!runs.has(k)) out.bars.push(bar);
    const next = new Map();
    for (const [k, [a, b]] of runs) {
      const bar = open.get(k);
      if (bar) { bar[3] += m; next.set(k, bar); }
      else next.set(k, [x0 + a * m, y0 + y * m, (b - a + 1) * m, m]);
    }
    open = next;
  }
}

// ---------- layout ----------
// Lays out items top to bottom in the box (rx, ry, rw, rh). align: "center" or "left".
function layoutColumn(out, cfg, items, rx, ry, rw, rh, align, textPad, maxGap, opts) {
  const n = items.length;
  if (!n) return;
  const gapMin = 6, TH = 20, PAD = 4;
  const tx = rx + textPad, tw = rw - 2 * textPad;
  const nBar = items.filter((it) => it.el.type === "barcode").length;
  const qrIt = items.find((it) => it.el.type === "qr");
  for (const it of items) {
    if (it.el.type === "text") { checkChars(it.v, "Text"); it.opts = textOptions(it.v, tw, it.el.big, it.el.prefix); it.ci = 0; }
    if (it.el.type === "qr") it.qr = qrFor(cfg, it.v);
  }
  const fixedH = (it) => it.el.type === "text" ? it.opts[it.ci].h : it.el.type === "barcode" && it.el.text !== false ? PAD + TH : 0;
  const minFlex = nBar * 20 + (qrIt ? (qrIt.qr.size + 2 * QR_QUIET) * 2 : 0);
  // Short of height: make the tallest text that has a lower style smaller, until everything fits.
  for (;;) {
    const fixed = items.reduce((a, it) => a + fixedH(it), 0);
    if (rh - fixed - gapMin * (n - 1) >= minFlex) break;
    let best = null;
    for (const it of items) {
      if (!it.opts) continue;
      const k = it.opts.findIndex((o, i) => i > it.ci && o.h < it.opts[it.ci].h);
      if (k >= 0 && (!best || it.opts[it.ci].h > best.it.opts[best.it.ci].h)) best = { it, k };
    }
    if (!best) throw new Error("Too many items for this label height. Remove one or use a taller label.");
    best.it.ci = best.k;
  }
  const fixed = items.reduce((a, it) => a + fixedH(it), 0);
  const free = rh - fixed - gapMin * (n - 1);
  let qrM = 0, qrBox = 0;
  if (qrIt) {
    let target = Math.min(rw, free - nBar * 30);
    if (cfg.qrMm > 0) target = Math.min(target, Math.round(cfg.qrMm * DOTS_PER_MM));
    qrM = qrModule(qrIt.qr, target, out.warnings);
    qrBox = (qrIt.qr.size + 2 * QR_QUIET) * qrM;
  }
  let barH = 0;
  if (nBar) {
    barH = Math.min(64, Math.floor((free - qrBox) / nBar));
    if (barH < 20) throw new Error("Too many items for this label height. Remove one or use a taller label.");
  }
  const total = fixed + nBar * barH + qrBox;
  const gap = Math.min(maxGap, Math.max(gapMin, Math.floor((rh - total) / (n + 1))));
  let y = Math.max(ry, ry + Math.floor((rh - total - gap * (n - 1)) / 2));
  const place = (len) => (align === "center" ? tx + Math.floor((tw - len) / 2) : tx);
  const thin = [];
  for (const { el, v, opts: tOpts, ci, qr } of items) {
    if (el.type === "qr") {
      drawQr(out, qr, qrM, rx + Math.floor((rw - qr.size * qrM) / 2), y + QR_QUIET * qrM);
      y += qrBox;
    } else if (el.type === "barcode") {
      checkChars(v, "Barcode value");
      let m = bestModule(v, rw);
      if (!m) throw new Error(`"${v}" is too long to fit as a barcode on a ${cfg.w} mm label`);
      if (m === 1 && opts.stretch >= 1) {
        const sm = stretchModule(v, rw, opts.stretch);
        if (sm) { m = sm; out.stretched.push(sm); }
      }
      if (m === 1) thin.push(SRC_NAME[el.source]);
      const wd = code128Widths(v);
      const x0 = rx + Math.floor((rw - wd.reduce((a, b) => a + b, 0) * m) / 2);
      let c = 0;
      wd.forEach((w, k) => { const a = x0 + Math.round(c * m), b = x0 + Math.round((c + w) * m); if (k % 2 === 0) out.bars.push([a, y, b - a, barH]); c += w; });
      y += barH;
      if (el.text !== false) {
        checkChars(v, "Text");
        const f = pickFont(v, tw);
        out.texts.push([place(v.length * FONTS[f].cw), y + PAD, f, v, 1]);
        y += PAD + TH;
      }
    } else {
      const o = tOpts[ci];
      for (const line of o.lines) {
        out.texts.push([place(line.length * FONTS[o.font].cw * o.mul), y, o.font, line, o.mul]);
        y += FONTS[o.font].ch * o.mul + LINE_GAP;
      }
      y -= LINE_GAP;
    }
    y += gap;
  }
  if (thin.length) out.warnings.push(`Thinnest bars on the ${thin.join(" and ")} barcode: it scans slower on a 203 dpi printer.`);
}

// Build one label: bars and texts in printer dots.
export function buildLabel(cfg, data, opts = {}) {
  const { W, H } = labelSize(cfg);
  const els = cfg.elements || [];
  if (!els.length) throw new Error("Template has no elements");
  const items = els.map((el) => ({ el, v: resolve(el, data) }));
  const out = { W, H, bars: [], texts: [], warnings: [], stretched: [] };
  const margin = 8;
  const qi = items.findIndex((it) => it.el.type === "qr");
  if (qi >= 0 && cfg.layout !== "stack") {
    // QR on the left, the rest stacked in a column on its right.
    const qr = qrFor(cfg, items[qi].v);
    let target = Math.min(H - 2 * margin, Math.floor(W * 0.45));
    if (cfg.qrMm > 0) target = Math.min(H - 2 * margin, Math.round(cfg.qrMm * DOTS_PER_MM));
    const m = qrModule(qr, target, out.warnings);
    const box = (qr.size + 2 * QR_QUIET) * m;
    drawQr(out, qr, m, margin / 2 + QR_QUIET * m, Math.floor((H - qr.size * m) / 2));
    const rest = items.filter((_, i) => i !== qi);
    const rx = margin / 2 + box, rw = W - rx - margin;
    if (rest.length && rw < 80) throw new Error("No room beside the QR code. Make the QR smaller or the label wider.");
    layoutColumn(out, cfg, rest, rx, margin, rw, H - 2 * margin, "left", 0, 14, opts);
  } else {
    layoutColumn(out, cfg, items, 0, margin, W, H - 2 * margin, "center", TEXT_MARGIN, Infinity, opts);
  }
  if (out.stretched.length) out.warnings.push(`A barcode is stretched ${out.stretched[0]}x. Scan-test it before a big batch.`);
  return out;
}

export function tsplHeader(cfg, s) {
  return [
    `SIZE ${cfg.w} mm,${cfg.h} mm`, `GAP ${cfg.gap ?? 2} mm,0 mm`, `SPEED ${s.speed ?? 2}`,
    `DENSITY ${s.density ?? 6}`, `DIRECTION ${s.direction ?? 1}`, `REFERENCE ${s.ox ?? 0},${s.oy ?? 0}`, "SET TEAR ON",
  ];
}

export function tsplLabel(label, density, note) {
  const out = ["CLS"];
  if (density != null) out.push(`DENSITY ${density}`);
  for (const [x, y, w, h] of label.bars) out.push(`BAR ${x},${y},${w},${h}`);
  for (const [x, y, f, t, mul = 1] of label.texts) out.push(`TEXT ${x},${y},"${f}",0,${mul},${mul},"${t}"`);
  if (note) out.push(`TEXT 4,${label.H - 14},"1",0,1,1,"${note}"`);
  out.push("PRINT 1,1");
  return out;
}

export function toSvg(label, scale = 3) {
  const { W, H } = label;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W / scale}" height="${H / scale}" shape-rendering="crispEdges" role="img" aria-label="Label preview"><rect width="${W}" height="${H}" fill="#fff"/>`;
  for (const [x, y, w, h] of label.bars) s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000"/>`;
  for (const [x, y, f, t, mul = 1] of label.texts) {
    const cw = FONTS[f].cw * mul, ch = FONTS[f].ch * mul;
    const esc = t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    s += `<text x="${x}" y="${y + ch * 0.82}" font-family="DejaVu Sans Mono, Consolas, monospace" font-size="${ch * 0.85}" textLength="${t.length * cw}" lengthAdjust="spacingAndGlyphs" fill="#000">${esc}</text>`;
  }
  return s + "</svg>";
}

export const SAMPLE = { serial: "123456", model: "EZ Gadgets", extra1: "EXTRA1", extra2: "EXTRA2" };

export const DEFAULT_TEMPLATE = {
  w: 40, h: 30, gap: 2, layout: "side", qrMm: 0, qrLevel: "M",
  labels: { extra1: "Extra field 1", extra2: "Extra field 2" },
  elements: [
    { type: "qr", source: "serial", prefix: "" },
    { type: "text", source: "serial", big: true },
    { type: "text", source: "model", prefix: "Imported by:" },
  ],
};

export function validateConfig(cfg) {
  if (!cfg || typeof cfg !== "object") throw new Error("Template is missing");
  const w = Number(cfg.w), h = Number(cfg.h), gap = Number(cfg.gap ?? 2);
  if (!(w >= 20 && w <= 76)) throw new Error("Label width must be between 20 and 76 mm");
  if (!(h >= 10 && h <= 200)) throw new Error("Label height must be between 10 and 200 mm");
  if (!(gap >= 0 && gap <= 10)) throw new Error("Gap must be between 0 and 10 mm");
  const qrMm = Number(cfg.qrMm) || 0;
  if (qrMm && !(qrMm >= 5 && qrMm <= 70)) throw new Error("QR size must be 0 (automatic) or between 5 and 70 mm");
  const qrLevel = ["L", "M", "Q", "H"].includes(cfg.qrLevel) ? cfg.qrLevel : "M";
  const els = cfg.elements;
  if (!Array.isArray(els) || els.length < 1 || els.length > 8) throw new Error("A template needs 1 to 8 elements");
  const clean = els.map((e) => {
    const type = ["qr", "text"].includes(e.type) ? e.type : "barcode";
    const source = SOURCES.includes(e.source) ? e.source : "serial";
    const out = { type, source };
    if (source === "fixed") { out.value = cleanValue(e.value); checkChars(out.value, "Fixed text"); }
    if (type === "barcode") out.text = e.text !== false;
    if (type === "text") out.big = !!e.big;
    if (type !== "barcode") {
      const prefix = cleanValue(e.prefix).slice(0, 100);
      if (prefix) { checkChars(prefix, "Text before the value"); out.prefix = prefix; }
    }
    return out;
  });
  if (clean.filter((e) => e.type === "qr").length > 1) throw new Error("A template can have only one QR code");
  const labels = { extra1: cleanValue(cfg.labels?.extra1) || "Extra field 1", extra2: cleanValue(cfg.labels?.extra2) || "Extra field 2" };
  const out = { w, h, gap, layout: cfg.layout === "stack" ? "stack" : "side", qrMm, qrLevel, labels, elements: clean };
  buildLabel(out, SAMPLE);
  return out;
}
