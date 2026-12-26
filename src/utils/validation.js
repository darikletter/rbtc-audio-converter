import path from "node:path";
import { normalizeLesson } from "./file-utils.js";
import { parseIsoDay } from "./metadata-utils.js";
import { config, isMp3, isSupportedRecording } from "./config.js";

/**
 * Validates the incoming batch conversion payload.
 *
 * @param {Array<{filePath: string, fileName?: string, lesson: string|number}>} batchItems - Input files with lesson mapping.
 * @param {{teacher?: string, teacherName?: string, city?: string, cityName?: string, subject?: string, subjectName?: string}} sharedTags - Shared metadata tags.
 * @returns {{error?: string, normalizedItems?: Array<{filePath: string, fileName: string, lesson: string, index: number}>, teacher?: string, teacherName?: string, city?: string, cityName?: string, subject?: string, subjectName?: string}} Validation output.
 */
export const validateBatchRequest = (batchItems, sharedTags) => {
  if (!Array.isArray(batchItems) || batchItems.length === 0) {
    return {
      error: "Please select at least one recording.",
    };
  }

  if (batchItems.length > config.MAX_FILE_COUNT) {
    return {
      error: `You can upload up to ${config.MAX_FILE_COUNT} files.`,
    };
  }

  if (
    batchItems.some(
      (item) => !isSupportedRecording(item?.fileName || item?.filePath),
    )
  ) {
    return {
      error: config.UNSUPPORTED_RECORDING_ERROR,
    };
  }

  const teacher = String(sharedTags?.teacher || "").trim();
  const city = String(sharedTags?.city || "").trim();
  const subject = String(sharedTags?.subject || "").trim();
  const teacherName = String(sharedTags?.teacherName || "").trim();
  const cityName = String(sharedTags?.cityName || "").trim();
  const subjectName = String(sharedTags?.subjectName || "").trim();

  if (
    !teacher ||
    !city ||
    !subject ||
    !teacherName ||
    !cityName ||
    !subjectName
  ) {
    return {
      error:
        "Teacher, city, and subject abbreviations and full names are required for batch conversion.",
    };
  }

  if ([teacher, city, subject].some((abbr) => /[/\\:*?"<>|]/.test(abbr))) {
    return {
      error:
        'Teacher, city, and subject abbreviations must not contain / \\ : * ? " < > |',
    };
  }

  const lessons = batchItems.map((item) => normalizeLesson(item.lesson));
  if (new Set(lessons).size !== lessons.length) {
    return {
      error: "Lesson values must be unique across all selected files.",
    };
  }

  const normalizedItems = batchItems.map((item, index) => ({
    filePath: item.filePath,
    fileName: item.fileName || path.basename(item.filePath || ""),
    lesson: lessons[index],
    index,
  }));

  return {
    normalizedItems,
    teacher,
    teacherName,
    city,
    cityName,
    subject,
    subjectName,
  };
};

/**
 * Validates a request to fix the metadata of existing MP3s.
 *
 * Applies the batch rules, and additionally requires MP3s with a valid date.
 *
 * @param {Array<{filePath: string, fileName?: string, lesson: string|number, date: string}>} batchItems - MP3s with lesson and `YYYY-MM-DD` date.
 * @param {Parameters<typeof validateBatchRequest>[1]} sharedTags - Shared metadata tags.
 * @returns {ReturnType<typeof validateBatchRequest>} Validation output; each normalized item also has a `recordedAt` date.
 */
export const validateMetadataRequest = (batchItems, sharedTags) => {
  const validation = validateBatchRequest(batchItems, sharedTags);
  if (validation.error) {
    return validation;
  }

  if (!batchItems.every((item) => isMp3(item.fileName || item.filePath))) {
    return { error: config.MP3_ONLY_ERROR };
  }

  const dates = batchItems.map((item) => parseIsoDay(item.date));
  if (dates.includes(null)) {
    return { error: "Please enter a valid date for each file." };
  }

  return {
    ...validation,
    normalizedItems: validation.normalizedItems.map((item) => ({
      ...item,
      recordedAt: dates[item.index],
    })),
  };
};
