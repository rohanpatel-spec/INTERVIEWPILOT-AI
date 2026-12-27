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
