import { rootEnv } from "./config.js";
import mongoose from "mongoose";
import fs from "node:fs";
import crypto from "node:crypto";
const env = process.env;
const prod = env.NODE_ENV === "production";
if (!env.JWT_SECRET && !prod) {
  env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
  const old = fs.existsSync(rootEnv) ? fs.readFileSync(rootEnv, "utf8") : "";
  fs.writeFileSync(
    rootEnv,
    old.replace(/^JWT_SECRET=[ \t]*\r?$/gm, "") +
      "\nJWT_SECRET=" +
      env.JWT_SECRET +
      "\n",
  );
}
if (!(env.JWT_SECRET?.length >= 32)) throw Error("Set a strong JWT_SECRET");
mongoose.set("bufferCommands", false);
export async function indexes() {
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.createIndexes()),
  );
}
let local;
export async function connect(test = false) {
  let uri = test ? "" : env.MONGODB_URI;
  if (!uri && prod) throw Error("Set MONGODB_URI");
  if (!uri && !test) {
    try {
      await mongoose.connect("mongodb://127.0.0.1:27017", {
        dbName: "interviewpilot_ai",
        serverSelectionTimeoutMS: 1200,
      });
      return;
    } catch {
      await mongoose.disconnect();
    }
  }
  if (!uri && local) uri = local.getUri();
  if (!uri) {
    const { MongoMemoryServer } = await import("mongodb-memory-server-core");
    fs.mkdirSync(".data", { recursive: true });
    local = await MongoMemoryServer.create({
      instance: test
        ? {}
        : { dbPath: process.cwd() + "/.data", storageEngine: "wiredTiger" },
    });
    uri = local.getUri();
  }
  await mongoose.connect(uri, {
    dbName: "interviewpilot_ai",
    serverSelectionTimeoutMS: 7000,
  });
}
mongoose.connection.on("connected", () =>
  console.log("MongoDB connected • interviewpilot_ai"),
);
// A failed probe of port 27017 also emits "disconnected" on first launch.
mongoose.connection.once("connected", () => {
  mongoose.connection.on("disconnected", () =>
    console.warn("MongoDB disconnected"),
  );
});
export async function close() {
  await mongoose.disconnect();
  await local?.stop({ doCleanup: true, force: false });
  local = undefined;
}
const id = mongoose.Schema.Types.ObjectId;
function model(name, fields, index) {
  let schema = new mongoose.Schema(fields, { timestamps: true });
  if (index) schema.index(index);
  return mongoose.model(name, schema);
}
export const User = model("User", {
  email: { type: String, unique: true },
  password: String,
  name: String,
  version: { type: Number, default: 0 },
});
const owner = { type: id, required: true, index: true };
export const Resume = model("Resume", {
  owner: { ...owner, unique: true },
  text: String,
  analysis: Object,
});
export const Preference = model("Preference", {
  owner: { ...owner, unique: true },
  settings: Object,
});
export const Session = model(
  "InterviewSession",
  { owner, key: String, mode: String, provider: String, duration: Number },
  { owner: 1, createdAt: -1 },
);
export const Question = model(
  "InterviewQuestion",
  { owner, key: String, text: String },
  { owner: 1, key: 1 },
);
export const Answer = model(
  "AIAnswer",
  {
    owner,
    key: String,
    question: id,
    text: String,
    provider: String,
    modelName: String,
  },
  { owner: 1, key: 1 },
);
export const Usage = model(
  "ApiUsage",
  {
    owner,
    provider: String,
    success: Boolean,
    tokens: Number,
    inputTokens: Number,
    outputTokens: Number,
    modelName: String,
    latency: Number,
  },
  { owner: 1, createdAt: -1 },
);
