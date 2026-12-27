// Abre o app empacotado com um TXT (como soltar o arquivo no ícone) e confere a tela.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'etq-'));
const txt = path.join(dir, 'teste.txt');
fs.writeFileSync(txt, '^XA^PW800^LL400^FO40,40^A0N,60,60^FDTeste^FS\n^PQ7\n^XZ');
const exe = process.argv[2] || path.join(__dirname, '../dist/win-unpacked/Etiquetuba.exe');
const child = spawn(exe, [`--user-data-dir=${path.join(dir, 'perfil')}`, '--remote-debugging-port=9334', txt]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function evaluate(url, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
    ws.onmessage = (e) => { resolve(JSON.parse(e.data).result.result.value); ws.close(); };
    ws.onerror = reject;
  });
}

(async () => {
  let text = '';
  for (let i = 0; i < 80 && !text.includes('Imprimir 7x'); i++) {
    await sleep(250);
    try {
      const [page] = await (await fetch('http://127.0.0.1:9334/json')).json();
      text = (await evaluate(page.webSocketDebuggerUrl, "document.getElementById('work').innerText")) || '';
    } catch { /* ainda abrindo */ }
  }
  child.kill();
  const ok = text.includes('Imprimir 7x');
  console.log(ok ? 'OK' : 'FALHOU', JSON.stringify(text));
  process.exit(ok ? 0 : 1);
})();
