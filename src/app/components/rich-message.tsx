"use client";

import type { ReactNode } from "react";

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Tokenize safely: inline code, bold, italic, safe http(s) URLs, and @mentions
  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<]+|@[A-Za-z][A-Za-z0-9._-]*(?: [A-Z][a-z]+)?)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code key={key} className="inline-kbd" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("http://") || token.startsWith("https://")) {
      parts.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "var(--accent-bright)", textDecoration: "underline", textUnderlineOffset: 3 }}
        >
          {token}
        </a>,
      );
    } else if (token.startsWith("@")) {
      parts.push(
        <span
          key={key}
          className="pill pill-sapphire"
          style={{ padding: "0 6px", fontSize: 12, fontWeight: 600, verticalAlign: "baseline" }}
        >
          {token}
        </span>,
      );
    } else {
      parts.push(token);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function RichMessage({ body }: { body: string }) {
  const blocks = body.split(/(```[\s\S]*?```)/g);
  return (
    <div className="message-body">
      {blocks.map((block, index) => {
        if (block.startsWith("```") && block.endsWith("```")) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, "");
          return (
            <pre
              key={`pre-${index}`}
              style={{
                margin: "6px 0",
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid var(--glass-border-subtle)",
                background: "var(--glass-input-bg)",
                fontFamily: "var(--font-geist-mono), monospace",
                fontSize: 12.5,
                overflowX: "auto",
                whiteSpace: "pre",
              }}
            >
              <code>{inner}</code>
            </pre>
          );
        }
        return <span key={`txt-${index}`}>{renderInline(block, `b${index}`)}</span>;
      })}
    </div>
  );
}
