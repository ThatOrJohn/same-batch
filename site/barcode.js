// Package barcodes: decode a photo on the device and turn the digits into the forms
// FDA notices print. The photo never leaves the browser: the ZXing WASM decoder is
// served from ./vendor/zxing and loaded only when someone scans. The optional product
// name lookup sends only the barcode number to Open Food Facts.

let reader;
function loadReader() {
  reader ??= import("./vendor/zxing/es/reader/index.js").then((z) => {
    z.prepareZXingModule({
      overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? new URL("./vendor/zxing/zxing_reader.wasm", import.meta.url).href : prefix + path) },
      fireImmediately: true,
    });
    return z;
  }).catch((e) => { reader = null; throw e; });
  return reader;
}

const FORMATS = ["UPC-A", "UPC-E", "EAN-13", "EAN-8"];

// The browser decodes the photo (HEIC, EXIF rotation), then ZXing reads the pixels.
// Large photos are tried at full size first, then smaller: small barcodes need detail,
// noisy ones read better downscaled.
async function drawPhoto(file, maxSide) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas;
}

// The part of the photo ZXing read, with room for the digits printed under the bars,
// so a shopper can compare them with the decoded number.
function cropAround(canvas, position) {
  const pts = ["topLeft", "topRight", "bottomRight", "bottomLeft"].map((k) => position[k]);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const long = Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const [hw, hh] = x1 - x0 >= y1 - y0 ? [long * 0.6, long * 0.45] : [long * 0.45, long * 0.6];
  const left = Math.max(0, cx - hw), top = Math.max(0, cy - hh);
  const w = Math.min(canvas.width, cx + hw) - left, hgt = Math.min(canvas.height, cy + hh) - top;
  const k = Math.min(1, 600 / Math.max(w, hgt));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * k)); out.height = Math.max(1, Math.round(hgt * k));
  out.getContext("2d").drawImage(canvas, left, top, w, hgt, 0, 0, out.width, out.height);
  return new Promise((resolve) => out.toBlob(resolve, "image/jpeg", 0.85));
}

// → { digits, format, crop: Blob | null } or null when no UPC/EAN is found.
export async function decodePhoto(file) {
  const z = await loadReader();
  for (const side of [3000, 1200]) {
    const canvas = await drawPhoto(file, side);
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    const results = await z.readBarcodes(pixels, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 4 });
    const hit = results.find((r) => r.isValid && /^\d+$/.test(r.text));
    if (hit) return { digits: hit.text, format: hit.format, crop: await cropAround(canvas, hit.position).catch(() => null) };
  }
  return null;
}

// Product name for a barcode from Open Food Facts (community-contributed, no key).
// Only on request: this sends the barcode number, and nothing else, to their server.
export async function lookupProductName(lookup) {
  const code = lookup.upc ? "0" + lookup.upc : lookup.digits;
  if (!/^\d{8,13}$/.test(code)) return null;
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,quantity`,
    { signal: AbortSignal.timeout(10000), credentials: "omit", referrerPolicy: "no-referrer" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Open Food Facts: HTTP ${r.status}`);
  const j = await r.json();
  const text = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
  const name = text(j?.product?.product_name);
  if (j?.status !== 1 || !name) return null;
  return { name, brands: text(j.product.brands), quantity: text(j.product.quantity), url: `https://world.openfoodfacts.org/product/${code}` };
}

function checkDigitOk(d) {
  const n = [...d].map(Number), last = n.pop();
  const sum = n.reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === last;
}

// UPC-E (8 digits, number system 0 or 1) → the 12-digit UPC-A it abbreviates.
function expandUpcE(e) {
  const [ns, x1, x2, x3, x4, x5, x6, check] = e;
  const body = x6 <= "2" ? `${x1}${x2}${x6}0000${x3}${x4}${x5}`
    : x6 === "3" ? `${x1}${x2}${x3}00000${x4}${x5}`
    : x6 === "4" ? `${x1}${x2}${x3}${x4}00000${x5}`
    : `${x1}${x2}${x3}${x4}${x5}0000${x6}`;
  return ns + body + check;
}

// What a barcode can match. Returns null when the digits are not a valid UPC/EAN.
//   keys: exact package code_key values to look up, each with how it relates to the scan.
//   pattern: a regex over enforcement code text that finds the code however it is spaced.
// Notices print UPCs whole (12 digits), without the check digit (11), or as the
// 5 + 5 manufacturer and item number under the bars (10). Shorter codes never match.
export function barcodeLookup(digits, format = "") {
  if (!/^\d+$/.test(digits)) return null;
  format = format.replace(/[^A-Z0-9]/gi, "").toUpperCase(); // ZXing says "EAN13", "UPCE"
  let upc = null;
  if (format === "UPCE" && digits.length === 8) {
    if (digits.length !== 8 || !/^[01]/.test(digits)) return null;
    upc = expandUpcE(digits);
  } else if (digits.length === 12) upc = digits;
  else if (digits.length === 13 && digits[0] === "0") upc = digits.slice(1);
  if (upc) {
    if (!checkDigitOk(upc)) return null;
    const [ns, mfr, item, check] = [upc[0], upc.slice(1, 6), upc.slice(6, 11), upc[11]];
    return {
      digits, format: format === "UPCE" ? "UPC-E" : "UPC-A", upc, // ZXing reads UPC-A as a 0-prefixed EAN-13
      display: `${ns} ${mfr} ${item} ${check}`,
      keys: [
        { key: upc, label: "Full UPC match" },
        { key: "0" + upc, label: "Full UPC match (EAN-13 form)" },
        { key: upc.slice(0, 11), label: "UPC match (notice omits the check digit)" },
        { key: upc.slice(1, 11), label: `Manufacturer and item number match (${mfr} ${item}; the notice omits the first and last barcode digits)` },
      ],
      // Not preceded by another digit group, so "4 41431 00114" never matches a scanned 7 41431 00114.
      pattern: `(?s).*(?:^|[^0-9 .-])[ .-]*(?:(?:0[ .-]?)?${ns}[ .-]?)?${mfr}[ .-]?${item}(?:[ .-]?${check})?(?:[^0-9]|$).*`,
    };
  }
  if ((digits.length === 13 || digits.length === 8) && checkDigitOk(digits)) {
    return {
      digits, format: digits.length === 13 ? "EAN-13" : "EAN-8", upc: null, display: digits,
      keys: [{ key: digits, label: "Full barcode match" }],
      pattern: `(?s).*(?:^|[^0-9])${digits}(?:[^0-9]|$).*`,
    };
  }
  return null;
}
