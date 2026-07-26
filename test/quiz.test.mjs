import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  PlaceStore,
  FakeNameGenerator,
  QuizEngine,
  ScoreState,
  isCorrect,
  mulberry32,
} from "../src/quiz.js";

const here = dirname(fileURLToPath(import.meta.url));
const seed = JSON.parse(readFileSync(join(here, "..", "data", "places_seed.json"), "utf-8"));

const sampleReal = [
  "Aarhus", "Randers", "Silkeborg", "Horsens", "Skanderborg", "Viborg",
  "Herning", "Holstebro", "Ringkøbing", "Struer", "Lemvig", "Grenaa",
  "Ebeltoft", "Hobro", "Mariager", "Hadsund", "Bjerringbro", "Hammel",
  "Østergård", "Vestergård", "Nørregård", "Møllegård",
];

test("genererede navne er aldrig ægte", () => {
  const gen = new FakeNameGenerator(sampleReal);
  const realSet = new Set(sampleReal.map((n) => n.toLowerCase()));
  const rng = mulberry32(1);
  for (let i = 0; i < 500; i++) {
    const fake = gen.generate(rng);
    assert.ok(!realSet.has(fake.toLowerCase()), `producerede ægte navn: ${fake}`);
  }
});

test("deterministisk for samme seed", () => {
  const a = new FakeNameGenerator(sampleReal);
  const b = new FakeNameGenerator(sampleReal);
  const ra = mulberry32(99);
  const rb = mulberry32(99);
  for (let i = 0; i < 50; i++) {
    assert.equal(a.generate(ra), b.generate(rb));
  }
});

test("output er plausibelt", () => {
  const gen = new FakeNameGenerator(sampleReal);
  const rng = mulberry32(7);
  for (let i = 0; i < 300; i++) {
    const fake = gen.generate(rng);
    assert.ok(fake.length >= 4 && fake.length <= 15, `længde: ${fake}`);
    assert.ok(fake[0] === fake[0].toUpperCase(), `versal start: ${fake}`);
    assert.ok(/[aeiouyæøå]/i.test(fake), `mangler vokal: ${fake}`);
    assert.ok(!/[ \-]/.test(fake), `skal være ét ord: ${fake}`);
    assert.ok(!/[bcdfghjklmnpqrstvwxz]{4,}/i.test(fake), `4+ konsonanter: ${fake}`);
  }
});

test("begge strategier laver falske navne", () => {
  const gen = new FakeNameGenerator(sampleReal);
  const realSet = new Set(sampleReal.map((n) => n.toLowerCase()));
  const rng = mulberry32(3);
  for (let i = 0; i < 100; i++) {
    const markov = gen.generate(rng, "markov");
    const blend = gen.generate(rng, "blend");
    assert.ok(!realSet.has(markov.toLowerCase()));
    assert.ok(!realSet.has(blend.toLowerCase()));
  }
});

test("startdatasættet indlæses og opdeles i puljer", () => {
  const store = PlaceStore.fromJSON(seed);
  assert.ok(store.places.length >= 100, `for få navne: ${store.places.length}`);
  assert.ok(store.attribution.length > 0);
  assert.ok(store.placesFor("easy").every((p) => p.status === "suAutoriseret"));
  assert.ok(store.placesFor("hard").every((p) => p.status !== "suAutoriseret"));
  assert.ok(store.placesFor("easy").length > 0);
  assert.ok(store.placesFor("medium").length > 0);
  assert.ok(store.placesFor("hard").length > 0);
});

test("lempelig normalisering af skæve poster", () => {
  const store = PlaceStore.fromJSON({
    places: [{ name: "Uklarby" }, { name: "Mystiksted", status: "vås" }, { name: "  " }, {}],
  });
  assert.equal(store.places.length, 2);
  assert.ok(store.places.every((p) => p.status === "officielt"));
  assert.equal(store.places[0].type, "Ukendt");
  assert.equal(store.places[0].subtype, "");
});

test("tomt datasæt kaster fejl", () => {
  assert.throws(() => PlaceStore.fromJSON({ places: [] }));
});

test("ScoreState tæller stime korrekt", () => {
  const s = new ScoreState();
  s.record(true);
  s.record(true);
  s.record(false);
  s.record(true);
  assert.equal(s.score, 3);
  assert.equal(s.answered, 4);
  assert.equal(s.streak, 1);
  assert.equal(s.longestStreak, 2);
});

test("isCorrect", () => {
  assert.equal(isCorrect({ isReal: true }, true), true);
  assert.equal(isCorrect({ isReal: true }, false), false);
  assert.equal(isCorrect({ isReal: false }, false), true);
});

test("spørgsmål: ægte kommer fra puljen, begge slags optræder", () => {
  const store = PlaceStore.fromJSON(seed);
  const engine = new QuizEngine(store, "medium");
  const poolNames = new Set(store.placesFor("medium").map((p) => p.name));
  const rng = mulberry32(5);
  let reals = 0;
  let fakes = 0;
  for (let i = 0; i < 600; i++) {
    const q = engine.makeQuestion(rng);
    if (q.isReal) {
      reals++;
      assert.ok(q.place);
      assert.ok(poolNames.has(q.displayName), `uden for pulje: ${q.displayName}`);
    } else {
      fakes++;
      assert.equal(q.place, null);
    }
  }
  assert.ok(reals > 0, "ingen ægte spørgsmål");
  assert.ok(fakes > 0, "ingen opdigtede spørgsmål");
});
