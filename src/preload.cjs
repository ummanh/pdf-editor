const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("bridge", {
  call: (name, ...args) => ipcRenderer.invoke(name, ...args),
  pathOf: (file) => webUtils.getPathForFile(file),
  onOpenFile: (fn) => ipcRenderer.on("open-file", (_e, file) => fn(file)),
  onProgress: (fn) => ipcRenderer.on("progress", (_e, ratio) => fn(ratio)),
});
