import express from "express";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import QRCode from "qrcode";
import { Server } from "socket.io";
import { generateQuiz, sanitizeQuiz, UserError } from "./generator.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

app.use(express.static(path.join(here, "public")));

app.get("/api/qr", async (req, res) => {
  const text = String(req.query.text ?? "").slice(0, 500);
  if (!text) return res.status(400).end();
  res.type("image/svg+xml").send(await QRCode.toString(text, { type: "svg", margin: 1 }));
});

app.post("/api/generate", upload.single("file"), async (req, res) => {
  try {
    const quiz = await generateQuiz({
      topic: req.body.topic,
      file: req.file,
      numQuestions: req.body.numQuestions,
      difficulty: req.body.difficulty,
      language: req.body.language,
    });
    if (!quiz.questions.length) throw new UserError("No salieron preguntas válidas. Inténtalo de nuevo.");
    const timeLimit = parseInt(req.body.timeLimit, 10);
    if (timeLimit) quiz.questions.forEach((q) => (q.timeLimit = Math.min(Math.max(timeLimit, 5), 120)));
    res.json(quiz);
  } catch (err) {
    if (err instanceof UserError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Algo salió mal generando el cuestionario." });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 25 MB." : err.message });
  }
  console.error(err);
  res.status(500).json({ error: "Error del servidor." });
});

// ---------------------------------------------------------------------------
// Partidas en memoria
// ---------------------------------------------------------------------------

/** @type {Map<string, Game>} */
const games = new Map();
const token = () => crypto.randomBytes(16).toString("hex");

function newPin() {
  let pin;
  do pin = String(crypto.randomInt(100000, 1000000));
  while (games.has(pin));
  return pin;
}

class Game {
  constructor(quiz, hostSocket) {
    this.pin = newPin();
    this.hostToken = token();
    this.hostSocketId = hostSocket.id;
    this.quiz = quiz;
    this.players = new Map(); // playerToken -> player
    this.state = "lobby"; // lobby | question | reveal | leaderboard | finished
    this.qIndex = -1;
    this.questionStartedAt = 0;
    this.timer = null;
    this.lastActivity = Date.now();
  }

  get room() {
    return `game:${this.pin}`;
  }

  get question() {
    return this.quiz.questions[this.qIndex];
  }

  touch() {
    this.lastActivity = Date.now();
  }

  publicPlayers() {
    return [...this.players.values()].map((p) => ({ name: p.name, connected: p.connected }));
  }

  ranking() {
    return [...this.players.values()]
      .sort((a, b) => b.score - a.score)
      .map((p, i) => ({ rank: i + 1, name: p.name, score: p.score, streak: p.streak }));
  }

  emitHost(event, data) {
    io.to(this.hostSocketId).emit(event, data);
  }

  startQuestion() {
    this.qIndex++;
    if (this.qIndex >= this.quiz.questions.length) return this.finish();
    const q = this.question;
    this.state = "question";
    this.questionStartedAt = Date.now();
    for (const p of this.players.values()) p.answer = null;

    const payload = this.questionPayload();
    this.emitHost("host:question", { ...payload, totalPlayers: this.players.size });
    io.to(this.room).emit("player:question", {
      index: this.qIndex,
      total: payload.total,
      optionCount: q.options.length,
      options: q.options,
      timeLimit: q.timeLimit,
    });

    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reveal(), q.timeLimit * 1000 + 500);
  }

  answer(player, choice) {
    if (this.state !== "question" || player.answer !== null) return;
    const q = this.question;
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return;

    const elapsed = (Date.now() - this.questionStartedAt) / 1000;
    const correct = choice === q.correctIndex;
    let points = 0;
    if (correct) {
      // Más rápido = más puntos (entre 500 y 1000), más bonus por racha.
      const speed = Math.max(0, 1 - elapsed / q.timeLimit);
      points = Math.round(500 + 500 * speed);
      player.streak++;
      points += Math.min(player.streak - 1, 5) * 100;
    } else {
      player.streak = 0;
    }
    player.answer = { choice, correct, points };
    player.score += points;

    io.to(player.socketId).emit("player:answered");
    const answered = this.answeredCount();
    this.emitHost("host:answerCount", { answered, total: this.players.size });
    if (answered >= this.players.size) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.reveal(), 600);
    }
  }

  reveal() {
    if (this.state !== "question") return;
    clearTimeout(this.timer);
    this.state = "reveal";
    const q = this.question;
    for (const p of this.players.values()) if (!p.answer) p.streak = 0;
    const ranking = this.ranking();
    this.emitHost("host:reveal", this.revealData());
    for (const p of this.players.values()) {
      const r = ranking.find((x) => x.name === p.name);
      io.to(p.socketId).emit("player:result", {
        correct: !!p.answer?.correct,
        answered: !!p.answer,
        points: p.answer?.points ?? 0,
        score: p.score,
        rank: r.rank,
        streak: p.streak,
        correctOption: q.options[q.correctIndex],
      });
    }
  }

  get isLast() {
    return this.qIndex === this.quiz.questions.length - 1;
  }

  questionPayload() {
    const q = this.question;
    return {
      index: this.qIndex,
      total: this.quiz.questions.length,
      question: q.question,
      options: q.options,
      timeLimit: q.timeLimit,
    };
  }

  revealData() {
    const q = this.question;
    const counts = q.options.map(() => 0);
    for (const p of this.players.values()) if (p.answer) counts[p.answer.choice]++;
    return { ...this.questionPayload(), correctIndex: q.correctIndex, counts, explanation: q.explanation, isLast: this.isLast };
  }

  answeredCount() {
    return [...this.players.values()].filter((p) => p.answer).length;
  }

  /** Vuelve a pintar la pantalla actual al anfitrión (p. ej. tras recargar la página). */
  resendHostScreen() {
    switch (this.state) {
      case "lobby":
        return this.emitHost("host:players", this.publicPlayers());
      case "question": {
        const remaining = Math.max(0, this.question.timeLimit - (Date.now() - this.questionStartedAt) / 1000);
        this.emitHost("host:question", { ...this.questionPayload(), timeLimit: remaining, totalPlayers: this.players.size });
        return this.emitHost("host:answerCount", { answered: this.answeredCount(), total: this.players.size });
      }
      case "reveal":
        return this.emitHost("host:reveal", this.revealData());
      case "leaderboard":
        return this.emitHost("host:leaderboard", { top: this.ranking().slice(0, 5), isLast: this.isLast });
      case "finished":
        return this.emitHost("host:finished", { ranking: this.ranking(), title: this.quiz.title });
    }
  }

  leaderboard() {
    if (this.state !== "reveal") return;
    this.state = "leaderboard";
    this.emitHost("host:leaderboard", {
      top: this.ranking().slice(0, 5),
      isLast: this.isLast,
    });
  }

  finish() {
    clearTimeout(this.timer);
    this.state = "finished";
    const ranking = this.ranking();
    this.emitHost("host:finished", { ranking, title: this.quiz.title });
    for (const p of this.players.values()) {
      const r = ranking.find((x) => x.name === p.name);
      io.to(p.socketId).emit("player:finished", { rank: r.rank, score: p.score, total: ranking.length });
    }
  }

  /** Estado completo para que un jugador que se reconecta vea la pantalla correcta. */
  playerSnapshot(p) {
    const base = { pin: this.pin, name: p.name, score: p.score, state: this.state };
    if (this.state === "question") {
      const q = this.question;
      const remaining = Math.max(0, q.timeLimit - (Date.now() - this.questionStartedAt) / 1000);
      return {
        ...base,
        answered: !!p.answer,
        question: { index: this.qIndex, total: this.quiz.questions.length, optionCount: q.options.length, options: q.options, timeLimit: remaining },
      };
    }
    if (this.state === "finished") {
      const r = this.ranking().find((x) => x.name === p.name);
      return { ...base, rank: r.rank, total: this.players.size };
    }
    return base;
  }
}

function cleanName(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 20);
}

io.on("connection", (socket) => {
  // ---------------- Anfitrión ----------------
  socket.on("host:create", ({ quiz } = {}, ack) => {
    const clean = sanitizeQuiz(quiz);
    if (!clean.questions.length) return ack?.({ error: "El cuestionario no tiene preguntas válidas." });
    const game = new Game(clean, socket);
    games.set(game.pin, game);
    socket.data.hostPin = game.pin;
    ack?.({ pin: game.pin, hostToken: game.hostToken, title: clean.title, total: clean.questions.length });
  });

  socket.on("host:resume", ({ pin, hostToken } = {}, ack) => {
    const game = games.get(String(pin));
    if (!game || game.hostToken !== hostToken) return ack?.({ error: "Partida no encontrada." });
    game.hostSocketId = socket.id;
    socket.data.hostPin = game.pin;
    game.touch();
    ack?.({ pin: game.pin, title: game.quiz.title, state: game.state, players: game.publicPlayers() });
    game.resendHostScreen();
  });

  const hostGame = () => {
    const game = games.get(socket.data.hostPin);
    if (game && game.hostSocketId === socket.id) {
      game.touch();
      return game;
    }
    return null;
  };

  socket.on("host:start", () => {
    const game = hostGame();
    if (game && game.state === "lobby" && game.players.size > 0) game.startQuestion();
  });
  socket.on("host:skip", () => hostGame()?.reveal());
  socket.on("host:leaderboard", () => hostGame()?.leaderboard());
  socket.on("host:next", () => {
    const game = hostGame();
    if (game && (game.state === "leaderboard" || game.state === "reveal")) game.startQuestion();
  });
  socket.on("host:kick", ({ name } = {}) => {
    const game = hostGame();
    if (!game || game.state !== "lobby") return;
    for (const [t, p] of game.players) {
      if (p.name === name) {
        game.players.delete(t);
        io.to(p.socketId).emit("player:kicked");
        io.in(p.socketId).socketsLeave(game.room);
      }
    }
    game.emitHost("host:players", game.publicPlayers());
  });
  socket.on("host:end", () => {
    const game = hostGame();
    if (!game) return;
    clearTimeout(game.timer);
    io.to(game.room).emit("player:kicked", { reason: "El anfitrión ha cerrado la partida." });
    games.delete(game.pin);
  });

  // ---------------- Jugadores ----------------
  socket.on("player:join", ({ pin, name, playerToken } = {}, ack) => {
    const game = games.get(String(pin ?? "").trim());
    if (!game) return ack?.({ error: "No existe ninguna partida con ese PIN." });

    // Reconexión
    const existing = playerToken && game.players.get(playerToken);
    if (existing) {
      existing.socketId = socket.id;
      existing.connected = true;
      socket.join(game.room);
      socket.data.player = { pin: game.pin, playerToken };
      game.emitHost("host:players", game.publicPlayers());
      return ack?.({ ok: true, playerToken, snapshot: game.playerSnapshot(existing) });
    }

    if (game.state !== "lobby") return ack?.({ error: "La partida ya ha empezado." });
    const clean = cleanName(name);
    if (!clean) return ack?.({ error: "Escribe un nombre." });
    const taken = [...game.players.values()].some((p) => p.name.toLowerCase() === clean.toLowerCase());
    if (taken) return ack?.({ error: "Ese nombre ya está cogido. Prueba otro." });
    if (game.players.size >= 200) return ack?.({ error: "La partida está llena." });

    const t = token();
    const player = { name: clean, score: 0, streak: 0, answer: null, socketId: socket.id, connected: true };
    game.players.set(t, player);
    socket.join(game.room);
    socket.data.player = { pin: game.pin, playerToken: t };
    game.touch();
    game.emitHost("host:players", game.publicPlayers());
    ack?.({ ok: true, playerToken: t, snapshot: game.playerSnapshot(player) });
  });

  socket.on("player:answer", ({ choice } = {}) => {
    const ref = socket.data.player;
    const game = ref && games.get(ref.pin);
    const player = game?.players.get(ref.playerToken);
    if (player) game.answer(player, choice);
  });

  socket.on("disconnect", () => {
    const ref = socket.data.player;
    const game = ref && games.get(ref.pin);
    const player = game?.players.get(ref.playerToken);
    if (player && player.socketId === socket.id) {
      player.connected = false;
      game.emitHost("host:players", game.publicPlayers());
    }
  });
});

// Limpia partidas abandonadas (2 h sin actividad del anfitrión).
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [pin, game] of games) {
    if (game.lastActivity < cutoff) {
      clearTimeout(game.timer);
      games.delete(pin);
    }
  }
}, 10 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`⚡ Chispa Quiz en http://localhost:${PORT}`);
});
