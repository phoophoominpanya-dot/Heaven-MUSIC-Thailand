const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('heavenDesktop', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChange: (callback) => {
    const handler = (_event, maximized) => callback(Boolean(maximized));
    ipcRenderer.on('window:maximized', handler);
    return () => ipcRenderer.removeListener('window:maximized', handler);
  },
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', String(url || '')),
  onDeepLink: (callback) => {
    const handler = (_event, url) => callback(String(url || ''));
    ipcRenderer.on('auth:deep-link', handler);
    return () => ipcRenderer.removeListener('auth:deep-link', handler);
  },
  discordRpcGetStatus: () => ipcRenderer.invoke('discord:get-status'),
  discordRpcSetEnabled: (enabled) => ipcRenderer.invoke('discord:set-enabled', Boolean(enabled)),
  discordRpcUpdateActivity: (activity) => ipcRenderer.invoke('discord:update-activity', activity),
  discordRpcClearActivity: () => ipcRenderer.invoke('discord:clear-activity'),
});
