const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { renderZpl } = require('./render');
const { buildSheet, paperSize } = require('./sheet');

let win;
let uiReady = false;
let pendingFiles = [];

// Arquivos abertos com duplo clique ou soltos em cima do ícone chegam como argumentos.
function filesFromArgs(argv) {
  return argv.slice(1).filter((a) => /\.(txt|zpl|prn)$/i.test(a) && fs.existsSync(a));
}

function openFiles(paths) {
  if (!uiReady) {
    pendingFiles.push(...paths);
    return;
  }
  const files = paths.map((p) => ({ name: path.basename(p), bytes: fs.readFileSync(p) }));
  if (files.length) win.webContents.send('open-files', files);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 820,
    minHeight: 600,
    backgroundColor: '#dbe8ee',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}

// Monta as folhas numa janela invisível. Impressão e PDF usam a mesma página.
async function withSheet(labels, layout, use) {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'etiquetas-'));
  const sheet = new BrowserWindow({ show: false, parent: win, webPreferences: { javascript: true } });
  try {
    // "times" repete a etiqueta nas folhas sem gravar a imagem de novo.
    const placed = labels.flatMap((l, i) => {
      fs.writeFileSync(path.join(dir, `${i}.png`), Buffer.from(l.png, 'base64'));
      return Array.from({ length: l.times || 1 }, () => ({ w: l.w, h: l.h, adjust: l.adjust, file: `${i}.png` }));
    });
    const file = path.join(dir, 'folha.html');
    fs.writeFileSync(file, buildSheet(placed, layout));
    await sheet.loadURL(pathToFileURL(file).href);
    await sheet.webContents.executeJavaScript(
      'Promise.all([...document.images].map((i) => i.decode())).then(() => true)'
    );
    return await use(sheet.webContents);
  } finally {
    sheet.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function printContents(contents, options) {
  return new Promise((resolve, reject) => {
    contents.print(options, (ok, reason) => {
      if (ok) resolve(true);
      else if (/cancel/i.test(reason)) resolve(false);
      else reject(new Error(reason || 'A impressora não respondeu.'));
    });
  });
}

const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || 'etiqueta';

ipcMain.handle('render', (_e, zpl, w, h, dpmm) => renderZpl(zpl, w, h, dpmm));

ipcMain.handle('printers', async () => {
  const list = await win.webContents.getPrintersAsync();
  return list.map((p) => ({ name: p.name, label: p.displayName || p.name }));
});

// Devolve quais etiquetas foram pra impressora, mesmo quando para no meio.
ipcMain.handle('print', async (_e, labels, { layout, printer }) => {
  // Um trabalho de impressão só aceita uma impressora e um tamanho de papel: separa por eles.
  const groups = new Map();
  labels.forEach((l, i) => {
    const exact = layout === 'exact';
    const paper = exact ? paperSize(l) : null;
    const deviceName = (exact && l.printer) || printer;
    const key = JSON.stringify([deviceName, paper]);
    if (!groups.has(key)) groups.set(key, { deviceName, paper, labels: [], indexes: [] });
    groups.get(key).labels.push(l);
    groups.get(key).indexes.push(i);
  });

  const known = new Set((await win.webContents.getPrintersAsync()).map((p) => p.name));
  for (const { deviceName } of groups.values()) {
    if (deviceName && !known.has(deviceName)) {
      return { sent: [], error: `Não achei a impressora "${deviceName}". Veja se ela está ligada ou escolha outra.` };
    }
  }

  const sent = [];
  for (const { deviceName, paper, labels: list, indexes } of groups.values()) {
    const options = {
      silent: Boolean(deviceName),
      printBackground: true,
      margins: { marginType: 'none' },
      ...(deviceName ? { deviceName } : {}),
      pageSize: paper ? { width: Math.round(paper.w * 1000), height: Math.round(paper.h * 1000) } : 'A4',
    };
    try {
      if (!(await withSheet(list, layout, (c) => printContents(c, options)))) return { sent, canceled: true };
    } catch (e) {
      return { sent, error: e.message };
    }
    sent.push(...indexes);
  }
  return { sent };
});

// Não sobrescreve nada quando salva vários arquivos numa pasta.
function freePath(dir, name, ext) {
  let file = path.join(dir, `${name}.${ext}`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${name} (${n}).${ext}`);
  return file;
}

// Cada item de "jobs" vira um arquivo: { name, labels }.
ipcMain.handle('save', async (_e, kind, jobs, layout) => {
  const write = async (job, file) => {
    const data = kind === 'png'
      ? Buffer.from(job.labels[0].png, 'base64')
      : await withSheet(job.labels, layout, (c) =>
          c.printToPDF({ preferCSSPageSize: true, printBackground: true }));
    fs.writeFileSync(file, data);
    return file;
  };
  if (jobs.length === 1) {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: `${safeName(jobs[0].name)}.${kind}`,
      filters: [{ name: kind === 'png' ? 'Imagem PNG' : 'PDF', extensions: [kind] }],
    });
    return canceled ? null : write(jobs[0], filePath);
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: `Escolha a pasta pra salvar os ${jobs.length} arquivos`,
    buttonLabel: 'Salvar aqui',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled) return null;
  let first = null;
  for (const job of jobs) {
    const file = await write(job, freePath(filePaths[0], safeName(job.name), kind));
    first = first || file;
  }
  return first;
});

ipcMain.handle('reveal', (_e, file) => shell.showItemInFolder(path.normalize(String(file))));

ipcMain.on('ui-ready', () => {
  uiReady = true;
  openFiles(pendingFiles.splice(0));
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pendingFiles = filesFromArgs(process.argv);
  app.on('second-instance', (_e, argv) => {
    if (win.isMinimized()) win.restore();
    win.focus();
    openFiles(filesFromArgs(argv));
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
