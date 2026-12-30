import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { md5 } from "../src/app/utils/md5.js";

test("the fingerprint is a true MD5, for every length around the edges of its blocks", async () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 127, 128, 129, 191, 192, 1000, 65_537]) {
    const b = randomBytes(n);
    assert.equal(await md5(new Blob([b]), null, 64), createHash("md5").update(b).digest("hex"), `${n} bytes`);
  }
});

test("a big file is read in steps", async () => {
  const b = randomBytes(9 * 2 ** 20 + 5);
  const t = performance.now();
  assert.equal(await md5(new Blob([b])), createHash("md5").update(b).digest("hex"));
  console.log(`${Math.round(b.length / 1000 / (performance.now() - t))} MB a second`);
});
