import { wav } from "./whisper.js";
import { reserve } from "./openaiPolicy.js";
import { plan, loopback } from "./providers.js";
import { sections } from "./sections.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { connect, close, Usage } from "./db.js";
import { create } from "./api.js";
import { detect, endpoint } from "../frontend/detect.js";
import { io } from "socket.io-client";
import axios from "axios";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
test("resume headings", () =>
  assert.deepEqual(sections("Skills: JS\nProjects\nPilot"), {
    "Technical skills": "JS",
    Projects: "Pilot",
  }));
test("question heuristics", () => {
  for (const q of [
    "Hello",
    "thank you",
    "can you explain the difference between",
    "The sky is blue",
  ])
    assert.equal(detect(q), false, q);
  for (const q of [
    "Explain React hooks",
    "What is a closure",
    "Why?",
    "Write a binary search",
    "Tell me about yourself",
    "क्या है",
    "શું છે",
  ])
    assert.ok(detect(q), q);
});
test(
  "real MongoDB and API with mocked provider streams",
  { timeout: 120000 },
  async (t) => {
    await connect(true);
    let dg, data;
    process.env.DEEPGRAM_API_KEY = "test";
    class Speech extends EventEmitter {
      constructor() {
        super();
        dg = this;
        setImmediate(() => this.emit("open"));
      }
      close() {}
    }
    const attempts = [];
    async function* mock(provider, request, signal) {
      if (request.question === "All unavailable") {
        attempts.push(provider);
        throw Error("offline");
      }
      data = request;
      if (request.question === "Slow") await sleep(2000, null, { signal });
      if (provider === "Groq" && request.question === "Fallback") throw Error();
      yield { text: "Hello " };
      yield { text: "world", tokens: 5, inputTokens: 3, outputTokens: 2 };
    }
    const { server, io: hub } = create(mock, Speech);
    t.after(async () => {
      await hub.close();
      await close();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseURL = "http://127.0.0.1:" + server.address().port;
    const client = (token) =>
      axios.create({
        baseURL,
        headers: { Authorization: "Bearer " + token },
        validateStatus: () => true,
      });
    const anon = client("bad"),
      password = "strong-secret-123",
      body = { email: "a@example.org", password, name: "Alice" };
    assert.equal((await anon.get("/health")).data.mongodb, "connected");
    await t.test(
      "REST preflights and Socket.IO accept only configured browser origins",
      async () => {
        for (const origin of [
          "http://localhost:5173",
          "https://interviewpilot-pi.vercel.app",
          "https://interviewpilot-pi.vercel.app.example.org",
        ]) {
          const allowed = !origin.endsWith(".example.org");
          const preflight = await anon.options("/register", {
            headers: {
              Origin: origin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "authorization,content-type",
            },
          });
          assert.equal(
            preflight.headers["access-control-allow-origin"],
            allowed ? origin : undefined,
          );
          const socket = await anon.get("/socket.io/?EIO=4&transport=polling", {
            headers: { Origin: origin },
          });
          assert.equal(socket.status, allowed ? 200 : 403);
          assert.equal(
            socket.headers["access-control-allow-origin"],
            allowed ? origin : undefined,
          );
        }
      },
    );
    assert.equal((await anon.get("/me")).status, 401);
    assert.equal(
      (await anon.post("/login", { email: { $ne: null }, password })).status,
      400,
    );
    assert.equal((await anon.post("/register", body)).status, 200);
    const token = (await anon.post("/login", body)).data.token,
      a = client(token),
      b = client(
        (await anon.post("/register", { ...body, email: "b@example.org" })).data
          .token,
      );
    await t.test("upload, settings and owner isolation", async () => {
      const form = new FormData();
      form.append("file", new Blob(["Skills: React"]), "a.txt");
      assert.equal((await a.post("/resume", form)).data.text, "Skills: React");
      await a.put("/resume", { text: "private" });
      await a.put("/settings", { mode: "Technical" });
      assert.equal((await b.get("/resume")).data.text, "");
      assert.equal((await b.get("/me")).data.settings.mode, "General");
    });
    const bad = io(baseURL, { auth: { token: "bad" }, reconnection: false });
    await once(bad, "connect_error");
    bad.close();
    const socket = io(baseURL, { auth: { token }, transports: ["websocket"] });
    await once(socket, "connect");
    await t.test("mock Deepgram duplicate final", async () => {
      socket.emit("listen", "en");
      await once(socket, "ready");
      let count = 0;
      socket.on("words", () => count++);
      for (let i = 0; i < 2; i++)
        dg.emit(
          "message",
          JSON.stringify({
            start: 1,
            is_final: true,
            channel: { alternatives: [{ transcript: "Why?" }] },
          }),
        );
      await sleep(100);
      assert.equal(count, 1);
    });
    let text = "";
    socket.on("chunk", (c) => (text += c));
    const payload = {
      key: randomUUID(),
      question: "Fallback",
      shareResume: true,
      provider: "Auto",
      history: true,
      duration: 22,
    };
    await t.test("fallback stream, history and personalization", async () => {
      socket.emit("ask", payload);
      assert.deepEqual(await once(socket, "done"), ["Gemini"]);
      assert.equal(text, "Hello world");
      assert.equal(data.resume.Overview, "private");
      assert.equal(
        await Usage.countDocuments({ provider: "Groq", success: false }),
        1,
      );
      socket.emit("ask", payload);
      assert.deepEqual(await once(socket, "failure"), ["Duplicate question"]);
      socket.emit("ask", {
        ...payload,
        question: "Why?",
        verify: true,
        history: false,
      });
      await once(socket, "done");
      assert.equal(data.context.length, 1);
      assert.equal(data.draft, "Hello world");
      await b.delete("/history/" + payload.key);
      assert.equal((await b.get("/history")).data.length, 0);
      const rows = (await a.get("/history")).data;
      assert.equal(rows[0].items.length, 1);
      assert.equal(rows[0].items[0].answer.text, text.slice(0, 11));
      await a.delete("/history");
      assert.equal((await a.get("/history")).data.length, 0);
    });
    await t.test(
      "Auto stops after three failures and never calls paid OpenAI",
      async () => {
        socket.emit("ask", {
          ...payload,
          question: "All unavailable",
          allowPaid: true,
        });
        assert.match((await once(socket, "failure"))[0], /Provider failure/);
        assert.deepEqual(attempts, ["Groq", "Gemini", "Ollama"]);
        socket.emit("ask", {
          ...payload,
          provider: "OpenAI",
          question: "No consent",
        });
        assert.match((await once(socket, "failure"))[0], /consent/);
      },
    );
    await t.test(
      "Paid access, resume consent, metering and free fallback",
      async () => {
        const id = (await a.get("/me")).data.accountId;
        const paid = {
          ...payload,
          provider: "OpenAI",
          question: "Paid test",
          allowPaid: true,
          shareResume: false,
          history: false,
        };
        process.env.ALLOW_PAID_APIS = "true";
        process.env.OPENAI_USER_IDS = "";
        socket.emit("ask", paid);
        assert.match((await once(socket, "failure"))[0], /approved/);
        process.env.OPENAI_USER_IDS = id;
        process.env.OPENAI_DAILY_LIMIT = "1";
        process.env.OPENAI_MONTHLY_LIMIT = "2";
        process.env.AI_FALLBACK_ENABLED = "true";
        socket.emit("ask", paid);
        assert.deepEqual(await once(socket, "done"), ["OpenAI"]);
        assert.equal(data.resume, undefined);
        assert.equal(data.context.length, 0);
        const usage = await Usage.findOne({ provider: "OpenAI" }).lean();
        assert.equal(usage.inputTokens, 3);
        assert.equal(usage.outputTokens, 2);
        socket.emit("ask", { ...paid, question: "Daily cap" });
        assert.deepEqual(await once(socket, "done"), ["Groq"]);
        assert.equal(await Usage.countDocuments({ provider: "OpenAI" }), 1);
        process.env.ALLOW_PAID_APIS = "false";
      },
    );
    await t.test(
      "Concurrent daily reservations and UTC monthly reset",
      async () => {
        const id = randomUUID();
        process.env.OPENAI_DAILY_LIMIT = "1";
        process.env.OPENAI_MONTHLY_LIMIT = "2";
        const day = new Date("2026-03-01T00:00:00Z");
        const results = await Promise.all([reserve(id, day), reserve(id, day)]);
        assert.equal(results.filter(Boolean).length, 1);
        assert.ok(await reserve(id, new Date("2026-03-02")));
        assert.equal(await reserve(id, new Date("2026-03-03")), false);
        assert.ok(await reserve(id, new Date("2026-04-01")));
      },
    );
    await t.test("cancellation and revocation", async () => {
      socket.emit("ask", { ...payload, question: "Slow" });
      await sleep(100);
      socket.emit("cancel");
      assert.deepEqual(await once(socket, "failure"), ["Cancelled"]);
      assert.equal(
        (
          await a.post("/password", {
            old: password,
            password: "new-password-123",
          })
        ).status,
        204,
      );
      assert.equal((await a.get("/me")).status, 401);
      socket.close();
    });
  },
);

test("provider safeguards and local speech framing", () => {
  assert.deepEqual(plan({ provider: "OpenAI" }), []);
  assert.deepEqual(plan({ provider: "Ollama" }), ["Ollama"]);
  assert.deepEqual(plan({ provider: "Hybrid", primary: "OpenAI" }), [
    "Groq",
    "Gemini",
    "Ollama",
  ]);
  assert.throws(() => loopback("https://example.org"));
  const b = wav(Buffer.alloc(3200));
  assert.equal(b.toString("ascii", 0, 4), "RIFF");
  assert.equal(b.readUInt32LE(24), 16000);
  assert.equal(b.readUInt16LE(22), 1);
  assert.equal(b.readUInt32LE(40), 3200);
});

test("continuous endpoint handles silence, fragments, duplicate results and cancellation", () => {
  let now = 0,
    next,
    at,
    delay = 700;
  const sent = [];
  const input = endpoint({
    delay: () => delay,
    submit: (q, ended, again, timing) => {
      sent.push(q);
      if (q === "What is React.js?")
        assert.deepEqual(timing, { recognition: 150, detection: 700 });
    },
    state: () => {},
    now: () => now,
    schedule: (fn, ms) => {
      at = now + ms;
      next = fn;
    },
    clear: () => {
      next = null;
    },
  });
  function advance(ms) {
    const until = now + ms;
    while (next && at <= until) {
      now = at;
      const fn = next;
      next = null;
      fn();
    }
    now = until;
  }
  const say = (text, final = true) => input.words({ text, final });
  say("Hello");
  advance(2000);
  say("Difference between SQL");
  advance(1700);
  assert.equal(sent.length, 0);
  say("and NoSQL");
  advance(550);
  input.voice();
  advance(699);
  assert.equal(sent.length, 0);
  advance(1);
  assert.deepEqual(sent, ["Difference between SQL and NoSQL"]);
  input.voice(true);
  advance(150);
  say("What is React", false);
  advance(699);
  say("What is React.js?", true);
  say("What is React.js?", true);
  advance(1200);
  say("What is React.js?");
  advance(2000);
  assert.equal(sent.length, 2);
  say("Explain MongoDB", false);
  advance(1200);
  say("Explain MongoDB.");
  advance(1300);
  assert.equal(sent.length, 3);
  say("Can you explain");
  advance(5000);
  assert.equal(sent.length, 3);
  delay = 500;
  say("Give me an example.");
  advance(499);
  assert.equal(sent.length, 3);
  advance(1);
  delay = 2500;
  say("How does your project work?");
  advance(2499);
  assert.equal(sent.length, 4);
  advance(1);
  say("Tell me about yourself.");
  input.close();
  advance(4000);
  assert.equal(sent.length, 5);
  for (const q of [
    "What is React?",
    "Explain MongoDB.",
    "Tell me about yourself.",
    "Difference between SQL and NoSQL.",
    "Can you explain JWT authentication?",
    "How does your project work?",
    "Give me an example.",
  ])
    assert.ok(detect(q), q);
});
