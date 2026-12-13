const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pulseDeckNative', {
  isElectron: true,
  platform: process.platform,
  openAudioFiles: () => ipcRenderer.invoke('dialog:openFiles'),
  openMusicFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  readAudioFile: (filePath) => ipcRenderer.invoke('fs:readAudioFile', filePath),
  saveRecording: (arrayBuffer, suggestedName) => ipcRenderer.invoke('fs:saveRecording', arrayBuffer, suggestedName)
});
