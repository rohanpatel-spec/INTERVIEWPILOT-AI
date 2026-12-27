import { providerStatus } from "./providers.js";
import { connect, close, indexes } from "./db.js";
import { create } from "./api.js";
export async function start(frontend) {
  const { server, io } = create();
  providerStatus(["Ollama"]).then(({ Ollama: o }) =>
    console.log("Ollama", o.label, o.model || ""),
  );
  let stopping = false;
  async function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    await Promise.all([frontend?.close(), io.close()]);
    await close();
    process.exit(code);
  }
  process.on("SIGINT", () => stop());
  process.on("SIGTERM", () => stop());
  if (frontend) {
    process.on("SIGBREAK", () => stop());
    if (process.stdin.isTTY || process.send) {
      process.stdin.on("data", (line) => {
        if (line.toString().trim() === "q") stop();
      });
    }
  }
  server.on("error", (e) => {
    console.error(
      e.code === "EADDRINUSE"
        ? "Port busy. Change PORT and VITE_API_URL."
        : "API startup failed",
    );
    stop(1);
  });
  for (let i = 0; i < 3; i++) {
    try {
      await connect();
      await indexes();
      if (stopping) return;
      server.listen(
        Number(process.env.PORT || 5000),
        process.env.NODE_ENV === "production" ? "0.0.0.0" : "localhost",
        () => {
          console.log("InterviewPilot API on", server.address().port);
          frontend?.printUrls();
        },
      );
      break;
    } catch {
      console.error("Check MongoDB connection and credentials");
      if (i === 2) await stop(1);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}
if (import.meta.main) await start();
