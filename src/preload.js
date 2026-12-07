// API an toàn cho giao diện sidebar.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zm', {
  getState: () => ipcRenderer.invoke('state:get'),
  addAccount: (name) => ipcRenderer.invoke('account:add', name),
  activate: (id) => ipcRenderer.send('account:activate', id),
  rename: (id, name) => ipcRenderer.send('account:rename', id, name),
  openMenu: (id) => ipcRenderer.send('account:menu', id),
  reorder: (ids) => ipcRenderer.send('account:reorder', ids),
  setModal: (open) => ipcRenderer.send('ui:modal', open),
  setBadge: (dataUrl, count) => ipcRenderer.send('badge:set', dataUrl, count),
  onState: (cb) => ipcRenderer.on('state:update', (_e, s) => cb(s)),
  onAddRequest: (cb) => ipcRenderer.on('ui:add', () => cb()),
  onRenameRequest: (cb) => ipcRenderer.on('ui:rename', (_e, id) => cb(id)),
});
