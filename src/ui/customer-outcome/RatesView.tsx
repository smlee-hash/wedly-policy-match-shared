"use client";

/**
 * 성공보수 기본 요율(NO.722) — 계약서 서명 시점(lateFrom 앞·뒤)별 두 줄. 고객별 합의 요율·기존 정산정보 수수료율이 먼저다.
 */
import { useEffect, useState } from "react";
import { IoCalculator } from "react-icons/io5";
import { Card } from "./Card";
import { StatusBox } from "@wedly/ui-shared/ui";
import type { ToastTone } from "@wedly/ui-shared/ui";
import { BUCKET_LABEL, FEE_BUCKETS, type FeeBucket, type FeeRateDefaults } from "../../customer-outcome/judgment";
import type { DashboardData } from "../../customer-outcome/types";
import { blueThClass, bodyTdClass, inputClass, primaryButtonClass } from "./parts";

interface Props {
  /** 기본 요율 저장 주소(PUT). */
  endpoint: string;
  data: DashboardData;
  onSaved: (rates: FeeRateDefaults) => void;
  onToast: (message: string, tone?: ToastTone) => void;
  /** 보기 권한만 있는 직원(NO.764) — 요율 칸을 끄고 저장 단추를 그리지 않는다. 저장 통로도 관리자 문에서 막힌다. */
  readOnly?: boolean;
}

type Tier = "early" | "late";
type Draft = Record<Tier, Record<FeeBucket, string>>;

function draftOf(rates: FeeRateDefaults): Draft {
  const row = (t: Tier) => Object.fromEntries(FEE_BUCKETS.map((b) => [b, String(rates[t][b] ?? 0)])) as Record<FeeBucket, string>;
  return { early: row("early"), late: row("late") };
}

/** 2026-06-04 → 2026-06-03 */
function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default function RatesView({ endpoint, data, onSaved, onToast, readOnly = false }: Props) {
  const { defaults, defaultsMeta } = data;
  const [draft, setDraft] = useState<Draft>(() => draftOf(defaults));
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(draftOf(defaults)), [defaults]);

  const tiers: Array<{ tier: Tier; title: string; sub: string }> = [
    { tier: "early", title: `${dayBefore(defaults.lateFrom)} 이전 서명(판1·판2·판3 앞쪽)`, sub: "제4조: 정책자금 또는 무상지원금 3%" },
    {
      tier: "late",
      title: `${defaults.lateFrom} 이후 서명`,
      sub: "제4조: 정책자금 3%(집행액) · 무상지원금 30%(입금액) · 공공조달 낙찰 1% · 유동화·투자는 별도 보수 없음",
    },
  ];

  async function save() {
    if (readOnly) return;
    const table = (t: Tier) => {
      const out = {} as Record<FeeBucket, number>;
      for (const b of FEE_BUCKETS) {
        // 빈 칸은 시안처럼 0%로 저장한다. 숫자가 아닌 값은 0%로 바꾸지 않고 막는다(잘못 친 값이 0%로 저장되지 않게).
        const n = Number(draft[t][b].trim());
        if (!Number.isFinite(n) || n < 0 || n > 100) return null;
        out[b] = n;
      }
      return out;
    };
    const early = table("early");
    const late = table("late");
    if (!early || !late) {
      onToast("요율은 0~100 사이 숫자로 넣어 주세요", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lateFrom: defaults.lateFrom, early, late }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        onToast(json?.error?.message ?? "저장하지 못했습니다. 잠시 뒤 다시 해 주세요.", "error");
        return;
      }
      onSaved(json.data as FeeRateDefaults);
    } catch {
      onToast("저장하지 못했습니다. 인터넷 연결을 확인해 주세요.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="none">
      <div className="border-b border-wedly-bd bg-wedly-bg-page/60 px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-wedly-accent text-white shadow-sm" aria-hidden="true">
            <IoCalculator className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-wedly-section font-semibold text-wedly-t1">성공보수 기본 요율(계약서 서명 시점별)</h2>
            <p className="mt-1 text-wedly-sub text-wedly-t2 break-keep">
              고객 옆 창에서 그 고객과 따로 합의한 요율을 넣으면 그 값이 먼저 쓰입니다. 그다음은 기존 정산정보에 적힌 수수료율, 그다음이 아래 기본 요율입니다. 성공보수는 부가세 별도로 보입니다.
            </p>
          </div>
        </div>
        {defaultsMeta.broken && (
          <StatusBox tone="warning" title="기본 요율 설정 확인 필요" className="mt-3">
            저장된 요율을 읽지 못해 계약서 기본값으로 계산하고 있습니다.{" "}
            {readOnly ? "관리자가 값을 확인해 다시 저장해야 합니다." : "값을 확인하고 다시 저장해 주세요."}
          </StatusBox>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse">
          <thead className="bg-wedly-accent text-wedly-tablehead text-white">
            <tr>
              <th className={blueThClass}>계약서 서명 시점</th>
              {FEE_BUCKETS.map((b) => (
                <th key={b} className={blueThClass}>
                  {BUCKET_LABEL[b]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tiers.map(({ tier, title, sub }) => (
              <tr key={tier} className="even:bg-wedly-bg-page/45">
                <td className={`${bodyTdClass} max-w-[340px] break-keep`}>
                  <b className="font-semibold text-wedly-t1">{title}</b>
                  <div className="mt-0.5 text-wedly-hint text-wedly-t2">{sub}</div>
                </td>
                {FEE_BUCKETS.map((b) => (
                  <td key={b} className={bodyTdClass}>
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <input
                        inputMode="decimal"
                        aria-label={`${title} ${BUCKET_LABEL[b]} 요율`}
                        className={`${inputClass} w-16 tabular-nums`}
                        value={draft[tier][b]}
                        disabled={readOnly}
                        onChange={(e) => setDraft((d) => ({ ...d, [tier]: { ...d[tier], [b]: e.target.value } }))}
                      />
                      <span className="text-wedly-t2">%</span>
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3 border-t border-wedly-bd bg-wedly-bg-page/60 px-5 py-3.5">
        {defaultsMeta.saved && defaultsMeta.updatedAt && (
          <span className="text-wedly-hint tabular-nums text-wedly-t2">
            마지막 저장 {defaultsMeta.updatedAt.slice(0, 10)}
            {defaultsMeta.updatedByName ? ` · ${defaultsMeta.updatedByName}` : ""}
          </span>
        )}
        <span className="flex-1" />
        {!readOnly && (
          <button type="button" className={primaryButtonClass} disabled={saving} onClick={() => void save()}>
            저장
          </button>
        )}
      </div>
    </Card>
  );
}
