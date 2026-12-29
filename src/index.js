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
  swapInReplacements,
  writeReplacement,
} from "./utils/file-utils.js";
import { readMetadata } from "./utils/metadata-utils.js";
import { runParallelBatch } from "./utils/async-utils.js";
import {
  validateBatchRequest,
  validateMetadataRequest,
} from "./utils/validation.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const downloadsPath =
  process.env.RBTC_OUTPUT_DIR || app.getPath("downloads");
const logoPath = path.resolve(__dirname, "./assets/rbtc-logo-1024px.png");

/** Folder of the MP3s most recently written by a Conversion or Metadata Fix. */
let lastOutputFolderPath = null;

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
 * @typedef {{filePath: string, fileName: string, lesson: string, index: number}} BatchItem
 */

/**
 * Runs a batch in parallel, streaming progress and collecting failures per file.
 *
 * @template {BatchItem} T
 * @template R
 * @param {object} params - Function parameters.
 * @param {Electron.IpcMainInvokeEvent} params.event - IPC invoke event that receives progress.
 * @param {T[]} params.items - Validated batch items.
 * @param {number} [params.parallelWorkers] - Requested parallel worker count (clamped to 1–10).
 * @param {(item: T, onProgress: (progress: number) => void) => Promise<R>} params.processItem - Handles one item; throws on failure.
 * @returns {Promise<{succeeded: R[], failed: Array<{fileName: string, error: string}>, usedSequentialFallback: boolean}>} Outcome of every item.
 */
const runBatch = async ({ event, items, parallelWorkers, processItem }) => {
  const clampedWorkers = Math.max(
    1,
    Math.min(
      10,
      Number.parseInt(String(parallelWorkers), 10) ||
        config.MINIMUM_PARALLEL_WORKERS,
    ),
  );
  const succeeded = [];
  const failed = [];
  const processedIndices = new Set();

  /**
   * Processes a single item and records success or failure.
   *
   * @param {T} item - One batch item.
   * @returns {Promise<void>}
   */
  const processOne = async (item) => {
    const sendProgress = (fileProgress) => {
      event.sender.send("convert-progress", {
        totalFiles: items.length,
        completedCount: succeeded.length,
        failedCount: failed.length,
        fileIndex: item.index,
        fileName: item.fileName,
        fileProgress,
      });
    };

    try {
      if (!item.filePath || !item.fileName) {
        throw new Error("Invalid file payload received.");
      }
      sendProgress(0);
      succeeded.push(await processItem(item, sendProgress));
    } catch (error) {
      failed.push({
        fileName: item.fileName,
        error: error.message || "Unexpected error.",
      });
    } finally {
      processedIndices.add(item.index);
    }
    sendProgress(100);
  };

  let usedSequentialFallback = false;

  try {
    await runParallelBatch(clampedWorkers, items, processOne);
  } catch (parallelError) {
    console.error(
      "Parallel batch failed, falling back to sequential:",
      parallelError,
    );
    usedSequentialFallback = true;

    for (const item of items) {
      if (!processedIndices.has(item.index)) {
        await processOne(item);
      }
    }
  }

  return { succeeded, failed, usedSequentialFallback };
};

/**
 * Creates the tagged MP3 of one batch item in memory.
 *
 * @param {object} params - Function parameters.
 * @param {BatchItem} params.item - Batch item.
 * @param {ReturnType<typeof validateBatchRequest>} params.shared - Validated shared metadata.
 * @param {Date} params.createdAt - Date for the Title and date tag.
 * @param {(progress: number) => void} params.onProgress - Progress callback receiving 0-100.
 * @returns {Promise<{fileBuffer: Uint8Array, fileName: string, timeTaken: string}>} The finished MP3.
 */
const createMp3 = async ({ item, shared, createdAt, onProgress }) => {
  const result = await processAudioFile({
    blobFile: await createBlobFromFilePath(item.filePath),
    fileName: item.fileName,
    tags: {
      teacherAbbr: shared.teacher,
      teacherName: shared.teacherName,
      city: shared.city,
      cityName: shared.cityName,
      subject: shared.subject,
      subjectName: shared.subjectName,
      formattedLesson: item.lesson,
    },
    onProgress,
    createdAt,
    logoPath,
  });

  if (result.hasErrors) {
    throw new Error(result.error || "Conversion failed.");
  }
  return result;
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

  try {
    const shared = validateBatchRequest(batchItems, sharedTags);
    if (shared.error) {
      return { hasErrors: true, error: shared.error };
    }

    const { normalizedItems, teacher, city, subject } = shared;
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
      createBatchFolderName({ subject, city, teacherAbbr: teacher }, [
        ...createdAtByIndex.values(),
      ]),
    );

    const { succeeded, failed, usedSequentialFallback } = await runBatch({
      event,
      items: normalizedItems,
      parallelWorkers,
      processItem: async (item, onProgress) => {
        const mp3 = await createMp3({
          item,
          shared,
          createdAt: createdAtByIndex.get(item.index),
          onProgress,
        });

        await fs.promises.mkdir(batchFolderPath, { recursive: true });
        const outputFilePath = await resolveUniqueFilePath(
          path.join(batchFolderPath, mp3.fileName),
        );
        await fs.promises.writeFile(
          outputFilePath,
          Buffer.from(mp3.fileBuffer),
        );

        return {
          sourceFileName: item.fileName,
          outputFilePath,
          timeTaken: mp3.timeTaken,
        };
      },
    });

    if (succeeded.length > 0) {
      lastOutputFolderPath = batchFolderPath;
    }

    return {
      hasErrors: false,
      converted: succeeded,
      failed,
      usedSequentialFallback,
      timeTaken: ((performance.now() - startedAt) / 1000).toFixed(2),
    };
  } catch (error) {
    console.error("Error during batch conversion:", error);
    return { hasErrors: true, error: error.message };
  }
};

/**
 * Reads the metadata of the selected MP3s to prefill the form.
 *
 * @param {Electron.IpcMainInvokeEvent} _event - IPC invoke event.
 * @param {string[]} filePaths - Absolute MP3 paths.
 * @returns {Promise<Array<Awaited<ReturnType<typeof readMetadata>> | {error: string}>>} One entry per file, in order.
 */
const handleReadMetadata = (_event, filePaths) =>
  Promise.all(
    filePaths.map(async (filePath) => {
      try {
        return await readMetadata(filePath);
      } catch (error) {
        console.error(`Could not read metadata of ${filePath}:`, error);
        return { error: error.message };
      }
    }),
  );

/**
 * Replaces MP3s with versions carrying the corrected metadata.
 *
 * Every new version is written completely before the first original is touched.
 *
 * @param {Electron.IpcMainInvokeEvent} event - IPC invoke event.
 * @param {Array<{filePath: string, fileName?: string, lesson: string|number, date: string}>} batchItems - MP3s with lesson and date.
 * @param {{teacher?: string, city?: string, subject?: string}} sharedTags - Shared metadata.
 * @param {number} [parallelWorkers] - Requested parallel worker count (clamped to 1–10).
 * @returns {ReturnType<typeof handleConvertBatch>} Result in the shape of a batch conversion.
 */
const handleUpdateMetadata = async (
  event,
  batchItems,
  sharedTags,
  parallelWorkers,
) => {
  const startedAt = performance.now();

  try {
    const shared = validateMetadataRequest(batchItems, sharedTags);
    if (shared.error) {
      return { hasErrors: true, error: shared.error };
    }

    const { succeeded, failed, usedSequentialFallback } = await runBatch({
      event,
      items: shared.normalizedItems,
      parallelWorkers,
      processItem: async (item, onProgress) => {
        const mp3 = await createMp3({
          item,
          shared,
          createdAt: item.recordedAt,
          onProgress,
        });
        return {
          sourcePath: item.filePath,
          sourceFileName: item.fileName,
          tempPath: await writeReplacement(
            item.filePath,
            Buffer.from(mp3.fileBuffer),
          ),
          fileName: mp3.fileName,
          timeTaken: mp3.timeTaken,
        };
      },
    });

    const converted = [];
    const swaps = await swapInReplacements(succeeded);
    swaps.forEach(({ outputFilePath, error }, index) => {
      const { sourceFileName, timeTaken } = succeeded[index];
      if (error) {
        failed.push({ fileName: sourceFileName, error });
      } else {
        converted.push({ sourceFileName, outputFilePath, timeTaken });
      }
    });

    if (converted.length > 0) {
      lastOutputFolderPath = path.dirname(converted[0].outputFilePath);
    }

    return {
      hasErrors: false,
      converted,
      failed,
      usedSequentialFallback,
      timeTaken: ((performance.now() - startedAt) / 1000).toFixed(2),
    };
  } catch (error) {
    console.error("Error while updating metadata:", error);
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
  ipcMain.handle("read-metadata", handleReadMetadata);
  ipcMain.handle("update-metadata", handleUpdateMetadata);
  ipcMain.handle("open-batch-folder", () =>
    shell.openPath(lastOutputFolderPath ?? downloadsPath),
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
