const { parentPort } = require('node:worker_threads');
const fs = require('node:fs');
const { init, zplToBase64MultipleAsync } = require('zpl-renderer-js/external');

const ready = init({ wasmBytes: fs.readFileSync(require.resolve('zpl-renderer-js/wasm')) });

parentPort.on('message', async ({ id, zpl, widthMm, heightMm, dpmm }) => {
  try {
    await ready;
    const labels = await zplToBase64MultipleAsync(zpl, widthMm, heightMm, dpmm, {});
    parentPort.postMessage({ id, labels });
  } catch (err) {
    parentPort.postMessage({ id, error: String((err && err.message) || err) });
  }
});
