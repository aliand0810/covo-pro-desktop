'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('covoSetup', {
    connect: (o) => ipcRenderer.invoke('covo:google-setup', Object.assign({}, o, { connect: true })),
    cancel: () => ipcRenderer.invoke('covo:google-cancel'),
    pair: () => ipcRenderer.invoke('covo:pair'),
    pairCancel: () => ipcRenderer.invoke('covo:pair-cancel'),
    pairPaste: () => ipcRenderer.invoke('covo:pair-paste'),
    info: () => ipcRenderer.invoke('covo:info'),
    diag: () => ipcRenderer.invoke('covo:diag'),
    copy: (t) => ipcRenderer.invoke('covo:diag-copy', t),
    reset: (kind) => ipcRenderer.invoke('covo:reset', kind)
});
