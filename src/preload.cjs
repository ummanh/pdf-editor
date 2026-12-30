const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("bridge", {
  /** tab: işlemin yapılacağı belgenin numarası */
  call: (name, tab, ...args) => ipcRenderer.invoke(name, tab, ...args),
  pathOf: (file) => webUtils.getPathForFile(file),
  onOpenFiles: (fn) => ipcRenderer.on("open-files", (_e, files) => fn(files)),
  onShowTab: (fn) => ipcRenderer.on("show-tab", (_e, tab) => fn(tab)),
  onProgress: (fn) => ipcRenderer.on("progress", (_e, ratio) => fn(ratio)),
});
