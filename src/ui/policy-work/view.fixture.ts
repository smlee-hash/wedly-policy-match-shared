// 탭 · 작업판 시험이 함께 쓰는 화면 값 한 벌.
import type { WorkView } from "./screen-types";
import { createDrafts } from "./work-drafts";
import { workIndex } from "./work-rows";
import { state, TODAY, work } from "./work.fixture";

export function viewOf(over: Partial<WorkView> = {}): WorkView {
  const data = over.data ?? work();
  return {
    endpoints: { work: "/api/work" },
    data,
    index: workIndex(data),
    state: state(),
    today: TODAY,
    viewer: { name: "김담당", manager: false },
    tabs: ["today", "company", "policy", "calendar", "owner"],
    signals: undefined,
    rooms: undefined,
    slots: {},
    drafts: createDrafts(),
    wide: true,
    go: () => {},
    reload: async () => {},
    retry: () => {},
    stale: false,
    notify: () => {},
    ...over,
  };
}
