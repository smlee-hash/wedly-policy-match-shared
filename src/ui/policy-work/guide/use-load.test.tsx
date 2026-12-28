import { afterEach, describe, expect, it, vi } from "vitest";
import { byTag, mountTree, textOf } from "../../policy-deadline/test-kit";
import { useLoad } from "./use-load";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

interface Call {
  signal: AbortSignal;
  resolve: (value: string) => void;
  reject: (error: unknown) => void;
}

let calls: Call[] = [];
const read = (signal: AbortSignal) => new Promise<string>((resolve, reject) => calls.push({ signal, resolve, reject }));

function Probe({ id, stamp }: { id: string | null; stamp: string }) {
  const load = useLoad(id, stamp, read);
  return (
    <button type="button" onClick={load?.state === "error" ? load.retry : undefined}>
      {load === null ? "안 읽음" : load.state === "ready" ? `값 ${load.value}` : load.state}
    </button>
  );
}

const mount = async (id: string | null, stamp = "t1") => {
  const root = mountTree(<Probe id={id} stamp={stamp} />);
  await root.settle();
  const shown = () => textOf(byTag(root.tree, "button"));
  const show = async (next: string | null, at = "t1") => {
    root.update(<Probe id={next} stamp={at} />);
    await root.settle();
  };
  const answer = async (index: number, value: string) => root.act(() => calls[index].resolve(value));
  const fail = async (index: number) => root.act(() => calls[index].reject(new Error("끊김")));
  return { root, shown, show, answer, fail };
};

afterEach(() => {
  calls = [];
});

describe("useLoad", () => {
  it("customers-22 열쇠가 없으면 읽지 않는다", async () => {
    const view = await mount(null);
    expect(view.shown()).toBe("안 읽음");
    expect(calls).toHaveLength(0);
  });

  it("customers-22 읽는 중이었다가 받은 값을 보인다", async () => {
    const view = await mount("a");
    expect(view.shown()).toBe("loading");
    await view.answer(0, "1");
    expect(view.shown()).toBe("값 1");
  });

  it("customers-05 대상을 빨리 바꾸면 앞 읽기를 끊고 늦게 온 답을 붙이지 않는다", async () => {
    const view = await mount("a");
    await view.show("b");
    expect(calls[0].signal.aborted).toBe(true);
    await view.answer(0, "a 의 답");
    expect(view.shown()).toBe("loading");
    await view.answer(1, "b 의 답");
    expect(view.shown()).toBe("값 b 의 답");
  });

  it("customers-05 대상이 바뀌는 첫 화면부터 앞 대상의 값이 없다", async () => {
    const view = await mount("a");
    await view.answer(0, "a 의 답");
    view.root.update(<Probe id="b" stamp="t1" />);
    expect(view.shown()).toBe("loading");
  });

  it("customers-05 앞 대상으로 되돌아와도 옛 값부터 보이지 않는다", async () => {
    const view = await mount("a");
    await view.answer(0, "옛 값");
    await view.show("b");
    await view.show("a");
    expect(view.shown()).toBe("loading");
    await view.answer(2, "새 값");
    expect(view.shown()).toBe("값 새 값");
  });

  it("customers-22 저장 뒤 다시 읽는 동안 옛 값이 남고, 새 값이 오면 바꾼다", async () => {
    const view = await mount("a");
    await view.answer(0, "1");
    await view.show("a", "t2");
    expect(calls).toHaveLength(2);
    expect(view.shown()).toBe("값 1");
    await view.answer(1, "2");
    expect(view.shown()).toBe("값 2");
  });

  it("customers-22 다시 읽다 실패하면 옛 값을 그대로 둔다", async () => {
    const view = await mount("a");
    await view.answer(0, "1");
    await view.show("a", "t2");
    await view.fail(1);
    expect(view.shown()).toBe("값 1");
  });

  it("customers-22 처음 읽기에 실패하면 error 이고 다시 읽을 수 있다", async () => {
    const view = await mount("a");
    await view.fail(0);
    expect(view.shown()).toBe("error");
    await view.root.click(byTag(view.root.tree, "button")[0]);
    expect(view.shown()).toBe("loading");
    expect(calls).toHaveLength(2);
    await view.answer(1, "1");
    expect(view.shown()).toBe("값 1");
  });
});
