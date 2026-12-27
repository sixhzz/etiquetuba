const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  render: (zpl, w, h, dpmm) => ipcRenderer.invoke('render', zpl, w, h, dpmm),
  printers: () => ipcRenderer.invoke('printers'),
  print: (labels, options) => ipcRenderer.invoke('print', labels, options),
  save: (kind, jobs, layout) => ipcRenderer.invoke('save', kind, jobs, layout),
  reveal: (file) => ipcRenderer.invoke('reveal', file),
  onOpenFiles: (cb) => {
    ipcRenderer.on('open-files', (_e, files) => cb(files));
    ipcRenderer.send('ui-ready');
  },
});
