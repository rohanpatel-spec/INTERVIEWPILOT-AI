import { chromium } from "playwright-core";
import { createServer } from "vite";
import { connect, close } from "./db.js";
import { once } from "node:events";
import assert from "node:assert/strict";
process.env.CLIENT_URL = "http://localhost:5199";
process.env.VITE_API_URL = "http://localhost:5099";
const { create } = await import("./api.js");
const { server, io } = create();
let vite, browser;
try {
  await connect(true);
  server.listen(5099);
  await once(server, "listening");
  vite = await createServer({ root: "frontend", server: { port: 5199 } });
  await vite.listen();

  browser = await chromium.launch({
    channel: "msedge",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const page = await browser.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        window.engine = this;
        this.onstart();
      }
      abort() {}
    };
    AnalyserNode.prototype.getFloatTimeDomainData = function (arr) {
      arr.fill(0);
    };
    window.playback = 0;
    for (const [obj, k] of [
      [HTMLMediaElement.prototype, "play"],
      [window.speechSynthesis, "speak"],
    ]) {
      if (obj) {
        const fn = obj[k];
        obj[k] = function (...args) {
          window.playback++;
          return fn.apply(this, args);
        };
      }
    }
  });
  let chunks = 0;
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      if (String(payload).startsWith('42["chunk"')) chunks++;
    }),
  );
  page.on("dialog", (d) => d.accept());
  const click = (name) => page.getByText(name, { exact: true }).first().click();
  await page.goto(process.env.CLIENT_URL);
  await click("Start practicing");
  await page.fill("[name=name]", "Browser Tester");
  await page.fill("[name=email]", "test@example.org");
  await page.fill("[name=password]", "test-password");
  await click("Create account");
  await click("Open live assistant");

  await page.getByText(/^Connected/).waitFor({ timeout: 10000 });
  const options = page.locator("select").first();
  const token = await page.evaluate(() => sessionStorage.token);
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  const { providerStatus } = await import("./providers.js");
  const providers = await providerStatus();
  const provider = process.argv.includes("--groq") ? "Groq" : "Ollama";
  if (!providers[provider].enabled)
    throw Error(
      provider +
        " is unavailable. Check the provider configuration or use npm run benchmark.",
    );
  await options.selectOption(provider);
  if (provider === "Ollama") {
    const model = await page.getByLabel("Local model").inputValue();
    const saved = await fetch(process.env.VITE_API_URL + "/local-model", {
      method: "PUT",
      headers,
      body: JSON.stringify({ model }),
    });
    assert.equal(saved.status, 204);
    const me = await fetch(process.env.VITE_API_URL + "/me", { headers }).then(
      (r) => r.json(),
    );
    assert.equal(me.settings.localModel, model);
    console.log("Saved local model", model);
  }

  console.log(providers);
  for (const [name, status] of Object.entries(providers)) {
    assert.equal(
      await options.locator("option").filter({ hasText: name }).isDisabled(),
      !status.enabled,
    );
  }

  assert.equal(await options.inputValue(), provider);
  await click("Start listening");
  await page.getByText("Listening", { exact: true }).waitFor();
  const questions = [
    "What is React.js?",
    "What is the use of React Hooks?",
    "Give me an example.",
    "What is MongoDB?",
    "Explain JWT authentication.",
    "What is the difference between Node.js and Express.js?",
  ];
  for (const question of questions) {
    const before = chunks;
    await page.evaluate((q) => {
      const item = [{ transcript: q }];
      item.isFinal = true;
      window.engine.onresult({ resultIndex: 0, results: [item] });
    }, question);
    await page
      .locator(".focusAnswer h3")
      .getByText(question, { exact: true })
      .or(page.locator(".focusAnswer h3").filter({ hasText: question }))
      .first()
      .waitFor({ timeout: 8000 });
    await page.waitForFunction(
      () =>
        /Answer completed|Error/.test(
          document.querySelector(".focusAnswer [role=status]")?.innerText || "",
        ),
      null,
      { timeout: 100000 },
    );
    const meta = await page.locator(".focusAnswer [role=status]").innerText(),
      text = await page.locator(".focusAnswer .answer").innerText();
    console.log(question, meta, chunks - before, text.slice(0, 450));
    assert.ok(meta.includes("Answer completed") && meta.includes(provider));
    assert.ok(chunks - before > 1 && text.length > 10);
  }
  await click("Stop listening");
  assert.equal(await page.evaluate(() => window.playback), 0);
  console.log("Audio playback calls: 0");
  assert.deepEqual(errors, []);
  console.log("Browser flow passed");
} finally {
  await browser?.close();
  await vite?.close();
  await io.close();
  await close();
}
