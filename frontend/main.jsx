import { cleanAnswer } from "../answerFormat";
import React, {
  createContext,
  useState as state,
  useContext,
  useEffect,
  lazy,
  Suspense,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  Navigate,
  useNavigate,
} from "react-router-dom";
import {
  AudioLines,
  ArrowRight,
  Sun,
  Moon,
  Mic,
  History,
  Settings,
  User,
  FileText,
  LayoutDashboard,
  LogOut,
  Sparkles,
  ShieldCheck,
  Copy,
  VolumeX,
} from "lucide-react";
import { api } from "./api";
import "@fontsource-variable/inter";
import "./style.css";
const Text = lazy(() => import("./AnswerMarkdown"));
const Live = lazy(() => import("./Live"));
export const AppContext = createContext();
const useApp = () => useContext(AppContext);
const links = [
  ["Dashboard", LayoutDashboard],
  ["Live", Mic],
  ["Resume", FileText],
  ["History", History],
  ["Settings", Settings],
  ["Profile", User],
];
function App() {
  const [user, set] = state(null),
    [message, msg] = state(""),
    [dark, theme] = state(localStorage.theme === "dark"),
    [loading, busy] = state(!!sessionStorage.token);
  const go = useNavigate();
  function clear() {
    delete sessionStorage.token;
    set(null);
    go("/login");
  }
  async function run(action) {
    try {
      return await action();
    } catch (e) {
      if (e.response?.status === 401 && sessionStorage.token) clear();
      msg(
        typeof e.response?.data === "string"
          ? e.response.data
          : "Connection failed. Check the API and try again.",
      );
    }
  }
  async function checkProviders() {
    const { data: providers } = await api.get("/providers");
    set((old) =>
      old && JSON.stringify(old.providers) !== JSON.stringify(providers)
        ? { ...old, providers }
        : old,
    );
  }
  useEffect(() => {
    if (!user) return;
    const t = setInterval(() => {
      if (!document.hidden) checkProviders().catch(() => {});
    }, 10000);
    return () => clearInterval(t);
  }, [!!user]);
  async function refresh() {
    set((await api.get("/me")).data);
  }
  useEffect(() => {
    if (sessionStorage.token) run(refresh).finally(() => busy(false));
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    const t = setTimeout(() => msg(""), 5000);
    return () => clearTimeout(t);
  }, [message]);
  const skeleton = (
    <div className="box animate-pulse h-64">Loading workspace…</div>
  );
  return (
    <AppContext.Provider
      value={{ user, run, refresh, msg, clear, checkProviders }}
    >
      <header>
        <div className="row wrap">
          <Link className="brand" to={user ? "/dashboard" : "/"}>
            <i>
              <AudioLines />
            </i>
            InterviewPilot <em>AI</em>
          </Link>
          {user && (
            <nav>
              {links.map(([label, Icon]) => (
                <NavLink key={label} to={"/" + label.toLowerCase()}>
                  <Icon />
                  {label}
                </NavLink>
              ))}
            </nav>
          )}
          <div className="row ml-auto">
            <button aria-label="Toggle theme" onClick={() => theme(!dark)}>
              {dark ? <Sun /> : <Moon />}
            </button>
            {user ? (
              <button
                aria-label="Sign out"
                onClick={() =>
                  run(async () => {
                    await api.post("/logout");
                    clear();
                  })
                }
              >
                <LogOut />
              </button>
            ) : (
              <>
                <Link to="/login">Log in</Link>
                <Link className="btn hide" to="/register">
                  Get started <ArrowRight />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {loading ? (
          skeleton
        ) : (
          <Suspense fallback={skeleton}>
            <Routes>
              <Route
                path="/"
                element={user ? <Navigate to="/dashboard" /> : <Landing />}
              />
              {["login", "register"].map((p) => (
                <Route
                  key={p}
                  path={"/" + p}
                  element={
                    user ? (
                      <Navigate to="/dashboard" />
                    ) : (
                      <Auth register={p === "register"} />
                    )
                  }
                />
              ))}
              {[Dashboard, Live, Resume, Archive, Preferences, Profile].map(
                (Page, i) => (
                  <Route
                    key={i}
                    path={"/" + links[i][0].toLowerCase()}
                    element={user ? <Page /> : <Navigate to="/login" />}
                  />
                ),
              )}
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </Suspense>
        )}
      </main>
      {message && <aside role="alert">{message}</aside>}
    </AppContext.Provider>
  );
}
function Landing() {
  return (
    <>
      <section className="hero">
        <div>
          <small>
            <span className="dot" /> AI INTERVIEW ASSISTANT
          </small>
          <h1>
            Find your words.
            <br />
            <em>Own the room.</em>
          </h1>
          <p>
            Practice interviews with live transcription and concise, silent
            answers grounded in your experience.
          </p>
          <Link className="btn big" to="/register">
            Start practicing <ArrowRight />
          </Link>
          <div className="row muted">
            <ShieldCheck /> For mock interviews and authorized use only
          </div>
        </div>
        <div className="scene">
          <article className="box demo">
            <div className="row">
              <b>Practice session</b>
              <small className="ml-auto">EXAMPLE</small>
            </div>
            <div className="wave">
              {Array.from({ length: 76 }, (_, i) => (
                <span
                  key={i}
                  style={{
                    height:
                      6 + Math.abs(Math.sin(i * 0.21) * Math.cos(i * 1.7)) * 52,
                  }}
                />
              ))}
            </div>
            <small>INTERVIEWER</small>
            <h3>How do you optimize a React app?</h3>
            <div className="tint">
              <div className="row">
                <Sparkles />
                Suggested answer
              </div>
              I start by profiling slow interactions. Then I reduce unnecessary
              renders and lazy-load heavy components to improve initial load
              time.
            </div>
          </article>
        </div>
      </section>
      <div className="grid3">
        {[
          [
            AudioLines,
            "Live transcription",
            "Capture a microphone or shared tab.",
          ],
          [FileText, "Resume context", "Bring your own skills and projects."],
          [
            VolumeX,
            "Silent by design",
            "Read responses without audio playback.",
          ],
        ].map(([Icon, t, d]) => (
          <div key={t}>
            <Icon />
            <h3>{t}</h3>
            <p>{d}</p>
          </div>
        ))}
      </div>
    </>
  );
}
function Auth({ register }) {
  const { run, refresh } = useApp(),
    [pending, set] = state(false);
  return (
    <form
      className="box compact"
      onSubmit={(e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target));
        set(true);
        run(async () => {
          sessionStorage.token = (
            await api.post(register ? "/register" : "/login", body)
          ).data.token;
          await refresh();
        }).finally(() => set(false));
      }}
    >
      <h2>{register ? "Create your account" : "Welcome back"}</h2>
      {register && (
        <label>
          Name
          <input required name="name" maxLength="70" />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" required />
      </label>
      <Password />
      <button disabled={pending} className="btn">
        {register ? "Create account" : "Log in"} <ArrowRight />
      </button>
      <Link to={register ? "/login" : "/register"}>
        {register ? "Already registered? Log in" : "Create an account"}
      </Link>
    </form>
  );
}
function Password({ old }) {
  return (
    <label>
      {old ? "Current password" : "Password"}
      <input
        type="password"
        name={old ? "old" : "password"}
        minLength="10"
        maxLength="72"
        required
        placeholder="10 characters minimum"
      />
    </label>
  );
}
function Dashboard() {
  const { user } = useApp();
  return (
    <>
      <h2>Welcome, {user.name}</h2>
      <div className="box banner">
        <AudioLines />
        <h2>Ready for a practice round?</h2>
        <p>
          {user.settings.mode} · {user.settings.provider} ·{" "}
          {user.settings.length} answers
        </p>
        <Link className="btn" to="/live">
          Open live assistant <ArrowRight />
        </Link>
      </div>
      <div className="grid3">
        {links.slice(2, 5).map(([l, I]) => (
          <Link className="box" key={l} to={"/" + l.toLowerCase()}>
            <I />
            <h3>{l}</h3>
            <p>
              {
                {
                  Resume: "Personalize your answers",
                  History: "Review past questions",
                  Settings: "Customize your session",
                }[l]
              }
            </p>
          </Link>
        ))}
      </div>
      <h3>Backend configuration</h3>
      <div className="row">
        {Object.entries({
          ...user.providers,
          Deepgram: user.ready.Deepgram,
        }).map(([k, v]) => (
          <span key={k}>
            {k} ·{" "}
            {user.providers[k]?.label ??
              (v ? "Configured" : "Missing credentials")}
          </span>
        ))}
      </div>
    </>
  );
}
export function Select({
  label,
  items,
  value,
  set,
  disabled,
  unavailable = {},
}) {
  return (
    <label>
      {label}
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {items.map((v) => (
          <option
            key={v}
            value={v}
            disabled={!!unavailable[v]}
            title={unavailable[v] || undefined}
          >
            {label === "AI provider"
              ? {
                  OpenAI: "OpenAI (ChatGPT)",
                  Groq: "Groq AI",
                  Gemini: "Gemini AI",
                  Ollama: "Ollama Local",
                }[v] || v
              : v}
          </option>
        ))}
      </select>
    </label>
  );
}
const roles = [
  "General",
  "Technical",
  "HR",
  "Coding",
  "MERN Stack",
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "AI/ML Engineer",
  "Software Testing",
  "Custom",
];
export function Choices({ s, set, full }) {
  const {
    user: { providers },
    run,
    refresh,
    checkProviders,
  } = useApp();
  const free = ["Groq", "Gemini", "Ollama"].filter((p) => providers[p].enabled);
  const none = !free.length;
  const unavailable = Object.fromEntries(
    Object.entries(providers).map(([p, v]) => [p, !v.enabled && v.label]),
  );
  const models = providers.Ollama.models || [];
  const change = (k, v) => set({ ...s, [k]: v });
  const select = (label, k, items) => (
    <Select
      unavailable={
        ["provider", "primary"].includes(k) ? unavailable : undefined
      }
      {...{ label, items }}
      value={s[k]}
      set={(v) => change(k, v)}
    />
  );
  const check = (label, k) => (
    <label className="row">
      <input
        type="checkbox"
        disabled={k === "verify" && free.length < 2}
        checked={s[k]}
        onChange={(e) => change(k, e.target.checked)}
      />
      {label}
    </label>
  );
  return (
    <>
      <div className="row">
        {select("AI provider", "provider", [
          "Auto",
          "Groq",
          "Gemini",
          "Ollama",
          "OpenAI",
        ])}
        <Select
          label="Interview mode"
          items={roles}
          value={roles.includes(s.mode) ? s.mode : "Custom"}
          set={(v) => change("mode", v === "Custom" ? "" : v)}
        />
        {select("Answer mode", "length", [
          "Short",
          "Medium",
          "Detailed",
          "Code",
        ])}
        {select("Answer language", "answerLanguage", [
          "English",
          "Hindi",
          "Hindi + English",
        ])}
        {!roles.includes(s.mode) && (
          <label>
            Custom role
            <input
              required
              value={s.mode}
              maxLength={100}
              onChange={(e) => change("mode", e.target.value)}
            />
          </label>
        )}
        {s.provider === "Auto" &&
          check("Verify with another free provider", "verify")}
        {["Auto", "Ollama"].includes(s.provider) && models.length > 0 && (
          <Select
            label="Local model"
            value={
              models.includes(s.localModel)
                ? s.localModel
                : providers.Ollama.model
            }
            items={models}
            set={(v) => {
              change("localModel", v);
              if (!full)
                run(async () => {
                  await api.put("/local-model", { model: v });
                  await refresh();
                });
            }}
          />
        )}
      </div>
      <p role="status">
        {s.provider === "Ollama" ? (
          <>
            Ollama · {providers.Ollama.label}{" "}
            {providers.Ollama.running?.includes(
              s.localModel || providers.Ollama.model,
            )
              ? " · loaded"
              : ""}{" "}
            {!providers.Ollama.enabled && (
              <button type="button" onClick={() => run(checkProviders)}>
                Retry
              </button>
            )}
          </>
        ) : (
          Object.entries(providers)
            .map(([name, status]) => name + " · " + status.label)
            .join(" | ")
        )}
      </p>
      {none && s.provider === "Auto" && (
        <p>
          Start Ollama with a local model or configure a free-tier key in
          backend/.env.
        </p>
      )}
      {s.provider === "OpenAI" && (
        <p>
          Paid OpenAI usage requires approval in Live. Stop listening to end
          approval.
        </p>
      )}
      {full && (
        <>
          {select("Speech language · English / Hindi / Gujarati", "language", [
            "en",
            "hi",
            "gu",
          ])}
          <label>
            Silence before answering (500–2500 ms)
            <input
              type="number"
              min="500"
              max="2500"
              value={s.delay}
              onChange={(e) => change("delay", +e.target.value)}
            />
          </label>
          <label>
            Job description
            <textarea
              value={s.job}
              maxLength={5000}
              onChange={(e) => change("job", e.target.value)}
            />
          </label>
          {check("Save interview history", "history")}
        </>
      )}
    </>
  );
}
function Preferences() {
  const { user, run, msg, refresh } = useApp(),
    [s, set] = state(user.settings);
  return (
    <form
      className="box narrow"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api.put("/settings", s);
          await refresh();
          msg("Preferences saved");
        });
      }}
    >
      <h2>Settings</h2>
      <Choices {...{ s, set }} full />
      <button className="btn">Save preferences</button>
    </form>
  );
}
function Profile() {
  const { user, run, msg, refresh, clear } = useApp();
  return (
    <div className="compact">
      <form
        className="box"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.put("/me", {
              name: e.target.elements.namedItem("name").value,
            });
            await refresh();
            msg("Profile updated");
          });
        }}
      >
        <h2>Profile</h2>
        <p>Account ID · {user.accountId}</p>
        {user.email}
        <label>
          Name
          <input required name="name" defaultValue={user.name} />
        </label>
        <button className="btn">Save name</button>
      </form>
      <form
        className="box"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.post(
              "/password",
              Object.fromEntries(new FormData(e.target)),
            );
            clear();
            msg("Sign in with your new password");
          });
        }}
      >
        <h3>Change password</h3>
        <Password old />
        <Password />
        <button className="btn">Update password</button>
      </form>
    </div>
  );
}
function Resume() {
  const { run, msg } = useApp(),
    [text, set] = state(""),
    [busy, wait] = state(true);
  useEffect(() => {
    run(async () => set((await api.get("/resume")).data.text)).finally(() =>
      wait(false),
    );
  }, []);
  return (
    <section className="box narrow">
      <h2>Resume</h2>
      <p>
        Review education, skills, projects, work, internships and certifications
        before saving. Saved text accompanies questions sent to your AI
        provider.
      </p>
      <label>
        Extract from PDF, DOCX or TXT · 3 MB maximum
        <input
          disabled={busy}
          type="file"
          accept=".pdf,.docx,.txt"
          onChange={(e) => {
            const file = e.target.files[0];
            if (!file) return;
            const body = new FormData();
            body.append("file", file);
            wait(true);
            run(async () =>
              set(
                Object.entries((await api.post("/resume", body)).data.sections)
                  .map(([k, v]) => (k === "Overview" ? v : k + "\n" + v))
                  .join("\n\n")
                  .slice(0, 30000),
              ),
            ).finally(() => wait(false));
          }}
        />
      </label>
      <label>
        Resume text
        <textarea
          disabled={busy}
          rows="13"
          maxLength={30000}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <button
        disabled={busy}
        className="btn"
        onClick={() =>
          run(async () => {
            await api.put("/resume", { text });
            msg("Resume updated");
          })
        }
      >
        {text ? "Save resume" : "Remove saved resume"}
      </button>
    </section>
  );
}
export function CopyButton({ text }) {
  const { msg } = useApp();
  return (
    <button
      disabled={!text}
      onClick={() =>
        navigator.clipboard.writeText(cleanAnswer(text)).then(
          () => msg("Copied"),
          () => msg("Clipboard unavailable"),
        )
      }
    >
      <Copy />
      Copy
    </button>
  );
}
function Archive() {
  const { run } = useApp(),
    [rows, set] = state([]),
    [q, search] = state("");
  const load = async () => {
    let all = [],
      batch;
    do {
      batch = (await api.get("/history?offset=" + all.length)).data;
      all.push(...batch);
    } while (batch.length === 30);
    set(all);
  };
  useEffect(() => {
    run(load);
  }, []);
  const remove = (id = "") =>
    confirm(
      "Delete " + (id ? "this session" : "all history") + " permanently?",
    ) &&
    run(async () => {
      await api.delete("/history/" + id);
      await load();
    });
  return (
    <div className="narrow">
      <div className="row">
        <h2>Interview history</h2>
        <button onClick={() => remove()}>Clear all</button>
      </div>
      <input
        placeholder="Search questions"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {!rows.length && (
        <p>Enable history in Settings to save future interviews.</p>
      )}
      {rows.map((r) => {
        const items = r.items.filter((i) =>
          i.text.toLowerCase().includes(q.toLowerCase()),
        );
        return (
          items.length > 0 && (
            <details className="box" key={r.key}>
              <summary>
                {r.mode} · {r.provider} ·{" "}
                {new Date(r.createdAt).toLocaleString()} · {r.duration}s
              </summary>
              {items.map((i) => (
                <section key={i._id}>
                  <h3>{i.text}</h3>
                  <small>
                    {[i.answer?.provider, i.answer?.modelName]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  <Text>{i.answer?.text}</Text>
                  <CopyButton text={i.answer?.text} />
                </section>
              ))}
              <button onClick={() => remove(r.key)}>Delete session</button>
            </details>
          )
        );
      })}
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
