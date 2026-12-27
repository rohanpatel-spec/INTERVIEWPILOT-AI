import test from "node:test";
import assert from "node:assert/strict";
import { sdk } from "./ai.js";
for (const provider of ["OpenAI", "Gemini", "Groq"]) {
  test(provider + " SDK parses mocked SSE", async (t) => {
    process.env[provider.toUpperCase() + "_API_KEY"] = "test";
    process.env[provider.toUpperCase() + "_MODEL"] =
      provider === "Groq" ? "openai/gpt-oss-20b" : "test-model";
    let called = false;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (provider === "Groq") {
        const body = JSON.parse(init.body);
        assert.equal(body.temperature, 0.2);
        assert.equal(body.max_completion_tokens, 320);
        assert.equal(body.reasoning_effort, "low");
        assert.equal(body.stream, true);
      }
      called = true;
      const event =
        provider !== "Gemini"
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
          (provider !== "Gemini" ? "data: [DONE]\n\n" : ""),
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
