// Converte ZPL em PNG numa thread separada, pra janela não travar com arquivos grandes.
const { Worker } = require('node:worker_threads');
const path = require('node:path');

const TIMEOUT_MS = 90_000;
let worker = null;
let nextId = 1;
const pending = new Map();

function reset(message) {
  const dead = worker;
  worker = null;
  for (const job of pending.values()) {
    clearTimeout(job.timer);
    job.reject(new Error(message));
  }
  pending.clear();
  if (dead) dead.terminate();
}

function getWorker() {
  if (worker) return worker;
  const w = new Worker(path.join(__dirname, 'render-worker.js'));
  w.on('message', ({ id, labels, error }) => {
    const job = pending.get(id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(id);
    if (error) job.reject(new Error(error));
    else job.resolve(labels);
  });
  const died = () => {
    if (worker === w) reset('O conversor parou ao ler este arquivo.');
  };
  w.on('error', died);
  w.on('exit', died);
  worker = w;
  return w;
}

function renderZpl(zpl, widthMm, heightMm, dpmm) {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const id = nextId++;
    const timer = setTimeout(() => reset('O arquivo demorou demais pra converter.'), TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, zpl, widthMm, heightMm, dpmm });
  });
}

module.exports = { renderZpl };
