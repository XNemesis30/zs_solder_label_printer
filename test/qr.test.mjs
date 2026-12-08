// Run: node test/qr.test.mjs
// Every QR the encoder makes is read back with jsQR, an independent decoder, for all levels, masks
// and versions 1-10.
import assert from "node:assert/strict";
import jsQR from "jsqr";
import { qrEncode, MAX_VERSION } from "../public/qr.js";

function decode(qr, scale = 4, quiet = 4) {
  const n = (qr.size + 2 * quiet) * scale;
  const px = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) {
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = (((y + quiet) * scale + dy) * n + (x + quiet) * scale + dx) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }
  return jsQR(px, n, n, { inversionAttempts: "dontInvert" })?.data;
}

const samples = ["123456", "000001", "999999", "HELLO WORLD 42", "https://example.com/v/123456", "Imported by: EZ Gadgets Ltd."];
let checked = 0;
for (const level of ["L", "M", "Q", "H"]) {
  for (const text of samples) {
    for (let mask = 0; mask < 8; mask++) { assert.equal(decode(qrEncode(text, level, mask)), text, `${level} mask ${mask}: ${text}`); checked++; }
    assert.equal(decode(qrEncode(text, level)), text); checked++;
  }
  // grow the text until every version up to the maximum has been produced and read back
  const seen = new Set();
  for (let len = 1; ; len += 1) {
    const text = Array.from({ length: len }, (_, i) => "abcdefghijklmnopqrstuvwxyz0123456789-/:."[(i * 7 + len) % 40]).join("");
    let qr;
    try { qr = qrEncode(text, level); } catch { break; }
    if (!seen.has(qr.version)) { seen.add(qr.version); assert.equal(decode(qr), text, `${level} v${qr.version}`); checked++; }
  }
  assert.equal(seen.size, MAX_VERSION, `level ${level} reached versions ${[...seen]}`);
}
for (let k = 0; k < 200; k++) {
  const id = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
  assert.equal(decode(qrEncode(id, "M")), id); checked++;
}
assert.equal(qrEncode("123456").version, 1);
console.log(`qr tests passed (${checked} codes decoded)`);
