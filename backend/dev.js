import "./config.js";
import { createServer as probe } from "node:net";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { createServer, loadEnv } from "vite";

const port = Number(process.env.PORT || 5000);
const api = "http://localhost:" + port;
const client = process.env.CLIENT_URL || "http://localhost:5173";
const project = createHash("sha256")
  .update(import.meta.url)
  .digest("hex")
  .slice(0, 16);

async function available(port) {
  const socket = probe();
  try {
    socket.listen(port, "localhost");
    await once(socket, "listening");
    return true;
  } catch (error) {
    if (error.code === "EADDRINUSE") return false;
    throw error;
  } finally {
    if (socket.listening) await new Promise((resolve) => socket.close(resolve));
  }
}

async function run() {
  const url = new URL(client);
  if (
    url.origin !== client ||
    url.hostname !== "localhost" ||
    url.protocol !== "http:" ||
    !url.port ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    port === Number(url.port)
  ) {
    throw Error(
      "Set CLIENT_URL to http://localhost:<frontend port> and PORT to a different valid port.",
    );
  }
  const configured = loadEnv("development", "frontend").VITE_API_URL;
  if (configured && configured !== api)
    throw Error("Align frontend VITE_API_URL with " + api);
  process.env.VITE_API_URL = api;
  const uiPort = Number(url.port);
  if (!(await available(uiPort))) {
    const response = await fetch(client, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    }).catch(() => null);
    if (response?.headers.get("x-interviewpilot-project") === project) {
      console.log(
        "InterviewPilot already running or starting at",
        client,
        "and",
        api,
      );
      return;
    }
    throw Error(
      "Frontend port " +
        uiPort +
        " is occupied. Existing processes left untouched.",
    );
  }
  if (!(await available(port)))
    throw Error(
      "API port " + port + " is occupied. Existing processes left untouched.",
    );

  // Bind Vite before touching the persistent database, even for simultaneous launches.
  const vite = await createServer({
    root: "frontend",
    server: {
      port: uiPort,
      strictPort: true,
      headers: { "X-InterviewPilot-Project": project },
    },
  });
  try {
    await vite.listen();
    if (process.platform === "win32") {
      const { ensureOllama } = await import("./ollama-start.js");
      await ensureOllama();
    }
    const { start } = await import("./server.js");
    await start(vite);
  } catch (error) {
    await vite.close();
    throw error;
  }
}
run().catch((error) => {
  console.error("Development startup failed:", error.message);
  process.exitCode = 1;
});
