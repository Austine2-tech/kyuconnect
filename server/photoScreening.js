// Screening for view-once Umalaya photos. Loaded only by api/umalaya-photo.js so the heavy
// libraries never bloat the main API function.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { detectContactSharing } from '../src/lib/contactSafety.js';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MAX_INPUT_PIXELS = 40_000_000;
const OUTPUT_MAX_DIMENSION = 1280;

let sharpModule;
async function loadSharp() {
  sharpModule ??= (await import('sharp')).default;
  return sharpModule;
}

export class PhotoRejectedError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// ---- Person detection (Human: face + body, bundled models, WebAssembly, no native modules) ----
let humanPromise;
function packageDir(name) {
  // Look in node_modules folders above this file (works locally and in the Vercel bundle).
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (true) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`Package ${name} was not found.`);
    dir = parent;
  }
}

async function getHuman() {
  humanPromise ??= (async () => {
    const humanDir = packageDir('@vladmandic/human');
    const modelsDir = path.join(humanDir, 'models');
    // Human loads models over HTTP; serve the two bundled models from a private loopback server.
    const allowed = new Set(['blazeface.json', 'blazeface.bin', 'movenet-lightning.json', 'movenet-lightning.bin', 'facemesh.json', 'facemesh.bin']);
    const server = http.createServer(async (req, res) => {
      const name = path.basename(String(req.url || '').split('?')[0]);
      if (!allowed.has(name)) {
        res.statusCode = 404;
        return res.end();
      }
      try {
        res.end(await fs.readFile(path.join(modelsDir, name)));
      } catch {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    server.unref();
    const port = server.address().port;

    const { Human } = require(path.join(humanDir, 'dist', 'human.node-wasm.js'));
    const wasmDir = path.join(packageDir('@tensorflow/tfjs-backend-wasm'), 'dist') + path.sep;
    const human = new Human({
      backend: 'wasm',
      wasmPath: wasmDir,
      modelBasePath: `http://127.0.0.1:${port}/`,
      debug: false,
      async: false,
      cacheSensitivity: 0,
      face: {
        enabled: true,
        detector: { rotation: false, maxDetected: 4, minConfidence: 0.5 },
        mesh: { enabled: true }, iris: { enabled: false }, description: { enabled: false },
        emotion: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false },
      },
      body: { enabled: true, maxDetected: 4, minConfidence: 0.3 },
      hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false },
    });
    await human.load();
    await human.warmup();
    return human;
  })().catch((error) => {
    humanPromise = undefined;
    throw error;
  });
  return humanPromise;
}

export async function containsPerson(rgbBuffer, width, height) {
  const human = await getHuman();
  const tensor = human.tf.tensor3d(new Uint8Array(rgbBuffer), [height, width, 3], 'int32');
  try {
    const result = await human.detect(tensor);
    const faceScore = Math.max(0, ...result.face.map((face) => face.score || 0));
    const bodyScore = Math.max(0, ...result.body.map((body) => body.score || 0));
    return { faceScore, bodyScore, person: faceScore >= 0.6 || bodyScore >= 0.45 };
  } finally {
    tensor.dispose();
  }
}

// ---- Text detection (OCR + QR codes) ----
let ocrPromise;
async function getOcrWorker() {
  ocrPromise ??= Promise.all([import('tesseract.js'), import('@tesseract.js-data/eng')])
    .then(([{ createWorker }, { default: english }]) =>
      createWorker('eng', 1, { langPath: english.langPath, gzip: english.gzip, cacheMethod: 'none' }))
    .catch((error) => {
      ocrPromise = undefined;
      throw error;
    });
  return ocrPromise;
}

function collectWords(blocks = []) {
  const words = [];
  for (const block of blocks) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        for (const word of line.words || []) words.push(word);
      }
    }
  }
  return words;
}

export async function findContactDetails(jpegBuffer) {
  const sharp = await loadSharp();
  const worker = await getOcrWorker();
  // Two passes: the photo as it is, and a high-contrast version that makes small or faint writing easier to read.
  const enhanced = await sharp(jpegBuffer).greyscale().normalise().sharpen().resize({ width: 1600, withoutEnlargement: false }).jpeg({ quality: 90 }).toBuffer();
  const texts = [];
  for (const image of [jpegBuffer, enhanced]) {
    const result = await worker.recognize(image, {}, { blocks: true });
    // Low-confidence words are kept on purpose: a partly readable email or handle must still be caught.
    texts.push(collectWords(result.data.blocks).filter((word) => (word.confidence ?? 0) >= 10).map((word) => String(word.text || '')).join(' '));
  }
  // Writing on clothes, signs or posters is fine. Only contact details are rejected.
  for (const text of texts) {
    const reason = detectContactSharing(text);
    if (reason) return reason;
  }
  return null;
}

export async function screenPhoto(inputBuffer) {
  const sharp = await loadSharp();
  let metadata;
  try {
    metadata = await sharp(inputBuffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new PhotoRejectedError('This file could not be read as a photo.', 'unreadable');
  }
  if (!['jpeg', 'png', 'webp'].includes(metadata.format)) {
    throw new PhotoRejectedError('Use a JPG, PNG or WebP photo.', 'format');
  }

  // Strip metadata (location, camera) and normalise to a single JPEG.
  const normalized = await sharp(inputBuffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: OUTPUT_MAX_DIMENSION, height: OUTPUT_MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer();

  // QR codes.
  const raw = await sharp(normalized).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const jsQR = (await import('jsqr')).default;
  const qr = jsQR(new Uint8ClampedArray(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength), raw.info.width, raw.info.height, {
    inversionAttempts: 'attemptBoth',
  });
  if (qr) throw new PhotoRejectedError('Photos with codes or QR images are not allowed.', 'coded');

  // Phone numbers, emails, links and social handles written anywhere in the photo.
  const contactReason = await findContactDetails(normalized);
  if (contactReason) {
    throw new PhotoRejectedError('The photo shows a phone number, email, link or social media handle, so it was not sent.', 'contact');
  }

  // Person.
  const smallRaw = await sharp(normalized)
    .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const detection = await containsPerson(smallRaw.data, smallRaw.info.width, smallRaw.info.height);
  if (!detection.person) {
    throw new PhotoRejectedError('Only photos of a person (selfie or full body) are allowed.', 'no_person');
  }

  return { image: normalized, detection };
}
