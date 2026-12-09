import { $, el, show, store, session, countdown, SHAPES } from "/common.js";

const SCREENS = ["create", "loading", "editor", "lobby", "question", "leaderboard", "podiumScreen"];
const go = (id) => show(id, SCREENS);
const socket = io();

let quiz = null; // cuestionario en edición / en juego
let savedId = null; // id en "Mis cuestionarios"
let stopTimer = () => {};

// ===================================================================
// 1. Crear
// ===================================================================
let mode = "topic";
let chosenFile = null;

document.querySelectorAll(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    mode = b.dataset.tab;
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== mode));
  }),
);

const drop = $("#drop");
const fileInput = $("#file");
drop.addEventListener("click", () => fileInput.click());
drop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && fileInput.click());
fileInput.addEventListener("change", () => setFile(fileInput.files[0]));
["dragenter", "dragover"].forEach((ev) =>
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add("over");
  }),
);
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  setFile(e.dataTransfer.files[0]);
});

function setFile(f) {
  chosenFile = f || null;
  $("#dropText").replaceChildren(
    f ? el("span", {}, el("strong", {}, "📎 " + f.name), el("br"), el("small", {}, `${(f.size / 1024 / 1024).toFixed(2)} MB · pulsa para cambiarlo`)) : "Ningún archivo",
  );
}

const LOADING_MSGS = ["Leyendo el contenido…", "Buscando lo importante…", "Escribiendo preguntas…", "Inventando respuestas trampa…", "Dando los últimos retoques…"];

$("#genForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#genError");
  err.classList.add("hidden");

  const fd = new FormData();
  if (mode === "topic") {
    const topic = $("#topic").value.trim();
    if (!topic) return showError(err, "Escribe un tema.");
    fd.append("topic", topic);
  } else {
    if (!chosenFile) return showError(err, "Elige un archivo con tu temario.");
    fd.append("file", chosenFile);
    fd.append("topic", $("#focus").value.trim());
  }
  fd.append("numQuestions", $("#num").value);
  fd.append("difficulty", $("#difficulty").value);
  fd.append("timeLimit", $("#time").value);
  fd.append("language", $("#language").value);

  go("loading");
  let i = 0;
  $("#loadingMsg").textContent = LOADING_MSGS[0];
  const msgTimer = setInterval(() => ($("#loadingMsg").textContent = LOADING_MSGS[++i % LOADING_MSGS.length]), 6000);
  try {
    const res = await fetch("/api/generate", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({ error: "Respuesta inesperada del servidor." }));
    if (!res.ok) throw new Error(data.error || "Error generando el cuestionario.");
    quiz = data;
    savedId = null;
    saveQuiz(); // se guarda automáticamente
    openEditor();
  } catch (ex) {
    go("create");
    showError(err, ex.message);
  } finally {
    clearInterval(msgTimer);
  }
});

$("#blankBtn").addEventListener("click", () => {
  quiz = { title: "Mi cuestionario", questions: [blankQuestion()] };
  savedId = null;
  openEditor();
});

function showError(box, msg) {
  box.textContent = msg;
  box.classList.remove("hidden");
}

// ---------- Mis cuestionarios ----------
const SAVED_KEY = "chispa:quizzes";

function saveQuiz() {
  const list = store.get(SAVED_KEY, []);
  if (!savedId) savedId = "q" + Date.now();
  const entry = { id: savedId, savedAt: Date.now(), quiz };
  const idx = list.findIndex((x) => x.id === savedId);
  if (idx >= 0) list[idx] = entry;
  else list.unshift(entry);
  store.set(SAVED_KEY, list.slice(0, 40));
  renderSaved();
}

function renderSaved() {
  const list = store.get(SAVED_KEY, []);
  const box = $("#savedList");
  if (!list.length) {
    box.replaceChildren(el("p", { class: "muted", style: "margin:0" }, "Aquí aparecerán los cuestionarios que generes."));
    return;
  }
  box.replaceChildren(
    ...list.map((item) =>
      el(
        "div",
        { class: "saved-item" },
        el("div", { class: "grow" }, el("b", {}, item.quiz.title), el("small", { class: "muted" }, `${item.quiz.questions.length} preguntas · ${new Date(item.savedAt).toLocaleDateString()}`)),
        el("button", {
          class: "icon-btn",
          title: "Abrir",
          onclick: () => {
            quiz = structuredClone(item.quiz);
            savedId = item.id;
            openEditor();
          },
        }, "Abrir"),
        el("button", {
          class: "icon-btn",
          title: "Borrar",
          onclick: () => {
            if (!confirm(`¿Borrar «${item.quiz.title}»?`)) return;
            store.set(SAVED_KEY, store.get(SAVED_KEY, []).filter((x) => x.id !== item.id));
            renderSaved();
          },
        }, "🗑"),
      ),
    ),
  );
}
renderSaved();

$("#importFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.questions)) throw new Error();
    quiz = { title: String(data.title || "Cuestionario importado"), questions: data.questions };
    savedId = null;
    saveQuiz();
    openEditor();
  } catch {
    alert("Ese archivo no parece un cuestionario válido.");
  }
  e.target.value = "";
});

// ===================================================================
// 2. Editor
// ===================================================================
function blankQuestion() {
  return { question: "", options: ["", "", "", ""], correctIndex: 0, explanation: "", timeLimit: parseInt($("#time").value, 10) || 20 };
}

function openEditor() {
  $("#title").value = quiz.title;
  renderQuestions();
  $("#editError").classList.add("hidden");
  go("editor");
}

$("#title").addEventListener("input", (e) => (quiz.title = e.target.value));

function renderQuestions() {
  $("#qList").replaceChildren(...quiz.questions.map(questionCard));
}

function questionCard(q, qi) {
  const name = "c" + qi + "_" + Math.random().toString(36).slice(2, 6);
  const optRow = (text, oi) =>
    el(
      "div",
      { class: "opt-row" },
      el("input", {
        type: "radio",
        name,
        title: "Marcar como correcta",
        checked: q.correctIndex === oi,
        onchange: () => (q.correctIndex = oi),
      }),
      el("span", { class: `shape opt-${oi}` }, SHAPES[oi]),
      el("input", { class: "input", value: text, placeholder: `Respuesta ${oi + 1}`, maxlength: 120, oninput: (e) => (q.options[oi] = e.target.value) }),
      q.options.length > 2
        ? el("button", {
            class: "icon-btn",
            title: "Quitar respuesta",
            onclick: () => {
              q.options.splice(oi, 1);
              if (q.correctIndex >= q.options.length || q.correctIndex === oi) q.correctIndex = 0;
              else if (q.correctIndex > oi) q.correctIndex--;
              renderQuestions();
            },
          }, "✕")
        : null,
    );

  return el(
    "div",
    { class: "qcard" },
    el(
      "div",
      { class: "qhead" },
      el("span", { class: "qnum" }, qi + 1),
      el("input", { class: "input", value: q.question, placeholder: "Escribe la pregunta", maxlength: 300, style: "font-weight:800", oninput: (e) => (q.question = e.target.value) }),
    ),
    q.options.map(optRow),
    el(
      "div",
      { class: "qfoot" },
      q.options.length < 4
        ? el("button", { class: "icon-btn", onclick: () => (q.options.push(""), renderQuestions()) }, "＋ respuesta")
        : null,
      el("label", {}, "⏱ ", el("select", { class: "icon-btn", onchange: (e) => (q.timeLimit = +e.target.value) },
        [5, 10, 20, 30, 60, 90].map((t) => el("option", { value: t, selected: q.timeLimit === t }, `${t} s`)))),
      el("button", { class: "icon-btn", disabled: qi === 0, onclick: () => move(qi, -1) }, "↑"),
      el("button", { class: "icon-btn", disabled: qi === quiz.questions.length - 1, onclick: () => move(qi, 1) }, "↓"),
      el("button", {
        class: "icon-btn",
        style: "margin-left:auto",
        onclick: () => {
          quiz.questions.splice(qi, 1);
          renderQuestions();
        },
      }, "🗑 Borrar"),
    ),
    q.explanation ? el("div", { class: "muted", style: "font-size:14px;margin-top:8px" }, "💡 " + q.explanation) : null,
  );
}

function move(i, d) {
  const qs = quiz.questions;
  [qs[i], qs[i + d]] = [qs[i + d], qs[i]];
  renderQuestions();
}

$("#addQ").addEventListener("click", () => {
  quiz.questions.push(blankQuestion());
  renderQuestions();
  $("#qList").lastElementChild?.scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#saveQ").addEventListener("click", (e) => {
  saveQuiz();
  e.target.textContent = "✅ Guardado";
  setTimeout(() => (e.target.textContent = "💾 Guardar"), 1500);
});
$("#exportQ").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(quiz, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: (quiz.title || "quiz").replace(/[^\p{L}\p{N} _-]/gu, "") + ".json" });
  a.click();
  URL.revokeObjectURL(a.href);
});
$("#backBtn").addEventListener("click", () => go("create"));

function validQuestions() {
  return quiz.questions
    .map((q) => ({ ...q, question: q.question.trim(), options: q.options.map((o) => o.trim()) }))
    .filter((q) => q.question && q.options.length >= 2 && q.options.every(Boolean));
}

$("#playBtn").addEventListener("click", () => {
  const valid = validQuestions();
  const err = $("#editError");
  if (!valid.length) return showError(err, "Necesitas al menos una pregunta completa (texto y todas sus respuestas).");
  if (valid.length < quiz.questions.length && !confirm(`${quiz.questions.length - valid.length} pregunta(s) están incompletas y se saltarán. ¿Seguir?`)) return;
  saveQuiz();
  createGame({ ...quiz, questions: valid });
});

// ===================================================================
// 3. Partida
// ===================================================================
const HOST_KEY = "chispa:host";
let lastQuiz = null;

function createGame(q) {
  lastQuiz = q;
  socket.emit("host:create", { quiz: q }, (res) => {
    if (res.error) return alert(res.error);
    session.set(HOST_KEY, { pin: res.pin, hostToken: res.hostToken });
    openLobby(res.pin, res.title, []);
  });
}

function openLobby(pin, title, players) {
  $("#lobbyTitle").textContent = title;
  $("#pinText").textContent = pin.replace(/(\d{3})(\d{3})/, "$1 $2");
  const joinUrl = `${location.origin}/play.html?pin=${pin}`;
  $("#joinUrl").textContent = location.host;
  $("#qr").src = "/api/qr?text=" + encodeURIComponent(joinUrl);
  renderPlayers(players);
  go("lobby");
}

function renderPlayers(players) {
  $("#playerCount").textContent = players.length;
  $("#startBtn").disabled = players.length === 0;
  $("#players").replaceChildren(
    ...players.map((p) =>
      el("div", {
        class: "chip kickable" + (p.connected ? "" : " off"),
        title: "Expulsar",
        onclick: () => confirm(`¿Expulsar a ${p.name}?`) && socket.emit("host:kick", { name: p.name }),
      }, p.name),
    ),
  );
}

socket.on("host:players", renderPlayers);
$("#startBtn").addEventListener("click", () => socket.emit("host:start"));
$("#endBtn").addEventListener("click", () => {
  if (!confirm("¿Cerrar la partida?")) return;
  socket.emit("host:end");
  session.del(HOST_KEY);
  go(quiz ? "editor" : "create");
});

function answerTiles(options, { counts, correctIndex } = {}) {
  return options.map((o, i) =>
    el(
      "div",
      { class: `answer opt-${i}` + (correctIndex == null ? "" : i === correctIndex ? " correct" : " dim") },
      el("span", { class: "shape" }, SHAPES[i]),
      el("span", {}, o),
      counts ? el("span", { class: "count" }, (i === correctIndex ? "✓ " : "") + counts[i]) : null,
    ),
  );
}

socket.on("host:question", (q) => {
  stopTimer();
  $("#qProgress").textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $("#qText").textContent = q.question;
  $("#answered").textContent = "0";
  $("#hostAnswers").replaceChildren(...answerTiles(q.options));
  $("#explain").classList.add("hidden");
  $("#timer").classList.remove("hidden");
  $("#skipBtn").classList.remove("hidden");
  $("#nextBtn").classList.add("hidden");
  go("question");
  stopTimer = countdown(q.timeLimit, (s, frac) => {
    $("#timerNum").textContent = s;
    $("#timer").style.setProperty("--p", frac * 100 + "%");
  });
});

socket.on("host:answerCount", ({ answered }) => ($("#answered").textContent = answered));
$("#skipBtn").addEventListener("click", () => socket.emit("host:skip"));

let revealIsLast = false;
socket.on("host:reveal", (r) => {
  stopTimer();
  revealIsLast = r.isLast;
  // Si venimos de recargar la página, pinta también la pregunta.
  $("#qProgress").textContent = `Pregunta ${r.index + 1} de ${r.total}`;
  $("#qText").textContent = r.question;
  $("#answered").textContent = r.counts.reduce((a, b) => a + b, 0);
  $("#hostAnswers").replaceChildren(...answerTiles(r.options, r));
  $("#timer").classList.add("hidden");
  const ex = $("#explain");
  ex.textContent = r.explanation ? "💡 " + r.explanation : "";
  ex.classList.toggle("hidden", !r.explanation);
  $("#skipBtn").classList.add("hidden");
  const next = $("#nextBtn");
  next.textContent = r.isLast ? "Ver resultados 🏆" : "Clasificación ➜";
  next.classList.remove("hidden");
  go("question");
});
$("#nextBtn").addEventListener("click", () => socket.emit("host:leaderboard"));

socket.on("host:leaderboard", ({ top, isLast }) => {
  $("#board").replaceChildren(...top.map((p, i) => boardRow(p, i)));
  $("#nextQBtn").textContent = isLast ? "Ver podio 🏆" : "Siguiente pregunta ➜";
  go("leaderboard");
});
$("#nextQBtn").addEventListener("click", () => socket.emit("host:next"));

function boardRow(p, i) {
  return el(
    "div",
    { class: "row", style: `animation-delay:${i * 0.08}s` },
    el("span", { class: "r" }, p.rank),
    el("span", { class: "n" }, p.name),
    p.streak >= 2 ? el("span", { class: "fire" }, `🔥 ${p.streak}`) : null,
    el("span", {}, p.score.toLocaleString()),
  );
}

socket.on("host:finished", ({ ranking, title }) => {
  stopTimer();
  $("#podiumTitle").textContent = `🏆 ${title}`;
  const order = [ranking[1], ranking[0], ranking[2]];
  const cls = ["p2", "p1", "p3"];
  $("#podium").replaceChildren(
    ...order
      .map((p, i) =>
        p
          ? el("div", { class: `step ${cls[i]}` }, el("div", { class: "name" }, p.name), el("div", { class: "muted", style: "color:#fff;opacity:.8;margin-bottom:6px" }, p.score.toLocaleString() + " pts"), el("div", { class: "block" }, p.rank))
          : null,
      )
      .filter(Boolean),
  );
  $("#finalBoard").replaceChildren(...ranking.slice(3, 20).map((p, i) => boardRow(p, i)));
  session.del(HOST_KEY);
  go("podiumScreen");
});

$("#replayBtn").addEventListener("click", () => {
  if (lastQuiz) createGame(lastQuiz);
  else location.href = "/host.html";
});

// Reanudar una partida si se recarga la página del anfitrión.
socket.on("connect", () => {
  const saved = session.get(HOST_KEY);
  if (!saved) return;
  socket.emit("host:resume", saved, (res) => {
    if (res.error) return session.del(HOST_KEY);
    if (res.state === "lobby") openLobby(res.pin, res.title, res.players);
  });
});
