import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright";
import { makeWav } from "../helpers/make-wav.js";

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

    for (const name of ["lesson-a.wav", "lesson-b.wav"]) {
      const file = path.join(tmp, name);
      fs.writeFileSync(file, makeWav({ seconds: 1, prefixBytes: 40 }));
      recordings.push(file);
    }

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

  it("converts two recordings into titled MP3s in the output folder", async () => {
    await page.setInputFiles("#wavFile", recordings);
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

    // The title date is the recording's creation date.
    const { birthtime } = fs.statSync(recordings[0]);
    const date = `${String(birthtime.getFullYear()).slice(-2)}${String(birthtime.getMonth() + 1).padStart(2, "0")}${String(birthtime.getDate()).padStart(2, "0")}`;

    assert.deepEqual(fs.readdirSync(outputDir).sort(), [
      `${date} FIQH 01 BER MK.mp3`,
      `${date} FIQH 02 BER MK.mp3`,
    ]);
    for (const file of fs.readdirSync(outputDir)) {
      const head = fs.readFileSync(path.join(outputDir, file)).subarray(0, 3);
      assert.equal(head.toString(), "ID3");
    }
  });
});
