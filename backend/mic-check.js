import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "msedge", headless: false });
try {
  const page = await browser.newPage();
  await page.route("**/mic-check", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><title>InterviewPilot microphone test</title><main style="max-width:680px;margin:10vh auto;font:20px/1.6 system-ui;color:#253759"><h1>InterviewPilot microphone test</h1><p>Click Start and allow microphone access. When Listening appears, say <strong>What is React?</strong> Then pause for two seconds.</p><p>Recognition may use the browser speech service. No transcript is saved or sent to an AI provider.</p><button disabled style="padding:12px 32px;font-size:20px">Start</button><p id="state">Ready</p><canvas width="240" height="44"></canvas></main>',
    }),
  );
  await page.goto("http://localhost:5173/mic-check");
  await page.evaluate(async () => {
    const { capture } = await import("/capture.js");
    const { endpoint } = await import("/detect.js");
    const button = document.querySelector("button"),
      state = document.querySelector("#state");
    let stop, session;
    window.result = "Waiting";
    function end(result) {
      session?.close();
      stop?.();
      state.textContent = result;
      window.result = result;
      button.disabled = true;
    }
    button.disabled = false;
    button.onclick = () => {
      if (stop) return end("Stopped");
      button.textContent = "Stop";
      window.result = "Started";
      const status = (m) => {
        state.textContent = m;
      };
      session = endpoint({
        delay: () => 1200,
        state: status,
        submit: (q) => {
          if (/what\s+is\s+react\b/i.test(q))
            end("Verified speech and endpoint");
          else status("Words recognized. Please repeat the sample question.");
        },
      });
      stop = capture(
        { off() {} },
        "Browser mic",
        "en",
        document.querySelector("canvas"),
        (m) => {
          window.result = "Words recognized";
          session.words(m);
        },
        status,
        (m) => end("Error " + m),
        session.voice,
      );
    };
  });
  await page.bringToFront();
  console.log("Microphone check window ready");
  await page
    .waitForFunction(
      () => /^(Verified|Stopped|Error)/.test(window.result),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
  if (!page.isClosed()) {
    console.log(
      await page.evaluate(() => [
        window.result,
        document.querySelector("#state").textContent,
      ]),
    );
    await page.waitForTimeout(3500);
  }
} finally {
  await browser.close();
}
