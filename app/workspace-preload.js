const { contextBridge, ipcRenderer: ipc } = require("electron");
contextBridge.exposeInMainWorld("wsBridge", {
  onUpdate: (fn) => ipc.on("workspace:update", (_, data) => fn(data)),
  getState: () => ipc.invoke("workspace:state"),
  launchApp: (name) => ipc.invoke("workspace:launchApp", name),
  runCommand: (text) => ipc.invoke("workspace:command", text),
  openSettings: (page) => ipc.invoke("workspace:settings", page),
  openFile: (filePath) => ipc.invoke("workspace:openFile", filePath),
  close: () => ipc.send("workspace:close"),
  minimize: () => ipc.send("workspace:minimize"),
});
