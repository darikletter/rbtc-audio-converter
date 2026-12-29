import path from "node:path";
import { ALL_FORMATS, FilePathSource, Input } from "mediabunny";
import { getSafeCreatedAt, normalizeLesson } from "./file-utils.js";

/**
 * Formats calendar parts as `YYYY-MM-DD`, the value format of date inputs.
 *
 * @param {number} year - Full year.
 * @param {number} month - Month, 1-12.
 * @param {number} day - Day of the month.
 * @returns {string} ISO calendar day.
 */
const formatIsoDay = (year, month, day) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/**
 * Parses a `YYYY-MM-DD` day as local noon.
 *
 * @param {string} value - ISO calendar day.
 * @returns {Date | null} The local date, or null when the day does not exist.
 */
export const parseIsoDay = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!match) {
    return null;
  }

  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
    ? date
    : null;
};

/**
 * Reads the `YYMMDD` prefix of a Title.
 *
 * @param {string} title - Title or file name.
 * @returns {string | null} ISO calendar day, or null without a valid prefix.
 */
const parseTitleDay = (title) => {
  const match = /^(\d{2})(\d{2})(\d{2}) /.exec(title);
  if (!match) {
    return null;
  }

  const isoDay = `20${match[1]}-${match[2]}-${match[3]}`;
  return parseIsoDay(isoDay) ? isoDay : null;
};

/**
 * Splits an MP3 file name of the form `YYMMDD SUBJECT LESSON CITY TEACHER`.
 *
 * City and teacher stay empty when more than two words follow the lesson,
 * because the split between them is then ambiguous.
 *
 * @param {string} fileName - File name, optionally with a ` (1)` suffix.
 * @returns {{date: string, subject: string, lesson: string, city: string, teacher: string} | null} The parts, or null when the name is not a Title.
 */
export const parseTitleFileName = (fileName) => {
  const title = getTitleFromFileName(fileName);
  const date = parseTitleDay(title);
  // The greedy subject makes the last matching number the lesson.
  const match = /^\d{6} (.+) (\d{2,}) (\S.*)$/.exec(title);
  if (!date || !match || Number(match[2]) === 0) {
    return null;
  }

  const [, subject, lesson, cityAndTeacher] = match;
  const words = cityAndTeacher.split(" ");
  const [city, teacher] = words.length === 2 ? words : ["", ""];
  return { date, subject, lesson, city, teacher };
};

/**
 * Removes the extension and a ` (1)` duplicate suffix from a file name.
 *
 * @param {string} fileName - File name.
 * @returns {string} The bare Title.
 */
const getTitleFromFileName = (fileName) =>
  path.parse(fileName).name.replace(/ \(\d+\)$/, "");

/**
 * Derives the editable metadata of an MP3 from its tags and file name.
 *
 * Full names are only trusted when the tags form a Title written by this app;
 * tags of other origin, and abbreviations written by old versions, are ignored.
 *
 * @param {object} params - Function parameters.
 * @param {import("mediabunny").MetadataTags} params.tags - Tags read from the file.
 * @param {string} params.fileName - MP3 file name.
 * @param {Date} params.createdAt - File creation date, used when no other date is found.
 * @returns {{teacher: string, teacherName: string, city: string, cityName: string, subject: string, subjectName: string, lesson: string, date: string}} Values for the form; unknown ones are empty.
 */
export const deriveMetadata = ({ tags, fileName, createdAt }) => {
  const fromName = parseTitleFileName(fileName);
  const tagTitle = tags.title ?? "";
  const lesson =
    tags.trackNumber > 0
      ? normalizeLesson(tags.trackNumber)
      : (fromName?.lesson ?? "");
  const titleDay = parseTitleDay(tagTitle);

  let names = { teacherName: "", cityName: "", subjectName: "" };
  const prefix = `${tagTitle.slice(0, 6)} ${tags.album} ${lesson} `;
  const suffix = ` ${tags.artist}`;
  if (
    titleDay &&
    tags.album &&
    tags.artist &&
    tagTitle !== getTitleFromFileName(fileName) &&
    tagTitle.startsWith(prefix) &&
    tagTitle.endsWith(suffix) &&
    tagTitle.length > prefix.length + suffix.length
  ) {
    names = {
      teacherName: tags.artist,
      cityName: tagTitle.slice(prefix.length, -suffix.length),
      subjectName: tags.album,
    };
  }

  return {
    teacher: fromName?.teacher ?? "",
    city: fromName?.city ?? "",
    subject: fromName?.subject ?? "",
    ...names,
    lesson: lesson && String(Number(lesson)),
    date:
      titleDay ??
      fromName?.date ??
      // The date tag holds a plain calendar day, which Mediabunny reads as UTC.
      tags.date?.toISOString().slice(0, 10) ??
      formatIsoDay(
        createdAt.getFullYear(),
        createdAt.getMonth() + 1,
        createdAt.getDate(),
      ),
  };
};

/**
 * Reads the editable metadata of an MP3 on disk.
 *
 * @param {string} filePath - Absolute MP3 path.
 * @returns {Promise<ReturnType<typeof deriveMetadata>>} Values for the form.
 */
export const readMetadata = async (filePath) => {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new FilePathSource(filePath),
  });

  try {
    return deriveMetadata({
      tags: await input.getMetadataTags(),
      fileName: path.basename(filePath),
      createdAt: await getSafeCreatedAt(filePath),
    });
  } finally {
    input.dispose();
  }
};
