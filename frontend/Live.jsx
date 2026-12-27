import { useState, useEffect, useContext, useRef } from "react";
import { connectLive } from "./api";
import Text from "./AnswerMarkdown";
import { Mic, Pause, Square, Sparkles, RefreshCw, Clock } from "lucide-react";
import { AppContext, Choices, Select, CopyButton } from "./main";
import { capture } from "./capture";
import { endpoint } from "./detect";

export default function Live() {
  const { user, msg, checkProviders } = useContext(AppContext);
  const [s, set] = useState(user.settings),
    [source, choose] = useState("Browser mic"),
    [status, statusSet] = useState("Ready"),
    [online, connect] = useState(false),
    [duration, tick] = useState(0),
    [manual, edit] = useState(""),
    [current, display] = useState(null),
    [past, archive] = useState([]),
    [queued, count] = useState(0),
    [error, warn] = useState("");
  const panel = useRef(),
    canvas = useRef(),
    ref = useRef();
  if (!ref.current)
    ref.current = {
      key: crypto.randomUUID(),
      start: Date.now(),
      queue: [],
      scroll: true,
    };
  const r = ref.current;
  r.options = s;
  r.available =
    s.provider === "Auto"
      ? ["Groq", "Gemini", "Ollama"].some((p) => user.providers[p].enabled)
      : user.providers[s.provider].enabled;
  r.models = user.providers.Ollama.models || [];
  const seconds = () => Math.floor((Date.now() - r.start) / 1000);
  const active = !["Ready", "Paused", "Stopped", "Error"].includes(status);
  function setCurrent(patch) {
    r.current = { ...r.current, ...patch };
    display(r.current);
  }
  function authorize() {
    const provider = r.options.provider;
    if (r.approval === provider) return true;
    if (
      provider === "OpenAI" &&
      !confirm(
        "Allow paid OpenAI answers for this session until Stop or leaving Live? Questions and recent context may also go to free fallback providers (Groq, Gemini, local Ollama).",
      )
    )
      return false;
    r.shareResume =
      provider === "Ollama" ||
      confirm(
        "Include relevant saved resume excerpts in this session's answers? " +
          (provider === "Auto" || provider === "OpenAI"
            ? "Providers may include " +
              (provider === "OpenAI" ? "OpenAI, " : "") +
              "Groq, Gemini and local Ollama."
            : provider + ".") +
          " Cancel to answer without resume excerpts.",
      );
    r.approval = provider;
    return true;
  }
  function enqueue(question, ended = Date.now(), again = false, metrics = {}) {
    const q = question.trim();
    if (!q) return;
    if (r.queue.length >= 12)
      return warn("Question queue full. Wait for the current answers.");
    const id = q
      .toLowerCase()
      .replace(/[?!.,\s]+$/g, "")
      .replace(/\s+/g, " ");
    if (
      !again &&
      (r.queue.some((item) => item.id === id) ||
        (r.current?.id === id && (r.busy || Date.now() - r.started < 8000)))
    )
      return;
    r.queue.push({ q, ended, again, metrics, id });
    count(r.queue.length);
    pump();
  }
  function pump() {
    if (r.busy || !r.socket?.connected || !r.queue.length) return;
    const { q, ended, again, metrics, id } = r.queue.shift();
    count(r.queue.length);
    const previous = r.current;
    if (previous?.text) archive((old) => [previous, ...old].slice(0, 50));
    r.scroll = true;
    r.current = {
      q,
      id,
      metrics,
      text: "",
      ended,
      busy: false,
      meta: "Question detected",
    };
    display(r.current);
    if (!r.available || !r.options.mode.trim()) {
      setCurrent({
        meta: !r.available
          ? "Question detected · No available provider. Start Ollama or configure a free provider, then regenerate."
          : "Enter a custom role.",
      });
      if (r.queue.length) queueMicrotask(pump);
      return;
    }
    const allowPaid = r.options.provider === "OpenAI";
    if (!authorize()) {
      setCurrent({ meta: "Cancelled" });
      if (r.queue.length) queueMicrotask(pump);
      return;
    }
    r.busy = true;
    r.started = Date.now();
    r.first = null;
    setCurrent({ busy: true, meta: "Generating answer" });
    r.slow = setTimeout(() => {
      if (r.busy && !r.cancelled && !r.first)
        setCurrent({
          meta: "Still waiting for the model. First load can take longer.",
        });
    }, 8000);
    r.socket.emit("ask", {
      ...r.options,
      question: q,
      again,
      key: r.key,
      duration: seconds(),
      allowPaid,
      shareResume: r.shareResume,
      localModel: r.models.includes(r.options.localModel)
        ? r.options.localModel
        : "",
      verify: r.options.provider === "Auto" && r.options.verify,
    });
  }
  function stop(next = "Stopped") {
    r.release?.();
    r.release = null;
    r.endpoint?.close();
    r.endpoint = null;
    clearTimeout(r.indicator);
    if (next !== "Paused") {
      r.approval = null;
      r.shareResume = false;
      r.queue = [];
      count(0);
      if (r.busy) {
        r.cancelled = true;
        r.socket.emit("cancel");
        setCurrent({ busy: false, meta: "Cancelled" });
      }
    }
    statusSet(next);
  }
  function start() {
    if (r.release) return;
    if (
      !r.consent &&
      !confirm(
        "Continue only with permission from everyone and authorization to use AI. Audio goes to the selected speech service. Questions and recent context go to your selected AI providers.",
      )
    )
      return;
    if (!authorize()) return;
    r.consent = true;
    warn("");
    const state = (value) => {
      clearTimeout(r.indicator);
      statusSet(value);
      if (value === "Question detected")
        r.indicator = setTimeout(() => {
          if (r.release) statusSet("Listening");
        }, 850);
    };
    const input = (r.endpoint = endpoint({
      delay: () => r.options.delay,
      submit: enqueue,
      state,
    }));
    r.release = capture(
      r.socket,
      source,
      r.options.language,
      canvas.current,
      input.words,
      state,
      (m) => {
        stop("Error");
        warn(m);
      },
      input.voice,
    );
  }
  useEffect(() => {
    const socket = (r.socket = connectLive());
    function save() {
      if (socket.connected && r.options.history)
        socket.emit("duration", { key: r.key, duration: seconds() });
    }
    function finish(meta) {
      clearTimeout(r.slow);
      if (!r.busy) return;
      if (!r.cancelled) setCurrent({ busy: false, meta });
      r.busy = false;
      r.cancelled = false;
      if (meta.startsWith("Error")) checkProviders().catch(() => {});
      pump();
    }
    socket.on("connect", () => {
      connect(true);
      warn("");
      pump();
    });
    socket.on("disconnect", () => {
      connect(false);
      finish("Error · Disconnected. Regenerate after reconnecting.");
    });
    socket.io.on("reconnect_failed", () => {
      stop("Error");
      warn(
        "Could not reconnect to the API. Reload Live when the server is online.",
      );
    });
    socket.on("connect_error", (e) =>
      warn(
        e.message === "Sign in again" ? e.message : "Reconnecting to live API",
      ),
    );
    socket.on("generating", (provider, model) => {
      if (r.busy && !r.cancelled)
        setCurrent({ engine: [provider, model].filter(Boolean).join(" · ") });
    });
    socket.on("chunk", (text, apiFirst) => {
      if (!r.busy || r.cancelled) return;
      if (r.first == null) {
        r.first = Math.max(0, Date.now() - r.started);
        r.current = {
          ...r.current,
          metrics: { ...r.current.metrics, apiFirst },
        };
      }
      setCurrent({
        text: r.current.text + text,
        meta: "Generating answer · " + r.first + " ms to first text",
      });
    });
    socket.on("reset", () => {
      r.first = null;
      if (r.busy && !r.cancelled)
        setCurrent({ text: "", meta: "Switching provider…" });
    });
    socket.on("done", (provider) => {
      finish(
        "Answer completed · " +
          provider +
          " · " +
          r.first +
          " ms to first text · " +
          (Date.now() - r.started) +
          " ms total",
      );
      save();
    });
    socket.on("failure", (m) => finish("Error · " + m));
    socket.on("notice", msg);
    const timer = setInterval(() => {
      tick(seconds());
      if (seconds() % 15 === 0) save();
    }, 1000);
    return () => {
      save();
      clearInterval(timer);
      clearTimeout(r.slow);
      clearTimeout(r.indicator);
      r.endpoint?.close();
      r.release?.();
      socket.io.off("reconnect_failed");
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);
  useEffect(() => {
    if (r.scroll && panel.current)
      panel.current.scrollTop = panel.current.scrollHeight;
  }, [current?.text]);
  return (
    <>
      <div className="row">
        <h2>Live assistant</h2>
        <small className="ml-auto">
          {online ? "Connected" : "Reconnecting"} ·{" "}
          {s.history ? "Saving history" : "History off"}
        </small>
        <Clock />
        {Math.floor(duration / 60)}:{String(duration % 60).padStart(2, "0")}
      </div>
      <Choices {...{ s, set }} />
      <section className="box row controls">
        <Select
          label="Audio source"
          value={source}
          items={[
            "Browser mic",
            "Whisper mic",
            "Whisper Tab / system",
            ...(user.ready.Deepgram
              ? ["Deepgram mic", "Deepgram Tab / system"]
              : []),
          ]}
          set={(v) => {
            choose(v);
            r.consent = false;
          }}
          disabled={active}
        />
        <canvas ref={canvas} width="240" height="44" hidden={!active} />
        <b role="status">{status}</b>
        {queued > 0 && <small>{queued} queued</small>}
        <div className="ml-auto" />
        {active ? (
          <button onClick={() => stop("Paused")}>
            <Pause />
            Pause
          </button>
        ) : (
          <button className="btn" disabled={!online} onClick={start}>
            <Mic />
            {status === "Paused" ? "Resume" : "Start listening"}
          </button>
        )}
        <button
          disabled={
            !active && status !== "Paused" && !current?.busy && !r.approval
          }
          onClick={() => stop()}
        >
          <Square />
          Stop listening
        </button>
      </section>
      {error && <p role="alert">{error}</p>}
      <section className="box focusAnswer">
        <div className="row">
          <h3>
            <Sparkles />
            AI answer
          </h3>
          <div className="ml-auto" />
          <CopyButton text={current?.text} />
          {current?.busy ? (
            <button onClick={() => r.socket.emit("cancel")}>Cancel</button>
          ) : (
            <button
              disabled={!current || !online || !r.available}
              onClick={() => enqueue(current.q, Date.now(), true)}
            >
              <RefreshCw />
              Regenerate
            </button>
          )}
        </div>
        {current && (
          <>
            <h3>{current.q}</h3>
            <p role="status">{current.meta}</p>
            <small>{current.engine}</small>
          </>
        )}
        {current?.metrics?.apiFirst != null && (
          <details>
            <summary>Response timing</summary>
            <small>
              Speech onset to first transcript:{" "}
              {current.metrics.recognition == null
                ? "unavailable"
                : current.metrics.recognition + " ms"}{" "}
              · Detection:{" "}
              {current.metrics.detection == null
                ? "manual"
                : current.metrics.detection + " ms"}{" "}
              · Provider first text: {current.metrics.apiFirst} ms
            </small>
          </details>
        )}
        <article
          className="answer"
          ref={panel}
          onScroll={(e) => {
            const el = e.target;
            r.scroll = el.scrollHeight - el.scrollTop - el.clientHeight < 75;
          }}
        >
          {current?.text ? (
            <Text streaming={current.busy}>{current.text}</Text>
          ) : (
            !current && (
              <div className="empty">
                <Sparkles />
                <h3>Ready for your first question</h3>
                <p>Start listening and pause after each question.</p>
              </div>
            )
          )}
        </article>
      </section>
      <p>
        All voices on the selected source may be captured. Browser mic may use
        online speech services. Whisper needs a local server. For tab capture,
        enable Share audio.
      </p>
      {past.map((a, i) => (
        <details className="box" key={i}>
          <summary>{a.q}</summary>
          <small>{a.engine}</small>
          <CopyButton text={a.text} />
          <div className="answer">
            <Text>{a.text}</Text>
          </div>
        </details>
      ))}
      <details>
        <summary>Type a question instead</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            enqueue(manual);
            edit("");
          }}
        >
          <input
            aria-label="Manual question"
            maxLength={3000}
            value={manual}
            onChange={(e) => edit(e.target.value)}
          />
          <button disabled={!manual.trim() || !r.available || !online}>
            Answer
          </button>
        </form>
      </details>
    </>
  );
}
