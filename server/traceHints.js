// Never called. Its only job is to let Vercel's file tracer see which packages the photo-screening
// function needs at runtime (they are loaded in ways the tracer cannot follow by itself).
export async function traceHints() {
  await import('long');
  await import('seedrandom');
  await import('node-fetch');
  await import('whatwg-url');
  await import('tesseract.js/src/index.js');
}
