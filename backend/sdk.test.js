import test from "node:test";
import assert from "node:assert/strict";
import { sdk } from "./ai.js";
for (const provider of ["OpenAI", "Gemini"]) {
  test(provider + " SDK parses mocked SSE", async (t) => {
    process.env[provider.toUpperCase() + "_API_KEY"] = "test";
    process.env[provider.toUpperCase() + "_MODEL"] = "test-model";
    let called = false;
    t.mock.method(globalThis, "fetch", async () => {
      called = true;
      const event =
        provider === "OpenAI"
          ? { choices: [{ delta: { content: "Answer" } }] }
          : {
              candidates: [
                { content: { role: "model", parts: [{ text: "Answer" }] } },
              ],
            };
      return new Response(
        "data: " +
          JSON.stringify(event) +
          "\n\n" +
          (provider === "OpenAI" ? "data: [DONE]\n\n" : ""),
        { headers: { "content-type": "text/event-stream" } },
      );
    });
    let text = "";
    for await (const c of sdk(
      provider,
      { question: "test", length: "Short" },
      AbortSignal.timeout(2000),
    ))
      text += c.text || "";
    assert.ok(called);
    assert.equal(text, "Answer");
  });
}
