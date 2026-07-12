import ReactMarkdown, { type Components } from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { safeMarkdownUrl } from "../markdown-safety";

const codeLanguagePattern = /language-([\w-]+)/;

export function MarkdownMessage({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return <div className={streaming ? "markdown-message markdown-message--streaming" : "markdown-message"}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      urlTransform={safeMarkdownUrl}
      components={markdownComponents}
    >
      {content}
    </ReactMarkdown>
  </div>;
}

const markdownComponents: Components = {
  a({ href, children, ...props }) {
    return <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>;
  },
  code({ className, children, ...props }) {
    const content = String(children).replace(/\n$/, "");
    const language = codeLanguagePattern.exec(className ?? "")?.[1];
    if (!language) return <code {...props}>{children}</code>;

    if (language === "json" && isObjectJson(content)) {
      return <details className="structured-card">
        <summary>Structured result</summary>
        <CodeBlock language={language} content={content} />
      </details>;
    }

    return <CodeBlock language={language} content={content} />;
  },
};

function CodeBlock({ language, content }: { language: string; content: string }) {
  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(content);
  }

  return <div className="code-card">
    <header><span>{language}</span><button type="button" onClick={() => void copy()}>Copy</button></header>
    <SyntaxHighlighter language={language} style={oneDark} PreTag="div" customStyle={{ margin: 0, background: "transparent" }}>
      {content}
    </SyntaxHighlighter>
  </div>;
}

function isObjectJson(value: string): boolean {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}
