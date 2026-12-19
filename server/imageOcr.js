// The image libraries are loaded on first use, not at startup. sharp ships a native binary and
// tesseract.js is large; if either fails to load on the host, only photo screening should fail -
// never the whole API (signup OTP, payments, ...).
let sharpModule;
let jsQrModule;
async function loadSharp() {
  sharpModule ??= (await import('sharp')).default;
  return sharpModule;
}
async function loadJsQr() {
  jsQrModule ??= (await import('jsqr')).default;
  return jsQrModule;
}

const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_IMAGE_DIMENSION = 10_000;
const OCR_MAX_DIMENSION = 2500;

let workerPromise;
let workerReady = false;

export class InvalidImageError extends Error {}

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = Promise.all([import('tesseract.js'), import('@tesseract.js-data/eng')]).then(
      ([{ createWorker }, { default: englishData }]) => createWorker('eng', 1, {
      langPath: englishData.langPath,
      gzip: englishData.gzip,
      cacheMethod: 'none',
    })).then(async (worker) => {
      await worker.setParameters({ user_defined_dpi: '300' });
      workerReady = true;
      return worker;
    }).catch((error) => {
      workerReady = false;
      workerPromise = undefined;
      throw error;
    });
  }
  return workerPromise;
}

export async function prepareImageOcr() {
  await getOcrWorker();
}

export function isImageOcrReady() {
  return workerReady;
}

export async function inspectImage(buffer) {
  let metadata;
  try {
    metadata = await (await loadSharp())(buffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
  } catch {
    throw new InvalidImageError('The image could not be decoded.');
  }

  if (
    !['jpeg', 'png'].includes(metadata.format) ||
    !metadata.width ||
    !metadata.height ||
    metadata.width > MAX_IMAGE_DIMENSION ||
    metadata.height > MAX_IMAGE_DIMENSION ||
    metadata.width * metadata.height > MAX_IMAGE_PIXELS
  ) {
    throw new InvalidImageError('Use a JPG or PNG image within the supported dimensions.');
  }

  let normalized;
  try {
    normalized = await (await loadSharp())(buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize({
        width: OCR_MAX_DIMENSION,
        height: OCR_MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new InvalidImageError('The image could not be normalized for screening.');
  }

  const pixels = new Uint8ClampedArray(
    normalized.data.buffer,
    normalized.data.byteOffset,
    normalized.data.byteLength
  );
  const jsQR = await loadJsQr();
  const qrCode = jsQR(pixels, normalized.info.width, normalized.info.height, {
    inversionAttempts: 'attemptBoth',
  });
  const sanitizedImage = await (await loadSharp())(normalized.data, {
    raw: {
      width: normalized.info.width,
      height: normalized.info.height,
      channels: normalized.info.channels,
    },
  })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer();
  const worker = await getOcrWorker();
  const result = await worker.recognize(sanitizedImage);

  return {
    text: result.data.text.trim(),
    confidence: result.data.confidence,
    hasQrCode: Boolean(qrCode),
    contentType: 'image/jpeg',
    sourceContentType: metadata.format === 'jpeg' ? 'image/jpeg' : 'image/png',
    sanitizedImage,
  };
}
