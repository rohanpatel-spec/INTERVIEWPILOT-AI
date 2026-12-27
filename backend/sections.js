const patterns = {
  Education: /^(education|academic (background|qualifications?))$/i,
  "Technical skills": /^(technical |core )?(skills|technologies|tech stack)$/i,
  Projects: /^(selected |personal |academic )?projects?$/i,
  "Work experience":
    /^((professional|work|employment|relevant) )?(experience|history|employment)$/i,
  Internships: /^internships?( experience)?$/i,
  Certifications:
    /^(certifications?|certificates|licenses and certifications)$/i,
};
export function sections(text) {
  const result = {};
  let current = "Overview";
  for (const line of text.split(/\r?\n/)) {
    const [head, ...tail] = line.split(":");
    const match = Object.keys(patterns).find((k) =>
      patterns[k].test(head.trim()),
    );
    if (match) current = match;
    const value = match ? tail.join(":").trim() : line;
    if (value.trim())
      result[current] = [result[current], value].filter(Boolean).join("\n");
  }
  return result;
}

// Rank excerpts within the provider budget and strip common contact details.
export function resumeContext({ resume, question, context }, limit) {
  if (!resume) return;

  const terms = new Set(
    [question, context?.at(-1)?.question]
      .join(" ")
      .toLowerCase()
      .match(/[\p{L}\p{N}+#]{3,}/gu) || [],
  );
  const projectQuestion =
    /projects?|architecture|workflow|database|apis?|प्रोजेक्ट/i.test(
      [question, context?.at(-1)?.question].join(" "),
    );
  const chunks = Object.entries(resume).flatMap(([heading, value]) =>
    String(value)
      .split("\n")
      .flatMap((line) => {
        const parts = [];
        for (let i = 0; i < line.length; i += 480) {
          const text =
            heading +
            ": " +
            line
              .slice(i, i + 480)
              .replace(
                /[^\s@]+@[^\s@]+|\+?\d[\d ()-]{8,}\d|https?:\/\/\S+/g,
                "[redacted]",
              );
          const lower = text.toLowerCase();
          let score = projectQuestion && heading === "Projects" ? 1 : 0;
          for (const term of terms) if (lower.includes(term)) score++;
          parts.push({ text, score });
        }
        return parts;
      }),
  );
  const relevant = chunks.filter((c) => c.score > 0);
  const selected = relevant.length
    ? relevant
    : chunks
        .filter(
          (c) =>
            c.text.startsWith("Overview:") ||
            c.text.startsWith("Technical skills:") ||
            c.text.startsWith("Skills:"),
        )
        .slice(0, 2);
  return selected
    .sort((a, b) => b.score - a.score)
    .map((c) => c.text)
    .join("\n")
    .slice(0, limit);
}
