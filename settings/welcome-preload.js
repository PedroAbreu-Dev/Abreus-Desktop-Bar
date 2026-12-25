const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("welcome", {
  finish: choices => ipcRenderer.invoke("welcome:finish", choices),
});
