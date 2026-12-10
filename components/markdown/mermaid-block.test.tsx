import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MarkdownContent } from "./markdown-content";
import { MermaidBlock } from "./mermaid-block";

const mocks = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
  theme: { resolvedTheme: "light" },
}));

vi.mock("mermaid", () => ({
  default: { initialize: mocks.initialize, render: mocks.render },
}));
vi.mock("next-themes", () => ({ useTheme: () => mocks.theme }));

function deferred() {
  let resolve!: (value: { svg: string }) => void;
  const promise = new Promise<{ svg: string }>((r) => (resolve = r));
  return { promise, resolve };
}

const svgOf = (label: string) => ({ svg: `<svg data-label="${label}"></svg>` });
const diagramLabel = (container: HTMLElement) =>
  container
    .querySelector("[data-mermaid-diagram] svg")
    ?.getAttribute("data-label");

beforeEach(() => {
  mocks.initialize.mockReset();
  mocks.render.mockReset().mockResolvedValue(svgOf("ok"));
  mocks.theme.resolvedTheme = "light";
});

describe("MermaidBlock", () => {
  it("로딩 중에는 언어 라벨·복사 버튼이 있는 원본 코드 블록을 보여준다", async () => {
    const pending = deferred();
    mocks.render.mockReturnValue(pending.promise);
    const { container } = render(<MermaidBlock code="graph TD; A-->B" />);

    expect(container.querySelector("pre")?.textContent).toBe("graph TD; A-->B");
    expect(container.querySelector("[data-code-block] span")?.textContent).toBe(
      "mermaid",
    );
    expect(screen.getByRole("button", { name: "코드 복사" })).toBeVisible();

    pending.resolve(svgOf("done"));
    await waitFor(() => expect(diagramLabel(container)).toBe("done"));
    expect(container.querySelector("pre")).toBeNull();
  });

  it("strict 보안 설정으로 초기화하고 CSS 관련 키를 잠근다", async () => {
    const { container } = render(<MermaidBlock code="graph TD; A" />);
    await waitFor(() => expect(diagramLabel(container)).toBe("ok"));

    expect(mocks.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "default",
        suppressErrorRendering: true,
        secure: expect.arrayContaining(["themeCSS", "fontFamily"]),
      }),
    );
  });

  it("키보드로 접근 가능한 스크롤 영역에 원본 폭 기준 최소 폭을 준다", async () => {
    mocks.render.mockResolvedValue({
      svg: '<svg width="100%" style="max-width: 1000px;"></svg>',
    });
    render(<MermaidBlock code="graph LR; A" />);

    const area = await screen.findByRole("group", { name: "다이어그램" });
    expect(area).toHaveAttribute("tabindex", "0");
    expect(area.style.getPropertyValue("--diagram-min-width")).toBe("750px");
  });

  it("gantt는 최소 배치 폭까지만 줄인다", async () => {
    mocks.render.mockResolvedValue({
      svg: '<svg aria-roledescription="gantt" style="max-width: 1000px;"></svg>',
    });
    render(<MermaidBlock code="gantt" />);

    const area = await screen.findByRole("group", { name: "다이어그램" });
    expect(area.style.getPropertyValue("--diagram-min-width")).toBe("640px");
  });

  it("테마가 바뀌면 dark 테마로 다시 그린다", async () => {
    const { container, rerender } = render(<MermaidBlock code="graph TD; A" />);
    await waitFor(() => expect(diagramLabel(container)).toBe("ok"));

    mocks.theme.resolvedTheme = "dark";
    mocks.render.mockResolvedValue(svgOf("dark"));
    rerender(<MermaidBlock code="graph TD; A" />);

    await waitFor(() => expect(diagramLabel(container)).toBe("dark"));
    expect(mocks.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "dark" }),
    );
  });

  it("오류가 나면 원본 코드를 유지하고 임시 요소를 남기지 않는다", async () => {
    mocks.render.mockImplementation(
      async (_id: string, _code: string, host: HTMLElement) => {
        host.innerHTML = "<svg></svg>";
        throw new Error("parse error");
      },
    );
    const { container } = render(<MermaidBlock code="잘못된 문법" />);

    await waitFor(() => expect(mocks.render).toHaveBeenCalled());
    await waitFor(() => expect(document.body.children).toHaveLength(1));
    expect(container.querySelector("pre")?.textContent).toBe("잘못된 문법");
    expect(container.querySelector("svg[data-label]")).toBeNull();
  });

  it("늦게 끝난 이전 결과가 새 내용을 덮어쓰지 않고, 대기 중이던 작업은 건너뛴다", async () => {
    const first = deferred();
    mocks.render.mockReturnValueOnce(first.promise);
    const { container, rerender } = render(<MermaidBlock code="a" />);
    await waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(1));

    mocks.render.mockResolvedValue(svgOf("c"));
    rerender(<MermaidBlock code="b" />);
    rerender(<MermaidBlock code="c" />);
    // 앞선 렌더가 끝나기 전에는 다음 initialize·render가 시작되지 않는다.
    expect(mocks.initialize).toHaveBeenCalledTimes(1);

    first.resolve(svgOf("a"));
    await waitFor(() => expect(diagramLabel(container)).toBe("c"));
    expect(mocks.render.mock.calls.map((call) => call[1])).toEqual(["a", "c"]);
  });

  it("다이어그램마다 서로 다른 id로 렌더한다", async () => {
    render(
      <>
        <MermaidBlock code="a" />
        <MermaidBlock code="b" />
      </>,
    );
    await waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(2));
    const ids = mocks.render.mock.calls.map((call) => call[0]);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("MarkdownContent의 mermaid 블록", () => {
  it("mermaid 펜스를 다이어그램으로 바꾼다", async () => {
    const { container } = render(
      <MarkdownContent
        content={"```mermaid\ngraph TD\n  A-->B\n```"}
        scopeId="t"
      />,
    );
    await waitFor(() => expect(diagramLabel(container)).toBe("ok"));
    expect(mocks.render.mock.calls[0]?.[1]).toBe("graph TD\n  A-->B");
  });

  it("다른 언어와 빈 mermaid 블록은 코드 블록으로 둔다", () => {
    const { container } = render(
      <MarkdownContent
        content={"```ts\nconst a = 1\n```\n\n```mermaid\n```"}
        scopeId="t"
      />,
    );
    expect(container.querySelectorAll("pre")).toHaveLength(2);
    expect(mocks.render).not.toHaveBeenCalled();
  });
});
