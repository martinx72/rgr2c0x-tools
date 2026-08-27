"use strict";

const MARKER_OFFSET = 0x7010;
const PALETTE_OFFSET = 0x7020;
const PALETTE_COUNT = 512;
const PALETTE_WORD_MASK = 0x01ff;
const METADATA_SHIFT = 9;
const METADATA_WORD_COUNT = 32;
const METADATA_VERSION = 1;
const PALETTE_NAME_LENGTH = 16;
const METADATA_MAGIC = "RGR";
const PROGRAMMER_ROM_NAME = "rgr-ppu-palette-programmer.nes";
const MARKER = new TextEncoder().encode("RGR-PPU-PAL-v1!\0");
const EMPHASIS_KEYS = ["none", "red", "green", "redGreen", "blue", "blueRed", "blueGreen", "all"];
const PALETTE_ASSET_DIRECTORY = "palettes";
const PRESETS = {
  "2c02": { name: "2C02", embeddedName: "2C02", file: "2C02G_U_wiki.pal", full: true, noteKey: "preset.2c02" },
  "2c07": { name: "2C07", embeddedName: "2C07", file: "2C07_wiki.pal", full: true, noteKey: "preset.2c07" },
  "2c03": { name: "2C03", embeddedName: "2C03", file: "2C03.pal", full: true, noteKey: "preset.2c03" },
  "2c05-99": { name: "2C05-99", embeddedName: "2C05-99", file: "2C05-99.pal", full: true, noteKey: "preset.2c05-99" },
  "2c04-0001": { name: "2C04-0001", embeddedName: "2C04-0001", file: "2C04-0001.pal", full: true, noteKey: "preset.2c04-0001" },
  "2c04-0002": { name: "2C04-0002", embeddedName: "2C04-0002", file: "2C04-0002.pal", full: true, noteKey: "preset.2c04-0002" },
  "2c04-0003": { name: "2C04-0003", embeddedName: "2C04-0003", file: "2C04-0003.pal", full: true, noteKey: "preset.2c04-0003" },
  "2c04-0004": { name: "2C04-0004", embeddedName: "2C04-0004", file: "2C04-0004.pal", full: true, noteKey: "preset.2c04-0004" },
  "kitrinx34": { name: "Kitrinx34", embeddedName: "KITRINX34", file: "Kitrinx34.pal", full: false, noteKey: "preset.kitrinx34" },
  "kitrinx34-high": { name: "Kitrinx34 High Saturation", embeddedName: "KITRINX34-HIGH", file: "Kitrinx34-High-Saturation.pal", full: false, noteKey: "preset.kitrinx34-high" },
  "kitrinx-usa": { name: "Kitrinx (USA)", embeddedName: "KITRINX-USA", file: "Kitrinx-USA.pal", full: false, noteKey: "preset.kitrinx-usa" },
  "kitrinx-japanese": { name: "Kitrinx (Japanese)", embeddedName: "KITRINX-JAPANESE", file: "Kitrinx-Japanese.pal", full: false, noteKey: "preset.kitrinx-japanese" }
};

let rom = null;
let romName = PROGRAMMER_ROM_NAME;
let values = [];
let originalValues = [];
let originalPaletteName = "";
let paletteNameFallback = "CUSTOM";
let selectedIndex = 0;
let reference2C02 = null;
let proofIndices = null;
let bundledProofIndices = null;
let pendingImport = null;
let localizedStatus = null;

const $ = id => document.getElementById(id);
const controls = ["pal-input", "palette-name", "save-rom", "save-pal", "save-header", "reset", "preset-select", "apply-preset"];
const tr = (key, parameters) => I18N.t(key, parameters);
const emphasisName = bank => tr(`emphasis.${EMPHASIS_KEYS[bank]}`);

function setStatus(title, detail, kind = "") {
  localizedStatus = null;
  $("status-title").textContent = title;
  $("status-detail").textContent = detail;
  $("status-dot").className = `status-dot ${kind}`;
}

function setStatusKey(titleKey, detailKey, parameters = {}, kind = "") {
  localizedStatus = { titleKey, detailKey, parameters, kind };
  $("status-title").textContent = tr(titleKey, parameters);
  $("status-detail").textContent = tr(detailKey, parameters);
  $("status-dot").className = `status-dot ${kind}`;
}

function refreshStatusLanguage() {
  if (!localizedStatus) return;
  const { titleKey, detailKey, parameters, kind } = localizedStatus;
  $("status-title").textContent = tr(titleKey, parameters);
  $("status-detail").textContent = tr(detailKey, parameters);
  $("status-dot").className = `status-dot ${kind}`;
}

function sameBytesAt(data, expected, offset) {
  return expected.every((byte, index) => data[offset + index] === byte);
}

function normalizePaletteName(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, PALETTE_NAME_LENGTH);
}

function paletteNameFromFilename(filename) {
  const prefix = String(filename || "").replace(/\.[^.]*$/, "");
  const normalized = prefix.normalize("NFKD").toUpperCase()
    .replace(/[^A-Z0-9-]+/g, " ").trim().replace(/\s+/g, " ")
    .slice(0, PALETTE_NAME_LENGTH).trimEnd();
  return normalized || "CUSTOM";
}

function setPaletteName(value, fallback = value) {
  const input = $("palette-name");
  paletteNameFallback = normalizePaletteName(fallback).trim() || "CUSTOM";
  input.value = normalizePaletteName(value);
  $("palette-name-count").textContent = `${input.value.length}/${PALETTE_NAME_LENGTH}`;
}

function effectivePaletteName() {
  return normalizePaletteName($("palette-name").value).trim() || paletteNameFallback;
}

function crc16CcittFalse(words) {
  let crc = 0xffff;
  words.forEach((sourceWord, index) => {
    const word = index >= 21 && index <= 23 ? sourceWord & PALETTE_WORD_MASK : sourceWord;
    [word >> 8, word & 0xff].forEach(byte => {
      crc ^= byte << 8;
      for (let bit = 0; bit < 8; bit++)
        crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    });
  });
  return crc;
}

function paletteWordsWithMetadata(name = effectivePaletteName()) {
  name = normalizePaletteName(name).trim();
  const words = values.map(value => value & PALETTE_WORD_MASK);
  const payload = new Uint8Array(METADATA_WORD_COUNT);
  [...METADATA_MAGIC].forEach((character, index) => { payload[index] = character.charCodeAt(0); });
  payload[3] = METADATA_VERSION;
  payload[4] = name.length;
  for (let index = 0; index < name.length; index++) payload[5 + index] = name.charCodeAt(index);
  payload.forEach((value, index) => { words[index] |= value << METADATA_SHIFT; });

  const crc = crc16CcittFalse(words);
  words[21] |= (crc >> 9) << METADATA_SHIFT;
  words[22] |= ((crc >> 2) & 0x7f) << METADATA_SHIFT;
  words[23] |= (crc & 0x03) << 14;
  return words;
}

function decodePaletteMetadata(words) {
  const payload = words.slice(0, METADATA_WORD_COUNT).map(word => (word >> METADATA_SHIFT) & 0x7f);
  if (payload.slice(0, 3).some((value, index) => value !== METADATA_MAGIC.charCodeAt(index))) return null;
  if (payload[3] !== METADATA_VERSION) throw new Error(tr("error.metadataVersion", { version: payload[3] }));
  if (payload[4] > PALETTE_NAME_LENGTH) throw new Error(tr("error.metadataNameLength", { length: payload[4] }));

  const nameBytes = payload.slice(5, 5 + payload[4]);
  if (nameBytes.some(value => !(/[A-Z0-9 -]/.test(String.fromCharCode(value)))))
    throw new Error(tr("error.metadataNameCharacters"));
  const storedCrc = (payload[21] << 9) | (payload[22] << 2) | (payload[23] >> 5);
  const calculatedCrc = crc16CcittFalse(words);
  if (storedCrc !== calculatedCrc)
    throw new Error(tr("error.metadataCrc", { stored: hex(storedCrc, 4), calculated: hex(calculatedCrc, 4) }));
  return { name: String.fromCharCode(...nameBytes), version: payload[3], crc: storedCrc };
}

function readRom(file, data, fallbackName = "") {
  if (data.length < PALETTE_OFFSET + PALETTE_COUNT * 2)
    throw new Error(tr("error.romTooSmall"));
  if (data[0] !== 0x4e || data[1] !== 0x45 || data[2] !== 0x53 || data[3] !== 0x1a)
    throw new Error(tr("error.notInes"));
  if (!sameBytesAt(data, MARKER, MARKER_OFFSET))
    throw new Error(tr("error.signature"));

  const loaded = [];
  const rawWords = [];
  for (let index = 0; index < PALETTE_COUNT; index++) {
    const offset = PALETTE_OFFSET + index * 2;
    const value = data[offset] | (data[offset + 1] << 8);
    rawWords.push(value);
    loaded.push(value & PALETTE_WORD_MASK);
  }
  const metadata = decodePaletteMetadata(rawWords);

  rom = data;
  romName = file.name || PROGRAMMER_ROM_NAME;
  values = loaded;
  originalValues = loaded.slice();
  originalPaletteName = metadata?.name || normalizePaletteName(fallbackName).trim();
  setPaletteName(originalPaletteName, originalPaletteName || "CUSTOM");
  selectedIndex = 0;
  renderBanks();
  updateInspector();
  controls.forEach(id => $(id).disabled = false);
  $("workspace").classList.remove("rom-pending");
  $("palette-area").hidden = false;
  setStatusKey("status.romLoadedTitle", "status.romLoadedDetail", { name: romName, bytes: I18N.formatNumber(data.length) }, "ready");
}

function hex(value, width) {
  return value.toString(16).toUpperCase().padStart(width, "0");
}

function channels(value) {
  return { r: (value >> 6) & 7, g: (value >> 3) & 7, b: value & 7 };
}

function rgbCss(value) {
  const { r, g, b } = channels(value);
  return `rgb(${Math.round(r * 255 / 7)}, ${Math.round(g * 255 / 7)}, ${Math.round(b * 255 / 7)})`;
}

function rgbHex(value) {
  const { r, g, b } = channels(value);
  return `#${hex(Math.round(r * 255 / 7), 2)}${hex(Math.round(g * 255 / 7), 2)}${hex(Math.round(b * 255 / 7), 2)}`;
}

function quantizeRgb(rgb) {
  const words = [];
  for (let offset = 0; offset < rgb.length; offset += 3) {
    const r = Math.round(rgb[offset] * 7 / 255);
    const g = Math.round(rgb[offset + 1] * 7 / 255);
    const b = Math.round(rgb[offset + 2] * 7 / 255);
    words.push((r << 6) | (g << 3) | b);
  }
  return words;
}

function parseTextPalette(text) {
  const normalized = text.replace(/^\uFEFF/, "").trim();
  let lines;
  let format;

  if (/^JASC-PAL(?:\r?\n)/i.test(normalized)) {
    lines = normalized.split(/\r?\n/);
    if (lines.length < 4 || !/^\d+$/.test(lines[2].trim()))
      throw new Error(tr("error.jascHeader"));
    const declared = Number(lines[2].trim());
    lines = lines.slice(3);
    format = "JASC-PAL";
    const entries = lines.filter(line => line.trim()).map(parseRgbLine);
    if (entries.length !== declared)
      throw new Error(tr("error.jascCount", { declared, actual: entries.length }));
    return { rgb: Uint8Array.from(entries.flat()), count: entries.length, format };
  }

  if (/^GIMP Palette(?:\r?\n)/i.test(normalized)) {
    lines = normalized.split(/\r?\n/).slice(1)
      .filter(line => !/^\s*(?:#|Name:|Columns:|$)/i.test(line));
    format = "GIMP GPL";
    const entries = lines.map(parseRgbLine);
    return { rgb: Uint8Array.from(entries.flat()), count: entries.length, format };
  }

  return null;
}

function parseRgbLine(line) {
  const parts = line.trim().split(/\s+/).slice(0, 3).map(Number);
  if (parts.length !== 3 || parts.some(value => !Number.isInteger(value) || value < 0 || value > 255))
    throw new Error(tr("error.invalidRgb", { line: line.slice(0, 60) }));
  return parts;
}

function parsePalette(data) {
  const prefix = new TextDecoder().decode(data.slice(0, Math.min(data.length, 64)));
  if (/^(?:\uFEFF)?(?:JASC-PAL|GIMP Palette)/i.test(prefix)) {
    const parsed = parseTextPalette(new TextDecoder().decode(data));
    if (parsed.count !== 64 && parsed.count !== 512)
      throw new Error(tr("error.paletteCount", { format: parsed.format, count: parsed.count }));
    return parsed;
  }
  if (data.length !== 192 && data.length !== 1536)
    throw new Error(tr("error.paletteFormat", { bytes: data.length }));
  return { rgb: data, count: data.length / 3, format: tr("format.rawRgb", { bytes: data.length }) };
}

function applyReferenceDelta(baseWord, referenceBase, referenceEmphasized) {
  const base = channels(baseWord);
  const normal = channels(referenceBase);
  const emphasized = channels(referenceEmphasized);
  const clamp = value => Math.max(0, Math.min(7, value));
  return (clamp(base.r + emphasized.r - normal.r) << 6) |
    (clamp(base.g + emphasized.g - normal.g) << 3) |
    clamp(base.b + emphasized.b - normal.b);
}

function expand64(base, mode) {
  if (mode === "repeat")
    return Array.from({ length: PALETTE_COUNT }, (_, index) => base[index & 0x3f]);
  if (!reference2C02)
    throw new Error(tr("error.referenceLoading"));
  return Array.from({ length: PALETTE_COUNT }, (_, index) => {
    const color = index & 0x3f;
    return applyReferenceDelta(base[color], reference2C02[color], reference2C02[index]);
  });
}

function importPalette(data, label, mode = "2c02", embeddedName = paletteNameFromFilename(label)) {
  const parsed = parsePalette(data);
  const loaded = quantizeRgb(parsed.rgb);
  values = parsed.count === 64 ? expand64(loaded, mode) : loaded;
  setPaletteName(embeddedName, embeddedName);
  selectedIndex = 0;
  renderBanks();
  updateInspector();
  const expansion = parsed.count === 64
    ? tr(mode === "repeat" ? "expansion.repeat" : "expansion.model")
    : tr("expansion.full");
  setStatusKey("status.paletteAppliedTitle", "status.paletteAppliedDetail", {
    name: label, format: parsed.format, expansion
  }, "ready");
}

function clearPendingImport() {
  pendingImport = null;
  $("import-options").hidden = true;
  $("import-name").textContent = tr("source.selected64");
}

async function fetchBytes(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function paletteAssetUrl(filename) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.pal$/.test(filename))
    throw new Error(`Invalid bundled palette filename: ${filename}`);
  return `${PALETTE_ASSET_DIRECTORY}/${filename}`;
}

function createBuiltInProof() {
  const width = 256, height = 240;
  const pixels = new Uint8Array(width * height);
  pixels.fill(0x21);
  const put = (x, y, color) => { if (x >= 0 && x < width && y >= 0 && y < height) pixels[y * width + x] = color; };
  const rect = (x, y, w, h, color) => {
    for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) put(px, py, color);
  };
  const ellipse = (cx, cy, rx, ry, color) => {
    for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++)
      if ((x * x) * ry * ry + (y * y) * rx * rx <= rx * rx * ry * ry) put(cx + x, cy + y, color);
  };
  const diamond = (cx, cy, radius, color, outline = 0x0f) => {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      const distance = Math.abs(x) + Math.abs(y);
      if (distance <= radius) put(cx + x, cy + y, distance >= radius - 1 ? outline : color);
    }
  };
  const cloud = (x, y) => {
    ellipse(x + 9, y + 7, 9, 6, 0x30); ellipse(x + 19, y + 4, 10, 8, 0x30); ellipse(x + 30, y + 8, 11, 6, 0x30);
    rect(x + 5, y + 7, 32, 7, 0x30); rect(x + 9, y + 12, 27, 3, 0x20);
  };
  const platform = (x, y, w, top, body) => {
    rect(x, y, w, 4, 0x0f); rect(x + 2, y + 1, w - 4, 3, top); rect(x + 3, y + 4, w - 6, 10, body);
    for (let px = x + 5; px < x + w - 4; px += 10) diamond(px, y + 8, 3, 0x28, body);
  };
  const plant = (x, y, stem, bloom) => {
    rect(x + 5, y - 18, 3, 18, stem); ellipse(x + 3, y - 14, 4, 3, stem); ellipse(x + 10, y - 10, 4, 3, stem);
    diamond(x + 6, y - 21, 5, bloom, 0x0f);
  };

  /* Sky, sun, and layered scenery. */
  ellipse(217, 29, 13, 13, 0x28); ellipse(217, 29, 8, 8, 0x38);
  cloud(18, 25); cloud(145, 42); cloud(199, 68);
  ellipse(49, 170, 43, 73, 0x24); ellipse(49, 160, 31, 61, 0x34);
  ellipse(112, 178, 55, 61, 0x1c); ellipse(112, 169, 38, 50, 0x2c);
  ellipse(186, 177, 49, 70, 0x19); ellipse(186, 169, 34, 57, 0x29);
  for (let x = 15; x < 238; x += 19) {
    rect(x, 137 + (x % 13), 3, 9, 0x2a);
    rect(x + 6, 151 + (x % 9), 2, 7, 0x0b);
  }

  /* Floating ledges and collectibles use deliberately different hues. */
  platform(24, 103, 47, 0x2a, 0x17); platform(101, 82, 43, 0x1a, 0x18); platform(170, 119, 49, 0x2b, 0x13);
  diamond(46, 87, 7, 0x25); diamond(122, 62, 8, 0x28); diamond(195, 99, 7, 0x2c);
  plant(78, 186, 0x1a, 0x26); plant(226, 186, 0x0b, 0x24);

  /* Original tiny explorer: visor, backpack, scarf, and two square boots. */
  rect(128, 156, 18, 24, 0x0f); rect(131, 158, 12, 16, 0x27); rect(134, 160, 9, 7, 0x30);
  rect(140, 162, 3, 3, 0x02); rect(125, 161, 5, 13, 0x12); rect(143, 169, 7, 4, 0x16);
  rect(130, 153, 14, 4, 0x28); rect(134, 150, 7, 3, 0x38); rect(130, 178, 6, 5, 0x02); rect(140, 178, 6, 5, 0x02);

  /* Grass, patterned soil, and animated-looking water bands. */
  rect(0, 184, 256, 5, 0x0f); rect(0, 185, 256, 6, 0x2a);
  for (let x = 0; x < 256; x += 8) rect(x, 185, 4, 3, x % 16 ? 0x1a : 0x3a);
  rect(0, 191, 256, 31, 0x17);
  for (let y = 194; y < 220; y += 9) for (let x = (y % 18); x < 256; x += 18) diamond(x, y, 5, 0x28, 0x07);
  rect(0, 222, 256, 18, 0x12);
  for (let x = -8; x < 256; x += 16) {
    for (let step = 0; step < 8; step++) { put(x + step, 224 + step / 2 | 0, 0x30); put(x + 8 + step, 227 - step / 2 | 0, 0x30); }
  }
  rect(0, 231, 256, 3, 0x22); rect(0, 237, 256, 3, 0x01);
  return pixels;
}

function previewBank() {
  return Number($("preview-emphasis").value) || 0;
}

function canvasSetup(canvas) {
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#111516";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return context;
}

function wordRgb(value) {
  const { r, g, b } = channels(value);
  return [r / 7, g / 7, b / 7];
}

function drawAxes(context, width, height, xMax, yMax) {
  const left = 52, right = width - 20, top = 18, bottom = height - 42;
  context.strokeStyle = "#354044";
  context.fillStyle = "#899491";
  context.font = "12px ui-monospace, monospace";
  context.lineWidth = 1;
  for (let step = 0; step <= 4; step++) {
    const x = left + (right - left) * step / 4;
    const y = bottom - (bottom - top) * step / 4;
    context.beginPath(); context.moveTo(x, top); context.lineTo(x, bottom); context.stroke();
    context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
    context.fillText((xMax * step / 4).toFixed(1), x - 9, bottom + 18);
    context.fillText((yMax * step / 4).toFixed(1), 17, y + 4);
  }
  context.fillText("CIE x", (left + right) / 2 - 18, height - 9);
  context.save(); context.translate(11, (top + bottom) / 2 + 18); context.rotate(-Math.PI / 2); context.fillText("CIE y", 0, 0); context.restore();
  return { left, right, top, bottom, map: (x, y) => [left + x / xMax * (right - left), bottom - y / yMax * (bottom - top)] };
}

function srgbChromaticity(value) {
  const linear = wordRgb(value).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = linear;
  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b;
  const sum = x + y + z;
  return sum ? [x / sum, y / sum] : null;
}

/* CIE 1931 2-degree standard observer, sampled every 5 nm.
 * Source: Colour Science / CVRL standard-observer dataset. */
const CIE_1931_2DEG = [
  [380, .001368, .000039, .006450001], [385, .002236, .000064, .01054999],
  [390, .004243, .00012, .02005001], [395, .00765, .000217, .03621],
  [400, .01431, .000396, .06785001], [405, .02319, .00064, .1102],
  [410, .04351, .00121, .2074], [415, .07763, .00218, .3713],
  [420, .13438, .004, .6456], [425, .21477, .0073, 1.0390501],
  [430, .2839, .0116, 1.3856], [435, .3285, .01684, 1.62296],
  [440, .34828, .023, 1.74706], [445, .34806, .0298, 1.7826],
  [450, .3362, .038, 1.77211], [455, .3187, .048, 1.7441],
  [460, .2908, .06, 1.6692], [465, .2511, .0739, 1.5281],
  [470, .19536, .09098, 1.28764], [475, .1421, .1126, 1.0419],
  [480, .09564, .13902, .8129501], [485, .05795001, .1693, .6162],
  [490, .03201, .20802, .46518], [495, .0147, .2586, .3533],
  [500, .0049, .323, .272], [505, .0024, .4073, .2123],
  [510, .0093, .503, .1582], [515, .0291, .6082, .1117],
  [520, .06327, .71, .07824999], [525, .1096, .7932, .05725001],
  [530, .1655, .862, .04216], [535, .2257499, .9148501, .02984],
  [540, .2904, .954, .0203], [545, .3597, .9803, .0134],
  [550, .4334499, .9949501, .008749999], [555, .5120501, 1, .005749999],
  [560, .5945, .995, .0039], [565, .6784, .9786, .002749999],
  [570, .7621, .952, .0021], [575, .8425, .9154, .0018],
  [580, .9163, .87, .001650001], [585, .9786, .8163, .0014],
  [590, 1.0263, .757, .0011], [595, 1.0567, .6949, .001],
  [600, 1.0622, .631, .0008], [605, 1.0456, .5668, .0006],
  [610, 1.0026, .503, .00034], [615, .9384, .4412, .00024],
  [620, .8544499, .381, .00019], [625, .7514, .321, .0001],
  [630, .6424, .265, .00005], [635, .5419, .217, .00003],
  [640, .4479, .175, .00002], [645, .3608, .1382, .00001],
  [650, .2835, .107, 0], [655, .2187, .0816, 0],
  [660, .1649, .061, 0], [665, .1212, .04458, 0],
  [670, .0874, .032, 0], [675, .0636, .0232, 0],
  [680, .04677, .017, 0], [685, .0329, .01192, 0],
  [690, .0227, .00821, 0], [695, .01584, .005723, 0],
  [700, .01135916, .004102, 0]
];

function spectralPoint([wavelength, ...xyz]) {
  const sum = xyz[0] + xyz[1] + xyz[2];
  return { wavelength, xy: [xyz[0] / sum, xyz[1] / sum], xyz };
}

function spectralCss(xyz) {
  let rgb = [
    3.2406 * xyz[0] - 1.5372 * xyz[1] - 0.4986 * xyz[2],
    -0.9689 * xyz[0] + 1.8758 * xyz[1] + 0.0415 * xyz[2],
    0.0557 * xyz[0] - 0.2040 * xyz[1] + 1.0570 * xyz[2]
  ].map(channel => Math.max(0, channel));
  const peak = Math.max(...rgb) || 1;
  rgb = rgb.map(channel => channel / peak).map(channel =>
    channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055
  );
  return `rgb(${rgb.map(channel => Math.round(channel * 255)).join(", ")})`;
}

function drawGamut(context, axes, primaries, color, width = 2) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  [...primaries, primaries[0]].forEach(([x, y], index) => {
    const point = axes.map(x, y);
    index ? context.lineTo(...point) : context.moveTo(...point);
  });
  context.stroke();
}

function drawCieLegend(context, axes) {
  const entries = [
    ["#8c9699", tr("cie.ntsc")],
    ["#f3b942", tr("cie.srgb")],
    ["#f1f0e8", tr("cie.palette")]
  ];
  const width = 202, height = 58;
  const left = axes.right - width - 6, top = axes.top + 6;
  context.fillStyle = "rgba(17,21,22,.9)";
  context.strokeStyle = "#465256";
  context.lineWidth = 1;
  context.beginPath(); context.roundRect(left, top, width, height, 6); context.fill(); context.stroke();
  context.font = "10px ui-sans-serif, sans-serif";
  context.textAlign = "left";
  context.textBaseline = "middle";
  entries.forEach(([color, label], index) => {
    const y = top + 12 + index * 17;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 2;
    if (index === 2) {
      context.beginPath(); context.arc(left + 12, y, 3.5, 0, Math.PI * 2); context.fill();
    } else {
      context.beginPath(); context.moveTo(left + 6, y); context.lineTo(left + 19, y); context.stroke();
    }
    context.fillStyle = "#c7cecb";
    context.fillText(label, left + 25, y);
  });
}

function drawCie(canvas, bank) {
  const context = canvasSetup(canvas);
  const axes = drawAxes(context, canvas.width, canvas.height, 0.8, 0.9);
  const locus = CIE_1931_2DEG.map(spectralPoint);
  context.lineWidth = 2.5;
  for (let index = 1; index < locus.length; index++) {
    const start = axes.map(...locus[index - 1].xy);
    const end = axes.map(...locus[index].xy);
    const gradient = context.createLinearGradient(...start, ...end);
    gradient.addColorStop(0, spectralCss(locus[index - 1].xyz));
    gradient.addColorStop(1, spectralCss(locus[index].xyz));
    context.strokeStyle = gradient;
    context.beginPath(); context.moveTo(...start); context.lineTo(...end); context.stroke();
  }
  const violet = axes.map(...locus[0].xy), red = axes.map(...locus[locus.length - 1].xy);
  const purpleGradient = context.createLinearGradient(...red, ...violet);
  purpleGradient.addColorStop(0, spectralCss(locus[locus.length - 1].xyz));
  purpleGradient.addColorStop(.5, "#ff35d3");
  purpleGradient.addColorStop(1, spectralCss(locus[0].xyz));
  context.strokeStyle = purpleGradient;
  context.beginPath(); context.moveTo(...red); context.lineTo(...violet); context.stroke();

  const labelWavelengths = new Set([460, 480, 500, 520, 540, 560, 580, 600, 620, 700]);
  const chartCenter = axes.map(1 / 3, 1 / 3);
  context.font = "9px ui-monospace, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  locus.filter(point => labelWavelengths.has(point.wavelength)).forEach(point => {
    const mapped = axes.map(...point.xy);
    const dx = mapped[0] - chartCenter[0], dy = mapped[1] - chartCenter[1];
    const length = Math.hypot(dx, dy) || 1;
    const labelX = mapped[0] + dx / length * 10, labelY = mapped[1] + dy / length * 10;
    context.fillStyle = spectralCss(point.xyz);
    context.beginPath(); context.arc(...mapped, 2.8, 0, Math.PI * 2); context.fill();
    context.fillStyle = "#c7cecb";
    context.fillText(String(point.wavelength), labelX, labelY);
  });

  drawGamut(context, axes, [[.67, .33], [.21, .71], [.14, .08]], "#8c9699", 1.6);
  drawGamut(context, axes, [[.64, .33], [.30, .60], [.15, .06]], "#f3b942", 2.2);
  for (let color = 0; color < 64; color++) {
    const value = values[bank * 64 + color];
    const xy = srgbChromaticity(value);
    if (!xy) continue;
    const [x, y] = axes.map(...xy);
    context.fillStyle = rgbCss(value);
    context.strokeStyle = "rgba(255,255,255,.45)";
    context.beginPath(); context.arc(x, y, 4.5, 0, Math.PI * 2); context.fill(); context.stroke();
  }
  drawCieLegend(context, axes);
}

function drawPhase(canvas, bank) {
  const context = canvasSetup(canvas);
  const cx = canvas.width / 2, cy = canvas.height / 2 + 4, radius = Math.min(canvas.width, canvas.height) * .39;
  context.strokeStyle = "#465256";
  context.fillStyle = "#899491";
  context.font = "12px ui-monospace, monospace";
  for (let ring = 1; ring <= 4; ring++) { context.beginPath(); context.arc(cx, cy, radius * ring / 4, 0, Math.PI * 2); context.stroke(); }
  for (let degree = 0; degree < 360; degree += 45) {
    const angle = degree * Math.PI / 180;
    context.beginPath(); context.moveTo(cx, cy); context.lineTo(cx + Math.cos(angle) * radius, cy - Math.sin(angle) * radius); context.stroke();
    context.fillText(`${degree}°`, cx + Math.cos(angle) * (radius + 20) - 11, cy - Math.sin(angle) * (radius + 20) + 4);
  }
  for (let color = 0; color < 64; color++) {
    const value = values[bank * 64 + color];
    const [r, g, b] = wordRgb(value);
    const y = .299 * r + .587 * g + .114 * b;
    const u = -.14713 * r - .28886 * g + .436 * b;
    const v = .615 * r - .51499 * g - .10001 * b;
    const x = cx + u / .65 * radius;
    const py = cy - v / .65 * radius;
    context.fillStyle = rgbCss(value);
    context.strokeStyle = "rgba(255,255,255,.4)";
    context.beginPath(); context.arc(x, py, 3 + y * 6, 0, Math.PI * 2); context.fill(); context.stroke();
  }
}

function drawSwatches(canvas, container) {
  const bounds = container.getBoundingClientRect();
  const scale = canvas.width / bounds.width;
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const context = canvasSetup(canvas);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  for (const swatch of container.children) {
    const rect = swatch.getBoundingClientRect();
    const style = getComputedStyle(swatch);
    const x = (rect.left - bounds.left) * scale;
    const y = (rect.top - bounds.top) * scale;
    const width = rect.width * scale, height = rect.height * scale;
    const radius = parseFloat(style.borderRadius) * scale;
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    context.fillStyle = style.backgroundColor;
    context.fill();
    context.lineWidth = Math.max(1, parseFloat(style.borderTopWidth) * scale);
    context.strokeStyle = style.borderTopColor;
    context.stroke();

    context.font = `${style.fontStyle} ${style.fontWeight} ${parseFloat(style.fontSize) * scale}px ${style.fontFamily}`;
    context.fillStyle = style.color;
    context.shadowColor = "rgba(0,0,0,.95)";
    context.shadowBlur = 2 * scale;
    context.shadowOffsetY = scale;
    context.fillText(swatch.textContent, x + width / 2, y + height / 2);
    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
  }
}

function renderAnalysisSwatches(container, bank) {
  container.replaceChildren();
  for (let color = 0; color < 64; color++) {
    const index = bank * 64 + color;
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.title = tr("swatch.title", { index: hex(index, 3), value: hex(values[index], 3) });
    swatch.textContent = `$${hex(color, 2)}`;
    swatch.style.backgroundColor = rgbCss(values[index]);
    container.append(swatch);
  }
}

function drawProof(canvas, bank) {
  const context = canvasSetup(canvas);
  context.imageSmoothingEnabled = false;
  if (!proofIndices) {
    context.fillStyle = "#899491";
    context.font = "18px ui-sans-serif, sans-serif";
    context.textAlign = "center";
    context.fillText(tr("preview.loadFramebuffer"), canvas.width / 2, canvas.height / 2 - 8);
    context.font = "14px ui-monospace, monospace";
    context.fillText("uint16 LE or uint8", canvas.width / 2, canvas.height / 2 + 20);
    return;
  }
  const source = document.createElement("canvas");
  source.width = 256; source.height = 240;
  const sourceContext = source.getContext("2d");
  const image = sourceContext.createImageData(256, 240);
  for (let index = 0; index < proofIndices.length; index++) {
    const { r, g, b } = channels(values[bank * 64 + (proofIndices[index] & 0x3f)]);
    image.data[index * 4] = Math.round(r * 255 / 7);
    image.data[index * 4 + 1] = Math.round(g * 255 / 7);
    image.data[index * 4 + 2] = Math.round(b * 255 / 7);
    image.data[index * 4 + 3] = 255;
  }
  sourceContext.putImageData(image, 0, 0);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
}

function renderPreview() {
  if (!values.length || $("analysis-panel").hidden) return;
  const bank = previewBank();
  drawCie($("cie-preview"), bank);
  drawPhase($("phase-preview"), bank);
  drawProof($("proof-preview"), bank);
  renderAnalysisSwatches($("swatch-preview"), bank);
}

function downloadPreview() {
  const output = document.createElement("canvas");
  output.width = 1400; output.height = 920;
  const context = output.getContext("2d");
  context.fillStyle = "#101314"; context.fillRect(0, 0, output.width, output.height);
  context.fillStyle = "#f1f0e8"; context.font = "bold 30px ui-sans-serif, sans-serif";
  context.fillText(tr("preview.heading", { name: emphasisName(previewBank()) }), 34, 46);
  context.drawImage($("cie-preview"), 25, 75, 650, 525);
  context.drawImage($("phase-preview"), 725, 75, 650, 525);
  context.drawImage($("proof-preview"), 25, 625, 360, 270);
  context.fillStyle = "#111516";
  context.fillRect(420, 625, 955, 239);
  const swatches = document.createElement("canvas");
  swatches.width = 1024;
  drawSwatches(swatches, $("swatch-preview"));
  const availableWidth = 931, availableHeight = 215;
  const scale = Math.min(availableWidth / swatches.width, availableHeight / swatches.height);
  const width = swatches.width * scale, height = swatches.height * scale;
  context.drawImage(swatches, 420 + (955 - width) / 2, 625 + (239 - height) / 2, width, height);
  output.toBlob(blob => {
    if (blob) download(blob, `rgr-palette-preview-emphasis-${previewBank()}.png`, "image/png");
  }, "image/png");
}

function renderBanks() {
  const banks = $("banks");
  banks.replaceChildren();
  for (let bank = 0; bank < 8; bank++) {
    const section = document.createElement("section");
    section.className = "bank";
    const heading = document.createElement("div");
    heading.className = "bank-title";
    const strong = document.createElement("strong");
    strong.textContent = tr("bank.heading", { name: emphasisName(bank) });
    const range = document.createElement("span");
    range.textContent = tr("bank.indices", { start: hex(bank * 64, 3), end: hex(bank * 64 + 63, 3) });
    heading.append(strong, range);
    const grid = document.createElement("div");
    grid.className = "swatches";
    for (let color = 0; color < 64; color++) {
      const index = bank * 64 + color;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.dataset.index = index;
      button.setAttribute("aria-controls", "color-dialog");
      button.setAttribute("aria-haspopup", "dialog");
      button.title = tr("swatch.title", { index: hex(index, 3), value: hex(values[index], 3) });
      button.textContent = `$${hex(color, 2)}`;
      button.style.backgroundColor = rgbCss(values[index]);
      button.addEventListener("click", () => openColorEditor(index, button));
      grid.append(button);
    }
    section.append(heading, grid);
    banks.append(section);
  }
  markSelected();
  renderPreview();
  NESLiveDemo.syncPalette();
}

function select(index) {
  selectedIndex = index;
  markSelected();
  updateInspector();
}

function positionColorEditor(anchor) {
  const dialog = $("color-dialog");
  const anchorRect = anchor.getBoundingClientRect();
  const dialogRect = dialog.getBoundingClientRect();
  const margin = 12;
  const gap = 12;
  const maxLeft = Math.max(margin, window.innerWidth - dialogRect.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - dialogRect.height - margin);

  let left = anchorRect.right + gap;
  let sidePosition = true;
  if (left + dialogRect.width > window.innerWidth - margin) {
    left = anchorRect.left - dialogRect.width - gap;
  }
  if (left < margin) {
    sidePosition = false;
    left = Math.min(maxLeft, Math.max(margin, anchorRect.left + anchorRect.width / 2 - dialogRect.width / 2));
  }

  let top = Math.min(maxTop, Math.max(margin, anchorRect.top - 28));
  if (!sidePosition) {
    top = anchorRect.bottom + gap;
    if (top + dialogRect.height > window.innerHeight - margin)
      top = anchorRect.top - dialogRect.height - gap;
    top = Math.min(maxTop, Math.max(margin, top));
  }

  dialog.style.left = `${Math.round(left)}px`;
  dialog.style.top = `${Math.round(top)}px`;
}

function openColorEditor(index, anchor) {
  select(index);
  const dialog = $("color-dialog");
  if (!dialog.open) dialog.show();
  positionColorEditor(anchor);
}

function markSelected() {
  document.querySelectorAll(".swatch.selected").forEach(el => el.classList.remove("selected"));
  document.querySelectorAll(`.swatch[data-index="${selectedIndex}"]`).forEach(el => el.classList.add("selected"));
}

function updateInspector() {
  const value = values[selectedIndex];
  const { r, g, b } = channels(value);
  $("selected-preview").style.backgroundColor = rgbCss(value);
  $("selected-index").textContent = `0x${hex(selectedIndex, 3)}`;
  $("selected-nes").textContent = `$${hex(selectedIndex & 0x3f, 2)}`;
  $("selected-emphasis").textContent = emphasisName(selectedIndex >> 6);
  $("word-input").value = `0x${hex(value, 3)}`;
  $("color-input").value = rgbHex(value);
  [["red", r], ["green", g], ["blue", b]].forEach(([name, level]) => {
    $(name).value = level;
    $(`${name}-output`).value = level;
  });
}

function setValue(value) {
  value = Math.max(0, Math.min(0x1ff, value | 0));
  values[selectedIndex] = value;
  document.querySelectorAll(`.swatch[data-index="${selectedIndex}"]`).forEach(swatch => {
    swatch.style.backgroundColor = rgbCss(value);
    swatch.title = tr("swatch.title", { index: hex(selectedIndex, 3), value: hex(value, 3) });
  });
  updateInspector();
  renderPreview();
  NESLiveDemo.syncPalette();
  setStatusKey("status.unsavedTitle", "status.unsavedDetail", { name: romName }, "ready");
}

function updateChannel(name, level) {
  const current = channels(values[selectedIndex]);
  current[name] = Number(level);
  setValue((current.r << 6) | (current.g << 3) | current.b);
}

function download(data, filename, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function patchedRom() {
  const output = rom.slice();
  paletteWordsWithMetadata().forEach((value, index) => {
    const offset = PALETTE_OFFSET + index * 2;
    output[offset] = value & 0xff;
    output[offset + 1] = value >> 8;
  });
  return output;
}

function paletteBytes() {
  const output = new Uint8Array(PALETTE_COUNT * 3);
  values.forEach((value, index) => {
    const { r, g, b } = channels(value);
    output[index * 3] = Math.round(r * 255 / 7);
    output[index * 3 + 1] = Math.round(g * 255 / 7);
    output[index * 3 + 2] = Math.round(b * 255 / 7);
  });
  return output;
}

function headerText() {
  const name = effectivePaletteName();
  const words = paletteWordsWithMetadata(name);
  const lines = [
    "#ifndef PALETTE_DATA_H", "#define PALETTE_DATA_H", "",
    "/* Generated by RGR FPGA PPU Palette Editor.",
    ` * Embedded palette name: ${name}`,
    " * Bits 8..0: RGB333; bits 15..9: RGR metadata in words 0..31.",
    " */",
    "static const uint16_t palette[512] = {"
  ];
  for (let row = 0; row < 64; row++) {
    const start = row * 8;
    const entries = words.slice(start, start + 8).map(value => `0x${hex(value, 4)}`).join(", ");
    lines.push(`    ${entries}${row === 63 ? " " : ","} /* ${hex(start, 3)} */`);
  }
  lines.push("};", "", "#endif", "");
  return lines.join("\n");
}

$("rom-input").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    readRom(file, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    setStatus(tr("status.romRejected"), error.message, "error");
  } finally {
    event.target.value = "";
  }
});

$("pal-input").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const parsed = parsePalette(data);
    if (parsed.count === 64) {
      pendingImport = { data, label: file.name };
      $("import-name").textContent = file.name;
      $("import-options").hidden = false;
      setStatusKey("status.paletteReadyTitle", "status.paletteReadyDetail");
    } else {
      clearPendingImport();
      importPalette(data, file.name);
    }
  } catch (error) {
    clearPendingImport();
    setStatus(tr("status.paletteRejected"), error.message, "error");
  } finally {
    event.target.value = "";
  }
});

$("apply-import").addEventListener("click", () => {
  if (!pendingImport) return;
  const { data, label } = pendingImport;
  try {
    importPalette(data, label, $("emphasis-mode").value);
    clearPendingImport();
  } catch (error) {
    setStatus(tr("status.paletteRejected"), error.message, "error");
  }
});

$("cancel-import").addEventListener("click", () => {
  clearPendingImport();
  setStatusKey("status.importCancelledTitle", "status.importCancelledDetail", {}, "ready");
});

$("preset-select").addEventListener("change", event => {
  $("preset-note").textContent = tr(PRESETS[event.target.value].noteKey);
});

$("apply-preset").addEventListener("click", async () => {
  const preset = PRESETS[$("preset-select").value];
  clearPendingImport();
  $("apply-preset").disabled = true;
  setStatus(tr("status.loadingPreset"), `${preset.name}…`);
  try {
    importPalette(await fetchBytes(paletteAssetUrl(preset.file)), preset.name, "2c02", preset.embeddedName);
  } catch (error) {
    setStatus(tr("status.presetUnavailable"), error.message, "error");
  } finally {
    $("apply-preset").disabled = !rom;
  }
});

$("save-rom").addEventListener("click", () => {
  const name = PROGRAMMER_ROM_NAME;
  download(patchedRom(), name, "application/octet-stream");
  setStatusKey("status.romDownloadedTitle", "status.romDownloadedDetail", { name }, "ready");
});
$("save-pal").addEventListener("click", () => download(paletteBytes(), "rgr-ppu-512.pal", "application/octet-stream"));
$("save-header").addEventListener("click", () => download(headerText(), "palette_data.h", "text/plain"));
$("reset").addEventListener("click", () => {
  values = originalValues.slice();
  setPaletteName(originalPaletteName, originalPaletteName || "CUSTOM");
  renderBanks();
  updateInspector();
  setStatusKey("status.paletteResetTitle", "status.paletteResetDetail", { name: romName }, "ready");
});

$("word-input").addEventListener("change", event => {
  const text = event.target.value.trim();
  const value = /^(?:0x)?[0-9a-f]{1,3}$/i.test(text) ? parseInt(text.replace(/^0x/i, ""), 16) : NaN;
  if (Number.isNaN(value) || value > 0x1ff) updateInspector(); else setValue(value);
});
$("palette-name").addEventListener("input", event => {
  const normalized = normalizePaletteName(event.target.value);
  if (event.target.value !== normalized) event.target.value = normalized;
  $("palette-name-count").textContent = `${normalized.length}/${PALETTE_NAME_LENGTH}`;
  if (rom) setStatusKey("status.unsavedTitle", "status.unsavedDetail", { name: romName }, "ready");
});
$("color-input").addEventListener("input", event => {
  const rgb = event.target.value.match(/[0-9a-f]{2}/gi).map(part => parseInt(part, 16));
  setValue((Math.round(rgb[0] * 7 / 255) << 6) | (Math.round(rgb[1] * 7 / 255) << 3) | Math.round(rgb[2] * 7 / 255));
});
[["red", "r"], ["green", "g"], ["blue", "b"]].forEach(([id, channel]) => {
  $(id).addEventListener("input", event => updateChannel(channel, event.target.value));
});

$("color-dialog-close").addEventListener("click", () => $("color-dialog").close());
$("color-dialog").addEventListener("click", event => {
  if (event.target === $("color-dialog")) $("color-dialog").close();
});

let colorDialogDrag = null;
$("color-dialog-title").parentElement.addEventListener("pointerdown", event => {
  if (event.target.closest("button")) return;
  const dialog = $("color-dialog");
  const rect = dialog.getBoundingClientRect();
  colorDialogDrag = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
  event.currentTarget.setPointerCapture(event.pointerId);
  event.preventDefault();
});
$("color-dialog-title").parentElement.addEventListener("pointermove", event => {
  if (!colorDialogDrag || colorDialogDrag.pointerId !== event.pointerId) return;
  const dialog = $("color-dialog");
  const rect = dialog.getBoundingClientRect();
  const margin = 8;
  const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
  const left = Math.min(maxLeft, Math.max(margin, event.clientX - colorDialogDrag.offsetX));
  const top = Math.min(maxTop, Math.max(margin, event.clientY - colorDialogDrag.offsetY));
  dialog.style.left = `${Math.round(left)}px`;
  dialog.style.top = `${Math.round(top)}px`;
});
function stopColorDialogDrag(event) {
  if (colorDialogDrag?.pointerId === event.pointerId) colorDialogDrag = null;
}
$("color-dialog-title").parentElement.addEventListener("pointerup", stopColorDialogDrag);
$("color-dialog-title").parentElement.addEventListener("pointercancel", stopColorDialogDrag);
$("color-dialog-title").parentElement.addEventListener("lostpointercapture", stopColorDialogDrag);

function activateView(tab) {
  document.querySelectorAll(".view-tab").forEach(button => {
    const active = button === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
    $(button.dataset.panel).hidden = !active;
  });
  if (tab.dataset.panel === "analysis-panel") renderPreview();
  NESLiveDemo.setActive(tab.dataset.panel === "live-panel");
}

document.querySelectorAll(".view-tab").forEach(tab => {
  tab.addEventListener("click", () => activateView(tab));
  tab.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tabs = Array.from(document.querySelectorAll(".view-tab"));
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(tabs.indexOf(tab) + direction + tabs.length) % tabs.length];
    next.focus(); activateView(next); event.preventDefault();
  });
});

$("preview-emphasis").addEventListener("change", renderPreview);
$("download-preview").addEventListener("click", downloadPreview);
$("clear-proof").addEventListener("click", () => {
  proofIndices = bundledProofIndices ? bundledProofIndices.slice() : createBuiltInProof();
  $("clear-proof").disabled = true;
  $("proof-input").value = "";
  renderPreview();
  setStatusKey("status.proofRestoredTitle", "status.proofRestoredDetail", {}, "ready");
});
$("proof-input").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (data.length === 256 * 240) {
      proofIndices = data.slice();
    } else if (data.length === 256 * 240 * 2) {
      proofIndices = new Uint8Array(256 * 240);
      for (let index = 0; index < proofIndices.length; index++)
        proofIndices[index] = (data[index * 2] | (data[index * 2 + 1] << 8)) & 0x3f;
    } else {
      throw new Error(tr("error.framebufferSize", { bytes: data.length }));
    }
    $("clear-proof").disabled = false;
    renderPreview();
    setStatusKey("status.proofLoadedTitle", "status.proofLoadedDetail", { name: file.name }, "ready");
  } catch (error) {
    setStatus(tr("status.framebufferRejected"), error.message, "error");
    event.target.value = "";
  }
});

async function initialize() {
  const [referenceResult, romResult, proofResult] = await Promise.allSettled([
    fetchBytes(paletteAssetUrl("2C02G_U_wiki.pal")),
    fetchBytes(PROGRAMMER_ROM_NAME),
    fetchBytes("palette-proof.bin")
  ]);

  if (referenceResult.status === "fulfilled") {
    const parsed = parsePalette(referenceResult.value);
    if (parsed.count === 512) reference2C02 = quantizeRgb(parsed.rgb);
  }

  if (proofResult.status === "fulfilled" &&
      proofResult.value.length === 256 * 240 &&
      proofResult.value.every(index => index < 64)) {
    bundledProofIndices = proofResult.value.slice();
    proofIndices = bundledProofIndices.slice();
  }

  if (romResult.status === "fulfilled") {
    try {
      readRom({ name: PROGRAMMER_ROM_NAME }, romResult.value, PRESETS["2c02"].embeddedName);
      return;
    } catch (error) {
      setStatus(tr("status.hostedRomRejected"), error.message, "error");
    }
  } else {
    setStatusKey("status.romLoadFailedTitle", "status.romLoadFailedDetail", {}, "error");
  }
  $("rom-fallback").open = true;
}

function refreshLocalizedUi() {
  const preset = PRESETS[$("preset-select").value];
  if (preset) $("preset-note").textContent = tr(preset.noteKey);
  if (!pendingImport) $("import-name").textContent = tr("source.selected64");
  if (values.length) {
    renderBanks();
    updateInspector();
  }
  refreshStatusLanguage();
}

window.addEventListener("i18nchange", refreshLocalizedUi);

async function start() {
  proofIndices = createBuiltInProof();
  await I18N.init();
  NESLiveDemo.init({ getPalette: () => values });
  setStatusKey("status.loadingTitle", "status.loadingDetail");
  await initialize();
}

start().catch(error => {
  console.error(error);
  setStatus(tr("status.initializationFailed"), error.message, "error");
});
