const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  getVersionInfo: () => ipcRenderer.invoke("get-version-info"),
  acknowledgeUpdate: () => ipcRenderer.invoke("acknowledge-update"),
  getIpConfig: () => ipcRenderer.invoke("get-ip-config"),
  startDownload: () => ipcRenderer.invoke("start-download"),
  onDownloadProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("download-progress", listener);
    return () => ipcRenderer.removeListener("download-progress", listener);
  },
  readConfig: () => ipcRenderer.invoke("read-config"),
  saveConfig: (content) => ipcRenderer.invoke("save-config", content),
  getFirstRunDelay: () => ipcRenderer.invoke("get-first-run-delay"),
});
