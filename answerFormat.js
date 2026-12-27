// Normalize only explicit Markdown markers. Preserve code and GFM table delimiters.
export function cleanAnswer(text = "") {
  let fence;
  return text
    .split("\n")
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (
          marker &&
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          !marker[2].trim()
        )
          fence = null;
        return line;
      }
      if (marker) {
        fence = marker[1];
        return line;
      }
      if (/^(?:    |\t)/.test(line) || line.includes("`")) return line;
      if (/^(?:[-_*—–=•─\s]{3,}|[|\s]+)$/.test(line.trim())) return "";
      if (line.includes("|")) return line;
      const bullet = /^(\s*)[-+*•] /.exec(line);
      if (bullet)
        return line
          .replace(/^(\s*)• /, "$1- ")
          .replace(/ +(?:•|[-+*](?= +\*\*)) +/g, "\n" + bullet[1] + "- ");
      const numbered = /^(\s*)(\d+)[.)] /.exec(line);
      if (numbered) {
        let next = Number(numbered[2]) + 1;
        return line.replace(/ +(\d+)[.)] +/g, (match, n) =>
          Number(n) === next ? "\n" + numbered[1] + next++ + ". " : match,
        );
      }
      return line;
    })
    .join("\n");
}
