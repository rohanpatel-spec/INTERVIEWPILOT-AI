import { Usage } from "./db.js";
const env = process.env;
export function approved(id) {
  return (
    env.ALLOW_PAID_APIS === "true" &&
    (env.OPENAI_USER_IDS || "")
      .split(",")
      .some((value) => value.trim() === String(id))
  );
}
function limit(key, fallback) {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}
export function outputLimit(mode) {
  return Math.min(
    { Short: 320, Medium: 650, Detailed: 1800, Code: 2000 }[mode] || 320,
    Math.max(1, limit("OPENAI_MAX_OUTPUT_TOKENS", 2000)),
  );
}
// One document per account and UTC month. Concurrent servers share the same atomic reservation.
export async function reserve(owner, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const day = "d" + now.getUTCDate();
  const _id = owner + ":" + month;
  const counters = Usage.db.collection("openai_request_limits");
  const monthly = limit("OPENAI_MONTHLY_LIMIT", 300);
  const daily = limit("OPENAI_DAILY_LIMIT", 30);
  if (!daily || !monthly) return false;
  try {
    await counters.updateOne(
      {
        _id,
        total: { $not: { $gte: monthly } },
        [day]: { $not: { $gte: daily } },
      },
      { $inc: { total: 1, [day]: 1 } },
      { upsert: true },
    );
    return true;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
}
