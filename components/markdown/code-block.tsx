import { isValidElement, type ComponentPropsWithoutRef } from "react";
import type { ExtraProps } from "react-markdown";

import { CodeBlockFrame } from "@/components/markdown/code-block-frame";
import { MermaidBlock } from "@/components/markdown/mermaid-block";

type CodeElementProps = { className?: string; children?: React.ReactNode };

// 펜스 코드의 언어는 code 요소의 language-* 클래스에서 읽는다.
function getLanguage(children: React.ReactNode): string | null {
  if (!isValidElement<CodeElementProps>(children)) return null;
  const className = children.props.className;
  return (
    (typeof className === "string" &&
      /(?:^|\s)language-(\S+)/.exec(className)?.[1]) ||
    null
  );
}

// 코드가 순수 문자열일 때만 돌려준다. raw HTML로 code 안에 요소를 넣은 경우는 일반 코드 블록으로 둔다.
function getPlainText(children: React.ReactNode): string | null {
  if (!isValidElement<CodeElementProps>(children)) return null;
  const text = children.props.children;
  return typeof text === "string" ? text.replace(/\n+$/, "") : null;
}

// react-markdown의 pre 오버라이드. 서버/클라이언트 양쪽에서 쓰이도록 훅 없이 구성한다.
// mermaid 블록은 문자열만 Client Component(MermaidBlock)에 넘겨 브라우저에서 다이어그램으로 그린다.
export function CodeBlock({
  node: _node,
  children,
  ...props
}: ComponentPropsWithoutRef<"pre"> & ExtraProps) {
  const language = getLanguage(children);

  if (language?.toLowerCase() === "mermaid") {
    const code = getPlainText(children);
    if (code?.trim()) return <MermaidBlock code={code} />;
  }

  return (
    <CodeBlockFrame {...props} language={language}>
      {children}
    </CodeBlockFrame>
  );
}
