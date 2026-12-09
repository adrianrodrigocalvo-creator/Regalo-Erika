import { $, el, session, store, SHAPES } from "/common.js";

const SECTIONS = ["wait", "answer", "sent", "result", "final"];
const socket = io();
const ME_KEY = "chispa:player";

let me = session.get(ME_KEY); // { pin, playerToken, name }

const params = new URLSearchParams(location.search);
if (params.get("pin")) $("#pin").value = params.get("pin");
$("#name").value = store.get("chispa:name", "");
($("#pin").value ? $("#name") : $("#pin")).focus();

function screen(id) {
  document.body.classList.remove("res-ok", "res-bad");
  $("#join").classList.add("hidden");
  $("#game").classList.remove("hidden");
  for (const s of SECTIONS) document.getElementById(s).classList.toggle("hidden", s !== id);
}

function setScore(score) {
  $("#meScore").textContent = score.toLocaleString() + " pts";
}

function vibrate(p) {
  try {
    navigator.vibrate?.(p);
  } catch {}
}

$("#joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const pin = $("#pin").value.replace(/\D/g, "");
  const name = $("#name").value.trim();
  const err = $("#joinError");
  err.classList.add("hidden");
  if (!pin) return showJoinError("Escribe el PIN.");
  if (!name) return showJoinError("Escribe tu nombre.");
  store.set("chispa:name", name);
  $("#joinBtn").disabled = true;
  socket.emit("player:join", { pin, name }, (res) => {
    $("#joinBtn").disabled = false;
    if (res.error) return showJoinError(res.error);
    me = { pin, playerToken: res.playerToken, name: res.snapshot.name };
    session.set(ME_KEY, me);
    applySnapshot(res.snapshot);
  });
});

function showJoinError(msg) {
  const err = $("#joinError");
  err.textContent = msg;
  err.classList.remove("hidden");
}

function applySnapshot(s) {
  $("#meName").textContent = s.name;
  setScore(s.score);
  if (s.state === "question") {
    if (s.answered) screen("sent");
    else showQuestion(s.question);
  } else if (s.state === "finished") {
    showFinal({ rank: s.rank, score: s.score, total: s.total });
  } else {
    screen("wait");
  }
}

// Reconexión automática (p. ej. si se bloquea la pantalla del móvil).
socket.on("connect", () => {
  if (!me) return;
  socket.emit("player:join", { pin: me.pin, playerToken: me.playerToken }, (res) => {
    if (res.error) {
      session.del(ME_KEY);
      me = null;
      $("#join").classList.remove("hidden");
      $("#game").classList.add("hidden");
      return;
    }
    applySnapshot(res.snapshot);
  });
});

let answerTimer = null;
function showQuestion(q) {
  clearTimeout(answerTimer);
  $("#pProgress").textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  const pad = $("#pad");
  pad.classList.toggle("two", q.optionCount === 2);
  pad.replaceChildren(
    ...q.options.map((text, i) =>
      el(
        "button",
        {
          class: `answer opt-${i}`,
          onclick: () => {
            socket.emit("player:answer", { choice: i });
            vibrate(30);
            screen("sent");
          },
        },
        el("span", { class: "shape" }, SHAPES[i]),
        el("span", {}, text),
      ),
    ),
  );
  screen("answer");
}

socket.on("player:question", (q) => {
  vibrate(60);
  showQuestion(q);
});
socket.on("player:answered", () => screen("sent"));

socket.on("player:result", (r) => {
  screen("result");
  document.body.classList.add(r.correct ? "res-ok" : "res-bad");
  vibrate(r.correct ? [40, 40, 40] : 200);
  $("#resEmoji").textContent = r.correct ? "✅" : r.answered ? "❌" : "⏰";
  $("#resTitle").textContent = r.correct ? "¡Correcto!" : r.answered ? "Incorrecto" : "¡Se acabó el tiempo!";
  $("#resPoints").textContent = r.correct ? `+${r.points}` : "+0";
  $("#resStreak").textContent = r.streak >= 2 ? `🔥 Racha de ${r.streak}` : "";
  $("#resCorrect").textContent = r.correct ? "" : `La correcta era: ${r.correctOption}`;
  $("#resRank").textContent = `Vas en la posición ${r.rank}`;
  setScore(r.score);
});

function showFinal({ rank, score, total }) {
  screen("final");
  $("#finEmoji").textContent = rank === 1 ? "🏆" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "🎈";
  $("#finTitle").textContent = rank <= 3 ? `¡Puesto ${rank}!` : `Puesto ${rank} de ${total}`;
  $("#finScore").textContent = `${score.toLocaleString()} puntos`;
  setScore(score);
  session.del(ME_KEY);
  me = null;
}
socket.on("player:finished", showFinal);

socket.on("player:kicked", (data) => {
  session.del(ME_KEY);
  me = null;
  $("#game").classList.add("hidden");
  $("#join").classList.remove("hidden");
  showJoinError(data?.reason || "Has salido de la partida.");
});
