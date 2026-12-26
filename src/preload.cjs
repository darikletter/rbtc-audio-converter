const { contextBridge, ipcRenderer, webUtils } = require("electron");

/**
 * Replaces the File objects of batch items with their paths and names.
 *
 * @param {Array<{file: File, lesson: string, date?: string}>} items - Items from the form.
 * @returns {Array<{filePath: string, fileName: string, lesson: string, date?: string}>} IPC payload.
 */
const toPayload = (items) => {
  if (!Array.isArray(items)) {
    throw new Error("An array of batch items is required.");
  }

  return items.map((item) => {
    if (!item || !item.file) {
      throw new Error("Each batch item requires a file.");
    }

    const { file, ...details } = item;
    return {
      ...details,
      filePath: webUtils.getPathForFile(file),
      fileName: file.name,
    };
  });
};

contextBridge.exposeInMainWorld("electronAPI", {
  convertBatch: (items, sharedTags, parallelWorkers) =>
    ipcRenderer.invoke(
      "convert-batch",
      toPayload(items),
      sharedTags,
      parallelWorkers,
    ),
  readMetadata: (files) =>
    ipcRenderer.invoke(
      "read-metadata",
      files.map((file) => webUtils.getPathForFile(file)),
    ),
  updateMetadata: (items, sharedTags, parallelWorkers) =>
    ipcRenderer.invoke(
      "update-metadata",
      toPayload(items),
      sharedTags,
      parallelWorkers,
    ),
  openBatchFolder: () => ipcRenderer.invoke("open-batch-folder"),
  onConvertProgress: (callback) => {
    if (typeof callback !== "function") {
      throw new Error("onConvertProgress requires a function callback.");
    }

    const listener = (_event, progressPayload) => callback(progressPayload);
    ipcRenderer.on("convert-progress", listener);

    return () => {
      ipcRenderer.removeListener("convert-progress", listener);
    };
  },
});
