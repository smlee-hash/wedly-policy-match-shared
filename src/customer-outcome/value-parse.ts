/**
 * 고객 성과 판정이 쓰는 값 풀기 두 개 — ERP src/lib/policy-track/auto-sojt.ts(toDateKey)·ensure-default.ts(toTierArray)를 글자 그대로 옮겼다.
 * ERP 원본은 다른 화면이 계속 쓴다. 두 판이 갈라지면 ERP value-parse-parity 시험이 빌드를 막는다.
 */

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** 날짜 글자에서 "YYYY-MM-DD" 만 뽑는다. 그 모양으로 시작하지 않으면 null(지어내지 않는다). */
export function toDateKey(v: unknown): string | null {
  const s = text(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const key = `${m[1]}-${m[2]}-${m[3]}`;
  // 2026-13-45 같은 없는 날짜를 걸러낸다.
  const d = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== key) return null;
  return key;
}

/** 계약정보 차수 값(글자·배열·{ tiers } 모양)을 배열로 푼다. 못 풀면 빈 배열. */
export function toTierArray(raw: unknown): unknown[] {
  let v: unknown = raw;
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return [];
    try {
      v = JSON.parse(s);
    } catch {
      return [];
    }
  }
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    // 보관함 값은 { fields, tiers } 모양으로도 저장된다 — 그 안의 tiers 만 본다.
    if ("tiers" in o) {
      const t = o.tiers;
      if (Array.isArray(t)) return t;
      if (typeof t === "string") return toTierArray(t);   // 글자로 한 번 더 감싼 경우
      return [];
    }
    return [o];
  }
  return [];
}
