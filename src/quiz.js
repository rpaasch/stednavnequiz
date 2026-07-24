// Ren spil- og datalogik uden DOM. Bruges af både browseren (app.js) og
// Node-testene (test/quiz.test.mjs). Ingen netværks- eller UI-viden her.

export const DIFFICULTY_STATUSES = {
  easy: ["suAutoriseret"],
  medium: ["suAutoriseret", "officielt"],
  hard: ["officielt", "uofficielt"],
};

export const DIFFICULTY_LABELS = { easy: "Let", medium: "Mellem", hard: "Svær" };

const VALID_STATUS = new Set(["suAutoriseret", "officielt", "uofficielt"]);
const START = "^";
const END = "$";
const VOWELS = /[aeiouyæøå]/i;

/** Deterministisk RNG (mulberry32) — bruges i tests, så output er reproducerbart. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

/** Gør én rå datapost robust: navn påkrævet, resten får rimelige standarder. */
function normalizePlace(raw) {
  if (!raw || typeof raw.name !== "string" || !raw.name.trim()) return null;
  const status = VALID_STATUS.has(raw.status) ? raw.status : "officielt";
  return {
    name: raw.name.trim(),
    type: typeof raw.type === "string" && raw.type ? raw.type : "Ukendt",
    subtype: typeof raw.subtype === "string" ? raw.subtype : "",
    status,
    note: typeof raw.note === "string" ? raw.note : null,
  };
}

/** Indlæser ægte stednavne og opdeler dem efter sværhedsgrad. */
export class PlaceStore {
  constructor(places, attribution = "") {
    this.places = places;
    this.attribution = attribution;
    this._byDifficulty = {};
    for (const [difficulty, statuses] of Object.entries(DIFFICULTY_STATUSES)) {
      const allowed = new Set(statuses);
      this._byDifficulty[difficulty] = places.filter((p) => allowed.has(p.status));
    }
  }

  static fromJSON(obj) {
    const places = (obj?.places ?? []).map(normalizePlace).filter(Boolean);
    if (places.length === 0) throw new Error("datasættet er tomt");
    return new PlaceStore(places, obj.attribution ?? "");
  }

  placesFor(difficulty) {
    return this._byDifficulty[difficulty] ?? [];
  }

  get realNames() {
    return this.places.map((p) => p.name);
  }
}

/**
 * Genererer overbevisende *falske* danske stednavne.
 *
 * To strategier, som `mixed` veksler mellem:
 *  - markov: karakter-n-gram trænet på ægte navne, sampler et nyt navn tegn for tegn.
 *  - blend:  forled fra ét ægte navn + efterled fra et andet (fx "Randers"+"Silkeborg" → "Ranborg").
 *
 * Et kollisionsfilter sikrer at et genereret navn ALDRIG er et ægte navn.
 */
export class FakeNameGenerator {
  constructor(realNames, order = 3) {
    this.order = Math.max(1, order);
    this.realLookup = new Set(realNames.map((n) => n.toLowerCase()));
    // Blend bruger kun ét-ords-navne, så sammensmeltninger ikke bliver rodede.
    this.blendSources = realNames.filter((n) => !n.includes(" ") && n.length >= 4);

    this.model = new Map();
    const pad = START.repeat(this.order);
    for (const name of realNames) {
      const padded = pad + name + END;
      for (let i = this.order; i < padded.length; i++) {
        const ctx = padded.slice(i - this.order, i);
        let bucket = this.model.get(ctx);
        if (!bucket) {
          bucket = [];
          this.model.set(ctx, bucket);
        }
        bucket.push(padded[i]);
      }
    }
  }

  generate(rng = Math.random, strategy = "mixed") {
    for (let attempt = 0; attempt < 40; attempt++) {
      const chosen = strategy === "mixed" ? (rng() < 0.5 ? "markov" : "blend") : strategy;
      const candidate = chosen === "blend" ? this._blend(rng) : this._markov(rng);
      if (candidate && this._isPlausible(candidate)) return this._normalize(candidate);
    }
    return this._normalize(this._guaranteedBlend(rng));
  }

  _markov(rng) {
    let ctx = START.repeat(this.order);
    let out = "";
    for (let i = 0; i < 24; i++) {
      const choices = this.model.get(ctx);
      if (!choices || choices.length === 0) break;
      const next = pick(choices, rng);
      if (next === END) break;
      out += next;
      ctx = (ctx + next).slice(-this.order);
    }
    return out || null;
  }

  _blend(rng) {
    if (this.blendSources.length < 2) return null;
    const a = pick(this.blendSources, rng);
    const b = pick(this.blendSources, rng);
    if (a === b) return null;
    const cutA = Math.max(2, Math.floor(a.length / 2));
    const cutB = Math.min(b.length - 1, Math.max(1, Math.floor(b.length / 2)));
    return a.slice(0, cutA) + b.slice(cutB);
  }

  _guaranteedBlend(rng) {
    for (let i = 0; i < 20; i++) {
      const candidate = this._blend(rng);
      if (candidate && this._isPlausible(candidate)) return candidate;
    }
    const stems = this.blendSources.length ? this.blendSources : ["Nør", "Sønder", "Bjerg"];
    const leds = ["rup", "lev", "toft", "bjerg", "mose", "gård", "holm", "næs", "kær", "mark", "by"];
    const stem = pick(stems, rng);
    const head = stem.slice(0, Math.max(2, Math.floor(stem.length / 2)));
    const simple = head + pick(leds, rng);
    // Sidste værn: aldrig aflevér noget der faktisk er et ægte navn.
    return this.realLookup.has(simple.toLowerCase()) ? "Ny" + simple : simple;
  }

  _isPlausible(candidate) {
    if (candidate.length < 3 || candidate.length > 20) return false;
    if (!VOWELS.test(candidate)) return false;
    return !this.realLookup.has(candidate.toLowerCase());
  }

  _normalize(candidate) {
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }
}

function realReveal(place) {
  const parts = ["Ægte sted"];
  if (place.subtype) parts.push(place.subtype);
  else if (place.type !== "Ukendt") parts.push(place.type.toLowerCase());
  let text = parts.join(" · ");
  const statusText = {
    suAutoriseret: " · autoriseret af Stednavneudvalget",
    officielt: " · officielt navn",
    uofficielt: " · uofficielt navn",
  };
  text += statusText[place.status] ?? "";
  if (place.note) text += "\n" + place.note;
  return text;
}

/** Er spillerens svar korrekt? `answeredReal` = spilleren gættede "ægte". */
export function isCorrect(question, answeredReal) {
  return answeredReal === question.isReal;
}

/** Løbende pointtal for en runde. */
export class ScoreState {
  constructor() {
    this.score = 0;
    this.streak = 0;
    this.longestStreak = 0;
    this.answered = 0;
  }

  record(correct) {
    this.answered += 1;
    if (correct) {
      this.score += 1;
      this.streak += 1;
      this.longestStreak = Math.max(this.longestStreak, this.streak);
    } else {
      this.streak = 0;
    }
  }
}

/** Bygger spørgsmål ud fra en PlaceStore og en FakeNameGenerator. */
export class QuizEngine {
  constructor(store, difficulty) {
    this.difficulty = difficulty;
    this.pool = store.placesFor(difficulty);
    this.generator = new FakeNameGenerator(store.realNames);
  }

  get hasRealPlaces() {
    return this.pool.length > 0;
  }

  /** Lav næste spørgsmål — ~50/50 ægte/opdigtet. */
  makeQuestion(rng = Math.random) {
    const wantReal = this.pool.length > 0 ? rng() < 0.5 : false;
    if (wantReal) {
      const place = pick(this.pool, rng);
      return { displayName: place.name, isReal: true, place, reveal: realReveal(place) };
    }
    const fake = this.generator.generate(rng);
    return {
      displayName: fake,
      isReal: false,
      place: null,
      reveal: "Opdigtet — sammensat af generatoren ud fra ægte danske stednavne.",
    };
  }
}
