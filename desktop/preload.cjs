// Bridge between the sandboxed desktop Miku page and the Electron main process. Modeled on
// echan src/preload/preload.cjs (MIT, Copyright (c) 2026 shino369): fixed channels, plain data.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mikuHost', {
  avatar: () => ipcRenderer.invoke('miku:avatar'),
  // MP3 bytes for a line in the Fish Audio Miku voice, made by the main process (which holds the key).
  tts: (text) => ipcRenderer.invoke('miku:tts', typeof text === 'string' ? text.slice(0, 400) : ''),
  avatarActive: (name) => ipcRenderer.send('miku:avatar-active', name),
  avatarFailed: (variant) => ipcRenderer.invoke('miku:avatar-failed', variant),
  ready: (info) => ipcRenderer.send('miku:ready', info),
  onReaction: (callback) => ipcRenderer.on('miku:reaction', (_event, reaction) => callback(reaction)),
  onSettings: (callback) => ipcRenderer.on('miku:settings', (_event, settings) => callback(settings)),
  pointer: (over) => ipcRenderer.send('pointer:over', over === true),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragEnd: () => ipcRenderer.send('drag:end'),
  scale: (direction) => ipcRenderer.send('window:scale', Math.sign(direction)),
  menu: () => ipcRenderer.send('window:menu'),
  onPickerSources: (callback) => ipcRenderer.on('picker:sources', (_event, sources) => callback(sources)),
  pickerChoose: (id) => ipcRenderer.send('picker:choose', id),
});
