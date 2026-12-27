const clean = (s) =>
  s
    .trim()
    .replace(
      /^(?:(?:um+|uh+|hey|hi|hello|okay|ok|so|please|thanks|well)[,!. ]+)+/i,
      "",
    )
    .trim();
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ")
    .trim();
function incomplete(text) {
  const q = normalize(text);
  return (
    /\b(the|a|an|of|and|in|between|to|about|explain|is|are|or|for|difference|how do|you explain|can you|could you|does|versus|using|with|on|your|give me|tell me|how would you|what do you|can you tell me|how does your project)$/.test(
      q,
    ) ||
    /^(?:what|which|when|where|who|describe|define|tell|give|write|implement|can|could|would)$/.test(
      q,
    ) ||
    (/\b(?:difference|differences) between\b/.test(q) &&
      !/\b(and|vs|versus)\s+\S/.test(q))
  );
}
export function detect(raw) {
  const q = clean(raw);
  if (
    !q ||
    incomplete(q) ||
    /^(hi|hello|thanks|thank you|how are you|can you hear me|good morning|okay|ok|um|noise|music|background noise|yes|no)$/i.test(
      normalize(q),
    )
  )
    return false;
  return (
    /^(why|how|example|elaborate|continue|what else|why not|go on|any examples|more detail)$/i.test(
      normalize(q),
    ) ||
    (/\s/.test(q) &&
      (/[?？]$/.test(q) ||
        /^(what|why|how|when|where|who|which|tell|describe|explain|compare|implement|design|write|solve|define|give|walk|show|discuss|differences?|find|reverse|create|build|and|can|could|would|do|did|have|are|is|should|any|list|outline|demonstrate|illustrate|summarize|talk|share|name|suppose|imagine|develop|debug|optimize|contrast|differentiate)\b/i.test(
          q,
        ) ||
        /क्या|कैसे|क्यों|बताइ|समझाइ|શું|કેવી|કેમ|સમજાવો/.test(q)))
  );
}
export function endpoint({
  delay,
  submit,
  state,
  now = Date.now,
  schedule = setTimeout,
  clear = clearTimeout,
}) {
  let final = "",
    interim = "",
    timer,
    last = "",
    when = -Infinity,
    closed = false,
    lastVoice = 0,
    waiting = false;
  function reset() {
    clear(timer);
    final = interim = "";
    waiting = false;
  }
  function arm() {
    clear(timer);
    if (!closed && (final || interim))
      timer = schedule(
        evaluate,
        Math.min(2500, Math.max(500, delay() || 1200)),
      );
  }
  function evaluate() {
    if (closed) return;
    const q = clean([final, interim].filter(Boolean).join(" ")),
      id = normalize(q);
    if (q && incomplete(q) && !waiting) {
      waiting = true;
      state("Waiting for more speech");
      timer = schedule(evaluate, Math.max(1800, delay()));
      return;
    }
    reset();
    if (!detect(q) || !id || (id === last && now() - when < 8000)) {
      state("Listening");
      return;
    }
    last = id;
    when = now();
    state("Question detected");
    submit(q, lastVoice);
  }
  function voice() {
    if (closed) return;
    lastVoice = now();
    waiting = false;
    arm();
  }
  function words({ text, final: done }) {
    if (closed || !text?.trim()) return;
    const value = text.trim().slice(0, 3000);
    const id = normalize(value);
    if (!id) return;
    if (done) {
      if (
        id === last &&
        now() - when < 8000 &&
        interim &&
        normalize(interim) !== id
      )
        return;
      interim = "";
      if (normalize(final) === id || (id === last && now() - when < 8000)) {
        arm();
        state(final ? "Speech detected" : "Listening");
        return;
      }
      if (final && !incomplete(final) && !detect(final) && detect(value))
        final = "";
      final = (
        normalize(value).startsWith(normalize(final) + " ")
          ? value
          : [final, value].filter(Boolean).join(" ")
      ).slice(0, 3000);
    } else
      interim = normalize(value).startsWith(normalize(final) + " ")
        ? value.slice(final.length).trim()
        : value;
    state("Speech detected");
    voice();
  }
  return {
    words,
    voice,
    close() {
      closed = true;
      reset();
    },
  };
}
