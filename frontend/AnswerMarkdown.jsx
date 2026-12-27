import { memo } from "react";
import Markdown from "react-markdown";
import highlight from "rehype-highlight";
import gfm from "remark-gfm";
import "highlight.js/styles/github-dark.css";
import { cleanAnswer } from "../answerFormat";
const plugins = [gfm],
  syntax = [highlight];
const components = {
  img: () => null,
  hr: () => null,
  a: ({ children }) => <span>{children}</span>,
  table: ({ children }) => (
    <div className="tableScroll">
      <table>{children}</table>
    </div>
  ),
};
export default memo(function AnswerMarkdown({ children, streaming }) {
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        remarkPlugins={plugins}
        rehypePlugins={streaming ? undefined : syntax}
        components={components}
      >
        {cleanAnswer(children ?? "")}
      </Markdown>
    </div>
  );
});
