// 출처가 준 원 응답(raw)에만 있는 글 — 지원내용·선정기준·구비서류·신청방법·문의처·신청 사이트.
//
// 보조금24·K-스타트업은 「얼마를 어떻게 주는지」를 요약이 아니라 자기 칸에 따로 준다. 그 칸은 저장은 되지만
// 아무도 읽지 않아 한도·금리·준비 서류가 비어 보였다(NO.1075 — 열린 보조금24 2,905건 모두 지원내용이 있었다).
// 화면(announcement-detail)·저장(한도 읽기)·AI 정리가 같은 칸을 보게 여기 한 곳에서 읽는다.
import { dropHtmlTags } from "../engine/required-docs";

/** 출처마다 이름이 다른 칸 — 앞에서부터 처음 채워진 것을 쓴다. */
const KEYS = {
  benefit: ["지원내용", "support_ctnt"],
  criteria: ["선정기준", "eval_method"],
  documents: ["구비서류"],
  applyMethod: ["reqstMthPapersCn", "applyMethod"], // 기업마당 · 고용24
  contact: ["refrncNm"], // 기업마당
  applySite: ["rceptEngnHmpgUrl", "applyUrl", "온라인신청사이트URL", "aply_mthd_onli_rcpt_istc"],
} as const;

/** K-스타트업은 신청 방법이 칸마다 나뉘어 온다. */
const KSTARTUP_APPLY = [
  ["온라인", "aply_mthd_onli_rcpt_istc"],
  ["이메일", "aply_mthd_eml_rcpt_istc"],
  ["방문", "aply_mthd_vst_rcpt_istc"],
  ["우편", "aply_mthd_pssr_rcpt_istc"],
  ["팩스", "aply_mthd_fax_rcpt_istc"],
  ["기타", "aply_mthd_etc_istc"],
] as const;

/** 보조금24 신청방법의 정해진 낱말. 「직접입력」은 방법이 아니라 입력 양식의 흔적이라 뺀다. */
const GOV24_APPLY: Record<string, string> = {
  정부24온라인신청: "정부24 온라인 신청",
  "기타 온라인신청": "온라인 신청",
  방문신청: "방문 신청",
  신청불필요: "신청 불필요",
  직접입력: "",
};

export type RawDetail = {
  benefit: string;
  criteria: string;
  documents: string;
  applyMethod: string;
  contact: string;
  applySiteUrl: string;
};

function decodeEntities(v: string): string {
  return v
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, "&");
}

/** 원 응답에는 HTML 이 섞여 있다 — 화면에 그대로 뿌리지 않게 글자만 남긴다. */
export function stripTags(v: string): string {
  return decodeEntities(v.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** 줄은 살리고 꾸밈(HTML)만 걷는다 — 지원내용은 줄마다 항목이 나뉘어 있다. 「매출 < 1억」의 부등호는 남긴다. */
function cleanLines(value: string): string {
  return dropHtmlTags(value.replace(/<br\s*\/?>/gi, "\n"))
    .replace(/</g, "&lt;")
    .split(/\r\n?|\n/)
    .map(stripTags)
    .filter(Boolean)
    .join("\n");
}

/** raw 는 출처마다 겉모양이 다르다 — 맨 위와 한 겹 안쪽까지만 찾는다(깊이 무한 탐색은 안 한다). clean 은 찾은 글을 다듬는 방법(기본은 한 줄로). */
export function pickRaw(raw: unknown, keys: readonly string[], clean: (v: string) => string = stripTags): string {
  const read = (o: unknown): string => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return "";
    const bag = o as Record<string, unknown>;
    for (const k of keys) {
      const v = bag[k];
      if (typeof v === "string" && v.trim()) return clean(v);
    }
    return "";
  };
  const top = read(raw);
  if (top) return top;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const v of Object.values(raw as Record<string, unknown>)) {
      const inner = read(v);
      if (inner) return inner;
    }
  }
  return "";
}

// 칸 전체가 주소면 그대로(물음표 뒤 한글도 주소다), 글 속 주소면 한글·괄호 앞까지만.
const URL_ONLY = /^(?:https?:\/\/|www\.)[^\s/?#가-힣()]+(?:[/?#][^\s|,;"'<>]*)?$/i;
const URL_IN_TEXT = /(?:https?:\/\/|www\.)[^\s|,;"'<>()（）[\]」』가-힣]+/i;

/** 글에서 처음 나오는 http(s) 주소. 「www.」로 시작하면 https 를 붙인다. 없으면 "" — 다른 방식의 주소는 누를 수 있게 내보내지 않는다. */
function webUrlOf(value: string): string {
  const found = (URL_ONLY.test(value) ? value : (URL_IN_TEXT.exec(value)?.[0] ?? "")).replace(/[.:·]+$/, "");
  return /^www\./i.test(found) ? `https://${found}` : found;
}

/** 「0442016908」처럼 붙여 적은 번호만 끊어 적는다. */
const phoneOf = (v: string): string => v.replace(/^(02|0\d{2})(\d{3,4})(\d{4})$/, "$1-$2-$3");

const barParts = (v: string): string[] => v.split("||").map((part) => part.trim()).filter(Boolean);

function gov24Apply(raw: unknown): string {
  return barParts(pickRaw(raw, ["신청방법"])).map((part) => GOV24_APPLY[part] ?? part).filter(Boolean).join(", ");
}

function kstartupApply(raw: unknown): string {
  return KSTARTUP_APPLY.flatMap(([label, key]) => {
    const value = pickRaw(raw, [key], cleanLines);
    return value ? [`${label}: ${value}`] : [];
  }).join("\n");
}

/** 「부서/번호||부서/번호」 — 번호 자리가 「-」뿐이면 부서만 남긴다. */
function gov24Contact(raw: unknown): string {
  return barParts(pickRaw(raw, ["문의처"]))
    .map((part) => {
      const cut = part.lastIndexOf("/");
      return cut < 0 ? part : `${part.slice(0, cut)} ${phoneOf(part.slice(cut + 1).trim()).replace(/^-+$/, "")}`.trim();
    })
    .join("\n");
}

function kstartupContact(raw: unknown): string {
  return [pickRaw(raw, ["biz_prch_dprt_nm"]), phoneOf(pickRaw(raw, ["prch_cnpl_no"]))].filter(Boolean).join(" ");
}

/** 원 응답에서 읽은 글. 없는 칸은 빈 글로 두고 지어내지 않는다. */
export function rawDetailOf(raw: unknown): RawDetail {
  return {
    benefit: pickRaw(raw, KEYS.benefit, cleanLines),
    criteria: pickRaw(raw, KEYS.criteria, cleanLines),
    documents: pickRaw(raw, KEYS.documents, cleanLines),
    applyMethod: pickRaw(raw, KEYS.applyMethod) || gov24Apply(raw) || kstartupApply(raw),
    contact: pickRaw(raw, KEYS.contact) || gov24Contact(raw) || kstartupContact(raw),
    applySiteUrl: webUrlOf(pickRaw(raw, KEYS.applySite)),
  };
}
