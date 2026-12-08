# EZ QR Labels

A small web app for printing QR stickers on a thermal label printer. Each sticker has a QR code, a 6-digit ID and "Imported by: <importer>". Staff open the web page on any phone or PC, scan or type IDs, pick the importer and press Print. A small agent on the Windows PC next to the printer picks up the job and prints it.

It runs on Cloudflare's free plan. It is built on the EZ Label Printing app (Code 128 serial labels) and works the same way.

## What it does

- **Print tab**: scan, type or paste 6-digit IDs (one per line, or `ID,importer` per line), pick a sticker template and an importer, and print. IDs that were printed before are flagged in amber, and Print asks before printing them again.
- **History tab**: every printed sticker, who printed it and when. Stickers can be reprinted from here.
- **Admin tab**: importers, staff accounts, printers (darkness, speed, direction, offset), and sticker templates with a live preview.
- **Sticker sizes**: each template sets its own width (20-76 mm), height (10-200 mm) and gap. Make one template per roll size; staff pick it on the Print page. The paper size set in the Windows driver doesn't matter.
- **Template items**: a QR code, text lines (with optional text before the value, such as "Imported by:", and a Large option) and Code 128 barcodes. The QR can hold the ID alone, or a web address followed by the ID. Two layouts: QR on the left with the text beside it, or everything stacked and centred.

## Architecture

```
 phone / PC browser                 Cloudflare (free plan)                 shop PC
 ------------------               --------------------------            ---------------
  public/app.js      --HTTPS-->    src/worker.js  (Worker API)  <--poll--  agent/ezagent.py
  public/engine.js                 public/engine.js (same file)            |
  public/qr.js                     public/qr.js     (same file)            v  raw TSPL
  (live preview)                   D1 database (SQLite)                 XP-365B printer
```

- **QR encoder** (`public/qr.js`): versions 1-10, levels L/M/Q/H, numeric, alphanumeric and byte modes, no dependencies. A 6-digit ID is a version 1 code (21 x 21 squares).
- **Label engine** (`public/engine.js`): layout, text wrapping, Code 128, TSPL output and the SVG preview. The QR is drawn with `BAR` commands, one per run of dark squares, so the printed QR is dot for dot the one in the preview, whatever the printer's firmware does with its own QR command. The same file runs in the browser and in the Worker.
- **Text**: the printer's built-in fonts. The ID is printed double size when it fits. Long importer names wrap, with the break after "Imported by:", and drop to the smaller font when needed. A name that still doesn't fit is refused before printing, with a message.
- **Server, agent, logins**: as in the original app. See SETUP.md.

The database and API keep the original names: a sticker's ID is `serial` and its importer is `model`.

## Tests

`npm test` runs:

- `test/qr.test.mjs`: every QR version, level and mask is decoded with jsQR, an independent reader.
- `test/label.test.mjs`: the default sticker on sizes from 25 x 15 to 76 x 50 mm with short and long importer names. Everything stays on the sticker, text never overlaps the QR, and the QR read back from the printed dots is the ID.
- `test/engine.test.mjs`: Code 128 encoding.
- `test/poll-race.test.mjs`: ten agents poll at once and no sticker is handed out twice.

Scan quality can only be checked on the real printer: print a few stickers and scan them with a phone before a big batch.

## Deploy

```
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler creates the D1 database on the first deploy. Open the address it prints and create the admin account straight away. SETUP.md has the full guide.

Local test with a throwaway database: `npx wrangler dev --local --port 8799`.

## Tech

Cloudflare Workers, Cloudflare D1, vanilla JavaScript, Python 3 with pywin32, TSPL, QR, Code 128.
