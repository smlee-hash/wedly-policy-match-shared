// 조각 시험이 함께 쓰는 꾸민 자료 — 진짜 고객 · 사람 · 금액은 넣지 않는다.
import type { SlotProps } from "../policy-work/screen-types";
import type { JourneyView, JourneyViewRow, OutcomeView, UnlinkedOutcome } from "../../serve/policy-journey/read";
import type { WorkCase } from "../../serve/policy-work/types";
import { createDrafts } from "../policy-work/work-drafts";
import { company, policy, TODAY, workCase } from "../policy-work/work.fixture";
import type { SlotAction } from "./journey-api";
import type { CaseCtx, CaseRead, JourneyUrls, SaveDone, Saver } from "./types";

export { TODAY };

export const URLS: JourneyUrls = {
  journey: "/api/journey",
  upload: "/api/upload",
  deadline: { read: "/api/deadline", progress: "/api/deadline/progress", guide: "/api/deadline/guide" },
};

const at = (day: string): Date => new Date(`${day}T10:00:00+09:00`);

export const viewRow = (over: Partial<JourneyViewRow> = {}): JourneyViewRow => ({
  bucketKey: "b1",
  title: "정책 b1",
  agency: "지원기관",
  url: "",
  applyEnd: null,
  stage: "decided",
  overdue: false,
  urgent: false,
  duty: true,
  dueAt: null,
  followUpAt: null,
  guidedAt: at("2026-12-10"),
  guidedKind: null,
  guidedAtSec: null,
  guidedSide: "",
  guidedBy: "김담당",
  decision: "go",
  decidedAt: at("2026-12-14"),
  decidedBy: "김담당",
  retry: false,
  appliedAt: null,
  appliedRef: "",
  result: null,
  closedAt: null,
  version: 1,
  outcome: null,
  review: null,
  suggestion: null,
  stuck: null,
  said: null,
  missedOn: null,
  doneToday: false,
  ...over,
});

export const outcomeView = (over: Partial<OutcomeView> = {}): OutcomeView => ({
  id: "o1",
  kind: "fund",
  policyName: "정책 b1",
  stage: "applied",
  appliedAt: "2026-12-18",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  fileCount: 0,
  files: [],
  receiptNo: "",
  failure: null,
  needsReview: false,
  proof: null,
  needsProof: true,
  ...over,
});

export const unlinked = (over: Partial<UnlinkedOutcome> = {}): UnlinkedOutcome => ({
  id: "o1",
  policyName: "정책 b1",
  appliedAt: "2026-12-18",
  byName: "김담당",
  app: "erp",
  source: "manual",
  card: true,
  proof: "number",
  ended: null,
  ...over,
});

export const journeyView = (row: JourneyViewRow | null = viewRow(), over: Partial<JourneyView> = {}): JourneyView => ({
  saves: true,
  savesOutcome: true,
  counts: { fit: 0, duty: 0, overdue: 0 },
  rows: row ? [row] : [],
  unlinked: [],
  companyVersion: 1,
  lastCalls: [],
  ...over,
});

export const slotOf = (item: Partial<WorkCase> = {}, over: Partial<SlotProps> = {}): SlotProps => {
  const own = workCase("c1", "b1", 4, "go", item);
  return {
    item: own,
    company: company("c1", "한빛테크", "김담당"),
    policy: policy("b1"),
    stage: own.stage,
    today: TODAY,
    viewer: { name: "김담당", manager: false },
    drafts: createDrafts(),
    onMain: () => {},
    onSaved: () => {},
    onReload: async () => {},
    ...over,
  };
};

/** 누른 저장을 그대로 모으는 저장기. 통신은 하지 않는다. */
export function fakeSaver(over: Partial<Saver> = {}): Saver & { sent: { body: SlotAction; done: SaveDone }[] } {
  const sent: { body: SlotAction; done: SaveDone }[] = [];
  return {
    sent,
    busy: false,
    problem: null,
    left: false,
    save: async (action, done) => {
      sent.push({ body: typeof action === "function" ? await action() : action, done });
      done.then?.();
      return true;
    },
    last: null,
    undo: () => {},
    clearProblem: () => {},
    showNow: () => {},
    ...over,
  };
}

export const readOf = (view: JourneyView | null, status: CaseRead["status"] = view ? "ready" : "loading"): CaseRead => ({
  status,
  view,
  row: view?.rows[0] ?? null,
  behind: false,
  reload: () => {},
});

export const ctxOf = (over: Partial<CaseCtx> = {}): CaseCtx => ({ slot: slotOf(), urls: URLS, read: readOf(journeyView()), saver: fakeSaver(), ...over });
