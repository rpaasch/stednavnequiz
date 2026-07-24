// UI-lag: binder DOM til den rene spil-logik i quiz.js.
import { PlaceStore, QuizEngine, ScoreState, isCorrect, DIFFICULTY_LABELS } from "./quiz.js";

const ROUND_LENGTH = 10;
const STORE_KEYS = { best: "sq_bestScore", streak: "sq_longestStreak", difficulty: "sq_difficulty" };
const DIFFICULTY_HINTS = {
  easy: "Kendte byer og autoriserede navne.",
  medium: "Byer og officielle navne blandet.",
  hard: "Også obskure gård- og marknavne.",
};

const $ = (id) => document.getElementById(id);
const screens = {
  home: $("screen-home"),
  quiz: $("screen-quiz"),
  result: $("screen-result"),
  about: $("screen-about"),
};

const state = {
  store: null,
  engine: null,
  score: new ScoreState(),
  current: null,
  answered: false,
  difficulty: localStorage.getItem(STORE_KEYS.difficulty) || "medium",
};

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

function getInt(key) {
  return parseInt(localStorage.getItem(key) || "0", 10) || 0;
}

// ---- Hjem ----

function renderHome() {
  $("home-best").textContent = `${getInt(STORE_KEYS.best)}/${ROUND_LENGTH}`;
  $("home-streak").textContent = `${getInt(STORE_KEYS.streak)}`;
  for (const btn of document.querySelectorAll("#difficulty button")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.difficulty === state.difficulty));
  }
  $("difficulty-hint").textContent = DIFFICULTY_HINTS[state.difficulty];
}

function selectDifficulty(value) {
  state.difficulty = value;
  localStorage.setItem(STORE_KEYS.difficulty, value);
  renderHome();
}

// ---- Spil ----

function startRound() {
  state.engine = new QuizEngine(state.store, state.difficulty);
  state.score = new ScoreState();
  nextQuestion();
  showScreen("quiz");
}

function nextQuestion() {
  state.current = state.engine.makeQuestion();
  state.answered = false;
  $("name-card").textContent = state.current.displayName;
  $("progress").textContent = `Spørgsmål ${Math.min(state.score.answered + 1, ROUND_LENGTH)}/${ROUND_LENGTH}`;
  $("streak").textContent = `🔥 ${state.score.streak}`;
  $("feedback").hidden = true;
  $("answers").hidden = false;
}

function answer(answeredReal) {
  if (state.answered) return;
  state.answered = true;
  const correct = isCorrect(state.current, answeredReal);
  state.score.record(correct);

  const verdict = $("verdict");
  verdict.textContent = correct ? "Rigtigt!" : "Forkert";
  verdict.className = `verdict ${correct ? "correct" : "wrong"}`;
  $("reveal").textContent = state.current.reveal;
  $("next-btn").textContent = state.score.answered >= ROUND_LENGTH ? "Se resultat" : "Næste";
  $("streak").textContent = `🔥 ${state.score.streak}`;
  $("answers").hidden = true;
  $("feedback").hidden = false;
}

function advance() {
  if (state.score.answered >= ROUND_LENGTH) finishRound();
  else nextQuestion();
}

// ---- Resultat ----

function finishRound() {
  const { score, longestStreak } = state.score;
  const prevBest = getInt(STORE_KEYS.best);
  localStorage.setItem(STORE_KEYS.best, String(Math.max(prevBest, score)));
  localStorage.setItem(STORE_KEYS.streak, String(Math.max(getInt(STORE_KEYS.streak), longestStreak)));

  const headlines = [
    [ROUND_LENGTH, "Perfekt!"],
    [Math.ceil(ROUND_LENGTH * 0.75), "Flot klaret!"],
    [Math.ceil(ROUND_LENGTH * 0.5), "Godt gået"],
    [0, "Øvelse gør mester"],
  ];
  $("result-headline").textContent = headlines.find(([t]) => score >= t)[1];
  $("result-score").textContent = `${score} / ${ROUND_LENGTH} rigtige`;
  $("result-streak").textContent = `${longestStreak}`;
  $("result-difficulty").textContent = DIFFICULTY_LABELS[state.difficulty];
  $("record-badge").hidden = !(score > prevBest && score > 0);

  showScreen("result");
}

// ---- Om ----

function renderAbout() {
  $("credit").textContent =
    state.store.attribution ||
    "Frie geografiske data — Klimadatastyrelsen (DAWA / Danske Stednavne).";
}

// ---- Opstart ----

async function loadStore() {
  // Standalone-udgaven (build_standalone.py) indlejrer data her — så springes fetch over.
  if (globalThis.STEDNAVNE_DATA) return PlaceStore.fromJSON(globalThis.STEDNAVNE_DATA);
  for (const file of ["data/places_full.json", "data/places_seed.json"]) {
    try {
      const res = await fetch(file, { cache: "no-cache" });
      if (res.ok) return PlaceStore.fromJSON(await res.json());
    } catch {
      /* prøv næste */
    }
  }
  throw new Error("kunne ikke indlæse stednavne");
}

function wireEvents() {
  document.querySelectorAll("#difficulty button").forEach((btn) =>
    btn.addEventListener("click", () => selectDifficulty(btn.dataset.difficulty))
  );
  $("start-btn").addEventListener("click", startRound);
  $("about-btn").addEventListener("click", () => {
    renderAbout();
    showScreen("about");
  });
  $("about-back").addEventListener("click", () => showScreen("home"));
  $("quit-btn").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
  document.querySelectorAll("#answers .btn").forEach((btn) =>
    btn.addEventListener("click", () => answer(btn.dataset.answer === "real"))
  );
  $("next-btn").addEventListener("click", advance);
  $("again-btn").addEventListener("click", startRound);
  $("home-btn").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
}

async function init() {
  try {
    state.store = await loadStore();
  } catch (err) {
    $("name-card"); // no-op guard
    document.getElementById("app").innerHTML =
      '<section class="screen"><div class="spacer"></div>' +
      '<h1 style="text-align:center">Kunne ikke indlæse stednavne</h1>' +
      '<p style="text-align:center;color:var(--muted)">Åbn appen via en webserver (ikke som lokal fil), ' +
      "så data kan hentes.</p><div class=\"spacer\"></div></section>";
    return;
  }
  wireEvents();
  renderHome();
  showScreen("home");
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}

init();
