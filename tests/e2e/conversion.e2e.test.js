import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright";
import { processAudioFile } from "../../src/utils/audio-utils.js";
import { readMetadata } from "../../src/utils/metadata-utils.js";
import { makeWav } from "../helpers/make-wav.js";
import { makeMp3 } from "../helpers/make-mp3.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("app conversion flow (Electron UI)", () => {
  let tmp;
  let outputDir;
  let app;
  let page;
  const recordings = [];

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rbtc-e2e-"));
    outputDir = path.join(tmp, "out");
    fs.mkdirSync(outputDir);

    // A mixed Batch: a Zoom WAV with junk bytes and a campus MP3.
    const wavRecording = path.join(tmp, "lesson-a.wav");
    fs.writeFileSync(wavRecording, makeWav({ seconds: 1, prefixBytes: 40 }));
    const mp3Recording = path.join(tmp, "lesson-b.mp3");
    fs.writeFileSync(mp3Recording, await makeMp3({ seconds: 1 }));
    recordings.push(wavRecording, mp3Recording);

    app = await electron.launch({
      args: [root, ...(process.env.CI ? ["--no-sandbox"] : [])],
      env: { ...process.env, RBTC_OUTPUT_DIR: outputDir },
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
  });

  after(async () => {
    await app?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("converts a mixed WAV and MP3 Batch into titled MP3s in its Batch Folder", async () => {
    await page.setInputFiles("#recordingFile", recordings);
    await page.fill("#lesson-0", "1");
    await page.fill("#lesson-1", "2");
    await page.fill("#teacherAbbr", "MK");
    await page.fill("#teacherName", "Max Kletter");
    await page.fill("#city", "BER");
    await page.fill("#cityName", "Berlin");
    await page.fill("#subject", "FIQH");
    await page.fill("#subjectName", "Fiqh Basics");
    await page.click("#myButton");

    // Progress events can overwrite the final success message, so match both.
    await page.waitForFunction(
      () => /^(Done|Conversion successful): 2\/2/.test(document.getElementById("statusMessage").textContent),
      null,
      { timeout: 60_000 },
    );

    // Title dates come from each Recording; the Batch Folder from the earliest one.
    const dateOf = (file) => {
      const { birthtime } = fs.statSync(file);
      return `${String(birthtime.getFullYear()).slice(-2)}${String(birthtime.getMonth() + 1).padStart(2, "0")}${String(birthtime.getDate()).padStart(2, "0")}`;
    };
    const [wavDate, mp3Date] = recordings.map(dateOf);
    const batchFolder = `${[wavDate, mp3Date].sort()[0]} FIQH BER MK`;

    assert.deepEqual(fs.readdirSync(outputDir), [batchFolder]);
    const batchDir = path.join(outputDir, batchFolder);
    assert.deepEqual(fs.readdirSync(batchDir).sort(), [
      `${wavDate} FIQH 01 BER MK.mp3`,
      `${mp3Date} FIQH 02 BER MK.mp3`,
    ]);
    for (const file of fs.readdirSync(batchDir)) {
      const head = fs.readFileSync(path.join(batchDir, file)).subarray(0, 3);
      assert.equal(head.toString(), "ID3");
    }
  });

  it("fixes the metadata of finished MP3s in place", async () => {
    const dir = path.join(tmp, "finished");
    fs.mkdirSync(dir);
    const [batchFolder] = fs.readdirSync(outputDir);
    // An older lesson date must survive, although the files are created today.
    const selected = [];
    for (const lesson of ["01", "02"]) {
      const { fileBuffer, fileName } = await processAudioFile({
        blobFile: new Blob([await makeMp3({ seconds: 1 })]),
        fileName: "lesson.mp3",
        tags: {
          teacherAbbr: "MX",
          teacherName: "Max Wrong",
          city: "BER",
          cityName: "Berlin",
          subject: "FIQH",
          subjectName: "Fiqh Basics",
          formattedLesson: lesson,
        },
        createdAt: new Date(2025, 4, 7),
        logoPath: path.join(root, "src/assets/rbtc-logo-1024px.png"),
      });
      selected.push(path.join(dir, fileName));
      fs.writeFileSync(selected.at(-1), new Uint8Array(fileBuffer));
    }

    await page.check('input[name="mode"][value="fix"]');
    await page.setInputFiles("#recordingFile", selected);
    await page.waitForFunction(
      () => document.getElementById("teacherName").value === "Max Wrong",
    );
    assert.equal(await page.inputValue("#cityName"), "Berlin");
    assert.equal(await page.inputValue("#date-0"), "2025-05-07");
    assert.equal(await page.inputValue("#lesson-1"), "2");

    // Correct the teacher and swap the two lessons.
    await page.fill("#teacherAbbr", "MK");
    await page.fill("#teacherName", "Max Kletter");
    await page.fill("#lesson-0", "2");
    await page.fill("#lesson-1", "1");
    await page.click("#myButton");
    await page.waitForFunction(() =>
      /^Update successful: 2\/2/.test(
        document.getElementById("statusMessage").textContent,
      ),
    );

    assert.deepEqual(fs.readdirSync(dir).sort(), [
      "250507 FIQH 01 BER MK.mp3",
      "250507 FIQH 02 BER MK.mp3",
    ]);
    const updated = await readMetadata(
      path.join(dir, "250507 FIQH 01 BER MK.mp3"),
    );
    assert.equal(updated.teacherName, "Max Kletter");
    assert.equal(updated.date, "2025-05-07");
    assert.deepEqual(fs.readdirSync(outputDir), [batchFolder]);
  });
});
