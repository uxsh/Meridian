"use client";

import type { ReactNode } from "react";

export type CustomEmojiMap = Record<string, string>;

function renderInline(
  text: string,
  keyPrefix: string,
  customEmojis?: CustomEmojiMap,
): ReactNode[] {
  // Tokenize safely: inline code, bold, italic, safe http(s) URLs, :custom_emoji:, and @mentions
  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<]+|:[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]:|@[A-Za-z][A-Za-z0-9._-]*(?: [A-Z][a-z]+)?)/g;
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
    } else if (token.startsWith(":") && token.endsWith(":") && customEmojis) {
      const code = token.slice(1, -1);
      const url = customEmojis[code];
      if (url && url.startsWith("data:image/")) {
        parts.push(
          <img
            key={key}
            src={url}
            alt={token}
            title={token}
            className="custom-emoji-img"
          />,
        );
      } else {
        parts.push(token);
      }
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

function isTableSeparatorLine(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function renderStructuredText(
  text: string,
  keyPrefix: string,
  customEmojis?: CustomEmojiMap,
): ReactNode[] {
  const lines = text.split("\n");
  const nodes: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Markdown table: header | separator | rows
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      nodes.push(
        <div key={`${keyPrefix}-tbl-${i}`} className="msg-table-wrap">
          <table className="msg-table">
            <thead>
              <tr>
                {headers.map((header, hi) => (
                  <th key={hi}>{renderInline(header, `${keyPrefix}-th-${hi}`, customEmojis)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci}>
                      {renderInline(row[ci] ?? "", `${keyPrefix}-td-${ri}-${ci}`, customEmojis)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote: > ...
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      nodes.push(
        <blockquote key={`${keyPrefix}-bq-${i}`} className="msg-blockquote">
          {quoteLines.map((ql, qi) => (
            <div key={qi}>{renderInline(ql, `${keyPrefix}-bql-${qi}`, customEmojis)}</div>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Bullet list: - item or * item
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      nodes.push(
        <ul key={`${keyPrefix}-ul-${i}`} className="msg-list">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `${keyPrefix}-li-${li}`, customEmojis)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Heading: ### / ## / #
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `${keyPrefix}-h-${i}`, customEmojis);
      nodes.push(
        <div
          key={`${keyPrefix}-hd-${i}`}
          className={`msg-heading msg-h${level}`}
        >
          {content}
        </div>,
      );
      i += 1;
      continue;
    }

    // Normal paragraph line
    if (line.trim() === "") {
      nodes.push(<div key={`${keyPrefix}-sp-${i}`} style={{ height: 6 }} />);
    } else {
      nodes.push(
        <div key={`${keyPrefix}-p-${i}`}>
          {renderInline(line, `${keyPrefix}-ln-${i}`, customEmojis)}
        </div>,
      );
    }
    i += 1;
  }

  return nodes;
}

export function RichMessage({
  body,
  customEmojis,
}: {
  body: string;
  customEmojis?: CustomEmojiMap;
}) {
  const blocks = body.split(/(```[\s\S]*?```)/g);
  return (
    <div className="message-body">
      {blocks.map((block, index) => {
        if (block.startsWith("```") && block.endsWith("```")) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, "");
          return (
            <pre
              key={`pre-${index}`}
              className="msg-codeblock"
            >
              <code>{inner}</code>
            </pre>
          );
        }
        return (
          <div key={`txt-${index}`}>
            {renderStructuredText(block, `b${index}`, customEmojis)}
          </div>
        );
      })}
    </div>
  );
}
