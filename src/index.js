import { app, BrowserWindow, ipcMain, shell } from "electron";
import { config } from "./utils/config.js";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { Buffer } from "node:buffer";
import squirrelStartup from "electron-squirrel-startup";
import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import {
  createBlobFromFilePath,
  processAudioFile,
} from "./utils/audio-utils.js";
import {
  createBatchFolderName,
  resolveUniqueFilePath,
  getSafeCreatedAt,
} from "./utils/file-utils.js";
import { runParallelBatch } from "./utils/async-utils.js";
import { validateBatchRequest } from "./utils/validation.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const downloadsPath =
  process.env.RBTC_OUTPUT_DIR || app.getPath("downloads");
const logoPath = path.resolve(__dirname, "./assets/rbtc-logo-1024px.png");

/** Batch Folder of the most recent Conversion that wrote at least one MP3. */
let lastBatchFolderPath = null;

registerMp3Encoder();

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (squirrelStartup) {
  app.quit();
}

/**
 * Creates the main Electron browser window and loads the renderer entry file.
 *
 * @returns {void}
 */
const createWindow = () => {
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    icon: logoPath,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
};

/**
 * Converts multiple files and streams structured progress updates.
 *
 * @param {Electron.IpcMainInvokeEvent} event - IPC invoke event.
 * @param {Array<{filePath: string, fileName?: string, lesson: string|number}>} batchItems - Files with lesson mapping.
 * @param {{teacher?: string, city?: string, subject?: string}} sharedTags - Shared metadata.
 * @param {number} [parallelWorkers] - Requested parallel worker count (clamped to 1–10).
 * @returns {Promise<{hasErrors: boolean, error?: string, converted?: Array<{sourceFileName: string, outputFilePath: string, timeTaken: string}>, failed?: Array<{fileName: string, error: string}>, usedSequentialFallback?: boolean, timeTaken?: string}>} Batch conversion result.
 */
const handleConvertBatch = async (
  event,
  batchItems,
  sharedTags,
  parallelWorkers,
) => {
  const startedAt = performance.now();
  const clampedWorkers = Math.max(
    1,
    Math.min(
      10,
      Number.parseInt(String(parallelWorkers), 10) ||
        config.MINIMUM_PARALLEL_WORKERS,
    ),
  );

  try {
    const validation = validateBatchRequest(batchItems, sharedTags);
    if (validation.error) {
      return { hasErrors: true, error: validation.error };
    }

    const {
      normalizedItems,
      teacher,
      teacherName,
      city,
      cityName,
      subject,
      subjectName,
    } = validation;
    const converted = [];
    const failed = [];
    const processedIndices = new Set();
    const totalFiles = normalizedItems.length;

    const createdAtByIndex = new Map(
      await Promise.all(
        normalizedItems.map(async (item) => [
          item.index,
          await getSafeCreatedAt(item.filePath),
        ]),
      ),
    );
    const batchFolderPath = path.join(
      downloadsPath,
      createBatchFolderName(
        { subject, city, teacherAbbr: teacher },
        [...createdAtByIndex.values()],
      ),
    );

    /**
     * Emits a structured batch progress payload to the renderer.
     *
     * @param {{fileIndex: number, fileName: string, fileProgress: number}} payload - File-level progress payload.
     * @returns {void}
     */
    const sendProgress = (payload) => {
      event.sender.send("convert-progress", {
        totalFiles,
        completedCount: converted.length,
        failedCount: failed.length,
        ...payload,
      });
    };

    /**
     * Converts a single batch item and records success or failure.
     *
     * @param {{filePath: string, fileName: string, lesson: string, index: number}} item - One normalized batch item.
     * @returns {Promise<void>}
     */
    const convertOne = async (item) => {
      try {
        if (!item.filePath || !item.fileName) {
          throw new Error("Invalid file payload received.");
        }

        const fileBlob = await createBlobFromFilePath(item.filePath);

        sendProgress({
          fileIndex: item.index,
          fileName: item.fileName,
          fileProgress: 0,
        });

        const result = await processAudioFile({
          blobFile: fileBlob,
          fileName: item.fileName,
          tags: {
            teacherAbbr: teacher,
            teacherName,
            city,
            cityName,
            subject,
            subjectName,
            formattedLesson: item.lesson,
          },
          onProgress: (progress) => {
            sendProgress({
              fileIndex: item.index,
              fileName: item.fileName,
              fileProgress: progress,
            });
          },
          createdAt: createdAtByIndex.get(item.index),
          logoPath,
        });

        if (result.hasErrors) {
          failed.push({
            fileName: item.fileName,
            error: result.error || "Conversion failed.",
          });
          sendProgress({
            fileIndex: item.index,
            fileName: item.fileName,
            fileProgress: 100,
          });
          return;
        }

        await fs.promises.mkdir(batchFolderPath, { recursive: true });
        const outputFilePath = await resolveUniqueFilePath(
          path.join(batchFolderPath, result.fileName),
        );

        await fs.promises.writeFile(
          outputFilePath,
          Buffer.from(result.fileBuffer),
        );

        converted.push({
          sourceFileName: item.fileName,
          outputFilePath,
          timeTaken: result.timeTaken,
        });

        sendProgress({
          fileIndex: item.index,
          fileName: item.fileName,
          fileProgress: 100,
        });
      } catch (error) {
        failed.push({
          fileName: item.fileName,
          error: error.message || "Unexpected conversion error.",
        });
        sendProgress({
          fileIndex: item.index,
          fileName: item.fileName,
          fileProgress: 100,
        });
      } finally {
        processedIndices.add(item.index);
      }
    };

    let usedSequentialFallback = false;

    try {
      await runParallelBatch(clampedWorkers, normalizedItems, convertOne);
    } catch (parallelError) {
      console.error(
        "Batch parallel conversion failed, falling back to sequential:",
        parallelError,
      );
      usedSequentialFallback = true;

      for (const item of normalizedItems) {
        if (!processedIndices.has(item.index)) {
          await convertOne(item);
        }
      }
    }

    if (converted.length > 0) {
      lastBatchFolderPath = batchFolderPath;
    }

    const finishedAt = performance.now();
    return {
      hasErrors: false,
      converted,
      failed,
      usedSequentialFallback,
      timeTaken: ((finishedAt - startedAt) / 1000).toFixed(2),
    };
  } catch (error) {
    console.error("Error during batch conversion:", error);
    return { hasErrors: true, error: error.message };
  }
};

/**
 * Re-creates a window when the dock icon is activated without open windows.
 *
 * @returns {void}
 */
const handleActivate = () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
};

/**
 * Initializes app window and IPC handlers after Electron is ready.
 *
 * @returns {void}
 */
const onAppReady = () => {
  createWindow();

  ipcMain.handle("convert-batch", handleConvertBatch);
  ipcMain.handle("open-batch-folder", () =>
    shell.openPath(lastBatchFolderPath ?? downloadsPath),
  );
  app.on("activate", handleActivate);
};

/**
 * Quits the app when all windows are closed on non-macOS platforms.
 *
 * @returns {void}
 */
const handleWindowAllClosed = () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
};

app.whenReady().then(onAppReady);
app.on("window-all-closed", handleWindowAllClosed);
