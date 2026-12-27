import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loopback } from "./providers.js";
export async function ensureOllama() {
  const exe = join(
    process.env.LOCALAPPDATA || "",
    "Programs",
    "Ollama",
    "ollama.exe",
  );
  if (!existsSync(exe)) return;
  try {
    const url = loopback(process.env.OLLAMA_BASE_URL);
    if (new URL(url).port !== "11434") return;
    const reachable = async () => {
      try {
        await fetch(url + "/api/version", {
          signal: AbortSignal.timeout(2000),
          redirect: "error",
        });
        return true;
      } catch (e) {
        return e.cause?.code !== "ECONNREFUSED";
      }
    };
    if (await reachable()) return;
    const child = spawn(exe, ["serve"], {
      windowsHide: true,
      detached: true,
      stdio: "ignore",
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        USERPROFILE: process.env.USERPROFILE,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        TEMP: process.env.TEMP,
        APPDATA: process.env.APPDATA,
        OLLAMA_MODELS: process.env.OLLAMA_MODELS,
        OLLAMA_HOST: "127.0.0.1:11434",
        OLLAMA_NO_CLOUD: "1",
      },
    });
    child.on("error", () => console.warn("Start Ollama manually."));
    child.unref();
    for (let i = 0; i < 10; i++) {
      await sleep(400);
      if (await reachable()) return;
    }
  } catch {
    console.warn("Check Ollama installation and loopback configuration.");
  }
}
