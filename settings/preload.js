const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("settings", {
  previewQuota: () => ipcRenderer.send("settings:previewQuota"),
  onShowAgents: fn => ipcRenderer.on("showAgents", () => fn()),
  load: () => ipcRenderer.invoke("settings:load"),
  onCalendarStatus: fn => ipcRenderer.on("calendarStatus", (_, ev) => fn(ev)),
  onBridgeStatus: fn => ipcRenderer.on("bridgeStatus", (_, error) => fn(error)),
  save: values => ipcRenderer.invoke("settings:save", values),
  saveSync: values => ipcRenderer.sendSync("settings:saveSync", values),
  pickPet: () => ipcRenderer.invoke("settings:pickPet"),
  clearPet: () => ipcRenderer.invoke("settings:clearPet"),
  useDoudou: () => ipcRenderer.invoke("settings:useBuiltinPet", "doudou"),
  themeCode: () => ipcRenderer.invoke("settings:themeCode"),
  themeApply: code => ipcRenderer.invoke("settings:themeApply", code),
});
