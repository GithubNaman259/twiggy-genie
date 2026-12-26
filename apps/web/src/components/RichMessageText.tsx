import React from "react";

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIdx++}`} className="font-semibold text-ink">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${partIdx++}`}
          className="rounded bg-canvas px-1 py-0.5 font-mono text-[12px] text-genie-dark"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

/**
 * XSS-safe minimal Markdown renderer (no dangerouslySetInnerHTML) for Genie chat bubbles.
 * Supports **bold**, `inline code`, and * / - bullet lists.
 */
export function RichMessageText({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyIdx: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyIdx}`} className="my-1.5 list-disc space-y-1 pl-5">
        {listItems.map((item, idx) => (
          <li key={`li-${keyIdx}-${idx}`}>{renderInline(item, `li-${keyIdx}-${idx}`)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const bulletMatch = rawLine.match(/^\s*[-*]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1] ?? "");
      return;
    }
    flushList(idx);
    if (rawLine.trim() === "") {
      blocks.push(<div key={`sp-${idx}`} className="h-2" aria-hidden="true" />);
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInline(rawLine, `p-${idx}`)}
      </p>,
    );
  });
  flushList(lines.length);

  return <div className="space-y-0.5">{blocks}</div>;
}
