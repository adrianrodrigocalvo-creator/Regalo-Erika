// Genera cuestionarios con Claude a partir de un tema y/o un temario subido.
import Anthropic, { CredentialsError } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import mammoth from "mammoth";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

const client = new Anthropic();

const QuizSchema = z.object({
  title: z.string(),
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.string()),
      correctIndex: z.number().int(),
      explanation: z.string(),
    }),
  ),
});

const DIFFICULTY = {
  facil: "fácil: conceptos básicos y definiciones directas",
  media: "media: mezcla de comprensión y aplicación",
  dificil: "difícil: relaciones entre conceptos, detalles finos y casos prácticos",
};

const MAX_TEXT_CHARS = 400_000;

/**
 * Convierte el archivo subido en bloques de contenido para Claude.
 * PDF e imágenes van tal cual; DOCX y texto se pasan como texto.
 */
async function fileToContent(file) {
  if (!file) return [];
  const name = (file.originalname || "").toLowerCase();
  const mime = file.mimetype || "";

  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    return [
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: file.buffer.toString("base64") },
        title: file.originalname,
      },
    ];
  }

  if (/^image\/(png|jpe?g|gif|webp)$/.test(mime)) {
    return [
      {
        type: "image",
        source: { type: "base64", media_type: mime === "image/jpg" ? "image/jpeg" : mime, data: file.buffer.toString("base64") },
      },
    ];
  }

  let text;
  if (name.endsWith(".docx")) {
    text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
  } else if (/\.(txt|md|csv|json|html?|rtf)$/.test(name) || mime.startsWith("text/")) {
    text = file.buffer.toString("utf8");
  } else {
    throw new UserError("Formato no soportado. Usa PDF, DOCX, TXT/MD o una foto (PNG/JPG).");
  }

  text = text.trim();
  if (!text) throw new UserError("El archivo parece estar vacío.");
  if (text.length > MAX_TEXT_CHARS) {
    throw new UserError("El temario es demasiado largo. Súbelo por partes (por ejemplo, un tema cada vez).");
  }
  return [{ type: "text", text: `<temario nombre="${file.originalname}">\n${text}\n</temario>` }];
}

export class UserError extends Error {}

export async function generateQuiz({ topic, file, numQuestions, difficulty, language }) {
  const n = Math.min(Math.max(parseInt(numQuestions, 10) || 10, 3), 30);
  const diff = DIFFICULTY[difficulty] || DIFFICULTY.media;
  const lang = (language || "español").slice(0, 40);
  topic = (topic || "").trim().slice(0, 2000);

  if (!topic && !file) throw new UserError("Escribe un tema o sube un temario.");

  const fileContent = await fileToContent(file);

  const instructions = [
    `Crea un cuestionario de exactamente ${n} preguntas tipo test para jugar en clase o entre amigos.`,
    fileContent.length
      ? "Basa TODAS las preguntas en el temario adjunto; no preguntes nada que no aparezca en él."
      : `Tema: ${topic}`,
    fileContent.length && topic ? `Instrucciones adicionales del usuario: ${topic}` : "",
    `Dificultad ${diff}.`,
    `Idioma de preguntas, respuestas y explicaciones: ${lang}.`,
    "",
    "Reglas:",
    "- La mayoría de preguntas con 4 opciones; puedes incluir algunas de verdadero/falso con 2 opciones.",
    "- Solo una opción correcta. Las incorrectas deben ser plausibles, no absurdas.",
    "- Varía la posición de la respuesta correcta (correctIndex empieza en 0).",
    "- Pregunta de máximo 120 caracteres y cada opción de máximo 60, para que se lean bien en el móvil.",
    "- Cubre todo el contenido de forma equilibrada, sin repetir preguntas.",
    "- explanation: una frase corta que explique por qué la respuesta es correcta.",
    "- title: un título corto y atractivo para el cuestionario.",
  ]
    .filter((l) => l !== "")
    .join("\n");

  let response;
  try {
    response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(QuizSchema) },
      messages: [{ role: "user", content: [...fileContent, { type: "text", text: instructions }] }],
    });
  } catch (err) {
    if (err instanceof CredentialsError || err instanceof Anthropic.AuthenticationError) {
      throw new UserError("Falta configurar la clave de la API de Claude (ANTHROPIC_API_KEY) en el servidor.");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new UserError("Demasiadas peticiones seguidas. Espera un momento y vuelve a intentarlo.");
    }
    if (err instanceof Anthropic.BadRequestError) {
      throw new UserError("No se pudo procesar el temario (quizá es demasiado grande). Prueba con un archivo más pequeño.");
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new UserError("No se pudo conectar con el servicio de IA. Revisa la conexión del servidor.");
    }
    if (err instanceof Anthropic.APIError) {
      throw new UserError(`Error del servicio de IA (${err.status ?? "red"}). Inténtalo de nuevo.`);
    }
    throw err;
  }

  if (response.stop_reason === "refusal") {
    throw new UserError("La IA no puede crear un cuestionario sobre ese contenido. Prueba con otro tema.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new UserError("El cuestionario salió demasiado largo. Pide menos preguntas.");
  }

  const quiz = response.parsed_output;
  if (!quiz) throw new UserError("La IA devolvió un formato inesperado. Inténtalo otra vez.");

  return sanitizeQuiz(quiz);
}

/** Valida y limpia un cuestionario (generado o editado por el usuario). */
export function sanitizeQuiz(quiz) {
  const str = (v, max) => String(v ?? "").trim().slice(0, max);
  const questions = (Array.isArray(quiz?.questions) ? quiz.questions : [])
    .map((q) => {
      const options = (Array.isArray(q?.options) ? q.options : []).map((o) => str(o, 120)).filter(Boolean).slice(0, 4);
      const correctIndex = Number.isInteger(q?.correctIndex) ? q.correctIndex : parseInt(q?.correctIndex, 10);
      const timeLimit = Math.min(Math.max(parseInt(q?.timeLimit, 10) || 20, 5), 120);
      return {
        question: str(q?.question, 300),
        options,
        correctIndex,
        explanation: str(q?.explanation, 400),
        timeLimit,
      };
    })
    .filter((q) => q.question && q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length)
    .slice(0, 50);

  return { title: str(quiz?.title, 100) || "Cuestionario", questions };
}
