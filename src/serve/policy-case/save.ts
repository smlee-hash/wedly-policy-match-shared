/**
 * 「정책별 노하우」 누르기(NO.1092) — 쓰임 기록 · 「이 요령 안 맞아요」 · 반영 · 버림 · 되돌리기 · 판정 점검의 받아들임 · 넘김.
 * 저장은 모두 판 번호를 견준 updateMany 로만 한다. 로그에는 오류 갈래만 남긴다(고객 열쇠 · 글 · 상호 금지).
 */
import { kstDateKey } from "../policy-deadline/kst";
import { readStrings } from "./bands";
import {
  fitSeenOf,
  objectOf,
  parseCaseText,
  readCaseUndo,
  readFitUndo,
  readFlags,
  readTipUndo,
  textSinceOf,
  toCaseRow,
  type CasePrev,
  type FitPrev,
  type KnowhowCaseRecord,
  type KnowhowDb,
  type KnowhowTipRecord,
  type TipPrev,
} from "./db";
import { fitFindings, fitProposals, type FitProposal } from "./fit-check";
import type { KnowhowDeps, KnowhowViewer } from "./handler";
import { isShowable } from "./similar";
import { findPrivate, type PrivateKind } from "./text-mask";
import { caseProposalDue, hasTipProposal, isShownTip, MAX_TIPS, proposalText, tipView } from "./tips";
import type { CaseRow } from "./types";

/** 앱이 감사 기록에 쓰는 값. 글 내용과 고객 열쇠는 넣지 않는다. */
export interface KnowhowAudit {
  action: "apply" | "drop" | "undo";
  target: "tip" | "case" | "fit";
  id: string;
  bucketKey: string;
}

export interface KnowhowReply {
  status: number;
  body: unknown;
  audit?: KnowhowAudit;
}

export const ok = (data: unknown): KnowhowReply => ({ status: 200, body: { success: true, data } });
export const fail = (status: number, code: string, message: string): KnowhowReply => ({
  status,
  body: { success: false, error: { code, message } },
});
export const noCustomer = () => fail(404, "NOT_FOUND", "고객사를 찾을 수 없습니다.");
export const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");
export const CUSTOMER_KEY = /^[a-z]+:\S{1,190}$/;

const invalid = (message = "요청을 알아볼 수 없습니다. 새로 고친 뒤 다시 눌러 주세요.") => fail(400, "VALIDATION", message);
const notFound = () => fail(404, "NOT_FOUND", "해당 글을 찾을 수 없습니다. 새로 고친 뒤 다시 봐 주세요.");
const conflict = (message = "그사이 다른 사람이 고쳤습니다. 새로 고친 뒤 다시 봐 주세요.") => fail(409, "CONFLICT", message);

const TEXT_MAX = 80;
const TRIES = 3;
const FULL_MESSAGE =
  "요령이 다섯 줄로 찼습니다. 바꿀 요령에서 「이 요령 안 맞아요」를 누르고 문장을 고쳐 반영해 주세요.";

const idOf = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{1,50}$/.test(value) ? value : null);
const versionOf = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null);
const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
const dateOf = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso) : null);
const isoOf = (date: Date | null) => date?.toISOString() ?? null;

/* ───────── 쓰임 기록 ───────── */

const USE_KINDS = ["seen", "opened", "help", "taken"];
const STAGES = ["found", "guided", "decided", "applied", "closed"];

async function isVisible(db: KnowhowDb, bucketKey: string, caseId: string, tipId: string): Promise<boolean> {
  if (caseId) {
    const row = await db.consultingPolicyCase.findUnique({ where: { id: caseId } });
    // 다른 정책 사례도 보여 주므로 정책은 견주지 않는다.
    if (!row || !isShowable(toCaseRow(row))) return false;
  }
  if (tipId) {
    const row = await db.consultingPolicyTip.findUnique({ where: { id: tipId } });
    if (!row || !isShownTip(row) || row.bucketKey !== bucketKey) return false;
  }
  return true;
}

async function recordUse(
  kind: string,
  input: Map<string, unknown>,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const bucketKey = input.get("bucket");
  const customer = input.get("customer") ?? "";
  const caseId = input.get("caseId") ? idOf(input.get("caseId")) : "";
  const tipId = input.get("tipId") ? idOf(input.get("tipId")) : "";
  if (typeof bucketKey !== "string" || !bucketKey || bucketKey.length > 300) return invalid();
  if (typeof customer !== "string" || (customer && !CUSTOMER_KEY.test(customer))) return invalid();
  if (caseId === null || tipId === null || (kind === "taken" && !caseId && !tipId)) return invalid();

  let customerKey = "";
  if (customer) {
    const found = await deps.customerOf(customer);
    if (!found) return noCustomer();
    customerKey = found.customerKey;
  }
  try {
    if (kind === "taken" && !(await isVisible(deps.db, bucketKey, caseId, tipId))) return notFound();
    const stage = STAGES.find((one) => one === input.get("stage")) ?? "";
    await deps.db.consultingKnowhowUse.createMany({
      data: [
        {
          kind,
          app: viewer.app,
          viewerKey: viewer.key,
          viewerName: viewer.name,
          bucketKey,
          customerKey,
          caseId,
          tipId,
          stage,
          dayKey: kstDateKey(deps.now()),
        },
      ],
      skipDuplicates: true,
    });
    return ok({ recorded: true });
  } catch (error) {
    console.error("[정책 노하우] 쓰임 기록 실패", errorName(error));
    return ok({ recorded: false });
  }
}

/* ───────── 이 요령 안 맞아요 ───────── */

async function flagTip(input: Map<string, unknown>, viewer: KnowhowViewer, deps: KnowhowDeps): Promise<KnowhowReply> {
  const id = idOf(input.get("tipId"));
  const version = versionOf(input.get("version"));
  if (!id || version === null) return invalid();
  const tips = deps.db.consultingPolicyTip;
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const row = await tips.findUnique({ where: { id } });
    if (!row || !isShownTip(row)) return notFound();
    const flags = readFlags(row.flags);
    const recheck = row.status === "recheck";
    // 확인 중인 줄은 남이 먼저 눌러 판 번호만 올라간 것일 수 있다. 문장이 바뀐 판보다 옛 것은 받지 않는다.
    if (recheck ? version < textSinceOf(row.undoState) : version !== row.version) return conflict();
    if (recheck && flags.some((flag) => flag.key === viewer.key)) return ok({ tip: tipView(row, viewer.key) });
    const at = deps.now();
    const next = {
      status: "recheck",
      flags: [...flags, { key: viewer.key, name: viewer.name, at: at.toISOString() }],
      nextText: row.nextText?.trim() ? row.nextText : row.text,
      proposedAt: row.proposedAt ?? at,
      flaggedAt: recheck ? (row.flaggedAt ?? at) : at,
    };
    const saved = await tips.updateMany({
      where: { id, version: row.version },
      data: { ...next, version: { increment: 1 } },
    });
    if (saved.count === 1) return ok({ tip: tipView({ ...row, ...next, version: row.version + 1 }, viewer.key) });
  }
  return conflict();
}

async function unflagTip(input: Map<string, unknown>, viewer: KnowhowViewer, deps: KnowhowDeps): Promise<KnowhowReply> {
  const id = idOf(input.get("tipId"));
  if (!id) return invalid();
  const tips = deps.db.consultingPolicyTip;
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const row = await tips.findUnique({ where: { id } });
    if (!row) return notFound();
    const flags = readFlags(row.flags);
    const left = flags.filter((flag) => flag.key !== viewer.key);
    if (row.retiredAt || row.status !== "recheck" || left.length === flags.length) {
      return conflict("이미 정해졌거나 되돌릴 것이 없습니다. 새로 고친 뒤 다시 봐 주세요.");
    }
    // 누름이 만든 제안(지금 문장 그대로)만 함께 없앤다. 다른 곳에서 낸 문장은 남긴다.
    const flagMade = !row.nextText || row.nextText === row.text;
    const next =
      left.length > 0
        ? { flags: left }
        : {
            status: "ok",
            flags: left,
            flaggedAt: null,
            ...(flagMade ? { nextText: null, proposedAt: null } : {}),
          };
    const saved = await tips.updateMany({
      where: { id, version: row.version },
      data: { ...next, version: { increment: 1 } },
    });
    if (saved.count === 1) return ok({ tip: tipView({ ...row, ...next, version: row.version + 1 }, viewer.key) });
  }
  return conflict();
}

/* ───────── 관리자: 반영 · 버림 · 되돌리기 ───────── */

const PRIVATE_LABEL: Record<PrivateKind, readonly [word: string, particle: string]> = {
  name: ["상호나 사람 이름", "이"],
  phone: ["전화번호", "가"],
  email: ["이메일 주소", "가"],
  number: ["긴 번호", "가"],
  money: ["금액", "이"],
};

function privateError(field: string, text: string, names: readonly string[]): KnowhowReply | null {
  const found = findPrivate(text, names).map(({ kind }) => PRIVATE_LABEL[kind]);
  if (found.length === 0) return null;
  const words = found.map(([word]) => word).join("·");
  return fail(400, "PRIVATE_TEXT", `${field}에 ${words}${found[found.length - 1][1]} 있습니다. 빼고 다시 눌러 주세요.`);
}

/** 글에 섞였는지 볼 이름 — 앱이 주는 상호 · 대표자 · 담당자와 줄에 적힌 상호. */
async function namesFor(deps: KnowhowDeps, rows: readonly KnowhowCaseRecord[]): Promise<string[]> {
  const names = await deps.namesOf([...new Set(rows.map((row) => row.customerKey))]);
  return [...names, ...rows.map((row) => row.ownerName).filter(Boolean)];
}

interface Target {
  id: string;
  /** 화면이 보고 있던 판 번호 */
  version: number;
}

function done(action: KnowhowAudit["action"], target: KnowhowAudit["target"], at: Target, bucketKey: string): KnowhowReply {
  return {
    ...ok({ kind: target, id: at.id, version: at.version + 1 }),
    audit: { action, target, id: at.id, bucketKey },
  };
}

function tipPrev(row: KnowhowTipRecord): TipPrev {
  return {
    text: row.text,
    status: row.status,
    nextText: row.nextText,
    flags: readFlags(row.flags),
    flaggedAt: isoOf(row.flaggedAt),
    proposedAt: isoOf(row.proposedAt),
    proposedFromCaseId: row.proposedFromCaseId,
    sourceCaseIds: readStrings(row.sourceCaseIds),
    confirmedById: row.confirmedById,
    confirmedByName: row.confirmedByName,
    confirmedAt: isoOf(row.confirmedAt),
    retiredAt: isoOf(row.retiredAt),
  };
}

async function applyTip(
  row: KnowhowTipRecord,
  input: Map<string, unknown>,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const sent = input.get("text");
  if (sent !== undefined && typeof sent !== "string") return invalid();
  const text = tidy(sent ?? (row.nextText?.trim() ? row.nextText : row.text));
  if (!text) return invalid("요령 문장이 비어 있습니다. 문장을 적거나 「버림」을 눌러 주세요.");
  if (text.length > TEXT_MAX) return invalid(`요령 문장은 ${TEXT_MAX}자까지 쓸 수 있습니다. 줄여서 다시 눌러 주세요.`);

  const sourceIds = readStrings(row.sourceCaseIds);
  if (row.proposedFromCaseId && !sourceIds.includes(row.proposedFromCaseId)) sourceIds.push(row.proposedFromCaseId);
  const cases = await deps.db.consultingPolicyCase.findMany({
    where:
      sourceIds.length > 0 ? { OR: [{ bucketKey: row.bucketKey }, { id: { in: sourceIds } }] } : { bucketKey: row.bucketKey },
  });
  const blocked = privateError("요령 문장", text, await namesFor(deps, cases));
  if (blocked) return blocked;

  const at = deps.now();
  const next = row.version + 1;
  try {
    // 다섯 줄 셈과 저장을 한 거래에 둔다. Serializable 이라 둘이 같은 때 눌러도 하나는 실패한다.
    return await deps.db.$transaction(
      async (tx) => {
        const shown = (
          await tx.consultingPolicyTip.findMany({ where: { bucketKey: row.bucketKey, retiredAt: null } })
        ).filter(isShownTip);
        if (shown.length >= MAX_TIPS && !shown.some((tip) => tip.id === row.id)) return conflict(FULL_MESSAGE);
        const saved = await tx.consultingPolicyTip.updateMany({
          where: { id: row.id, version: row.version },
          data: {
            text,
            status: "ok",
            nextText: null,
            proposedAt: null,
            proposedFromCaseId: null,
            sourceCaseIds: sourceIds,
            flags: [],
            flaggedAt: null,
            confirmedById: viewer.key,
            confirmedByName: viewer.name,
            confirmedAt: at,
            undoState: {
              by: viewer.key,
              at: at.toISOString(),
              version: next,
              prev: tipPrev(row),
              textSince: text !== row.text ? next : textSinceOf(row.undoState),
            },
            version: { increment: 1 },
          },
        });
        return saved.count === 1 ? done("apply", "tip", row, row.bucketKey) : conflict();
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (objectOf(error)?.get("code") === "P2034") return conflict();
    throw error;
  }
}

async function dropTip(row: KnowhowTipRecord, viewer: KnowhowViewer, deps: KnowhowDeps): Promise<KnowhowReply> {
  const at = deps.now();
  const change =
    row.status === "proposed"
      ? { retiredAt: at }
      : { status: "ok", nextText: null, proposedAt: null, proposedFromCaseId: null, flags: [], flaggedAt: null };
  const saved = await deps.db.consultingPolicyTip.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      ...change,
      confirmedById: viewer.key,
      confirmedByName: viewer.name,
      confirmedAt: at,
      undoState: {
        by: viewer.key,
        at: at.toISOString(),
        version: row.version + 1,
        prev: tipPrev(row),
        textSince: textSinceOf(row.undoState),
      },
      version: { increment: 1 },
    },
  });
  return saved.count === 1 ? done("drop", "tip", row, row.bucketKey) : conflict();
}

async function undoTip(
  row: KnowhowTipRecord,
  version: number,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const undo = readTipUndo(row.undoState);
  if (!undo || undo.by !== viewer.key || undo.version !== row.version || version !== row.version) return conflict();
  const { prev } = undo;
  const textSince = prev.text !== row.text ? row.version + 1 : textSinceOf(row.undoState);
  const saved = await deps.db.consultingPolicyTip.updateMany({
    where: { id: row.id, version },
    data: {
      ...prev,
      flaggedAt: dateOf(prev.flaggedAt),
      proposedAt: dateOf(prev.proposedAt),
      confirmedAt: dateOf(prev.confirmedAt),
      retiredAt: dateOf(prev.retiredAt),
      undoState: { textSince },
      version: { increment: 1 },
    },
  });
  return saved.count === 1 ? done("undo", "tip", row, row.bucketKey) : conflict();
}

function casePrev(row: KnowhowCaseRecord): CasePrev {
  return {
    shared: parseCaseText(row.shared),
    shareStatus: row.shareStatus,
    confirmedById: row.confirmedById,
    confirmedByName: row.confirmedByName,
    confirmedAt: isoOf(row.confirmedAt),
    editedAt: isoOf(row.editedAt),
    sourceChangedAt: isoOf(row.sourceChangedAt),
  };
}

async function applyCase(
  row: KnowhowCaseRecord,
  input: Map<string, unknown>,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const sentBlocker = input.get("blocker");
  const sentSolution = input.get("solution");
  if (sentBlocker !== undefined && typeof sentBlocker !== "string") return invalid();
  if (sentSolution !== undefined && typeof sentSolution !== "string") return invalid();
  const first = proposalText(row);
  const shared = { blocker: tidy(sentBlocker ?? first.blocker), solution: tidy(sentSolution ?? first.solution) };
  const fields = [
    ["막힌 점", shared.blocker],
    ["푼 방법", shared.solution],
  ] as const;
  for (const [field, text] of fields) {
    if (!text) return invalid(`「${field}」 칸이 비어 있습니다. 적거나 「버림」을 눌러 주세요.`);
    if (text.length > TEXT_MAX) return invalid(`「${field}」 칸은 ${TEXT_MAX}자까지 쓸 수 있습니다. 줄여서 다시 눌러 주세요.`);
  }
  const names = await namesFor(deps, await deps.db.consultingPolicyCase.findMany({ where: { bucketKey: row.bucketKey } }));
  for (const [field, text] of fields) {
    const blocked = privateError(field, text, names);
    if (blocked) return blocked;
  }

  const at = deps.now();
  const edited = shared.blocker !== tidy(first.blocker) || shared.solution !== tidy(first.solution);
  const saved = await deps.db.consultingPolicyCase.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      shared,
      shareStatus: "shared",
      confirmedById: viewer.key,
      confirmedByName: viewer.name,
      confirmedAt: at,
      editedAt: edited ? at : row.editedAt,
      sourceChangedAt: null,
      undoState: { by: viewer.key, at: at.toISOString(), version: row.version + 1, prev: casePrev(row) },
      version: { increment: 1 },
    },
  });
  return saved.count === 1 ? done("apply", "case", row, row.bucketKey) : conflict();
}

async function dropCase(row: KnowhowCaseRecord, viewer: KnowhowViewer, deps: KnowhowDeps): Promise<KnowhowReply> {
  const at = deps.now();
  const saved = await deps.db.consultingPolicyCase.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      shareStatus: "dropped",
      confirmedById: viewer.key,
      confirmedByName: viewer.name,
      confirmedAt: at,
      sourceChangedAt: null,
      undoState: { by: viewer.key, at: at.toISOString(), version: row.version + 1, prev: casePrev(row) },
      version: { increment: 1 },
    },
  });
  return saved.count === 1 ? done("drop", "case", row, row.bucketKey) : conflict();
}

async function undoCase(
  row: KnowhowCaseRecord,
  version: number,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const undo = readCaseUndo(row.undoState);
  if (!undo || undo.by !== viewer.key || undo.version !== row.version || version !== row.version) return conflict();
  const { prev } = undo;
  const saved = await deps.db.consultingPolicyCase.updateMany({
    where: { id: row.id, version },
    data: {
      ...prev,
      shared: prev.shared ? { blocker: prev.shared.blocker, solution: prev.shared.solution } : {},
      confirmedAt: dateOf(prev.confirmedAt),
      editedAt: dateOf(prev.editedAt),
      sourceChangedAt: dateOf(prev.sourceChangedAt),
      undoState: {},
      version: { increment: 1 },
    },
  });
  return saved.count === 1 ? done("undo", "case", row, row.bucketKey) : conflict();
}

/* ───────── 관리자: 판정 점검 ───────── */

/**
 * 지금 나와 있는 판정 점검 제안 — 보여 줄 때와 누를 때 같은 셈을 쓴다.
 * 저장 표나 이름 함수가 없는 앱, 숫자를 못 보는 사람에게는 없다(숫자가 든 글이다).
 */
export async function fitProposalsOf(
  deps: KnowhowDeps,
  viewer: KnowhowViewer,
  bucketKey: string,
  rows: readonly CaseRow[],
): Promise<FitProposal[]> {
  const table = deps.db.consultingPolicyFitCheck;
  if (!viewer.showCounts || !table || !deps.failureLabelOf) return [];
  const findings = fitFindings(rows, deps.failureGroupOf, deps.failureLabelOf);
  if (findings.length === 0) return [];
  return fitProposals(findings, await table.findMany({ where: { bucketKey } }));
}

/** 받아들임 · 넘김 · 되돌리기. 판정 자체는 건드리지 않는다. */
async function manageFit(
  action: KnowhowAudit["action"],
  input: Map<string, unknown>,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  // 열쇠에는 한국어가 들 수 있어 idOf 를 쓰지 않는다. 저장된 줄이 없는 제안의 판 번호는 0 이다.
  const ruleKey = input.get("id");
  const bucketKey = input.get("bucket");
  const version = input.get("version");
  const table = deps.db.consultingPolicyFitCheck;
  if (typeof ruleKey !== "string" || !ruleKey) return invalid();
  if (typeof bucketKey !== "string" || !bucketKey || bucketKey.length > 300) return invalid();
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) return invalid();
  if (!table || !deps.failureLabelOf) return invalid();

  const row = await table.findFirst({ where: { bucketKey, ruleKey } });
  const saved = (id: string, next: number): KnowhowReply => ({
    ...ok({ kind: "fit", id: ruleKey, version: next }),
    audit: { action, target: "fit", id, bucketKey },
  });

  if (action === "undo") {
    if (!row) return notFound();
    const undo = readFitUndo(row.evidence);
    if (!undo || undo.by !== viewer.key || undo.version !== row.version || version !== row.version) return conflict();
    const { prev } = undo;
    const restored = await table.updateMany({
      where: { id: row.id, version },
      data: { ...prev, decidedAt: dateOf(prev.decidedAt), version: { increment: 1 } },
    });
    return restored.count === 1 ? saved(row.id, version + 1) : conflict();
  }

  // 숫자를 못 보는 사람에게는 이 제안이 나오지 않는다.
  if (!viewer.showCounts || version !== (row?.version ?? 0)) return conflict();
  // 화면이 보낸 숫자는 읽지 않고 여기서 다시 센다. 저장된 줄은 위에서 읽은 것만 쓴다 — 다시 읽으면 앞 내용과 판 번호가 엇갈린다.
  const records = await deps.db.consultingPolicyCase.findMany({ where: { bucketKey } });
  const findings = fitFindings(records.map(toCaseRow), deps.failureGroupOf, deps.failureLabelOf);
  const shown = fitProposals(findings, row ? [row] : []).find((one) => one.id === ruleKey);
  if (!shown) return conflict();

  const at = deps.now();
  const prev: FitPrev = row
    ? {
        status: row.status,
        evidence: fitSeenOf(row.evidence),
        decidedById: row.decidedById,
        decidedByName: row.decidedByName,
        decidedAt: isoOf(row.decidedAt),
      }
    : { status: "open", evidence: {}, decidedById: null, decidedByName: "", decidedAt: null };
  const { rule, total, count, details, unknown, item } = shown;
  const data = {
    status: action === "apply" ? "accepted" : "dismissed",
    evidence: {
      rule,
      total,
      count,
      details,
      unknown,
      item,
      undo: { by: viewer.key, at: at.toISOString(), version: version + 1, prev },
    },
    decidedById: viewer.key,
    decidedByName: viewer.name,
    decidedAt: at,
  };
  if (row) {
    const changed = await table.updateMany({ where: { id: row.id, version }, data: { ...data, version: { increment: 1 } } });
    return changed.count === 1 ? saved(row.id, version + 1) : conflict();
  }
  try {
    const created = await table.create({ data: { ...data, bucketKey, ruleKey } });
    return saved(created.id, created.version);
  } catch (error) {
    // 둘이 같은 때 누르면 (정책, 열쇠) 유일 조건에 걸린다.
    if (objectOf(error)?.get("code") === "P2002") return conflict();
    throw error;
  }
}

async function manage(
  action: KnowhowAudit["action"],
  input: Map<string, unknown>,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  // 권한을 가장 먼저 본다. 줄이 있는지 말하지 않는다.
  if (!viewer.isManager) return fail(403, "FORBIDDEN", "이 작업은 관리자만 할 수 있습니다.");
  const kind = input.get("kind");
  if (kind === "fit") return manageFit(action, input, viewer, deps);
  const id = idOf(input.get("id"));
  const version = versionOf(input.get("version"));
  if ((kind !== "tip" && kind !== "case") || !id || version === null) return invalid();

  if (kind === "tip") {
    const row = await deps.db.consultingPolicyTip.findUnique({ where: { id } });
    if (!row) return notFound();
    if (action === "undo") return undoTip(row, version, viewer, deps);
    if (row.version !== version || !hasTipProposal(row)) return conflict();
    return action === "apply" ? applyTip(row, input, viewer, deps) : dropTip(row, viewer, deps);
  }
  const row = await deps.db.consultingPolicyCase.findUnique({ where: { id } });
  if (!row) return notFound();
  if (action === "undo") return undoCase(row, version, viewer, deps);
  if (row.version !== version || !caseProposalDue(row, deps.now())) return conflict();
  return action === "apply" ? applyCase(row, input, viewer, deps) : dropCase(row, viewer, deps);
}

export async function runKnowhowAction(body: unknown, viewer: KnowhowViewer, deps: KnowhowDeps): Promise<KnowhowReply> {
  const input = objectOf(body);
  const action = input?.get("action");
  if (!input || typeof action !== "string") return invalid();
  if (USE_KINDS.includes(action)) return recordUse(action, input, viewer, deps);
  if (action === "flag") return flagTip(input, viewer, deps);
  if (action === "unflag") return unflagTip(input, viewer, deps);
  if (action === "apply" || action === "drop" || action === "undo") return manage(action, input, viewer, deps);
  return invalid();
}
