'use strict';

/**
 * Secure preload bridge.
 * Renderer never touches Node directly; only the whitelisted `window.api`.
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,

  // App / engine
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  redetectEngine: () => ipcRenderer.invoke('engine:redetect'),

  // Dialogs / shell
  pickDirectory: (options) => ipcRenderer.invoke('dialog:pick-directory', options),
  openPath: (targetPath) => ipcRenderer.invoke('shell:open-path', targetPath),
  showItemInFolder: (targetPath) => ipcRenderer.invoke('shell:show-item', targetPath),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),

  // Scanning & probing
  startScan: (payload) => ipcRenderer.invoke('scan:start', payload),
  onScanProgress: (cb) => subscribe('scan:progress', cb),
  probeMedia: (items) => ipcRenderer.invoke('media:probe', items),
  onProbeItem: (cb) => subscribe('probe:item', cb),

  // Conversion
  startConversion: (payload) => ipcRenderer.invoke('convert:start', payload),
  cancelTask: (id) => ipcRenderer.invoke('convert:cancel', id),
  cancelAll: () => ipcRenderer.invoke('convert:cancel-all'),
  clearFinished: () => ipcRenderer.invoke('convert:clear-finished'),
  listTasks: () => ipcRenderer.invoke('convert:list'),
  onTaskUpdate: (cb) => subscribe('convert:task', cb),
  onConversionDone: (cb) => subscribe('convert:done', cb)
});
