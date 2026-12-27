import { chromium } from "playwright-core";
import { createServer } from "vite";
import { connect, close } from "./db.js";
import { once } from "node:events";
import assert from "node:assert/strict";
process.env.CLIENT_URL = "http://localhost:5199";
process.env.VITE_API_URL = "http://localhost:5099";
const { create } = await import("./api.js");
const first =
  "## Project Overview\n\n- **Stack** - **Database**\n\n---\n\n## Workflow\n\n1. Read\n2. **W";
const last =
  "rite**\n\n| A | B |\n|---|---|\n| x | y |\n\n```js\n// " +
  "x".repeat(200) +
  "\n---\n```\n\n<img src=x onerror=alert(1)>\n\n![image](https://example.invalid)";
let resumeStream,
  passes = 0;
const { server, io } = create(async function* (provider, data) {
  if (process.argv.includes("--benchmark")) {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, i ? 50 : 100));
      yield { text: "chunk" + i + " " };
    }
    return;
  }
  if (data.question === "Explain project workflow") {
    assert.equal(data.length, "Code");
    assert.equal(data.answerLanguage, "Hindi + English");
    const gate =
      passes++ === 0
        ? new Promise((r) => {
            resumeStream = r;
          })
        : Promise.resolve();
    yield { text: first };
    await gate;
    yield { text: last };
    return;
  }
  requests.push(data.question);
  if (requests.length === 1)
    await new Promise((resolve) => {
      release = resolve;
      setTimeout(resolve, 12000);
    });
  if (requests.length === 3) await new Promise((r) => setTimeout(r, 2400));
  yield { text: "Test answer" };
});
const requests = [];
let vite, browser, release;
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
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = (opts) =>
      window.deny
        ? Promise.reject(new DOMException("Denied", "NotAllowedError"))
        : real(opts);
    AnalyserNode.prototype.getFloatTimeDomainData = function (arr) {
      arr.fill(0);
    };
    window.starts = 0;
    window.SpeechRecognition = class {
      start() {
        window.starts++;
        window.engine = this;
        this.onstart();
      }
      abort() {
        window.aborted = true;
      }
    };
    window.say = (text, final = true) => {
      const item = [{ transcript: text }];
      item.isFinal = final;
      window.engine.onresult({ resultIndex: 0, results: [item] });
    };
  });
  const click = (name) => page.getByText(name, { exact: true }).first().click();
  await page.goto(process.env.CLIENT_URL);
  await click("Start practicing");
  await page.fill("[name=name]", "Browser Tester");
  await page.fill("[name=email]", "test@example.org");
  await page.fill("[name=password]", "test-password");
  await click("Create account");
  await click("Open live assistant");

  const ready = () =>
    page
      .getByText("Listening", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.log(errors, await page.locator("body").innerText());
        throw e;
      });
  if (process.argv.includes("--benchmark")) {
    await click("Start listening");
    await ready();
    for (const question of [
      "What is React?",
      "Explain MongoDB",
      "What is Express?",
      "What are React Hooks?",
      "Describe JWT authentication",
    ]) {
      const metrics = await page.evaluate(
        (q) =>
          new Promise((resolve) => {
            const start = performance.now(),
              box = document.querySelector(".focusAnswer");
            let detected, first;
            const observer = new MutationObserver(() => {
              if (!box.textContent.includes(q)) return;
              const elapsed = Math.round(performance.now() - start);
              detected ??= elapsed;
              if (box.querySelector(".answer").textContent.includes("chunk0"))
                first ??= elapsed;
              if (box.textContent.includes("Answer completed")) {
                observer.disconnect();
                resolve({ detected, first, total: elapsed });
              }
            });
            observer.observe(box, {
              childList: true,
              characterData: true,
              subtree: true,
            });
            window.say(q);
          }),
        question,
      );
      console.log(question, metrics);
      assert.ok(metrics.first < metrics.total);
    }
    await click("Stop listening");
  } else {
    await page.evaluate(() => (window.deny = true));
    await click("Start listening");
    await page.getByText("Error", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.starts), 0);
    await page.evaluate(() => (window.deny = false));
    await click("Start listening");
    await ready();
    await page.evaluate(() => window.say("What is", false));
    assert.equal(await page.getByText("What is", { exact: true }).count(), 0);
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      window.say("What is React?");
      window.say("What is React?");
    });
    await page.getByText("Generating answer", { exact: true }).waitFor();
    await page.evaluate(() => window.say("What are React Hooks?", false));
    await page.getByText("1 queued").waitFor();
    release();
    await page.getByText("What are React Hooks?", { exact: true }).waitFor();
    await page.getByText("Answer completed", { exact: false }).waitFor();
    assert.deepEqual(requests, ["What is React?", "What are React Hooks?"]);
    await ready();
    await page.evaluate(() => window.engine.onend());
    await page.waitForFunction(() => window.starts === 2);
    await page.evaluate(() => window.say("Explain MongoDB"));
    await page.getByText("Generating answer", { exact: true }).waitFor();
    await click("Stop listening");
    await page.getByText("Stopped", { exact: true }).waitFor();
    await page.waitForTimeout(2600);
    assert.equal(await page.locator(".answer").first().innerText(), "");
    await click("Start listening");
    await ready();
    await page.evaluate(() => window.say("Tell me about yourself"));
    await page.getByText("Tell me about yourself", { exact: true }).waitFor();
    await click("Pause");
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await ready();
    await page.evaluate(() => window.say("What is SQL?"));
    await click("Stop listening");
    await page.waitForTimeout(1500);
    assert.equal(requests.length, 4);
    await page.locator('nav a[href="/settings"]').click();
    await page.getByLabel("Answer mode").selectOption("Code");
    await page.getByLabel("Answer language").selectOption("Hindi + English");
    await page.getByLabel("Save interview history").check();
    await click("Save preferences");
    await page.getByText("Preferences saved").first().waitFor();
    await page.locator('nav a[href="/live"]').click();
    await click("Type a question instead");
    await page.getByLabel("Manual question").fill("Explain project workflow");
    await page.getByRole("button", { name: "Answer", exact: true }).click();
    const area = page.locator(".focusAnswer .markdown");
    await area.locator("ul li strong").nth(1).waitFor();
    assert.equal(await area.locator("ol li").count(), 2);
    resumeStream();
    await area.locator("table td").first().waitFor();
    await page.getByText("Regenerate", { exact: true }).first().waitFor();
    assert.equal(await area.locator("hr,img").count(), 0);
    assert.equal(await area.locator("h2").count(), 2);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (t) => {
            window.copied = t;
          },
        },
      }),
    );
    await page
      .locator(".focusAnswer button")
      .filter({ hasText: "Copy" })
      .click();
    assert.equal(
      await page.evaluate(() => window.copied),
      (first + last)
        .replace(" - **Database", "\n- **Database")
        .replace("\n---\n", "\n\n"),
    );
    await click("Regenerate");
    await area.locator("pre code").waitFor();
    await page.getByText("Regenerate", { exact: true }).first().waitFor();
    assert.equal(passes, 2);
    await page.locator('nav a[href="/history"]').click();
    await page.locator("details.box summary").first().click();
    await page.locator(".markdown table").first().waitFor();
    assert.match(
      await page.locator(".markdown pre").first().innerText(),
      /---/,
    );
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    console.log("Streaming, copy, regenerate and saved Markdown passed");

    console.log(
      "Denial, interim privacy, queued questions, recognition recovery, stop, restart and pause passed",
    );
  }
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of [
      "live",
      "dashboard",
      "resume",
      "history",
      "settings",
      "profile",
    ]) {
      await page.locator('nav a[href="/' + path + '"]').click();
      await page.waitForTimeout(150);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        path + " " + width,
      );
    }
    console.log("Layout passed", width);
  }
  assert.deepEqual(errors, []);
  console.log("Browser flow passed");
} finally {
  await browser?.close();
  await vite?.close();
  await io.close();
  await close();
}
