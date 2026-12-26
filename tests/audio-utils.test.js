import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { Input, BlobSource, ALL_FORMATS, EncodedPacketSink } from "mediabunny";
import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import {
  createTitle,
  cleanZoomAudioFile,
  processAudioFile,
} from "../src/utils/audio-utils.js";
import { makeWav } from "./helpers/make-wav.js";
import { makeMp3 } from "./helpers/make-mp3.js";

const logoPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/assets/rbtc-logo-1024px.png",
);

/**
 * Builds a Blob whose bytes contain the RIFF....WAVE signature at a given
 * byte offset, optionally preceded by arbitrary garbage bytes.
 *
 * @param {number} prefixLength - Number of garbage bytes to prepend.
 * @returns {Blob}
 */
const makeWavBlob = (prefixLength = 0) => {
  const prefix = new Uint8Array(prefixLength).fill(0xff);
  const header = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x00, 0x00, 0x00, 0x00, // chunk size (dummy)
    0x57, 0x41, 0x56, 0x45, // WAVE
    0x00,                   // minimal payload byte
  ]);
  return new Blob([prefix, header]);
};

describe("createTitle", () => {
  it("produces the expected YYMMDD subject lesson city teacher format", () => {
    const date = new Date(2025, 4, 7); // 2025-05-07
    assert.equal(
      createTitle("MK", "BER", "FIQH", "03", date),
      "250507 FIQH 03 BER MK",
    );
  });

  it("zero-pads single-digit months and days", () => {
    const date = new Date(2025, 0, 1); // January 1
    const title = createTitle("AB", "HH", "SUB", "01", date);
    assert.ok(
      title.startsWith("250101 "),
      `Expected prefix '250101 ', got: ${title}`,
    );
  });

  it("uses only the last two digits of the year", () => {
    const date = new Date(2000, 0, 1);
    const title = createTitle("AB", "HH", "SUB", "01", date);
    assert.ok(
      title.startsWith("00"),
      `Expected year part '00', got: ${title}`,
    );
  });
});

describe("cleanZoomAudioFile", () => {
  it("returns the original blob reference when the RIFF header is at byte 0", async () => {
    const blob = makeWavBlob(0);
    const result = await cleanZoomAudioFile(blob);
    assert.equal(result, blob);
  });

  it("strips prefix bytes and returns a blob starting at the RIFF offset", async () => {
    const prefixLength = 10;
    const blob = makeWavBlob(prefixLength);
    const result = await cleanZoomAudioFile(blob);
    assert.equal(result.size, blob.size - prefixLength);
  });

  it("throws when no RIFF....WAVE signature is found", async () => {
    const corrupt = new Blob([new Uint8Array([0xff, 0xfe, 0xfd])]);
    await assert.rejects(
      () => cleanZoomAudioFile(corrupt),
      /Keine gueltige WAV-Signatur/,
    );
  });
});

const tags = {
  teacherAbbr: "MK",
  teacherName: "Max Kletter",
  city: "BER",
  cityName: "Berlin",
  subject: "FIQH",
  subjectName: "Fiqh Basics",
  formattedLesson: "03",
};

/**
 * Reads all encoded audio packets of a media file as hex strings.
 *
 * @param {Uint8Array} bytes - Media file bytes.
 * @returns {Promise<string[]>}
 */
const audioPackets = async (bytes) => {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([bytes])),
  });
  const sink = new EncodedPacketSink(await input.getPrimaryAudioTrack());
  const packets = [];
  for await (const packet of sink.packets()) {
    packets.push(Buffer.from(packet.data).toString("hex"));
  }
  return packets;
};

describe("processAudioFile", () => {
  it("copies the audio of an MP3 Recording unchanged and replaces its tags", async () => {
    const recording = await makeMp3({ seconds: 1 });

    const result = await processAudioFile({
      blobFile: new Blob([recording]),
      fileName: "campus-lesson.mp3",
      tags,
      createdAt: new Date(2025, 4, 7),
      logoPath,
    });

    assert.equal(result.hasErrors, false, result.error);
    assert.equal(result.fileName, "250507 FIQH 03 BER MK.mp3");
    assert.deepEqual(
      await audioPackets(result.fileBuffer),
      await audioPackets(recording),
      "audio packets are copied byte for byte",
    );

    const mp3 = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(new Blob([result.fileBuffer])),
    });
    const outputTags = await mp3.getMetadataTags();
    assert.equal(outputTags.title, "250507 Fiqh Basics 03 Berlin Max Kletter");
    assert.equal(outputTags.artist, "Max Kletter");
    assert.equal(outputTags.trackNumber, 3);
    assert.equal(outputTags.comment, undefined, "campus tags are discarded");
    assert.equal(outputTags.images?.length, 1, "only the RBTC cover is embedded");
  });

  it("tags the local calendar day of a Recording created just after midnight", async () => {
    const originalTimeZone = process.env.TZ;
    process.env.TZ = "Europe/Berlin";

    try {
      const result = await processAudioFile({
        blobFile: new Blob([await makeMp3({ seconds: 1 })]),
        fileName: "campus-lesson.mp3",
        tags,
        createdAt: new Date(2025, 4, 7, 0, 30),
        logoPath,
      });

      assert.equal(result.hasErrors, false, result.error);
      const mp3 = new Input({
        formats: ALL_FORMATS,
        source: new BlobSource(new Blob([result.fileBuffer])),
      });
      const { date } = await mp3.getMetadataTags();
      assert.equal(date.toISOString().slice(0, 10), "2025-05-07");
    } finally {
      if (originalTimeZone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTimeZone;
      }
    }
  });

  it("converts a Zoom WAV with a junk prefix into a tagged MP3 with cover", async () => {
    registerMp3Encoder();

    const result = await processAudioFile({
      blobFile: new Blob([makeWav({ seconds: 1, prefixBytes: 50 })]),
      fileName: "zoom-lesson.wav",
      tags,
      createdAt: new Date(2025, 4, 7),
      logoPath,
    });

    assert.equal(result.hasErrors, false, result.error);
    assert.equal(result.fileName, "250507 FIQH 03 BER MK.mp3");
    assert.equal(Buffer.from(result.fileBuffer.slice(0, 3)).toString(), "ID3");

    const mp3 = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(new Blob([result.fileBuffer])),
    });
    const outputTags = await mp3.getMetadataTags();
    assert.equal(outputTags.title, "250507 Fiqh Basics 03 Berlin Max Kletter");
    assert.equal(outputTags.artist, "Max Kletter");
    assert.equal(outputTags.album, "Fiqh Basics");
    assert.equal(outputTags.trackNumber, 3);
    assert.ok(outputTags.images?.length > 0, "cover image is embedded");
    assert.equal(
      outputTags.images[0].mimeType,
      "image/png",
      "cover is declared as the PNG it is",
    );
    assert.ok(Math.abs((await mp3.computeDuration()) - 1) < 0.2);
  });
});
