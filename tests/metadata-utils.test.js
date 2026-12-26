import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { processAudioFile } from "../src/utils/audio-utils.js";
import {
  deriveMetadata,
  parseTitleFileName,
  readMetadata,
} from "../src/utils/metadata-utils.js";
import { makeMp3 } from "./helpers/make-mp3.js";

const logoPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/assets/rbtc-logo-1024px.png",
);

describe("parseTitleFileName", () => {
  const expected = {
    date: "2025-05-07",
    subject: "CH",
    lesson: "03",
    city: "MN",
    teacher: "MM",
  };

  it("splits a Title, ignoring a duplicate suffix", () => {
    assert.deepEqual(parseTitleFileName("250507 CH 03 MN MM.mp3"), expected);
    assert.deepEqual(parseTitleFileName("250507 CH 03 MN MM (1).mp3"), expected);
  });

  it("keeps subjects with several words and numbers", () => {
    assert.equal(
      parseTitleFileName("250507 AT 10 B 03 MN MM.mp3").subject,
      "AT 10 B",
    );
  });

  it("leaves city and teacher empty when their split is ambiguous", () => {
    const { city, teacher, subject } = parseTitleFileName(
      "250507 CH 03 MN M M.mp3",
    );
    assert.deepEqual([city, teacher, subject], ["", "", "CH"]);
  });

  it("returns null for other names and impossible dates", () => {
    assert.equal(parseTitleFileName("campus upload.mp3"), null);
    assert.equal(parseTitleFileName("259907 CH 03 MN MM.mp3"), null);
  });
});

describe("deriveMetadata", () => {
  const createdAt = new Date(2026, 11, 26);

  it("does not trust the names in foreign tags", () => {
    const metadata = deriveMetadata({
      tags: {
        title: "Campus Upload",
        artist: "Campus Recorder",
        album: "Recordings",
        date: new Date("2025-05-07"),
      },
      fileName: "upload.mp3",
      createdAt,
    });
    assert.deepEqual(metadata, {
      teacher: "",
      teacherName: "",
      city: "",
      cityName: "",
      subject: "",
      subjectName: "",
      lesson: "",
      date: "2025-05-07",
    });
  });

  it("falls back to the file's creation date", () => {
    const { date } = deriveMetadata({
      tags: {},
      fileName: "upload.mp3",
      createdAt,
    });
    assert.equal(date, "2026-12-26");
  });

  it("does not offer the abbreviations of old files as full names", () => {
    const metadata = deriveMetadata({
      tags: {
        title: "250507 CH 03 MN MM",
        artist: "MM",
        album: "CH",
        trackNumber: 3,
      },
      fileName: "250507 CH 03 MN MM.mp3",
      createdAt,
    });
    assert.deepEqual(metadata, {
      teacher: "MM",
      teacherName: "",
      city: "MN",
      cityName: "",
      subject: "CH",
      subjectName: "",
      lesson: "3",
      date: "2025-05-07",
    });
  });
});

describe("readMetadata", () => {
  it("reads back everything a Conversion wrote", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbtc-metadata-"));
    try {
      const result = await processAudioFile({
        blobFile: new Blob([await makeMp3()]),
        fileName: "campus.mp3",
        tags: {
          teacherAbbr: "MM",
          teacherName: "Max Mustermann",
          city: "BH",
          cityName: "Bad Homburg",
          subject: "CH",
          subjectName: "Christus der Heiler",
          formattedLesson: "03",
        },
        createdAt: new Date(2025, 4, 7),
        logoPath,
      });
      const filePath = path.join(dir, result.fileName);
      fs.writeFileSync(filePath, new Uint8Array(result.fileBuffer));

      assert.deepEqual(await readMetadata(filePath), {
        teacher: "MM",
        teacherName: "Max Mustermann",
        city: "BH",
        cityName: "Bad Homburg",
        subject: "CH",
        subjectName: "Christus der Heiler",
        lesson: "3",
        date: "2025-05-07",
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
