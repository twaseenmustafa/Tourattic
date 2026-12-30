import { test } from "node:test";
import assert from "node:assert/strict";
import { measure, pickHighlights, caption, captions } from "../src/app/utils/highlights.js";

const S = 64;
const img = (f) => {
  const d = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) d.set([...f(x, y), 255], (y * S + x) * 4);
  return measure(d, S, S);
};
const flat = (r, g, b) => img(() => [r, g, b]);
const at = (min) => new Date(Date.UTC(2026, 6, 1, 8) + min * 60e3).toISOString();
// Distinct hashes so no two hand-made photos count as near-copies.
const m = (sharp, i = 0) => ({ sharp, light: 0.5, clipped: 0, colour: 0.5, warm: 0, blue: 0, green: 0, hash: (BigInt(i) * 0x0f0f0f0f0f0f0f0fn).toString(16).padStart(16, "0") });

test("measure: checkerboard is sharper than flat grey", () => {
  const checker = img((x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0]));
  assert.ok(checker.sharp > 0.9);
  assert.equal(flat(128, 128, 128).sharp, 0);
  assert.match(checker.hash, /^[0-9a-f]{16}$/);
});

test("measure: black is dark, white is clipped", () => {
  assert.ok(flat(0, 0, 0).light < 0.05);
  assert.ok(flat(255, 255, 255).clipped > 0.9);
  assert.equal(flat(128, 128, 128).clipped, 0);
});

test("measure: orange is warm, blue is blue", () => {
  const orange = flat(255, 140, 0), blue = flat(0, 90, 255), green = flat(40, 180, 60);
  assert.ok(orange.warm > 0.9 && orange.blue === 0);
  assert.ok(blue.blue > 0.9 && blue.warm === 0);
  assert.ok(green.green > 0.9);
  assert.ok(orange.colour > flat(128, 128, 128).colour);
});

test("pickHighlights: near-copies collapse only when close in time", () => {
  const photo = img((x, y) => [(x * 4) % 256, (y * 7) % 256, ((x * y) >> 3) % 256]);
  assert.equal(pickHighlights([{ id: "a", takenAt: at(0), m: photo }, { id: "b", takenAt: at(1), m: photo }]).length, 1);
  assert.equal(pickHighlights([{ id: "a", takenAt: at(0), m: photo }, { id: "b", takenAt: at(120), m: photo }]).length, 2);
});

test("pickHighlights: one per moment, in time order", () => {
  // Moment 1 has the three best photos, so a plain top-3 would take only moment 1.
  const items = [
    { id: "c1", takenAt: at(300), m: m(0.2, 7) },
    { id: "a1", takenAt: at(0), m: m(0.9, 1) },
    { id: "a2", takenAt: at(10), m: m(0.95, 2) },
    { id: "a3", takenAt: at(20), m: m(0.85, 3) },
    { id: "b1", takenAt: at(150), m: m(0.3, 4) },
    { id: "b2", takenAt: at(160), m: m(0.4, 5) },
    { id: "c2", takenAt: at(310), m: null },
  ];
  assert.deepEqual(pickHighlights(items, 3).map((i) => i.id), ["a2", "b2", "c2"]);
  assert.equal(pickHighlights(items, 1).length, 1);
  assert.equal(pickHighlights([{ id: "x", takenAt: at(0), m: null }], 0).length, 1);
});

test("pickHighlights: a tie prefers a new member", () => {
  const items = [
    { id: "a1", memberId: "ann", takenAt: at(0), m: m(0.5, 1) },
    { id: "a2", memberId: "ann", takenAt: at(10), m: m(0.5, 2) },
    { id: "b1", memberId: "bob", takenAt: at(20), m: m(0.5, 3) },
  ];
  assert.ok(pickHighlights(items, 2).some((i) => i.memberId === "bob"));
});

test("caption: stable, 2 to 4 words, plain", () => {
  const ctxs = [{ first: true }, { last: true }, { hour: 18 }, { hour: 23 }, { hour: 12 }];
  const ms = [flat(255, 140, 0), flat(0, 90, 255), flat(40, 180, 60), img((x) => [[255, 0, 0], [0, 200, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255]][x % 5]), flat(128, 128, 128), null];
  const seen = new Set();
  for (const c of ctxs)
    for (const mm of ms)
      for (let i = 0; i < 300; i++) {
        const it = { id: `p${i}`, m: mm };
        const l = caption(it, c);
        assert.equal(caption({ ...it }, c), l);
        seen.add(l);
      }
  assert.equal(seen.size, 8 * 12); // every hand-written line is reachable and checked
  for (const l of seen) {
    const words = l.split(" ").length;
    assert.ok(words >= 2 && words <= 4, l);
    assert.match(l, /^[A-Za-z ,']+$/, l);
    assert.ok(!l.includes("!") && !l.endsWith("."), l);
  }
});

test("captions never repeat inside one story", () => {
  const grey = flat(128, 128, 128);
  const story = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, takenAt: at(i * 30), m: grey }));
  const lines = captions(story, { firstId: "s0", lastId: "s9" });
  assert.equal(new Set(lines).size, lines.length);
  assert.equal(lines.length, 10);
  const many = captions(Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, takenAt: at(0), m: grey })));
  assert.equal(many.length, 30);
});

test("the colours of a photo: five that differ, light to dark, as soft washes of one lightness", async () => {
  const { pickColours, tonesOf } = await import("../src/app/utils/colours.js");
  const data = [[250, 250, 240], [40, 120, 200], [20, 60, 30], [230, 120, 40], [10, 10, 20]].flatMap((c) => Array(200).fill([...c, 255]).flat());
  assert.deepEqual(pickColours(data).map((c) => c.join()), ["250,250,240", "230,120,40", "40,120,200", "20,60,30", "10,10,20"]);
  assert.equal(pickColours(Array(64).fill([9, 9, 9, 255]).flat()).length, 1); // a black picture
  const tones = Object.values(tonesOf(["rgb(40 120 200)", "rgb(9 9 9)"]));
  assert.deepEqual(tones, ["hsl(210 62% 86%)", "hsl(0 0% 86%)", "hsl(0 0% 86%)"]);
});
