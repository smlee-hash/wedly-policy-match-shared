// 「오늘 할 일」 새 화면 — 10건 자르기와 모두 보기, 다음에 할 일, 정책 상자와 정책 길잡이 열기.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyBrief, PolicyAt, PolicyBrief } from "../../../serve/policy-duty/today-types";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, mountTree, textOf } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, TODAY, work } from "../work.fixture";
import { stubDesk, unstubDesk } from "./desk.fixture";
import { TodayScreen } from "./TodayScreen";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
  Toaster: () => null,
}));
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("../kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("../kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("../kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("../kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);

beforeEach(stubDesk);
afterEach(unstubDesk);

const POLICY: PolicyBrief = {
  bucketKey: "p1",
  name: "정책 p1",
  pays: "grant",
  amount: "최대 2,000만 원",
  closeOn: "2026-12-30",
  closeNote: null,
  answers: [],
  docs: [],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
};
const BRIEF: DutyBrief = {
  today: TODAY,
  askBy: "2026-12-28",
  tomorrow: "2026-12-25",
  againOn: "2026-12-29",
  careOn: "2027-01-23",
  policy: POLICY,
  others: [],
  interview: null,
  feedback: null,
  promise: null,
};
const STEP: PolicyAt = {
  ...POLICY,
  customerKey: "c1",
  attempt: 1,
  step: "lacks",
  ended: null,
  notFit: null,
  conds: 3,
  papers: 1,
  allRead: true,
  dutyId: null,
  prep: null,
};

const place = (customerKey: string, kind: DutyPlace["place"], over: Partial<DutyPlace> = {}): DutyPlace => ({
  customerKey,
  companyName: `${customerKey}상사`,
  ownerName: "김담당",
  place: kind,
  why: null,
  since: null,
  days: null,
  nextOn: null,
  next: null,
  dutyId: null,
  ...over,
});

const mount = async (over: Partial<WorkView> = {}) => {
  const root = mountTree(<TodayScreen view={viewOf(over)} />, { opaque: [Bench, GuidePane] });
  await root.settle();
  return root;
};

describe("목록 10건 자르기와 다음에 할 일", () => {
  it("묶음마다 앞 10건만 보이고 전체 건수를 적으며, 「모두 보기」를 누르면 나머지가 펼쳐진다", async () => {
    const lines: DutyLine[] = Array.from({ length: 14 }, (_, i) =>
      duty(`m${i}`, { customerKey: `k${i}`, companyName: `회사${i}번`, section: "today", card: "talk", brief: BRIEF }),
    );
    const root = await mount({ data: work({ duties: duties(lines) }) });
    const listText = () => textOf(find(root.tree, (node) => node.props["aria-label"] === "오늘 할 차례")!);
    expect(listText()).toContain("오늘 안에");
    expect(listText()).toContain("14");
    expect(listText()).toContain("회사0번");
    expect(listText()).not.toContain("회사13번");

    const moreBtn = findAll(root.tree, (node) => node.tag === "button" && node.props["aria-label"] === "오늘 안에 14건 모두 보기")[0];
    await root.click(moreBtn);
    expect(listText()).toContain("회사13번");
  });

  it("「다음에 할 일」 상자에 오늘 일이 없는 고객이 날짜 순으로 보이고, AI 확인 고객도 표시된다", async () => {
    const extra: Partial<DutyResult> = {
      places: [
        place("c1", "today"),
        place("c2", "dated", { companyName: "나중상사", nextOn: "2026-12-29", next: { kind: "check_in", policyTitle: null, on: "2026-12-29", exact: true } }),
        place("c3", "checking", { companyName: "확인상사", nextOn: "2026-12-31" }),
      ],
    };
    const root = await mount({
      data: work({
        duties: duties([duty("d1", { customerKey: "c1", companyName: "가나다식품", section: "today", card: "talk", brief: BRIEF })], extra),
      }),
    });
    const waits = find(root.tree, (node) => node.props["aria-label"] === "다음에 할 일")!;
    expect(textOf(waits)).toContain("나중상사");
    expect(textOf(waits)).toContain("확인상사");
    expect(textOf(waits)).toContain("AI가 맞는 정책을 확인하고 있습니다");
  });
});

describe("이 고객이 신청할 수 있는 정책 상자와 정책 길잡이 열기", () => {
  it("맞는 정책이 없으면 빈 상태 문구가 보이고, 맞는 정책이 있으면 「자세히 보기」로 오른쪽에 길잡이를 연다", async () => {
    const emptyRoot = await mount({
      data: work({
        companies: [company("c1", "가나다식품", "김담당")],
        duties: duties([duty("d1", { customerKey: "c1", companyName: "가나다식품", section: "today", card: "talk", brief: BRIEF })], { steps: [] }),
      }),
    });
    expect(textOf(emptyRoot.tree)).toContain("아직 정책을 고르지 않았습니다");

    const withPolicyRoot = await mount({
      data: work({
        companies: [company("c1", "가나다식품", "김담당")],
        policies: [policy("p1")],
        duties: duties([duty("d1", { customerKey: "c1", companyName: "가나다식품", section: "today", card: "talk", brief: BRIEF })], { steps: [STEP] }),
      }),
    });
    expect(textOf(withPolicyRoot.tree)).toContain("마감이 가까운 차례입니다.");
    expect(textOf(withPolicyRoot.tree)).toContain("정책 p1");

    await withPolicyRoot.click(buttonsWith(withPolicyRoot.tree, "자세히 보기")[0]);
    const pane = find(withPolicyRoot.tree, (node) => node.tag === "GuidePane")!;
    expect(pane.props).toMatchObject({ customerKey: "c1", bucketKey: "p1" });

    await withPolicyRoot.act(() => (pane.props.onClose as () => void)());
    expect(find(withPolicyRoot.tree, (node) => node.tag === "GuidePane")).toBeUndefined();
    expect(textOf(find(withPolicyRoot.tree, (node) => node.props["aria-label"] === "지금 할 일")!)).toContain("가나다식품");
  });
});
