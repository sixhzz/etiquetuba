// Abre o app de verdade, solta arquivos nele e confere telas, PDFs e imagens em test/out.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');

const out = path.join(__dirname, 'out');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'perfil'));
let saveAs;
let suggested;
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [out] });
dialog.showSaveDialog = async (_w, o) => (suggested = o.defaultPath) && ({ canceled: false, filePath: path.join(out, saveAs) });
require('../src/main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    await sleep(2500);
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.on('console-message', (e) => console.log('console:', e.message));
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => { await sleep(400); fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG()); };
    const until = async (code) => {
      for (let i = 0; i < 150; i++) { if (await js(code)) return; await sleep(200); }
      throw new Error(`esperou demais: ${code}`);
    };
    const ready = "!document.getElementById('count').textContent.includes('Convertendo')";
    const count = () => js("document.querySelectorAll('figure').length");
    const drop = (list) => js(`(() => { const d = new DataTransfer();
      for (const [n, b] of ${JSON.stringify(list)}) d.items.add(new File([new Uint8Array(b)], n));
      dispatchEvent(new DragEvent('drop', { dataTransfer: d, cancelable: true })); })()`);
    const savePdf = async (layout, name) => {
      saveAs = name;
      await js(`document.getElementById('layout').value = '${layout}'; document.getElementById('toast').className = ''; document.getElementById('pdf').click()`);
      await until("document.getElementById('toast').className !== ''");
      console.log(name, await js("document.getElementById('toast').textContent"));
    };

    await shot('1-inicio.png');
    await js("document.getElementById('example').click()");
    await sleep(300);
    await until(ready);
    assert.equal(await count(), 1);
    await savePdf('exact', 'exemplo.pdf');
    assert.equal(suggested, 'Exemplo - imprimir 5x.pdf');
    await shot('2-exemplo.png');

    const two = '^XA^PW800^LL400^FO40,40^A0N,60,60^FDPrimeira^FS^FO40,150^BY3^BCN,120,Y^FDABC123^FS\n^PQ3,0,1,Y\n^XZ\n^XA^FO40,40^A0N,60,60^FDSegunda^FS\n^PQ12\n^XZ';
    await drop([
      ['duas.txt', [...Buffer.from(two)]],
      ['latin1.zpl', [...Buffer.from('^XA^CI28^FO40,40^A0N,60,60^FDSão João^FS^XZ', 'latin1')]],
      ['lista.txt', [...Buffer.from('leite, pão')]],
    ]);
    await sleep(500);
    await until(ready);
    assert.equal(await count(), 4);
    assert.deepEqual(await js("[...document.querySelectorAll('.qty')].map((q) => q.textContent)"),
      ['Imprimir 5x', 'Imprimir 3x', 'Imprimir 12x', 'Imprimir 1x']);
    assert.equal(await js("document.getElementById('print').textContent"), 'Imprimir tudo (21)');
    assert.equal(await js("document.querySelectorAll('.error').length"), 1);
    await shot('3-varias.png');

    await savePdf('exact', '');
    for (const n of ['Exemplo - imprimir 5x', 'duas - imprimir 3x', 'duas - imprimir 12x', 'latin1 - imprimir 1x']) {
      assert.ok(fs.existsSync(path.join(out, n + '.pdf')), n);
    }
    // Troca só o destino final: mesma montagem de folha usada na impressão, com as repetições.
    const proto = Object.getPrototypeOf(win.webContents);
    for (const layout of ['exact', 'a4-1', 'a4-4']) {
      const jobs = [];
      const original = proto.print;
      proto.print = function (options, done) {
        this.printToPDF({ preferCSSPageSize: true, printBackground: true }).then((pdf) => {
          fs.writeFileSync(path.join(out, `impressao-${layout}-${jobs.push(options)}.pdf`), pdf);
          done(true, '');
        });
      };
      await js(`document.getElementById('layout').value = '${layout}'; document.getElementById('toast').className = ''; document.getElementById('print').click()`);
      // Da segunda vez em diante, tudo já está marcado como impresso.
      await until("document.getElementById('toast').className !== '' || document.getElementById('ask').open");
      assert.equal(await js("document.getElementById('ask').open"), layout !== 'exact');
      if (layout !== 'exact') await js("[...document.querySelectorAll('#ask button')].at(-1).click()");
      await until("document.getElementById('toast').className !== ''");
      proto.print = original;
      console.log('print', layout, await js("document.getElementById('toast').textContent"), JSON.stringify(jobs));
    }
    await js("document.getElementById('toast').className = ''; document.getElementById('png').click()");
    await until("document.getElementById('toast').className !== ''");
    assert.ok(fs.existsSync(path.join(out, 'duas 2 - imprimir 12x.png')));

    // Duas etiquetas de tamanhos diferentes no mesmo arquivo, e troca manual do tamanho.
    await js("document.getElementById('clear').click()");
    const mixed = '^XA^PW800^LL1200^FO40,40^A0N,60,60^FDGrande^FS^PQ2^XZ\n^XA^PW480^LL320^FO20,20^A0N,50,50^FDPequena^FS^PQ4^XZ';
    await drop([['misturado.txt', [...Buffer.from(mixed)]]]);
    await sleep(500);
    await until(ready);
    const cards = () => js("[...document.querySelectorAll('figure')].map((f) => f.querySelector('span').textContent + ' ' + f.querySelector('.qty').textContent + ' ' + f.querySelector('img').naturalWidth + 'x' + f.querySelector('img').naturalHeight)");
    assert.deepEqual(await cards(), ['10 × 15 cm Imprimir 2x 800x1200', '6 × 4 cm Imprimir 4x 480x320']);
    await shot('5-tamanhos.png');
    await js("(() => { const s = document.querySelector('.size'); s.value = '100x50'; s.dispatchEvent(new Event('change')); })()");
    await sleep(500);
    await until(ready);
    assert.deepEqual(await cards(), ['10 × 5 cm Imprimir 2x 800x400', '10 × 5 cm Imprimir 4x 800x400']);

    // PQ 30 no arquivo, mas a pessoa quer 15, imprimindo só uma das etiquetas.
    await js("document.getElementById('clear').click()");
    const thirty = '^XA^PW800^LL400^FO40,40^A0N,60,60^FDTrinta^FS^PQ30^XZ\n^XA^FO40,40^A0N,60,60^FDOutra^FS^PQ8^XZ';
    await drop([['trinta.txt', [...Buffer.from(thirty)]]]);
    await sleep(500);
    await until(ready);
    const qtys = () => js("[...document.querySelectorAll('.qty')].map((q) => q.textContent)");
    await js("(() => { const i = document.querySelector('.stepper input'); i.value = '15'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()");
    assert.deepEqual(await qtys(), ['Imprimir 15x', 'Imprimir 8x']);
    assert.equal(await js("document.querySelector('.pq').textContent"), 'No arquivo (PQ): 30');
    assert.equal(await js("document.getElementById('print').textContent"), 'Imprimir tudo (23)');
    await shot('6-quantidade.png');
    let pages;
    const realPrint = proto.print;
    proto.print = function (_options, done) {
      this.executeJavaScript('document.images.length').then((n) => { pages = n; done(true, ''); });
    };
    await js("document.getElementById('layout').value = 'exact'; document.getElementById('toast').className = ''; document.querySelector('.qty').click()");
    await until("document.getElementById('toast').className !== ''");
    proto.print = realPrint;
    assert.equal(pages, 15);
    // Mudar o tamanho mantém a quantidade escolhida e não traz de volta a etiqueta tirada.
    await js("[...document.querySelectorAll('figcaption button')].at(-1).click()");
    await js("(() => { const s = document.querySelector('.size'); s.value = '60x40'; s.dispatchEvent(new Event('change')); })()");
    await sleep(500);
    await until(ready);
    assert.deepEqual(await qtys(), ['Imprimir 15x']);
    await js("document.querySelector('.stepper button').click()");
    assert.deepEqual(await qtys(), ['Imprimir 14x']);
    await savePdf('exact', 'quatorze.pdf');
    assert.equal(suggested, 'trinta - imprimir 14x.pdf');
    await js("(() => { const r = document.getElementById('repeat'); r.value = 'one'; r.dispatchEvent(new Event('change')); })()");
    assert.deepEqual(await qtys(), ['Imprimir 1x']);

    // Tamanhos salvos, uma impressora pra cada um e ajuste fino.
    proto.getPrintersAsync = async () => [{ name: 'Rolo A' }, { name: 'Rolo B' }];
    const click = (sel) => js(`document.querySelector('${sel}').click()`);
    await js(`(() => { document.getElementById('clear').click();
      const r = document.getElementById('repeat'); r.value = 'file'; r.dispatchEvent(new Event('change'));
      for (const n of ['Rolo A', 'Rolo B']) document.getElementById('printer').append(new Option(n, n)); })()`);
    await drop([['misturado.txt', [...Buffer.from(mixed)]]]);
    await sleep(500);
    await until(ready);
    await click('#small');
    assert.equal(await js("document.getElementById('setup').open"), true);
    const fill = (values) => js(`for (const [n, v] of Object.entries(${JSON.stringify(values)})) {
      const i = document.querySelector('[name="' + n + '"]'); i.value = v; i.dispatchEvent(new Event('input')); }`);
    await fill({ 'big-w': 101 });
    await click('#setup .primary');
    assert.equal(await js("document.getElementById('setup').open"), true, 'medida pela metade não salva');
    await fill({ 'big-w': 101, 'big-h': 150, 'big-printer': 'Rolo A', 'small-w': 60, 'small-h': 40, 'small-printer': 'Rolo B',
      'small-dx': 3, 'small-dy': -2, 'small-scale': 90, 'small-rotate': '90' });
    await shot('7-ajustes.png');
    await click('#setup .primary');
    await sleep(300);
    await until(ready);
    const sizes = () => js("[...document.querySelectorAll('figure span')].map((s) => s.textContent)");
    assert.deepEqual(await sizes(), ['10 × 15 cm · Grande', '6 × 4 cm · Pequena']);

    let jobs = [];
    let failOn = 0;
    proto.print = function (options, done) {
      if (jobs.push({ options }) === failOn) return done(false, 'sem papel');
      const job = jobs.at(-1);
      this.executeJavaScript("[document.images.length, document.images[0].getAttribute('style')]")
        .then(async (v) => {
          job.sheet = v;
          fs.writeFileSync(path.join(out, 'ajuste-' + options.deviceName + '.pdf'), await this.printToPDF({ preferCSSPageSize: true }));
          done(true, '');
        });
    };
    const clearToast = () => js("document.getElementById('toast').className = ''");
    const toasted = () => until("document.getElementById('toast').className !== ''");
    const marks = () => js("[...document.querySelectorAll('figure')].map((f) => f.querySelector('.done')?.textContent || '')");

    // A segunda impressora falha: só a primeira fica marcada, e depois saem só as que faltam.
    failOn = 2;
    await clearToast();
    await click('#print');
    await toasted();
    console.log(await js("document.getElementById('toast').textContent"));
    assert.deepEqual(await marks(), ['✓ Impressa 2x', '']);
    failOn = 0;
    jobs = [];
    await clearToast();
    await click('#print');
    await until("document.getElementById('ask').open");
    await shot('8-pergunta.png');
    await js("[...document.querySelectorAll('#ask button')].at(-1).click()");
    await toasted();
    assert.deepEqual(await marks(), ['✓ Impressa 2x', '✓ Impressa 4x']);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].options.deviceName, 'Rolo B');
    assert.deepEqual(jobs[0].options.pageSize, { width: 40000, height: 60000 });
    assert.deepEqual(jobs[0].sheet, [4, 'left:-4mm;top:10mm;width:54mm;height:36mm;transform:rotate(90deg)']);
    await shot('9-impressa.png');

    // Imprimir de novo só uma soma na marca, e a marca fica mesmo trocando o tamanho.
    jobs = [];
    await clearToast();
    await click('.qty');
    await toasted();
    assert.equal(jobs[0].options.deviceName, 'Rolo A');
    assert.deepEqual(jobs[0].options.pageSize, { width: 100000, height: 150000 });
    await click('#small');
    await sleep(500);
    await until(ready);
    assert.deepEqual(await sizes(), ['6 × 4 cm · Pequena', '6 × 4 cm · Pequena']);
    assert.deepEqual(await marks(), ['✓ Impressa 4x', '✓ Impressa 4x']);

    // Mais de 100 pergunta; cancelar não imprime. 100 passa direto.
    const setQty = (n) => js(`(() => { const i = document.querySelector('.stepper input'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`);
    jobs = [];
    await setQty(101);
    await click('.qty');
    await until("document.getElementById('ask').open");
    await click('#ask button');
    await sleep(300);
    assert.equal(jobs.length, 0);
    await setQty(100);
    await clearToast();
    await click('.qty');
    await toasted();
    assert.equal(jobs[0].sheet[0], 100);

    // Impressora que sumiu: avisa e não manda nada.
    proto.getPrintersAsync = async () => [{ name: 'Rolo A' }];
    jobs = [];
    await clearToast();
    await click('.qty');
    await toasted();
    assert.match(await js("document.getElementById('toast').textContent"), /Não achei a impressora "Rolo B"/);
    assert.equal(jobs.length, 0);

    // O que foi salvo volta ao abrir de novo; apagar as medidas volta pro automático.
    win.webContents.reload();
    await sleep(2000);
    assert.equal(await js("document.getElementById('size').value"), 'small');
    await click('#example');
    await sleep(500);
    await until(ready);
    assert.deepEqual(await sizes(), ['6 × 4 cm · Pequena']);
    await click('#adjust');
    await fill({ 'small-w': '', 'small-h': '' });
    await click('#setup .primary');
    await sleep(500);
    await until(ready);
    assert.equal(await js("document.getElementById('size').value"), 'auto');
    assert.deepEqual(await sizes(), ['10 × 15 cm · Grande']);

    win.setSize(820, 600);
    await sleep(400);
    await shot('4-pequena.png');
    console.log('OK');
    app.exit(0);
  } catch (e) {
    console.error('FALHOU', e);
    app.exit(1);
  }
});
