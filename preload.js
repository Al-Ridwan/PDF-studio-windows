const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  openFile: (options) => ipcRenderer.invoke('dialog:openFile', options),
  openMultipleFiles: (options) => ipcRenderer.invoke('dialog:openMultipleFiles', options),
  saveFile: (options) => ipcRenderer.invoke('dialog:saveFile', options),
  saveMultipleToFolder: (options) => ipcRenderer.invoke('dialog:saveMultipleToFolder', options),
  listSystemFonts: () => ipcRenderer.invoke('fonts:listSystem'),
  ocrRecognizePage: (pngBytes) => ipcRenderer.invoke('ocr:recognizePage', pngBytes),
  convertWordToPdf: (payload) => ipcRenderer.invoke('convert:wordToPdf', payload),
  onMenuAction: (callback) => { ipcRenderer.on('menu-action', (_event, action) => callback(action)); },
  onInitialFile: (callback) => { ipcRenderer.on('initial-file', (_event, payload) => callback(payload)); }
});
