// Run: node test/label.test.mjs
// The default QR label on many sticker sizes and importer names: everything stays on the sticker,
// text never overlaps the QR, and the QR read back from the printed dots is the ID.
import assert from "node:assert/strict";
import jsQR from "jsqr";
import { buildLabel, validateConfig, checkId, tsplLabel, DEFAULT_TEMPLATE } from "../public/engine.js";

const FONT = { 1: [9, 12], 2: [13.4, 20] };

function readQr(L) {
  const px = new Uint8ClampedArray(L.W * L.H * 4).fill(255);
  for (const [x, y, w, h] of L.bars) for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    const i = (yy * L.W + xx) * 4; px[i] = px[i + 1] = px[i + 2] = 0;
  }
  return jsQR(px, L.W, L.H, { inversionAttempts: "dontInvert" })?.data;
}

function checkLabel(L, name) {
  for (const [x, y, w, h] of L.bars) assert.ok(x >= 0 && y >= 0 && x + w <= L.W && y + h <= L.H && w > 0 && h > 0, `${name}: bar off the sticker`);
  const qrRight = Math.max(...L.bars.map(([x, , w]) => x + w));
  for (const [x, y, f, t, mul] of L.texts) {
    const [cw, ch] = FONT[f];
    assert.ok(x >= 0 && x + t.length * cw * mul <= L.W && y >= 0 && y + ch * mul <= L.H, `${name}: text "${t}" off the sticker`);
    assert.ok(x >= qrRight, `${name}: text "${t}" overlaps the QR`);
  }
}

const importers = ["EZ Gadgets", "A", "Bangladesh Electronics Trading Co. Ltd.", "Global Imports & Distribution (BD)"];
let built = 0, refused = 0;
for (const [w, h] of [[25, 15], [30, 20], [38, 25], [40, 30], [50, 25], [50, 30], [60, 40], [76, 50]]) {
  for (const model of importers) {
    const id = String(100000 + w * 1000 + h).slice(0, 6);
    let L;
    try { L = buildLabel({ ...DEFAULT_TEMPLATE, w, h }, { serial: id, model }); }
    catch (e) { refused++; assert.match(e.message, /too long|Too many|doesn't fit|No room/, `${w}x${h}: unexpected error ${e.message}`); continue; }
    built++;
    checkLabel(L, `${w}x${h} "${model}"`);
    assert.equal(readQr(L), id, `${w}x${h}: QR does not read back`);
    const tspl = tsplLabel(L).join("\n");
    assert.ok(tspl.includes(`"${id}"`) && tspl.endsWith("PRINT 1,1"));
  }
}
// The everyday sizes must always work with a normal name.
for (const [w, h] of [[30, 20], [38, 25], [40, 30], [50, 25], [50, 30]]) buildLabel({ ...DEFAULT_TEMPLATE, w, h }, { serial: "123456", model: "EZ Gadgets" });

// Stacked layout with a web address in the QR
const stack = validateConfig({ ...DEFAULT_TEMPLATE, w: 40, h: 50, layout: "stack", elements: [
  { type: "qr", source: "serial", prefix: "https://example.com/v/" }, { type: "text", source: "serial", big: true }, { type: "text", source: "model", prefix: "Imported by:" }] });
assert.equal(readQr(buildLabel(stack, { serial: "654321", model: "EZ Gadgets" })), "https://example.com/v/654321");

// "Imported by:" stays whole on its own line when the name wraps
const L = buildLabel(DEFAULT_TEMPLATE, { serial: "123456", model: "EZ Gadgets" });
assert.deepEqual(L.texts.map((t) => t[3]), ["123456", "Imported by:", "EZ Gadgets"]);

// IDs
for (const ok of ["000000", "123456", "999999"]) checkId(ok);
for (const bad of ["12345", "1234567", "12345A", " 12345", ""]) assert.throws(() => checkId(bad));
assert.throws(() => validateConfig({ ...DEFAULT_TEMPLATE, elements: [{ type: "qr", source: "serial" }, { type: "qr", source: "serial" }] }), /only one QR/);

console.log(`label tests passed (${built} labels built and read back, ${refused} too small refused)`);
