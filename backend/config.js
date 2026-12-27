import fs from "node:fs";
import { parse } from "dotenv";

export const rootEnv = new URL("../.env", import.meta.url);
const backendEnv = new URL(".env", import.meta.url);
function read(file) {
  return fs.existsSync(file) ? parse(fs.readFileSync(file)) : {};
}
const defaults = {
  Groq: "openai/gpt-oss-20b",

  OpenAI: "gpt-5.4-mini",
  Gemini: "gemini-3.5-flash-lite",
};
const fields = [
  "DEEPGRAM_ENABLED",
  "OPENAI_USER_IDS",
  "OPENAI_MAX_OUTPUT_TOKENS",
  "OPENAI_DAILY_LIMIT",
  "OPENAI_MONTHLY_LIMIT",
  "OLLAMA_NUM_GPU",
  "DEFAULT_AI_PROVIDER",
  "AI_FALLBACK_ENABLED",
  "ALLOW_PAID_APIS",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "GROQ_FREE_TIER",
  "GEMINI_FREE_TIER",
  "OLLAMA_MODEL",
  "OLLAMA_BASE_URL",
  "WHISPER_URL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GOOGLE_API_KEY",
];
const inherited = Object.fromEntries(fields.map((k) => [k, process.env[k]]));
function load(initial = false) {
  const backend = read(backendEnv),
    root = read(rootEnv);
  if (initial)
    for (const [k, v] of Object.entries(root)) {
      if (!process.env[k] && v.trim()) process.env[k] = v;
    }
  if (initial)
    for (const [k, v] of Object.entries(backend)) {
      if (!process.env[k] && v.trim()) process.env[k] = v;
    }
  for (const field of fields) {
    const values = [inherited, backend, root].map((source) =>
      source[field]?.trim(),
    );
    process.env[field] = values.find(Boolean) || "";
  }
  process.env.OLLAMA_BASE_URL ||= "http://localhost:11434";
  process.env.WHISPER_URL ||= "http://127.0.0.1:8080";
  process.env.GEMINI_API_KEY ||= process.env.GOOGLE_API_KEY;
  for (const [name, model] of Object.entries(defaults))
    process.env[name.toUpperCase() + "_MODEL"] ||= model;
}
load(true);

export function reloadProviders() {
  load();
  import("./providers.js").then((m) => m.resetStatus());
}
if (process.env.NODE_ENV !== "production") {
  for (const file of [backendEnv, rootEnv]) {
    fs.watchFile(file, { persistent: false, interval: 1500 }, () => {
      try {
        reloadProviders();
      } catch {
        console.warn(
          "Could not reload provider configuration. Check file access.",
        );
      }
    });
  }
}
