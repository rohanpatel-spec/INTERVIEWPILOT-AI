import "./config.js";
import os from "node:os";
const env = process.env;
export const freeOrder = ["Groq", "Gemini", "Ollama"];
const names = [...freeOrder, "OpenAI"];
const cache = new Map(),
  pending = new Map();
export function loopback(value) {
  const url = new URL(value);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.protocol !== "http:" ||
    url.username ||
    url.password
  )
    throw Error("Local service requires a loopback URL");
  return url.origin;
}
export function plan(data) {
  if (data.provider === "Auto" || data.provider === "Hybrid")
    return env.AI_FALLBACK_ENABLED === "false" ? ["Ollama"] : freeOrder;
  if (data.provider === "OpenAI")
    return env.ALLOW_PAID_APIS === "true" && data.allowPaid === true
      ? ["OpenAI", ...(env.AI_FALLBACK_ENABLED === "true" ? freeOrder : [])]
      : [];
  return freeOrder.includes(data.provider) ? [data.provider] : [];
}
export function recordStatus(name, error) {
  const status = error?.status,
    detail = String(error?.message || "") + String(error?.code || "");
  let label = "Offline";
  if (status === 402 || /insufficient_quota|billing/i.test(detail))
    label = "Insufficient credits or billing unavailable";
  else if (status === 429 || /quota exceeded/i.test(detail))
    label = "Rate limited · retry later";
  else if (/interrupted/i.test(detail)) label = "Stream interrupted · retry";
  else if (/network|connection|fetch failed/i.test(detail))
    label = "Network unavailable · retry";
  else if ([401, 403].includes(status) || /api key not valid/i.test(detail))
    label = "Not configured · check key permissions";
  else if (status === 404) label = "Offline · model unavailable";
  else if (status === 400) label = "Offline · request rejected";
  else if (/timeout|timed out/i.test(detail)) label = "Offline · timed out";
  if (name === "Ollama") {
    if (/memory|allocation|cuda|out of ram/i.test(detail))
      label =
        "Insufficient memory. Close other apps or select a smaller model.";
    else if (/interrupt/i.test(detail))
      label = "Stream interrupted. Regenerate the answer.";
    else if (/timeout/i.test(detail))
      label = "Model load timed out. Retry or use a smaller model.";
    else if (status === 404) label = "Model missing. Refresh local models.";
    else label = "Offline. Start Ollama and check port 11434.";
  }
  cache.set(name, {
    until:
      Date.now() +
      (status === 429
        ? Math.min(
            300000,
            Math.max(
              1000,
              (Number(error?.headers?.get?.("retry-after")) || 60) * 1000,
            ),
          )
        : 10000),
    value: { enabled: false, label },
  });
  return label;
}
export function resetStatus() {
  cache.clear();
}
async function probe(name) {
  const id = name.toUpperCase(),
    key = env[id + "_API_KEY"],
    model = env[id + "_MODEL"];
  if (name === "OpenAI" && env.ALLOW_PAID_APIS !== "true")
    return { enabled: false, label: "Paid APIs disabled" };
  if (name !== "Ollama" && !key)
    return { enabled: false, label: "Not configured" };
  if (["Groq", "Gemini"].includes(name) && env[id + "_FREE_TIER"] !== "true")
    return { enabled: false, label: "Not configured · confirm free tier" };
  const endpoints = {
    Gemini:
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model),
    OpenAI: "https://api.openai.com/v1/models/" + encodeURIComponent(model),
    Groq: "https://api.groq.com/openai/v1/models",
  };
  const local = name === "Ollama";
  const res = await fetch(
    local ? loopback(env.OLLAMA_BASE_URL) + "/api/tags" : endpoints[name],
    {
      headers: local
        ? {}
        : name === "Gemini"
          ? { "x-goog-api-key": key }
          : { Authorization: "Bearer " + key },
      redirect: "error",
      signal: AbortSignal.timeout(local ? 1500 : 4500),
    },
  );
  if (!res.ok) throw Object.assign(Error(), { status: res.status });
  const payload = await res.json();
  if (local) {
    const base = loopback(env.OLLAMA_BASE_URL);
    const running = await fetch(base + "/api/ps", {
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    })
      .then((r) => r.json())
      .then((d) => d.models.map((m) => m.name))
      .catch(() => []);
    const thinking = [];
    const eligible = payload.models
      .filter(
        (m) =>
          m.size > 0 &&
          !m.remote_host &&
          !m.remote_model &&
          typeof m.name === "string" &&
          !/cloud/i.test(m.name) &&
          !m.details?.remote_host,
      )
      .map((m) => m.name);
    // Local tags can include aliases to remote or embedding-only models.
    const models = (
      await Promise.all(
        eligible.map(async (name) => {
          try {
            const info = await fetch(
              loopback(env.OLLAMA_BASE_URL) + "/api/show",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ model: name }),
                signal: AbortSignal.timeout(3500),
                redirect: "error",
              },
            );
            if (!info.ok) return null;
            const metadata = await info.json();
            if (
              metadata.remote_host ||
              metadata.remote_model ||
              (metadata.capabilities &&
                !metadata.capabilities.includes("completion"))
            )
              return null;
            if (metadata.capabilities?.includes("thinking"))
              thinking.push(name);
            return name;
          } catch {
            return null;
          }
        }),
      )
    ).filter(Boolean);
    const budget = Math.min(os.totalmem() * 0.25, os.freemem() * 0.65);
    const score = (n) => {
      const size = payload.models.find((m) => m.name === n).size;
      return (
        (size > budget ? 5 : 0) +
        Math.abs(Math.log(size / 1.5e9)) -
        (running.includes(n) ? 0.5 : 0)
      );
    };
    models.sort((a, b) => score(a) - score(b));
    if (!models.length)
      return {
        enabled: false,
        label: "Not configured · install a local model",
        models,
      };
    return {
      enabled: true,
      label: "Connected",
      running: running.filter((n) => models.includes(n)),
      thinking,
      models,
      model: models.includes(model) ? model : models[0],
    };
  }
  const found =
    name === "Groq"
      ? payload.data?.some((m) => m.id === model && m.active !== false)
      : name === "Gemini"
        ? payload.name === "models/" + model &&
          payload.supportedGenerationMethods?.includes("generateContent")
        : payload.id === model;
  if (!found) throw Object.assign(Error(), { status: 404 });
  return { enabled: true, label: "Available", model };
}
export async function check(name) {
  const hit = cache.get(name);
  if (hit?.until > Date.now()) return hit.value;
  if (!pending.has(name))
    pending.set(
      name,
      probe(name)
        .then((value) => {
          cache.set(name, {
            value,
            until: Date.now() + (name === "Ollama" ? 10000 : 60000),
          });
          return value;
        })
        .catch((e) => ({ enabled: false, label: recordStatus(name, e) }))
        .finally(() => pending.delete(name)),
    );
  return pending.get(name);
}
export async function providerStatus(requested = names) {
  return Object.fromEntries(
    await Promise.all(requested.map(async (n) => [n, await check(n)])),
  );
}
export async function* localStream(data, messages, signal) {
  const status = await check("Ollama");
  const model = data.localModel || status.model;
  if (!status.models?.includes(model))
    throw Object.assign(Error(), { status: 404 });
  const res = await fetch(loopback(env.OLLAMA_BASE_URL) + "/api/chat", {
    method: "POST",
    signal,
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      keep_alive: "10m",
      ...(status.thinking?.includes(model) ? { think: false } : {}),
      options: {
        ...(env.OLLAMA_NUM_GPU === "0"
          ? { num_gpu: 0, num_thread: Math.min(6, os.availableParallelism()) }
          : {}),
        num_ctx: 4096,
        temperature: 0.2,
        num_predict: ["Detailed", "Code"].includes(data.length)
          ? 850
          : data.length === "Short"
            ? 300
            : 450,
      },
    }),
  });
  if (!res.ok)
    throw Object.assign(Error(await res.text()), { status: res.status });
  let complete = false;
  let buffer = "";
  const decode = (line) => {
    const c = JSON.parse(line);
    if (c.error) throw Error(c.error);
    complete = c.done === true;
    return {
      text: c.message?.content,
      tokens: c.done
        ? (c.eval_count || 0) + (c.prompt_eval_count || 0)
        : undefined,
    };
  };
  for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + part).split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield decode(line);
  }
  if (buffer.trim()) yield decode(buffer);
  if (!complete) throw Error("Stream interrupted");
}
