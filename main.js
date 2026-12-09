const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { scanSystemFontsNode } = require('./src/font-utils.js');

let mainWindow = null;

function getCliPdfPath(argv) {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg.startsWith('-')) continue;
    const lower = arg.toLowerCase();
    if (lower.endsWith('.pdf') || lower.endsWith('.json') || lower.endsWith('.docx') || lower.endsWith('.doc')) {
      try {
        if (fs.existsSync(arg) && fs.statSync(arg).isFile()) return arg;
      } catch (e) { /* ignore */ }
    }
  }
  return null;
}

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu-action', action);
  }
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Open PDF / Word / Project...', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open') },
        { label: 'Merge PDF / Image...', accelerator: 'CmdOrCtrl+M', click: () => sendMenuAction('merge') },
        { type: 'separator' },
        { label: 'Save Project (.json)...', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save-json') },
        { label: 'Export PDF...', accelerator: 'CmdOrCtrl+E', click: () => sendMenuAction('export-pdf') },
        { label: 'Export Current Page as PNG...', click: () => sendMenuAction('export-png') },
        { type: 'separator' },
        { label: 'Print...', accelerator: 'CmdOrCtrl+P', click: () => sendMenuAction('print') },
        { type: 'separator' },
        { role: 'quit', label: 'Exit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => sendMenuAction('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => sendMenuAction('redo') },
        { type: 'separator' },
        { label: 'Find in PDF...', accelerator: 'CmdOrCtrl+F', click: () => sendMenuAction('find') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Tools',
      submenu: [
        { label: 'Split / Extract Pages...', click: () => sendMenuAction('extract-pages') },
        { label: 'Convert PDF / Images...', click: () => sendMenuAction('convert') },
        { label: 'Crop Pages...', click: () => sendMenuAction('crop') },
        { label: 'Watermarks & Page Numbers...', click: () => sendMenuAction('watermark') },
        { label: 'Fill PDF Form Fields...', click: () => sendMenuAction('forms') },
        { label: 'Legal Bates Numbering...', click: () => sendMenuAction('bates') },
        { label: 'Password Protect PDF...', click: () => sendMenuAction('security') },
        { label: 'Batch Process Multiple PDFs...', click: () => sendMenuAction('batch') },
        { label: 'Run Offline OCR on Page', click: () => sendMenuAction('ocr') },
        { label: 'Compress / Optimize PDF...', click: () => sendMenuAction('compress') },
        { type: 'separator' },
        { label: 'Document Properties & Metadata...', click: () => sendMenuAction('metadata') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => sendMenuAction('zoom-in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => sendMenuAction('zoom-out') },
        { label: 'Fit Page to Window', accelerator: 'CmdOrCtrl+0', click: () => sendMenuAction('zoom-fit') },
        { type: 'separator' },
        { label: 'Toggle Light / Dark Theme', click: () => sendMenuAction('toggle-theme') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#0f1117',
    title: 'PDF Studio — Offline Windows PDF Editor',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  const initialFile = getCliPdfPath(process.argv);
  if (initialFile) {
    mainWindow.webContents.once('did-finish-load', () => {
      try {
        const bytes = fs.readFileSync(initialFile);
        mainWindow.webContents.send('initial-file', {
          name: path.basename(initialFile),
          filePath: initialFile,
          bytes: new Uint8Array(bytes)
        });
      } catch (e) { /* ignore */ }
    });
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.handle('dialog:openFile', async (_event, options) => {
  const filters = (options && options.filters) || [
    { name: 'PDF & Word Documents', extensions: ['pdf', 'docx', 'doc'] },
    { name: 'PDF Documents', extensions: ['pdf'] },
    { name: 'Word Documents', extensions: ['docx', 'doc'] },
    { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
    { name: 'PDF Studio Projects', extensions: ['json'] },
    { name: 'All Files', extensions: ['*'] }
  ];
  const res = await dialog.showOpenDialog(mainWindow, {
    title: (options && options.title) || 'Open PDF',
    properties: ['openFile'],
    filters
  });
  if (res.canceled || !res.filePaths.length) return null;
  const filePath = res.filePaths[0];
  const buf = await fs.promises.readFile(filePath);
  return { name: path.basename(filePath), filePath, bytes: new Uint8Array(buf) };
});

ipcMain.handle('dialog:saveFile', async (_event, options) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: (options && options.title) || 'Save File',
    defaultPath: (options && options.defaultName) || 'document.pdf',
    filters: (options && options.filters) || [{ name: 'PDF Document', extensions: ['pdf'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false };
  const data = options.bytes instanceof Uint8Array ? Buffer.from(options.bytes) : Buffer.from(options.bytes);
  await fs.promises.writeFile(res.filePath, data);
  return { saved: true, filePath: res.filePath };
});

ipcMain.handle('dialog:openMultipleFiles', async (_event, options) => {
  const filters = (options && options.filters) || [
    { name: 'Images & Text', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'txt', 'md'] },
    { name: 'All Files', extensions: ['*'] }
  ];
  const res = await dialog.showOpenDialog(mainWindow, {
    title: (options && options.title) || 'Select Files to Convert',
    properties: ['openFile', 'multiSelections'],
    filters
  });
  if (res.canceled || !res.filePaths.length) return [];
  const files = [];
  for (const fp of res.filePaths) {
    const buf = await fs.promises.readFile(fp);
    files.push({ name: path.basename(fp), filePath: fp, bytes: new Uint8Array(buf) });
  }
  return files;
});

ipcMain.handle('dialog:saveMultipleToFolder', async (_event, options) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: (options && options.title) || 'Choose Output Folder',
    properties: ['openDirectory', 'createDirectory']
  });
  if (res.canceled || !res.filePaths.length) return { saved: false, count: 0 };
  const dir = res.filePaths[0];
  const files = (options && options.files) || [];
  let count = 0;
  for (const f of files) {
    const safeName = path.basename(f.name || ('file_' + (count + 1)));
    const data = f.bytes instanceof Uint8Array ? Buffer.from(f.bytes) : Buffer.from(f.bytes);
    await fs.promises.writeFile(path.join(dir, safeName), data);
    count++;
  }
  return { saved: true, dir, count };
});

let cachedSystemFonts = null;
ipcMain.handle('fonts:listSystem', async () => {
  if (!cachedSystemFonts) {
    cachedSystemFonts = scanSystemFontsNode(fs, path);
  }
  return cachedSystemFonts;
});

ipcMain.handle('ocr:recognizePage', async (_event, pngBytes) => {
  if (process.platform !== 'win32') {
    throw new Error('Built-in offline OCR is currently supported on Windows 10/11.');
  }
  if (!pngBytes || !pngBytes.length) return [];
  const runId = Date.now() + '-' + Math.random().toString(36).slice(2);
  const tmpFile = path.join(os.tmpdir(), 'pdf-studio-ocr-' + runId + '.png');
  const tmpScript = path.join(os.tmpdir(), 'pdf-studio-ocr-' + runId + '.ps1');
  const bundledScriptPath = path.join(__dirname, 'src', 'ocr-win.ps1');
  const buf = pngBytes instanceof Uint8Array ? Buffer.from(pngBytes) : Buffer.from(pngBytes);
  const scriptContent = await fs.promises.readFile(bundledScriptPath, 'utf8');
  await fs.promises.writeFile(tmpFile, buf);
  await fs.promises.writeFile(tmpScript, scriptContent, 'utf8');
  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpScript, '-ImagePath', tmpFile],
        { maxBuffer: 10 * 1024 * 1024, timeout: 60000 },
        (err, out, stderr) => {
          if (err) reject(new Error(stderr || err.message));
          else resolve(out);
        }
      );
    });
    const trimmed = String(stdout || '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
    fs.promises.unlink(tmpScript).catch(() => {});
  }
});

ipcMain.handle('convert:wordToPdf', async (_event, payload) => {
  if (process.platform !== 'win32') {
    throw new Error('Word to PDF conversion is currently supported on Windows.');
  }
  if (!payload || !payload.bytes) throw new Error('No Word file data provided.');
  const runId = Date.now() + '-' + Math.random().toString(36).slice(2);
  const ext = (payload.name && payload.name.toLowerCase().endsWith('.doc')) ? '.doc' : '.docx';
  const tmpIn = path.join(os.tmpdir(), 'pdf-studio-word-' + runId + ext);
  const tmpOut = path.join(os.tmpdir(), 'pdf-studio-word-' + runId + '.pdf');
  const tmpScript = path.join(os.tmpdir(), 'pdf-studio-word-' + runId + '.ps1');
  const bundledScriptPath = path.join(__dirname, 'src', 'word-to-pdf-win.ps1');

  const buf = payload.bytes instanceof Uint8Array ? Buffer.from(payload.bytes) : Buffer.from(payload.bytes);
  const scriptContent = await fs.promises.readFile(bundledScriptPath, 'utf8');
  await fs.promises.writeFile(tmpIn, buf);
  await fs.promises.writeFile(tmpScript, scriptContent, 'utf8');

  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpScript, '-InputPath', tmpIn, '-OutputPdfPath', tmpOut],
        { maxBuffer: 20 * 1024 * 1024, timeout: 90000 },
        (err, out, stderr) => {
          if (err) reject(new Error(stderr || err.message));
          else resolve(out);
        }
      );
    });
    const parsed = JSON.parse(String(stdout || '').trim() || '{}');
    if (parsed.mode === 'pdf' && fs.existsSync(tmpOut)) {
      const pdfBuf = await fs.promises.readFile(tmpOut);
      return { mode: 'pdf', bytes: new Uint8Array(pdfBuf) };
    }
    if (parsed.mode === 'text') {
      return { mode: 'text', text: parsed.text || '' };
    }
    throw new Error('Word conversion did not produce output.');
  } finally {
    fs.promises.unlink(tmpIn).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
    fs.promises.unlink(tmpScript).catch(() => {});
  }
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
