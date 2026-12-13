const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');

const SUPPORTED_EXTS = new Set(['.mp3', '.wav', '.aif', '.aiff', '.flac', '.m4a', '.aac', '.ogg', '.webm', '.mp4']);

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 860,
    minWidth: 1180,
    minHeight: 720,
    backgroundColor: '#111111',
    title: 'PulseDeck Pro',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Grant Web MIDI & audio permissions cleanly on macOS and Windows
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'midi' || permission === 'midiSysex' || permission === 'media') {
      callback(true);
    } else {
      callback(false);
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
}

function scanDirectoryRecursive(dirPath, outList, limit) {
  if (outList.length >= limit) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (outList.length >= limit) break;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      scanDirectoryRecursive(full, outList, limit);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) {
        outList.push({
          filePath: full,
          fileName: entry.name,
          ext: ext.replace('.', '').toUpperCase()
        });
      }
    }
  }
}

ipcMain.handle('dialog:openFiles', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar pistas de audio',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Audio DJ', extensions: ['mp3', 'wav', 'aif', 'aiff', 'flac', 'm4a', 'aac', 'ogg', 'webm', 'mp4'] },
      { name: 'Todos los archivos', extensions: ['*'] }
    ]
  });
  if (res.canceled) return [];
  return res.filePaths.map((p) => ({
    filePath: p,
    fileName: path.basename(p),
    ext: path.extname(p).replace('.', '').toUpperCase()
  }));
});

ipcMain.handle('dialog:openFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Seleccionar carpeta de música (Crate)',
    properties: ['openDirectory']
  });
  if (res.canceled || !res.filePaths.length) return { folder: null, files: [] };
  const folder = res.filePaths[0];
  const files = [];
  scanDirectoryRecursive(folder, files, 600);
  return { folder, folderName: path.basename(folder), files };
});

ipcMain.handle('fs:readAudioFile', async (event, filePath) => {
  const buf = await fs.promises.readFile(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

ipcMain.handle('fs:saveRecording', async (event, arrayBuffer, suggestedName) => {
  const recDir = path.join(app.getPath('music'), 'PulseDeck Recordings');
  try {
    await fs.promises.mkdir(recDir, { recursive: true });
    const full = path.join(recDir, suggestedName);
    await fs.promises.writeFile(full, Buffer.from(arrayBuffer));
    return { saved: true, filePath: full, fileName: suggestedName };
  } catch {
    const dlg = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar sesión grabada (WAV)',
      defaultPath: suggestedName,
      filters: [{ name: 'WAV Audio', extensions: ['wav'] }]
    });
    if (dlg.canceled || !dlg.filePath) return { saved: false };
    await fs.promises.writeFile(dlg.filePath, Buffer.from(arrayBuffer));
    return { saved: true, filePath: dlg.filePath, fileName: path.basename(dlg.filePath) };
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
