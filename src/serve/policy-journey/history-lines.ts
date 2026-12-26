/** 한 번의 저장이 단계 기록 · 파일 · 고친 이력 · 돌아보기 표에 함께 남아, 단계 기록 줄에 근거를 싣고 나머지에서는 그만큼을 뺀다. */
import type { OutcomeFile } from "../../customer-outcome/types";
import { failureFilesOf } from "../customer-outcome/failure";
import { toOutcomeDto, type OutcomeStoredRow } from "../customer-outcome/store";
import { UNLISTED_DOC, mergeDocMarks, type DocMarkRow } from "../policy-deadline/docs-status";
import { loadPolicyDocs } from "../policy-deadline/guide-docs";
import { kstDateKey } from "../policy-deadline/kst";
import { ensureStepIds, type StepGroup } from "../policy-deadline/step-ids";
import { readStrings } from "../policy-case/bands";
import type { JourneyCustomer, ReviewRow } from "./action-types";
import { bySave, liveEvents, movesOf, sameSave, savedAlongOf } from "./event-log";
import type { Changes, HistoryEvent, HistoryLine, JourneyHistoryRequest, WorkRecordRow } from "./history";
import { stuckText } from "./read";
import { isReadingLink } from "./readings";

interface EventSources {
  /** 이 건의 기록 전부. */
  events: readonly HistoryEvent[];
  /** 도전마다 하나. */
  reviews: readonly ReviewRow[];
  /** 볼 수 있는 성과 줄. */
  outcomes: readonly OutcomeStoredRow[];
  /** 볼 수 있는 성과 줄의 실패 기록. 탈락 · 포기에 붙인 파일은 성과 줄이 아니라 여기에 있다. */
  failures: readonly { files: unknown }[];
  hiddenIds: ReadonlySet<string>;
  seesMemo: boolean;
  undoable: string | false | undefined;
}

/** 단계 기록 줄과, 기록 줄 없이 글만 남은 돌아보기 줄. */
export function eventLines({ events, reviews, outcomes, failures, hiddenIds, seesMemo, undoable }: EventSources): HistoryLine[] {
  const fileNames = new Map([
    ...failures.flatMap(({ files }) => failureFilesOf(files).map(({ uploadId, fileName }) => [uploadId, fileName] as const)),
    ...outcomes.flatMap((outcome) => toOutcomeDto(outcome).files.map(({ id, name }) => [id, name] as const)),
  ]);
  const appliedDays = new Map(outcomes.filter((one) => one.deletedAt === null).map((one) => [one.id, one.appliedAt]));
  const reviewMoves = new Map(
    movesOf(events)
      .filter((event) => event.action === "review")
      .map((event) => [event.attempt, event.id]),
  );
  const blockers = new Map(reviews.map((review) => [reviewMoves.get(review.attempt), readStrings(review.blockerKinds)]));

  const evidenceOf = ({ action, refKind, refId, before }: HistoryEvent) => {
    const { files = [], receiptNo, confirmed } = savedAlongOf({ before })?.basis ?? {};
    const outcomeId = refKind === "outcome" ? refId! : "";
    const shown = seesMemo && !hiddenIds.has(outcomeId);
    const names = shown ? files.flatMap((id) => fileNames.get(id) ?? []) : [];
    const appliedOn = action === "apply" || action === "link" ? appliedDays.get(outcomeId) : undefined;
    return {
      ...(names.length > 0 && { files: names }),
      ...(shown && receiptNo ? { receiptNo } : {}),
      ...(confirmed && { confirmed }),
      ...(appliedOn ? { appliedOn } : {}),
    };
  };
  const undidOf = ({ action, refId }: HistoryEvent) => {
    const undone = action === "undo" ? events.find((other) => other.id === refId) : undefined;
    return undone && { undid: sameSave(events, undone).sort((a, b) => b.seq - a.seq)[0].id };
  };

  const moves = events
    .filter((event) => !isReadingLink(event))
    .sort((a, b) => Number(a.action === "gone") - Number(b.action === "gone") || bySave(a, b))
    .map((event): HistoryLine => {
      const { id, at, byName, action, fromStage, toStage, decision, result, via, note, memo, attempt } = event;
      const line = { id, at, byName, action, fromStage, toStage, decision, result, via, note, attempt };
      const written = action === "stuck" ? stuckText(memo, seesMemo) : seesMemo && { memo };
      const blockerKinds = blockers.get(id);
      return {
        kind: "event",
        ...line,
        ...written,
        ...evidenceOf(event),
        ...undidOf(event),
        ...(blockerKinds && { blockerKinds }),
        canUndo: id === undoable,
      };
    });
  const alone = reviews
    .filter((review) => !reviewMoves.has(review.attempt))
    .map(
      ({ id, updatedAt, authorName, attempt, blockerKinds }): HistoryLine => ({
        kind: "review",
        id,
        at: updatedAt,
        byName: authorName,
        attempt,
        blockerKinds: readStrings(blockerKinds),
        canUndo: false,
      }),
    );
  return [...moves, ...alone];
}

interface Edit {
  at: string;
  byName: string;
  action: string;
  changes?: Changes;
}

const editsOf = (outcome: OutcomeStoredRow): Edit[] => (Array.isArray(outcome.history) ? (outcome.history as Edit[]) : []);

/** 성과 줄을 정책에 잇는 안쪽 칸. */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(["bucketKey", "bucketAttempt"]);

/** 적은 글 · 파일 이름 · 금액이 든 칸. 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
const PRIVATE_FIELDS: ReadonlySet<string> = new Set(["memo", "files", "amount"]);

/** 성과 줄에서 일어난 일을 따라 적은 기록 줄이 말하는 성과 단계. 그 밖의 줄은 null. */
function toldStage({ action, result }: HistoryEvent): string | null {
  if (action === "result") return result === "approved" ? "selected" : "failed";
  return action === "apply" || action === "link" || action === "settle" ? "applied" : null;
}

interface OutcomeSources {
  files: readonly { outcome: OutcomeStoredRow; attached: readonly OutcomeFile[] }[];
  events: readonly HistoryEvent[];
  uploadedAt: ReadonlyMap<string, Date>;
  seesMemo: boolean;
}

/** 성과 줄의 파일 줄과 고친 이력 줄. 단계 기록 줄이 이미 말하는 것은 뺀다. */
export function outcomeLines({ files, events, uploadedAt, seesMemo }: OutcomeSources): HistoryLine[] {
  const saves = events.map((event) => ({ event, along: savedAlongOf(event) }));
  const basisOf = (from: readonly HistoryEvent[]) => new Set(from.flatMap((event) => savedAlongOf(event)?.basis?.files ?? []));
  // 되돌린 저장은 파일을 말하지 않는다. 신청을 되돌려 지워진 성과 줄의 파일은 그 저장과 함께 사라진 것이다.
  const basisFiles = { live: basisOf(liveEvents(events)), deleted: basisOf(events) };
  const undone = new Set(events.flatMap((event) => (event.action === "undo" ? [event.refId] : [])));
  /** 이 건의 저장이 남긴 판 — `성과 줄 번호:판 번호`. 되돌리기는 그 판에서만 되므로 바로 다음 판을 남긴다. */
  const savedVersions = new Set(
    saves.flatMap(({ event, along }) =>
      (along?.sides ?? []).flatMap((side) =>
        side.on === "outcome" ? [`${side.id}:${side.version}`, ...(undone.has(event.id) ? [`${side.id}:${side.version + 1}`] : [])] : [],
      ),
    ),
  );
  // 다른 화면에서 저장해 따라온 이동은 함께 고친 줄이 없어 판 번호로 가릴 수 없다.
  const told = new Set(
    saves.flatMap(({ event, along }) => {
      const stage = toldStage(event);
      return stage && !along?.sides.length && event.refKind === "outcome" ? [`${event.refId}:${stage}`, `${event.refId}:create`] : [];
    }),
  );

  /** 파일을 붙인 사람은 고친 이력에서 찾고, 처음부터 있던 파일은 줄을 만든 사람이다. */
  const fileLines = (seesMemo ? files : []).flatMap(({ outcome, attached }) => {
    const basis = outcome.deletedAt === null ? basisFiles.live : basisFiles.deleted;
    const added = (id: string) => editsOf(outcome).find((edit) => (edit.changes?.files?.to as OutcomeFile[] | undefined)?.some((file) => file.id === id));
    return attached
      .filter(({ id }) => !basis.has(id))
      .map(
        ({ id, name }): HistoryLine => ({
          kind: "file",
          id: `${outcome.id}:${id}`,
          at: uploadedAt.get(id) ?? outcome.createdAt,
          byName: added(id)?.byName ?? outcome.createdByName,
          outcomeId: outcome.id,
          name,
          canUndo: false,
        }),
      );
  });
  const editLines = files.flatMap(({ outcome }) => {
    const edits = editsOf(outcome);
    return edits.flatMap(({ at, byName, action, changes }, index): HistoryLine[] => {
      // 이력은 뒤의 것만 남아 앞이 잘릴 수 있으므로 판 번호는 뒤에서 센다.
      const version = outcome.version - (edits.length - 1 - index);
      if (savedVersions.has(`${outcome.id}:${version}`)) return [];
      if (told.has(`${outcome.id}:${action === "create" ? action : changes?.stage?.to}`)) return [];
      const shown = Object.entries(changes ?? {}).filter(([field]) => !HIDDEN_FIELDS.has(field) && (seesMemo || !PRIVATE_FIELDS.has(field)));
      return [
        { kind: "outcome", id: `${outcome.id}#${index}`, at: new Date(at), byName, outcomeId: outcome.id, action, changes: Object.fromEntries(shown), canUndo: false },
      ];
    });
  });
  return [...fileLines, ...editLines];
}

type DocSources = NonNullable<JourneyHistoryRequest["docs"]>;

/** 세어야 하는 서류. 공고에서 목록을 알 수 없으면 비어 있다. */
async function countedDocs(company: JourneyCustomer, bucketKey: string, { read, now, isDayOff }: DocSources) {
  const [bucket] = await read.buckets([bucketKey]);
  if (!bucket) return [];
  const [found] = await loadPolicyDocs([{ company, bucket }], read, now, isDayOff);
  return found.items.filter((doc) => doc.counted && doc.docKey !== UNLISTED_DOC.docKey);
}

/** 서류 표시는 한 사람이 하루에 누른 것을 한 줄로 묶는다. */
export async function docLines(
  company: JourneyCustomer,
  bucketKey: string,
  rows: readonly DocMarkRow[],
  sources: DocSources | undefined,
): Promise<HistoryLine[]> {
  const marks = mergeDocMarks([company], rows)
    .filter(({ state }) => state === "ready" || state === "skip")
    .map((mark) => ({ ...mark, day: kstDateKey(mark.updatedAt) }));
  if (marks.length === 0) return [];
  const listed = sources ? await countedDocs(company, bucketKey, sources) : [];
  const listedKeys = new Set(listed.map((doc) => doc.docKey));
  const counted = listed.length > 0 ? marks.filter((mark) => listedKeys.has(mark.docKey)) : marks;
  // 표시 없이도 업체 첨부로 이미 갖춘 서류.
  const held = listed.filter((doc) => doc.state === "have").map((doc) => doc.docKey);

  const groups = new Map<string, typeof counted>();
  for (const mark of counted) {
    const id = `docs:${mark.day}:${mark.updatedBy}`;
    groups.set(id, [...(groups.get(id) ?? []), mark]);
  }
  return [...groups].map(([id, group]): HistoryLine => {
    const { day, updatedAt, updatedBy } = group.reduce((last, mark) => (last.updatedAt < mark.updatedAt ? mark : last));
    const ready = counted.filter((mark) => mark.day <= day).map((mark) => mark.docKey);
    return { kind: "docs", id, at: updatedAt, byName: updatedBy, total: listed.length || null, done: new Set([...held, ...ready]).size, canUndo: false };
  });
}

const statusAfter = (changes: unknown): string | undefined => {
  const status = (changes as { after?: { status?: unknown } } | null)?.after?.status;
  return typeof status === "string" ? status : undefined;
};

/** 업무 현황의 단계 메모와 변경. 바꾼 상태도 보일 글도 없는 기록은 빈 줄이라 뺀다. */
export function workLines(work: readonly WorkRecordRow[], tracks: readonly { id: string; stepGroups: unknown }[], seesMemo: boolean): HistoryLine[] {
  const labels = new Map(
    tracks.map(({ id, stepGroups }) => {
      const groups: StepGroup[] = Array.isArray(stepGroups) ? stepGroups : [];
      // 저장에 식별자가 없는 옛 단계는 ERP 가 읽을 때 붙이는 것과 같은 식별자로 찾는다.
      return [id, new Map(ensureStepIds(groups).groups.flatMap((group) => group.steps.map((step) => [step.id, step.label] as const)))];
    }),
  );
  return work.flatMap(({ id, trackId, stepId, createdAt, authorName, kind, noteKind, body, changes }): HistoryLine[] => {
    const status = statusAfter(changes);
    const shownBody = seesMemo ? body : "";
    if (status === undefined && !shownBody) return [];
    return [
      {
        kind: "work",
        id,
        at: createdAt,
        byName: authorName,
        step: labels.get(trackId)?.get(stepId) ?? "",
        ...(status !== undefined && { status }),
        recordKind: kind,
        noteKind,
        ...(shownBody ? { body: shownBody } : {}),
        canUndo: false,
      },
    ];
  });
}
