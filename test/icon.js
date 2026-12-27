// Converte src/logo.svg no ícone do app, src/icon.png
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, '../src');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false });
  await w.loadURL('about:blank');
  const svg = fs.readFileSync(path.join(src, 'logo.svg')).toString('base64');
  const url = await w.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,${svg}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    c.getContext('2d').drawImage(img, 0, 0, 512, 512);
    return c.toDataURL('image/png');
  })()`);
  fs.writeFileSync(path.join(src, 'icon.png'), Buffer.from(url.split(',')[1], 'base64'));
  app.quit();
});
