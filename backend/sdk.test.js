import { resumeContext } from "./sections.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sdk, answerPrompt } from "./ai.js";
for (const provider of ["OpenAI", "Gemini", "Groq"]) {
  test(provider + " SDK parses mocked SSE", async (t) => {
    process.env[provider.toUpperCase() + "_API_KEY"] = "test";
    process.env[provider.toUpperCase() + "_MODEL"] =
      provider === "Groq" ? "openai/gpt-oss-20b" : "test-model";
    let called = false;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      assert.match(init.body, /structured Markdown/);
      assert.match(init.body, /verified resume context/);
      assert.match(init.body, /SkillsFixture/);
      if (provider === "OpenAI") {
        const body = JSON.parse(init.body);
        assert.equal(body.store, false);
        assert.equal(body.stream_options.include_usage, true);
        assert.ok(body.max_completion_tokens <= 320);
      }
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
          ? {
              choices: [
                { finish_reason: "stop", delta: { content: "Answer" } },
              ],
            }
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
      {
        question: "test",
        resume: { Skills: "SkillsFixture" },
        length: "Short",
      },
      AbortSignal.timeout(2000),
    ))
      text += c.text || "";
    assert.ok(called);
    assert.equal(text, "Answer");
  });
}

import { cleanAnswer } from "../answerFormat.js";
test("Answer modes, languages and Markdown boundaries", () => {
  for (const [length, expected] of Object.entries({
    Short: /2–4/,
    Medium: /example/,
    Detailed: /complete technical/,
    Code: /fenced block/,
  })) {
    const prompt = answerPrompt({ length });
    assert.match(prompt, expected);
    assert.match(prompt, /simple professional English/);
    assert.match(prompt, /only verified details/);
  }
  assert.match(answerPrompt({ answerLanguage: "Hindi" }), /Write in Hindi/);
  assert.match(
    answerPrompt({ answerLanguage: "Hindi + English" }),
    /Mix Hindi/,
  );
  const code = "\n```js\n---\n1. a 2. b\n```\n|---|---|";
  assert.equal(
    cleanAnswer("- **A** - **B**\n---\n1. a 2. b" + code),
    "- **A**\n- **B**\n\n1. a\n2. b" + code,
  );
});

test("Retrieve relevant projects beyond the initial resume budget", () => {
  const input = {
    question: "Describe your AtlasBoard project",
    resume: {
      Overview: "Prior roles ".repeat(500),
      Projects: "AtlasBoard used React",
    },
  };
  for (const limit of [2400, 3200]) {
    const excerpt = resumeContext(input, limit);
    assert.ok(excerpt.length <= limit);
    assert.match(excerpt, /AtlasBoard used React/);
  }
});

test("Minimize unrelated sections and redact contact information", () => {
  const excerpt = resumeContext(
    {
      question: "Explain CedarBoard",
      resume: {
        Projects: "CedarBoard contact test@example.org +1 415 555 0100",
        Education: "Unrelated degree",
      },
    },
    3200,
  );
  assert.match(excerpt, /CedarBoard/);
  assert.doesNotMatch(excerpt, /example.org|415|Unrelated/);
});
test("Reject a truncated OpenAI stream", async (t) => {
  process.env.OPENAI_API_KEY = "interruption-fixture";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
  );
  await assert.rejects(async () => {
    for await (const chunk of sdk(
      "OpenAI",
      { question: "test", length: "Short" },
      AbortSignal.timeout(2000),
    ))
      assert.equal(chunk.text, "partial");
  }, /interrupted/);
});
