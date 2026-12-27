# InterviewPilot AI

Practice interviews or use the live assistant with explicit permission. The app transcribes audio, detects questions after a pause and streams silent text answers. It never reads answers aloud.

## What it does

- Listen continuously, combine speech fragments and submit complete questions after a configurable pause.
- Stream text-only answers from a local Ollama model, with follow-up context and optional resume details.
- Choose interview roles and answer lengths, switch themes, and search or delete opt-in history.

InterviewPilot AI uses the MERN stack with MongoDB and Mongoose, Express, React and Node.js. Vite builds the frontend. Socket.IO carries speech events, questions and answer chunks.

## Project layout

| Path | Purpose |
| --- | --- |
| `frontend/` | React screens, audio capture and question detection |
| `frontend/public/pcm.js` | Audio worklet for supported shared sources |
| `backend/` | Express API, authentication, persistence, AI providers and tests |
| `backend/dev.js` | Root development launcher |
| `package.json`, `package-lock.json` | Shared scripts and pinned dependencies |
| `render.yaml`, `frontend/vercel.json` | Optional deployment configuration |

## Start on Windows

Install Node.js 24 with npm and Git. For local AI, [install Ollama](https://ollama.com/download/windows) and keep it running on the same computer as the backend. No paid AI API is required. Open PowerShell and run

```powershell
git clone https://github.com/rohanpatel-spec/INTERVIEWPILOT-AI.git
cd INTERVIEWPILOT-AI
npm.cmd ci
ollama pull qwen2.5:1.5b
npm.cmd run dev
```

Open http://localhost:5173 and register with a password of at least ten characters (maximum 72 bytes). Check http://localhost:5000/health for MongoDB status. Use Ctrl+C or type q and press Enter in the original terminal to stop both services. A second development launch recognizes the running workspace and exits. The .cmd suffix avoids PowerShell script execution policy issues.

The root package manages both applications. Development reads the root .env for database and JWT configuration. Nonempty AI settings take priority in this order — process variables, backend/.env, root .env, defaults. The API reloads provider settings in development. Never put keys in frontend files. Restart after changing non-AI settings.

## Browser and microphone support

Open the app in a supported **external browser** such as current Chrome or Edge. Speech recognition may fail in the VS Code embedded browser even when the page loads. Use localhost or HTTPS, allow microphone access, and check the selected input. Browser support and speech service availability vary. Microphone permission alone does not confirm that speech is being recognized.

## Free answer generation

Ollama Local is the default. Start with npm.cmd run dev. Windows development reuses Ollama on 127.0.0.1:11434 or tries the standard per-user executable if the port refuses connections. The server checks /api/tags, /api/show and /api/ps. Select an installed chat model in Live or Settings. The backend streams /api/chat over Socket.IO and requests a ten-minute keep-alive. Stop cancels an active answer. The model may stay in memory until the keep-alive expires.

In backend/.env, DEFAULT_AI_PROVIDER=ollama selects local inference for new preferences. OLLAMA_MODEL sets a preferred installed name. If absent, the app ranks available models by size, memory and load status. OLLAMA_NUM_GPU=0 pins inference to CPU if GPU initialization times out. Leave it blank for Ollama's normal hardware selection. AI_FALLBACK_ENABLED=true permits free-provider fallback in Auto and after OpenAI failures. ALLOW_PAID_APIS=false disables paid OpenAI and Deepgram. Paid speech also requires DEEPGRAM_ENABLED=true. Local mode never falls through to cloud services.

No cloud key is required for local inference. The app needs at least one reachable model to answer. Auto tries Groq, Gemini and Ollama once each, in order. It never calls OpenAI. Direct Groq, Gemini and Ollama selections stay with one provider. OpenAI requires consent per Live session. The optional verification checkbox sends a draft to a second available free provider. The dashboard checks model metadata, not remaining quota. Status is cached for up to one minute.

### Local Windows setup

Install the official [Ollama Windows app](https://ollama.com/download/windows), launch it and run these PowerShell commands.

    ollama pull qwen2.5:1.5b
    ollama list
    Invoke-RestMethod http://localhost:11434/api/tags

The recommended quantized model is about 986 MB plus runtime files. Use ollama serve only if the app is not already serving. Choose Ollama Local in Live or Settings to keep answer generation on your machine. The backend only accepts loopback endpoints. A remotely deployed backend cannot reach a model on your personal computer through localhost. Set OLLAMA_NO_CLOUD=1 in the Ollama process environment for local-only operation. Verify coding answers from small models carefully.

### Optional cloud access

Use a [Groq free account](https://console.groq.com/docs/rate-limits) or [eligible Gemini free-tier project](https://ai.google.dev/gemini-api/docs/pricing) with billing disabled. Set GROQ_API_KEY and GROQ_FREE_TIER=true or GEMINI_API_KEY and GEMINI_FREE_TIER=true in backend/.env. The flags are your confirmation. The app cannot inspect billing, guarantee a provider's free tier or prevent charges on a billing-enabled key. Leave both flags false for local-only Auto. Groq's openai/gpt-oss-20b runs through the Groq OpenAI-compatible endpoint and requires no OpenAI key. Quotas, region eligibility and models can change. Free cloud providers may retain or use prompts. Review their terms before submitting sensitive data.

### Optional local transcription

Install [whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/master/examples/server) separately with a multilingual ggml model. Run whisper-server.exe -m path/to/ggml-base.bin --host 127.0.0.1 --port 8080 and choose Whisper mic or Whisper Tab / system. The backend posts short WAV segments to the loopback /inference endpoint. Whisper returns final segments after a pause. Browser mic provides interim and final text where supported and may involve a browser-vendor server. Browser tab capture needs Share audio and HTTPS or localhost. Stop ends capture.


| Setting | Purpose |
|---|---|
| PORT, CLIENT_URL | API port (5000) and exact browser origin (http://localhost:5173), no trailing slash |
| NODE_ENV | development locally or production on Render |
| MONGODB_URI | Optional locally. In production supply an Atlas driver URI with encoded credentials |
| JWT_SECRET | Private random signing key of at least 32 characters. Rotating invalidates all logins |
| OPENAI_API_KEY, OPENAI_MODEL | OpenAI project key and a Chat Completions streaming model available to your account |
| GEMINI_API_KEY, GEMINI_MODEL | Gemini API key and an available streaming text model |
| DEEPGRAM_API_KEY | Deepgram streaming key for Nova-3 |
| VITE_API_URL | Public backend origin, in frontend/.env.local or the Vercel build environment |

Without a URI the development API first checks 127.0.0.1 port 27017, then starts a loopback MongoDB process with WiredTiger in .data. The first download may approach 900 MB. Keep .data private. Local development assumes a trusted single-user computer. Production requires a URI. The database is interviewpilot_ai. Tests use separate temporary databases.

## Using the assistant

1. Check Dashboard for available providers and select Auto or Ollama Local.
2. In Resume, import a text-based PDF, DOCX or UTF-8 TXT up to 3 MB, 30,000 characters and 25 PDF pages. Conventional English headings are recognized. Check formatting and edit before saving. Clear the text and click Remove to delete. Scans need OCR elsewhere.
3. Set role, job description, answer length, language, pause and history under Settings.
4. Open Live with permission. Browser mic is the default. Deepgram remains optional. Pause releases devices. Resume asks again.
5. Start listening once. Live keeps interim words private and displays only detected questions. Adjust silence in Settings (500–2500 ms, default 700). Incomplete questions get extra time. Follow-ups wait in a queue while text streams. Expand earlier answers below the main panel or use Type a question instead for manual input. Stop listening clears pending speech, cancels generation and releases capture. Saved history is opt-in. There is no reliable speaker separation. An active microphone does not guarantee a working speech service. If no provider is available, the app shows the detected question and a configuration message.

## Architecture and privacy

- frontend/main.jsx handles React Router, context, Axios, account screens and preferences. Vite builds Tailwind, Inter and Lucide assets. Live.jsx lazy-loads Markdown and code highlighting. capture.js, public/pcm.js and detect.js implement browser input and question heuristics.
- backend/server.js starts Express and Socket.IO. api.js validates inputs with Zod and scopes records to the authenticated owner. Accounts use bcrypt and eight-hour bearer JWTs in session storage. Sign-out or password changes revoke all account sessions. Helmet, CORS, HTTP and socket limits are enabled.
- backend/db.js defines Mongoose users, resumes, preferences, sessions, questions, answers and usage. sections.js groups recognizable headings. ai.js handles the Deepgram WebSocket, Groq, OpenAI, local Ollama and Google streams, timeouts, cancellation and provider fallback. Conversation context is limited to three recent exchanges for local models and three for cloud models per socket and resets on reconnection.
- The app saves no raw audio. Browser recognition may send audio to the browser vendor. Deepgram receives selected audio when used. Model providers receive questions, recent exchanges, job details and, with approval, relevant resume excerpts. Remove sensitive details first. Review vendor retention terms. Usage metadata persists even when history is disabled. History deletion does not erase provider records. AI may make mistakes.

## Timing and provider selection

For a free Groq project with billing disabled, configure the backend with GROQ_API_KEY, GROQ_FREE_TIER=true, GROQ_MODEL=openai/gpt-oss-20b, DEFAULT_AI_PROVIDER=auto, AI_FALLBACK_ENABLED=true and ALLOW_PAID_APIS=false. The openai/ prefix here identifies an open-weight model hosted by Groq. No OpenAI key is needed. Choose Auto in Settings, select Short, disable optional verification and set silence to 700 ms. Saved user preferences override defaults. Select Ollama Local explicitly to keep generation local.

Live → Response timing reports speech onset to first recognized words when an onset is detected, last voice or recognition update to submission, and provider request to first content. The main answer line measures client send to first text and completion, including the network. These intervals can overlap. Missing speech data is shown as unavailable.

Run npm.cmd run benchmark for a repeatable Edge test with a simulated transcript and controlled five-chunk stream. It measures DOM updates, not AI inference or speech recognition. Run node backend/live-check.js --groq only with an eligible account to send six sample questions using real quota. Omit --groq for local Ollama.

## Verification

```powershell
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
npm.cmd start
```

Run node backend/live-check.js with Ollama running to verify real local answers with simulated speech events and a temporary database. Run start only when the development API is stopped. It runs the API alone. The Node tests exercise real local MongoDB, REST, Socket.IO and mocked AI SDK streams. The Edge browser test requires Microsoft Edge and free ports 5199 and 5099. It simulates a microphone, recognition and model output. Verify physical audio, tab capture, multilingual accuracy, real latency, billing limits and provider access separately before relying on this app.

## Deployment

The production frontend at `https://interviewpilot-pi.vercel.app` uses the same Render origin for REST and Socket.IO. On Vercel, set `VITE_API_URL=https://interviewpilot-ai-aj6k.onrender.com` for Production and rebuild to apply changes. On Render, set `CLIENT_URL=https://interviewpilot-pi.vercel.app` and `NODE_ENV=production`. Keep `MONGODB_URI` and `JWT_SECRET` on Render only. Let Render assign `PORT`. Local development defaults to frontend port 5173 and API port 5000.

1. Create an Atlas database user scoped to interviewpilot_ai. Restrict network access to approved backend egress addresses. Set MONGODB_URI from the Atlas driver connection dialog.
2. Deploy render.yaml from the repository root as one Render web service. Configure the secrets and exact HTTPS CLIENT_URL. The service runs npm ci --omit=dev and npm start. Verify /health returns connected. Keep one instance because live context and rate limits are process-local.
3. On Vercel use frontend as the root, include files outside the root for the parent package, set install command to cd .. && npm ci and build command to cd .. && npm run build. Output is dist relative to frontend. Set VITE_API_URL to the Render HTTPS origin. frontend/vercel.json provides SPA routing.
4. Verify direct navigation, login, WebSocket upgrades, permissions and a consented test session before opening access. Review service pricing first. Before public exposure add operational monitoring, backups, file parsing isolation, provider spending limits and a retention policy. Run security and load reviews.

## Troubleshooting

- A port conflict requires stopping the conflicting process or changing PORT and frontend VITE_API_URL together. If changing Vite's port update CLIENT_URL as well.
- If MongoDB fails, verify local disk space, download access, credentials, Atlas network rules and any existing process using .data. Never delete the database to resolve a lock.
- For a disconnected live session check the API health, origin, proxy WebSocket support and login expiry. Sign in again if needed.
- For missing transcripts check microphone permission, language and shared audio. Use manual text if speech services are unavailable. For model errors check model names, keys, quotas and network access. No first-token latency is guaranteed.

## Optional OpenAI setup

Use backend/.env locally and Render's private environment settings in production. Keep all provider keys off Vercel. Set OPENAI_API_KEY, OPENAI_MODEL=gpt-5.4-mini, DEFAULT_AI_PROVIDER=openai, ALLOW_PAID_APIS=true and AI_FALLBACK_ENABLED=true. Set OPENAI_USER_IDS to a comma-separated list of approved account IDs from Profile. A blank list blocks every paid OpenAI request. Local and production accounts have different IDs. Saved preferences override the default.

Daily and monthly OpenAI request caps per account default to OPENAI_DAILY_LIMIT=30 and OPENAI_MONTHLY_LIMIT=300. UTC counters reserve each attempt before generation, including failed or cancelled attempts. Zero disables that budget. OPENAI_MAX_OUTPUT_TOKENS=2000 caps mode-specific limits. Provider-reported token counts may be unavailable for interrupted streams. These are request caps, not a currency budget.

Stop listening or leave Live to end session approval. Declining resume sharing still allows questions and conversation context. When fallback is enabled, OpenAI failures can route to enabled free-tier Groq, Gemini or local Ollama. Only mark cloud projects free-tier when billing is disabled.
