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
    kommune: typeof raw.kommune === "string" && raw.kommune ? raw.kommune : null,
    lon: typeof raw.lon === "number" ? raw.lon : null,
    lat: typeof raw.lat === "number" ? raw.lat : null,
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

// Danske stednavne-endelser (led). Bruges til at splitte ægte navne i stamme +
// endelse, så et falsk navn altid ender "dansk". Længst først ved match.
const LEDS = [
  "strup", "drup", "trup", "bjerg", "borg", "gård", "holm", "næs", "lund",
  "toft", "have", "skov", "sted", "inge", "ager", "mose", "mark", "kær",
  "høj", "dal", "bæk", "vad", "felt", "balle", "løse", "slev", "lev",
  "rup", "by", "um", "ing", "enge", "sø",
];

// Et falsk navn må ikke ligne "vrøvl": ingen 4+ konsonanter i træk.
const CONSONANT_RUN = /[bcdfghjklmnpqrstvwxz]{4,}/i;
const NOT_ONE_WORD = /[ \-]/;

/**
 * Genererer overbevisende *falske* danske stednavne.
 *
 * Primær strategi (blend): tag STAMMEN fra ét ægte navn + en rigtig dansk
 * ENDELSE (led) fra et andet, fx "Bry" + "ager" = "Bryager". Fordi endelsen
 * altid er et ægte led, ender resultatet aldrig i vrøvl.
 * Reserve (markov): karakter-n-gram, kun brugt når blend ikke kan levere.
 *
 * Et kollisionsfilter + plausibilitetsfilter sikrer at et genereret navn
 * ALDRIG er et ægte navn og aldrig ligner tydeligt vrøvl.
 */
export class FakeNameGenerator {
  constructor(realNames, order = 3) {
    this.order = Math.max(1, order);
    this.realLookup = new Set(realNames.map((n) => n.toLowerCase()));
    const singles = realNames.filter((n) => !NOT_ONE_WORD.test(n) && n.length >= 4);

    // Split hvert ægte navn i stamme + kendt endelse.
    const leds = [...LEDS].sort((a, b) => b.length - a.length);
    this.stems = [];
    this.leds = [];
    for (const name of singles) {
      const lower = name.toLowerCase();
      const led = leds.find((l) => lower.endsWith(l) && lower.length - l.length >= 2);
      if (!led) continue;
      this.leds.push(led);
      const stem = name.slice(0, name.length - led.length);
      // Kun "rene" stammer: må ikke ende på to konsonanter (undgår Lomm+skov → Lommskov).
      if (!/[bcdfghjklmnpqrstvwxz]{2}$/i.test(stem)) this.stems.push(stem);
    }

    // Markov-model som reserve.
    this.model = new Map();
    const pad = START.repeat(this.order);
    for (const name of singles) {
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
    for (let attempt = 0; attempt < 60; attempt++) {
      let candidate;
      if (strategy === "markov") candidate = this._markov(rng);
      else if (strategy === "blend") candidate = this._blend(rng);
      else candidate = rng() < 0.82 ? this._blend(rng) : this._markov(rng);
      if (candidate && this._isPlausible(candidate)) return this._normalize(candidate);
    }
    return this._normalize(this._guaranteedBlend(rng));
  }

  // Stamme fra ét ægte navn + endelse fra et andet, med søm-oprydning.
  _blend(rng) {
    if (this.stems.length < 2 || this.leds.length < 1) return null;
    let stem = pick(this.stems, rng);
    let led = pick(this.leds, rng);
    if (!stem) return null;
    const isVowel = (c) => "aeiouyæøå".includes(c);
    const sLast = stem[stem.length - 1].toLowerCase();
    const lFirst = led[0].toLowerCase();
    if (isVowel(sLast) && isVowel(lFirst) && stem.length > 2) {
      stem = stem.slice(0, -1); // undgå vokal-hiatus: "Karle" + "ing" -> "Karling"
    } else if (sLast === lFirst) {
      led = led.slice(1); // undgå doblet konsonant: "Vester" + "rup" -> "Vesterup"
    }
    return stem + led;
  }

  _markov(rng) {
    let ctx = START.repeat(this.order);
    let out = "";
    for (let i = 0; i < 20; i++) {
      const choices = this.model.get(ctx);
      if (!choices || choices.length === 0) break;
      const next = pick(choices, rng);
      if (next === END) break;
      out += next;
      ctx = (ctx + next).slice(-this.order);
    }
    return out || null;
  }

  _guaranteedBlend(rng) {
    for (let i = 0; i < 30; i++) {
      const candidate = this._blend(rng);
      if (candidate && this._isPlausible(candidate)) return candidate;
    }
    const stems = this.stems.length ? this.stems : ["Nør", "Bjerg", "Søndre"];
    const simple = pick(stems, rng) + pick(["rup", "lev", "by", "toft", "bjerg", "gård"], rng);
    // Sidste værn: aldrig aflevér noget der faktisk er et ægte navn.
    return this.realLookup.has(simple.toLowerCase()) ? "Ny" + simple : simple;
  }

  _isPlausible(candidate) {
    if (NOT_ONE_WORD.test(candidate)) return false;           // kun ét ord
    if (candidate.length < 4 || candidate.length > 15) return false;
    if (!VOWELS.test(candidate)) return false;
    if (CONSONANT_RUN.test(candidate)) return false;          // ingen 4+ konsonanter
    return !this.realLookup.has(candidate.toLowerCase());
  }

  _normalize(candidate) {
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }
}

function realReveal(place) {
  const parts = ["Ægte sted"];
  if (place.subtype) parts.push(place.subtype.replace(/([a-zæøå])([A-ZÆØÅ])/g, "$1 $2").toLowerCase());
  else if (place.type !== "Ukendt") parts.push(place.type.toLowerCase());
  let text = parts.join(" · ");
  // Autoriseret er langt de flestes status — vis kun de mere sjældne/interessante.
  const statusText = {
    officielt: " · officielt navn",
    uofficielt: " · uofficielt navn",
  };
  text += statusText[place.status] ?? "";
  if (place.kommune) text += "\n" + place.kommune + " Kommune";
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
    return { displayName: fake, isReal: false, place: null, reveal: "Findes ikke — opdigtet." };
  }
}
