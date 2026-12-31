import React from "react";

function reactInternals(): { H: unknown } | null {
  const rec: Record<string, unknown> = React;
  const raw = rec.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  if (typeof raw === "object" && raw !== null && "H" in raw) {
    return raw as { H: unknown };
  }
  return null;
}

export type VNode = { type: unknown; props: Record<string, unknown> };
export type VTree = VNode | string | number | null | VTree[];

type EffectSlot = { deps: unknown[] | undefined; cleanup?: () => void };

function depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * jsdom 없는 node vitest 환경에서 React 19 컴포넌트의 상태·ref·key 재마운트·useEffect deps/cleanup을
 * 실제 React와 동일하게 실행하는 경량 시험 하네스.
 */
export class MiniReact {
  private states = new Map<string, unknown[]>();
  private cleanups = new Map<string, Map<number, () => void>>();
  private seen = new Set<string>();
  private curPath = "";
  private curSlots: unknown[] = [];
  private curIdx = 0;
  private idSeq = 0;
  private pendingEffects: Array<{ path: string; idx: number; fn: () => void | (() => void) }> = [];
  private root: React.ReactElement | null = null;
  tree: VTree = null;

  private dispatcher = {
    useState: (init: unknown) => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      if (i >= slots.length) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
      const set = (next: unknown) => {
        slots[i] = typeof next === "function" ? (next as (prev: unknown) => unknown)(slots[i]) : next;
      };
      return [slots[i], set];
    },
    useRef: (init: unknown) => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      if (i >= slots.length) slots[i] = { current: init };
      return slots[i];
    },
    useMemo: (fn: () => unknown, deps?: unknown[]) => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      const prev = slots[i] as { value: unknown; deps: unknown[] | undefined } | undefined;
      if (prev && depsEqual(prev.deps, deps)) return prev.value;
      const value = fn();
      slots[i] = { value, deps };
      return value;
    },
    useCallback: (fn: unknown, deps?: unknown[]) => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      const prev = slots[i] as { fn: unknown; deps: unknown[] | undefined } | undefined;
      if (prev && depsEqual(prev.deps, deps)) return prev.fn;
      slots[i] = { fn, deps };
      return fn;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      const prev = slots[i] as EffectSlot | undefined;
      const shouldRun = !prev || !deps || !depsEqual(prev.deps, deps);
      slots[i] = { deps, cleanup: prev?.cleanup };
      if (shouldRun) this.pendingEffects.push({ path: this.curPath, idx: i, fn });
    },
    useLayoutEffect: () => {},
    useId: () => {
      const slots = this.curSlots;
      const i = this.curIdx++;
      if (i >= slots.length) slots[i] = `mini-id-${++this.idSeq}`;
      return slots[i];
    },
  };

  render(el: React.ReactElement): VTree {
    const internals = reactInternals();
    if (!internals) {
      throw new Error("React internals dispatcher unavailable");
    }
    const prevDispatcher = internals.H;
    internals.H = this.dispatcher;
    try {
      this.root = el;
      this.seen.clear();
      this.pendingEffects = [];
      this.tree = this.visit(el, "0");
      for (const path of [...this.states.keys()]) {
        if (!this.seen.has(path)) {
          const map = this.cleanups.get(path);
          if (map) {
            for (const c of map.values()) c();
            this.cleanups.delete(path);
          }
          this.states.delete(path);
        }
      }
    } finally {
      internals.H = prevDispatcher;
    }
    for (const eff of this.pendingEffects) {
      let map = this.cleanups.get(eff.path);
      if (!map) {
        map = new Map();
        this.cleanups.set(eff.path, map);
      }
      map.get(eff.idx)?.();
      map.delete(eff.idx);
      const cleanup = eff.fn();
      if (typeof cleanup === "function") map.set(eff.idx, cleanup);
    }
    return this.tree;
  }

  rerender(next?: React.ReactElement): VTree {
    const target = next ?? this.root;
    if (!target) throw new Error("render() must be called before rerender()");
    return this.render(target);
  }

  unmount(): void {
    for (const map of this.cleanups.values()) {
      for (const c of map.values()) c();
    }
    this.cleanups.clear();
    this.states.clear();
    this.tree = null;
  }

  private visit(node: unknown, path: string): VTree {
    if (node === null || node === undefined || typeof node === "boolean") return null;
    if (typeof node === "string" || typeof node === "number") return node;
    if (Array.isArray(node)) return node.map((c, i) => this.visit(c, `${path}.${i}`));
    if (!React.isValidElement(node)) return null;

    const el = node as React.ReactElement<Record<string, unknown>>;
    const keyPart = el.key != null ? `#${String(el.key)}` : "";
    if (typeof el.type === "function") {
      const name = (el.type as { name?: string }).name || "Anon";
      const compPath = `${path}<${name}${keyPart}>`;
      this.seen.add(compPath);
      let slots = this.states.get(compPath);
      if (!slots) {
        slots = [];
        this.states.set(compPath, slots);
      }
      const prevPath = this.curPath;
      const prevSlots = this.curSlots;
      const prevIdx = this.curIdx;
      this.curPath = compPath;
      this.curSlots = slots;
      this.curIdx = 0;
      let out: unknown;
      try {
        out = (el.type as (p: Record<string, unknown>) => unknown)(el.props);
      } finally {
        this.curPath = prevPath;
        this.curSlots = prevSlots;
        this.curIdx = prevIdx;
      }
      return this.visit(out, `${compPath}.body`);
    }
    const elType: unknown = el.type;
    if (elType === React.Fragment) return this.visit(el.props.children, `${path}.frag${keyPart}`);

    const props = { ...el.props };
    props.children = this.visit(el.props.children, `${path}.${String(el.type)}${keyPart}`);
    return { type: el.type, props };
  }
}

export function* walkNodes(node: VTree): Generator<VNode> {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const c of node) yield* walkNodes(c);
    return;
  }
  yield node;
  yield* walkNodes(node.props.children as VTree);
}

export function textOf(node: VTree): string {
  if (node === null || node === undefined) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf(node.props.children as VTree);
}

export function findNode(root: VTree, pred: (n: VNode) => boolean): VNode | undefined {
  for (const n of walkNodes(root)) {
    if (pred(n)) return n;
  }
  return undefined;
}

export function findAllNodes(root: VTree, pred: (n: VNode) => boolean): VNode[] {
  const out: VNode[] = [];
  for (const n of walkNodes(root)) {
    if (pred(n)) out.push(n);
  }
  return out;
}

export async function flushMicrotasks(turns = 12): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

export function mockJsonResponse(body: unknown, status = 200): Response {
  const res = new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
  Object.defineProperty(res, "json", { value: async () => body });
  return res;
}

export function makeDiagnosis(possible: unknown[] = [], uncertain: unknown[] = [], impossible: unknown[] = []) {
  return {
    totalChecked: possible.length + uncertain.length + impossible.length,
    possible,
    uncertain,
    impossible,
  };
}

