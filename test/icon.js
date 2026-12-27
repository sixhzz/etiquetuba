// Desenha o ícone do app em src/icon.png
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false });
  await w.loadURL('about:blank');
  const url = await w.webContents.executeJavaScript(`(() => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    const box = (x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    box(16, 16, 480, 480, 104, '#08704a');
    box(126, 86, 260, 340, 26, '#fff');
    let x = 162;
    for (const [b, s] of [[20, 14], [36, 12], [14, 20], [30, 12], [12, 0]]) { box(x, 124, b, 150, 0, '#15231e'); x += b + s; }
    box(162, 306, 188, 24, 4, '#15231e');
    box(162, 350, 112, 24, 4, '#15231e');
    return c.toDataURL('image/png');
  })()`);
  fs.writeFileSync(path.join(__dirname, '../src/icon.png'), Buffer.from(url.split(',')[1], 'base64'));
  app.quit();
});
