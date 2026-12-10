"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTheme } from "next-themes";

import { CodeBlockFrame } from "@/components/markdown/code-block-frame";

type DiagramTheme = "default" | "dark";

// 레이아웃 폭을 알 수 없을 때(숨겨진 영역 등) 쓰는 측정 폭.
const FALLBACK_WIDTH = 768;
// gantt처럼 컨테이너 폭에 맞춰 배치하는 다이어그램이 좁은 화면에서 눌리지 않게 하는 최소 배치 폭.
const MIN_LAYOUT_WIDTH = 640;
// 다이어그램 컨테이너의 좌우 여백 합(p-4). 배치 폭에서 뺀다.
const DIAGRAM_PADDING_X = 32;
// 넓은 다이어그램을 화면에 맞춰 줄이는 하한. 16px 라벨이 12px 아래로 작아지지 않고, 넘치면 가로 스크롤한다.
const MIN_SCALE = 0.75;

// mermaid가 svg 루트에 max-width로 적는 원본 폭을 기준으로 축소 하한을 정한다.
// gantt는 글자가 11px라 비율 대신 최소 배치 폭까지만 줄인다.
function getMinWidth(svg: string): string | undefined {
  const root = /^<svg[^>]*>/.exec(svg)?.[0];
  const width = Number(/max-width:\s*([\d.]+)px/.exec(root ?? "")?.[1]);
  if (!width) return undefined;
  const minWidth = root?.includes('aria-roledescription="gantt"')
    ? Math.min(width, MIN_LAYOUT_WIDTH)
    : width * MIN_SCALE;
  return `${minWidth}px`;
}

// mermaid의 설정은 모듈 전역이라 initialize와 render 사이에 다른 렌더가 끼어들면 테마가 섞인다.
// 모든 블록의 렌더를 한 줄로 세워 실행한다.
let renderQueue: Promise<unknown> = Promise.resolve();
let renderSequence = 0;

function renderDiagram(
  code: string,
  theme: DiagramTheme,
  width: number,
  isStale: () => boolean,
): Promise<string | null> {
  const task = renderQueue.then(async () => {
    // 기다리는 동안 내용·테마가 바뀐 작업은 건너뛴다(편집기에서 타이핑 중 연속 렌더).
    if (isStale()) return null;
    // 다이어그램이 있는 글에서만 내려받도록 동적으로 불러온다.
    const { default: mermaid } = await import("mermaid");
    if (isStale()) return null;

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme,
      // 문법 오류 때 에러 SVG를 그리지 않고 예외만 던지게 한다.
      suppressErrorRendering: true,
      // 기본 120px은 한글 라벨이 지나치게 자주 줄바꿈된다.
      flowchart: { wrappingWidth: 160 },
      // 기본 날짜 형식(%Y-%m-%d)은 눈금끼리 겹쳐 연도를 두 자리로 줄인다
      // (본문의 axisFormat 지시문이 있으면 그쪽이 우선).
      gantt: { axisFormat: "%y-%m-%d" },
      // 본문의 init 지시문·frontmatter가 바꾸지 못하는 키. mermaid 기본 목록(securityLevel 등)에
      // 더해진다. CSS 주입 통로와 sanitize 설정을 추가로 잠근다.
      secure: ["themeCSS", "fontFamily", "altFontFamily", "dompurifyConfig"],
    });

    // 측정용 임시 요소를 직접 만들어 성공·실패와 상관없이 제거한다.
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    // word-break·overflow-wrap은 상속되므로 표시 컨테이너(break-keep wrap-anywhere)와 같게 둬야
    // 라벨 크기 측정과 화면이 일치한다.
    host.style.cssText = `position:absolute;top:0;left:-10000px;visibility:hidden;width:${width}px;word-break:keep-all;overflow-wrap:anywhere`;
    document.body.appendChild(host);
    try {
      renderSequence += 1;
      const { svg } = await mermaid.render(
        `mermaid-diagram-${renderSequence}`,
        code,
        host,
      );
      return svg;
    } finally {
      host.remove();
    }
  });
  renderQueue = task.catch(() => {});
  return task;
}

type MermaidBlockProps = {
  code: string;
};

// ```mermaid 블록을 다이어그램으로 그린다. 서버 프리렌더·로딩 중·문법 오류 때는 원본 코드 블록을 보여준다.
export function MermaidBlock({ code }: MermaidBlockProps) {
  const { resolvedTheme } = useTheme();
  const theme: DiagramTheme = resolvedTheme === "dark" ? "dark" : "default";
  const containerRef = useRef<HTMLDivElement>(null);
  const [diagram, setDiagram] = useState<{ code: string; svg: string } | null>(
    null,
  );

  useEffect(() => {
    let stale = false;
    const containerWidth = containerRef.current?.clientWidth || FALLBACK_WIDTH;
    const width = Math.max(
      containerWidth - DIAGRAM_PADDING_X,
      MIN_LAYOUT_WIDTH,
    );

    renderDiagram(code, theme, width, () => stale).then(
      (svg) => {
        if (!stale && svg !== null) setDiagram({ code, svg });
      },
      () => {
        if (!stale) setDiagram(null);
      },
    );

    return () => {
      stale = true;
    };
  }, [code, theme]);

  // 테마만 바뀐 경우에는 새 결과가 올 때까지 이전 다이어그램을 유지하고, 내용이 바뀌면 코드로 돌아간다.
  const svg = diagram?.code === code ? diagram.svg : null;

  return (
    <div ref={containerRef}>
      {svg === null ? (
        <CodeBlockFrame language="mermaid">
          <code className="language-mermaid">{code}</code>
        </CodeBlockFrame>
      ) : (
        // not-prose: 본문 typography의 p·img 여백이 다이어그램 라벨 크기를 틀어지게 하지 않는다.
        // 바깥 틀은 코드 블록과 같은 여백·배경, 안쪽은 키보드로도 스크롤할 수 있는 영역이다.
        <div className="not-prose my-[1.7em] overflow-hidden rounded-lg bg-muted">
          {/* svg는 securityLevel 'strict'에서 mermaid가 DOMPurify로 정화한 결과다. */}
          <div
            data-mermaid-diagram
            role="group"
            aria-label="다이어그램"
            tabIndex={0}
            className="overflow-x-auto rounded-lg p-4 wrap-anywhere break-keep outline-hidden focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&>svg]:mx-auto [&>svg]:min-w-(--diagram-min-width)"
            style={{ "--diagram-min-width": getMinWidth(svg) } as CSSProperties}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      )}
    </div>
  );
}
