import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFile, unlink } from "node:fs/promises";
import {
  createBatchFolderName,
  getSafeCreatedAt,
  normalizeLesson,
  resolveUniqueFilePath,
  swapInReplacements,
  writeReplacement,
} from "../src/utils/file-utils.js";

describe("normalizeLesson", () => {
  it("returns '01' for input 1", () => {
    assert.equal(normalizeLesson(1), "01");
  });

  it("returns '10' for input 10", () => {
    assert.equal(normalizeLesson(10), "10");
  });

  it("returns '99' for input 99", () => {
    assert.equal(normalizeLesson(99), "99");
  });

  it("accepts a string number", () => {
    assert.equal(normalizeLesson("5"), "05");
  });

  it("throws on 0", () => {
    assert.throws(() => normalizeLesson(0), /positive whole numbers/);
  });

  it("throws on a negative number", () => {
    assert.throws(() => normalizeLesson(-1), /positive whole numbers/);
  });

  it("throws on NaN", () => {
    assert.throws(() => normalizeLesson(NaN), /positive whole numbers/);
  });

  it("throws on null", () => {
    assert.throws(() => normalizeLesson(null), /positive whole numbers/);
  });

  it("throws on an empty string", () => {
    assert.throws(() => normalizeLesson(""), /positive whole numbers/);
  });

  it("throws on a non-numeric string", () => {
    assert.throws(() => normalizeLesson("abc"), /positive whole numbers/);
  });
});

describe("resolveUniqueFilePath", () => {
  const dir = tmpdir();

  it("returns the candidate path when the file does not exist", async () => {
    const candidate = join(dir, `rbtc-noexist-${Date.now()}.mp3`);
    const result = await resolveUniqueFilePath(candidate);
    assert.equal(result, candidate);
  });

  it("appends (1) when the candidate already exists", async () => {
    const base = `rbtc-collision-${Date.now()}`;
    const candidate = join(dir, `${base}.mp3`);
    await writeFile(candidate, "");
    try {
      const result = await resolveUniqueFilePath(candidate);
      assert.equal(result, join(dir, `${base} (1).mp3`));
    } finally {
      await unlink(candidate).catch(() => {});
    }
  });

  it("increments to (2) when (1) also exists", async () => {
    const base = `rbtc-collision2-${Date.now()}`;
    const candidate = join(dir, `${base}.mp3`);
    const first = join(dir, `${base} (1).mp3`);
    await writeFile(candidate, "");
    await writeFile(first, "");
    try {
      const result = await resolveUniqueFilePath(candidate);
      assert.equal(result, join(dir, `${base} (2).mp3`));
    } finally {
      await unlink(candidate).catch(() => {});
      await unlink(first).catch(() => {});
    }
  });

  it("preserves the file extension in the suffixed path", async () => {
    const base = `rbtc-ext-${Date.now()}`;
    const candidate = join(dir, `${base}.mp3`);
    await writeFile(candidate, "");
    try {
      const result = await resolveUniqueFilePath(candidate);
      assert.ok(result.endsWith(".mp3"), `Expected .mp3 extension, got: ${result}`);
    } finally {
      await unlink(candidate).catch(() => {});
    }
  });
});

describe("getSafeCreatedAt", () => {
  const dir = tmpdir();

  it("returns the file birthtime when stat succeeds", async () => {
    const candidate = join(dir, `rbtc-created-at-${Date.now()}.mp3`);
    await writeFile(candidate, "");

    try {
      const createdAt = await getSafeCreatedAt(candidate);
      const { birthtime } = await fs.promises.stat(candidate);

      assert.ok(createdAt instanceof Date);
      assert.equal(createdAt.getTime(), birthtime.getTime());
    } finally {
      await unlink(candidate).catch(() => {});
    }
  });

  it("returns the current date when stat throws", async () => {
    const originalStat = fs.promises.stat;
    const before = Date.now();

    fs.promises.stat = async () => {
      throw new Error("stat failed");
    };

    try {
      const createdAt = await getSafeCreatedAt("/does/not/exist.mp3");
      const after = Date.now();

      assert.ok(createdAt instanceof Date);
      assert.ok(createdAt.getTime() >= before);
      assert.ok(createdAt.getTime() <= after);
    } finally {
      fs.promises.stat = originalStat;
    }
  });
});

describe("createBatchFolderName", () => {
  it("names the Batch Folder YYMMDD SUBJECT CITY TEACHER", () => {
    assert.equal(
      createBatchFolderName(
        { subject: "FIQH", city: "BER", teacherAbbr: "MK" },
        [new Date(2026, 2, 7)],
      ),
      "260307 FIQH BER MK",
    );
  });

  it("uses the earliest Recording date of the Batch", () => {
    assert.equal(
      createBatchFolderName(
        { subject: "FIQH", city: "BER", teacherAbbr: "MK" },
        [new Date(2026, 10, 12), new Date(2025, 11, 30), new Date(2026, 0, 1)],
      ),
      "251230 FIQH BER MK",
    );
  });
});

describe("replacing files", () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(join(tmpdir(), "rbtc-replace-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Creates an original plus its written replacement. */
  const prepare = async (name, newName) => {
    const sourcePath = join(dir, name);
    fs.writeFileSync(sourcePath, `old ${name}`);
    return {
      sourcePath,
      fileName: newName,
      tempPath: await writeReplacement(sourcePath, `new ${name}`),
    };
  };

  /** Maps every file in the directory to its content. */
  const contents = () =>
    Object.fromEntries(
      fs
        .readdirSync(dir)
        .sort()
        .map((name) => [name, fs.readFileSync(join(dir, name), "utf8")]),
    );

  it("leaves the original untouched until the swap", async () => {
    await prepare("a.mp3", "b.mp3");
    assert.equal(contents()["a.mp3"], "old a.mp3");
  });

  it("replaces a file under the same name", async () => {
    const results = await swapInReplacements([await prepare("a.mp3", "a.mp3")]);
    assert.deepEqual(results, [{ outputFilePath: join(dir, "a.mp3") }]);
    assert.deepEqual(contents(), { "a.mp3": "new a.mp3" });
  });

  it("renames a file, also when only the case changes", async () => {
    await swapInReplacements([
      await prepare("a.mp3", "b.mp3"),
      await prepare("c.mp3", "C.mp3"),
    ]);
    assert.deepEqual(contents(), { "C.mp3": "new c.mp3", "b.mp3": "new a.mp3" });
  });

  it("lets files trade names", async () => {
    await swapInReplacements([
      await prepare("a.mp3", "b.mp3"),
      await prepare("b.mp3", "a.mp3"),
    ]);
    assert.deepEqual(contents(), { "a.mp3": "new b.mp3", "b.mp3": "new a.mp3" });
  });

  it("never overwrites an unrelated file", async () => {
    fs.writeFileSync(join(dir, "taken.mp3"), "unrelated");
    await swapInReplacements([await prepare("a.mp3", "taken.mp3")]);
    assert.deepEqual(contents(), {
      "taken (1).mp3": "new a.mp3",
      "taken.mp3": "unrelated",
    });
  });

  it("restores the original when a swap fails and still handles the others", async () => {
    const broken = await prepare("a.mp3", "x.mp3");
    fs.rmSync(broken.tempPath);
    const results = await swapInReplacements([
      broken,
      await prepare("b.mp3", "y.mp3"),
    ]);
    assert.match(results[0].error, /ENOENT/);
    assert.deepEqual(contents(), { "a.mp3": "old a.mp3", "y.mp3": "new b.mp3" });
  });
});
