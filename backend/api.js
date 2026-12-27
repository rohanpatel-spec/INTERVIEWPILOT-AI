import { approved } from "./openaiPolicy.js";
import { providerStatus } from "./providers.js";
import { sections } from "./sections.js";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { z } from "zod";
import multer from "multer";
import mammoth from "mammoth";
import { createServer } from "node:http";
import { Server } from "socket.io";
import {
  User,
  Preference,
  Resume,
  Session,
  Question,
  Answer,
  Usage,
} from "./db.js";
import { generate, speech } from "./ai.js";
const env = process.env;
const origins = new Set([
  "http://localhost:5173",
  "https://interviewpilot-pi.vercel.app",
]);
const client = env.CLIENT_URL?.trim();
if (client) {
  const url = new URL(client.includes("://") ? client : "https://" + client);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.hostname === "localhost"))
  ) {
    throw new Error(
      "CLIENT_URL must be an HTTPS origin or a local development origin.",
    );
  }
  origins.add(url.origin);
}
const origin = [...origins];
const str = (n) => z.string().trim().max(n);
const name = str(70).min(1),
  email = str(254).email().toLowerCase(),
  password = z
    .string()
    .min(10)
    .max(72)
    .refine((p) => Buffer.byteLength(p) <= 72);
const bool = z.boolean(),
  key = z.uuid();
const options = z.object({
  provider: z
    .enum(["Auto", "Groq", "Ollama", "OpenAI", "Gemini", "Hybrid"])
    .default(
      () =>
        ({
          openai: "OpenAI",
          auto: "Auto",
          groq: "Groq",
          gemini: "Gemini",
          ollama: "Ollama",
        })[env.DEFAULT_AI_PROVIDER?.toLowerCase()] ||
        (env.GROQ_FREE_TIER === "true" && env.GROQ_API_KEY ? "Auto" : "Ollama"),
    ),
  localModel: str(160).default(""),
  length: z.enum(["Short", "Medium", "Detailed", "Code"]).default("Short"),
  mode: str(100).min(1).default("General"),
  primary: z.enum(["OpenAI", "Gemini"]).default("OpenAI"),
  verify: bool.default(false),
  history: bool.default(false),
  answerLanguage: z
    .enum(["English", "Hindi", "Hindi + English"])
    .default("English"),
  language: z.enum(["en", "hi", "gu"]).default("en"),
  job: str(5000).default(""),
  delay: z.number().int().min(500).max(2500).default(700),
});
const request = options.extend({
  question: str(3000).min(1),
  key,
  duration: z.number().int().nonnegative().max(864000),
  again: bool.optional(),
  allowPaid: bool.default(false),
  shareResume: bool.default(false),
});
async function authenticate(token) {
  const { sub, v, exp } = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  const u = await User.findOne({ _id: sub, version: v });
  if (!u) throw Error();
  return { u, exp };
}
async function extract({ buffer: b, originalname }) {
  const ext = originalname.split(".").pop().toLowerCase();
  if (ext === "txt" && !b.includes(0))
    return new TextDecoder("utf8", { fatal: true }).decode(b);
  if (ext === "docx" && b.toString("ascii", 0, 2) === "PK")
    return (await mammoth.extractRawText({ buffer: b })).value;
  if (ext === "pdf" && b.toString("ascii", 0, 5) === "%PDF-") {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({
      data: new Uint8Array(b),
      isEvalSupported: false,
    });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 25) throw Error();
      let out = "";
      for (let i = 1; i <= pdf.numPages; i++)
        out +=
          (await (await pdf.getPage(i)).getTextContent()).items
            .map((x) => x.str + (x.hasEOL ? "\n" : " "))
            .join("") + "\n";
      return out;
    } finally {
      await task.destroy();
    }
  }
  throw Error();
}
export function create(source, Factory) {
  const app = express(),
    server = createServer(app),
    io = new Server(server, {
      cors: { origin },
      maxHttpBufferSize: 64000,
      allowRequest: (r, cb) =>
        cb(null, !r.headers.origin || origins.has(r.headers.origin)),
    });
  if (env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use(
    helmet(),
    cors({ origin }),
    express.json({ limit: "256kb" }),
    rateLimit({ windowMs: 60000, limit: 160 }),
  );
  app.get("/health", (r, res) => {
    let ok = mongoose.connection.readyState === 1;
    const revision = env.RENDER_GIT_COMMIT;
    res.status(ok ? 200 : 503).json({
      mongodb: ok ? "connected" : "offline",
      revision: /^[a-f0-9]{40}$/i.test(revision || "") ? revision : undefined,
    });
  });
  function issue(res, u) {
    res.json({
      token: jwt.sign({ sub: String(u.id), v: u.version }, env.JWT_SECRET, {
        expiresIn: "8h",
      }),
    });
  }
  app.post(
    ["/login", "/register"],
    rateLimit({ windowMs: 60000, limit: 12 }),
    async (r, res) => {
      let data = z.object({ email, password }).parse(r.body);
      if (r.path === "/register")
        return issue(
          res,
          await User.create({
            ...data,
            name: name.parse(r.body.name),
            password: await bcrypt.hash(data.password, 12),
          }),
        );
      const u = await User.findOne({ email: data.email });
      if (!u || !(await bcrypt.compare(data.password, u.password)))
        return res.status(401).send("Invalid credentials");
      issue(res, u);
    },
  );
  app.use(async (r, res, next) => {
    try {
      r.user = (
        await authenticate(r.get("Authorization")?.replace(/^Bearer /, ""))
      ).u;
      r.scope = { owner: r.user._id };
      next();
    } catch {
      res.status(401).send("Sign in again");
    }
  });
  const statuses = async (user) => {
    const all = source
      ? Object.fromEntries(
          ["Groq", "Gemini", "Ollama", "OpenAI"].map((p) => [
            p,
            { enabled: true, label: "Test adapter" },
          ]),
        )
      : await providerStatus();
    if (!approved(user.id) && all.OpenAI.enabled)
      all.OpenAI = {
        enabled: false,
        label: "Account not approved for paid access",
      };
    return all;
  };
  app.get("/providers", async (r, res) =>
    res.set("Cache-Control", "no-store").json(await statuses(r.user)),
  );
  app.get("/me", async (r, res) => {
    const [providers, preference] = await Promise.all([
      statuses(r.user),
      Preference.findOne(r.scope).select("settings").lean(),
    ]);
    const saved = preference?.settings || {},
      settings = options.parse({
        ...saved,
        delay: Math.max(500, Math.min(2500, saved.delay || 700)),
      });
    if (
      settings.provider === "Hybrid" ||
      (settings.provider === "OpenAI" && !providers.OpenAI.enabled)
    )
      settings.provider = "Auto";
    if (!providers.Ollama.models?.includes(settings.localModel))
      settings.localModel = providers.Ollama.model || "";
    res.json({
      accountId: r.user.id,
      name: r.user.name,
      email: r.user.email,
      settings,
      providers,
      ready: {
        ...Object.fromEntries(
          Object.entries(providers).map(([k, v]) => [k, v.enabled]),
        ),
        Deepgram:
          env.ALLOW_PAID_APIS === "true" &&
          env.DEEPGRAM_ENABLED === "true" &&
          !!env.DEEPGRAM_API_KEY,
      },
    });
  });
  app.put("/me", async (r, res) => {
    r.user.name = name.parse(r.body?.name);
    await r.user.save();
    res.sendStatus(204);
  });
  app.post(["/password", "/logout"], async (r, res) => {
    const update = { $inc: { version: 1 } };
    if (r.path === "/password") {
      const data = z.object({ old: password, password }).parse(r.body);
      if (!(await bcrypt.compare(data.old, r.user.password)))
        return res.status(400).send("Incorrect current password");
      update.$set = { password: await bcrypt.hash(data.password, 12) };
    }
    await User.updateOne({ _id: r.user._id }, update);
    io.in(r.user.id).disconnectSockets(true);
    res.sendStatus(204);
  });
  app.put("/local-model", async (r, res) => {
    const name = str(160).parse(r.body?.model);
    if (!(await statuses(r.user)).Ollama.models?.includes(name))
      return res.status(400).send("Choose an installed local model.");
    await Preference.updateOne(
      r.scope,
      { $set: { "settings.localModel": name } },
      { upsert: true },
    );
    res.sendStatus(204);
  });
  app.put("/settings", async (r, res) => {
    await Preference.updateOne(
      r.scope,
      { settings: options.parse(r.body) },
      { upsert: true },
    );
    res.sendStatus(204);
  });
  app.get("/resume", async (r, res) =>
    res.json({ text: (await Resume.findOne(r.scope))?.text || "" }),
  );
  app.post(
    "/resume",
    rateLimit({ limit: 8, windowMs: 60000 }),
    multer({ limits: { fileSize: 3000000, files: 1, fields: 0 } }).single(
      "file",
    ),
    async (r, res) => {
      try {
        const text = str(30000)
          .min(1)
          .parse(await extract(r.file));
        res.json({ text, sections: sections(text) });
      } catch {
        res
          .status(400)
          .send(
            "Use a readable PDF, DOCX or TXT up to 25 pages and 30,000 characters.",
          );
      }
    },
  );
  app.put("/resume", async (r, res) => {
    let text = str(30000).parse(r.body?.text);
    if (text)
      await Resume.updateOne(
        r.scope,
        { text, analysis: sections(text) },
        { upsert: true },
      );
    else await Resume.deleteOne(r.scope);
    res.sendStatus(204);
  });
  app.get("/history", async (r, res) => {
    const sessions = await Session.find(r.scope)
      .sort({ createdAt: -1 })
      .skip(
        z.coerce
          .number()
          .int()
          .min(0)
          .max(1000000)
          .parse(r.query.offset ?? 0),
      )
      .limit(30)
      .lean();
    const filter = { ...r.scope, key: { $in: sessions.map((x) => x.key) } };
    const questions = await Question.find(filter).sort({ createdAt: 1 }).lean(),
      answers = await Answer.find(filter).lean();
    const map = new Map(answers.map((a) => [String(a.question), a]));
    res.json(
      sessions.map((s) => ({
        ...s,
        items: questions
          .filter((q) => q.key === s.key)
          .map((q) => ({ ...q, answer: map.get(String(q._id)) })),
      })),
    );
  });
  app.delete(["/history", "/history/:key"], async (r, res) => {
    const filter = {
      ...r.scope,
      ...(r.params.key ? { key: key.parse(r.params.key) } : {}),
    };
    await Promise.all(
      [Session, Question, Answer].map((M) => M.deleteMany(filter)),
    );
    res.sendStatus(204);
  });
  app.use((e, r, res, next) => {
    if (e.code === 11000)
      return res.status(409).send("Email already registered");
    if (
      e instanceof z.ZodError ||
      e instanceof multer.MulterError ||
      e.status === 400 ||
      e.status === 413
    )
      return res
        .status(400)
        .send("Check your input, password length or file size.");
    res.status(503).send("Service unavailable. Check database connection.");
  });
  io.use(async (s, next) => {
    try {
      s.data = await authenticate(s.handshake.auth.token);
      next();
    } catch {
      next(Error("Sign in again"));
    }
  });
  const busy = new Set(),
    attempts = new Map();
  io.on("connection", (s) => {
    const { u, exp } = s.data,
      owner = u._id;
    if ((io.sockets.adapter.rooms.get(u.id)?.size || 0) >= 3)
      return s.disconnect(true);
    s.join(u.id);
    const timer = setTimeout(
      () => s.disconnect(true),
      Math.max(0, exp * 1000 - Date.now()),
    );
    let active,
      previous = "",
      last = 0,
      context = [],
      session,
      events = 0;
    const interval = setInterval(() => (events = 0), 1000);
    s.use((packet, next) => {
      if (++events > 100) s.disconnect();
      else next();
    });
    speech(s, owner, Factory);
    s.on("disconnect", () => {
      clearInterval(interval);
      clearTimeout(timer);
      active?.abort();
    });
    s.on("cancel", () => active?.abort());
    s.on("duration", async (raw) => {
      try {
        const { key: k, duration } = request
          .pick({ key: true, duration: true })
          .parse(raw);
        await Session.updateOne({ owner, key: k }, { $max: { duration } });
      } catch {}
    });
    s.on("ask", async (raw) => {
      const parsed = request.safeParse(raw),
        fail = (m) => s.emit("failure", m);
      if (!parsed.success) return fail("Check question and settings.");
      const d = parsed.data,
        scope = { owner, key: d.key };
      if (d.provider === "OpenAI" && (!d.allowPaid || !approved(owner)))
        return fail(
          "OpenAI requires explicit consent and an approved account.",
        );
      if (busy.has(u.id)) return fail("Generation already in progress");
      const normalized = d.question
        .toLowerCase()
        .replace(/[?!.,\s]+$/g, "")
        .replace(/\s+/g, " ");
      if (!normalized) return fail("Empty question");
      if (!d.again && previous === normalized && Date.now() - last < 12000)
        return fail("Duplicate question");
      const now = Date.now();
      for (const [id, a] of attempts)
        if (now - a.start > 60000) attempts.delete(id);
      const count = attempts.get(u.id) || { start: now, n: 0 };
      attempts.set(u.id, count);
      if (++count.n > 20)
        return fail("Request limit reached. Wait one minute.");
      busy.add(u.id);
      active = new AbortController();
      try {
        const [used, profile] = await Promise.all([
          Usage.countDocuments({
            owner,
            createdAt: { $gt: new Date(Date.now() - 60000) },
          }).limit(20),
          d.shareResume || d.provider === "Ollama"
            ? Resume.findOne({ owner }).select("text analysis updatedAt").lean()
            : null,
        ]);
        if (active.signal.aborted) return fail("Cancelled");
        if (used >= 20) return fail("Please wait a minute before retrying.");
        const scopeKey = [
          d.key,
          d.shareResume,
          d.provider,
          profile?.updatedAt,
        ].join(":");
        if (session !== scopeKey) {
          session = scopeKey;
          context = [];
        }
        const resume = profile?.text;
        const result = await generate(
          owner,
          {
            ...d,
            resume: resume ? profile.analysis || sections(resume) : undefined,
            context,
          },
          active.signal,
          (...args) => {
            if (!active.signal.aborted) s.emit(...args);
          },
          source,
        );
        if (active.signal.aborted) return fail("Cancelled");
        previous = normalized;
        last = Date.now();
        context = [
          ...context.slice(-2),
          { question: d.question, answer: result.text.slice(0, 2200) },
        ];
        if (d.history) {
          await Session.updateOne(
            scope,
            {
              $set: { mode: d.mode, provider: d.provider },
              $max: { duration: d.duration },
            },
            { upsert: true },
          );
          const q = await Question.create({ ...scope, text: d.question });
          await Answer.create({ ...scope, question: q._id, ...result });
        }
        s.emit("done", result.provider);
      } catch (e) {
        fail(
          /^(Cancelled|OpenAI|Gemini|Provider|Generation)/.test(e.message)
            ? e.message
            : "Request failed. Check database and retry.",
        );
      } finally {
        active = null;
        busy.delete(u.id);
      }
    });
  });
  return { server, io };
}
