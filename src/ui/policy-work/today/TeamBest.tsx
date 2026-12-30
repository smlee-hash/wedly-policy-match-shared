"use client";

// 우리 팀 화면의 맨 위 — 관리가 가장 잘 되는 사람, 성과가 가장 좋은 사람, 둘 다 함께 낮은 사람.
import type { ReactNode } from "react";
import { RiAlarmWarningLine, RiTrophyLine, RiUserHeartLine } from "@remixicon/react";
import { cx } from "@wedly/ui-shared/design/cx";
import { FOCUS, type KitIcon, Panel, Sheet } from "../kit";
import type { TeamBest as Best, TeamPerson, Top } from "./team-people";
import { unbroken, wonText } from "./today-text";
import type { TeamMoney } from "./use-team";

/** 같은 값인 사람이 많아도 이름은 둘까지만 적는다. */
const NAMES = 2;

const listed = (names: readonly string[]): string => names.join(", ");
const shortly = (people: readonly TeamPerson[]): string => {
  const rest = people.length - NAMES;
  return `${listed(people.slice(0, NAMES).map(({ name }) => name))}${rest > 0 ? ` 외 ${rest}명` : ""}`;
};

const CANNOT = "아직 비교할 수 없습니다";
const TOO_FEW = "비교할 수 있는 컨설턴트가 두 명이 안 됩니다.";

/** 이름이 있으면 누를 수 있게, 없으면 `none` 을 적는다. */
interface Told {
  who: TeamPerson[];
  none?: string;
  text: string;
}

function careTold({ care }: Best): Told {
  if (!care) return { who: [], none: CANNOT, text: `통화·문자 기록으로 ${TOO_FEW}` };
  if (care.same) return { who: [], none: "모두 같습니다", text: "고객이 관리되고 있는 비율이 모두 같습니다." };
  const { kept, lost, unknown } = care.first[0].care ?? { kept: 0, lost: 0, unknown: 0 };
  const share = `${Math.round((kept / Math.max(kept + lost, 1)) * 100)}%`;
  if (care.first.length > 1) return { who: care.first, text: `저마다 고객의 ${share}가 관리되고 있습니다.` };
  return { who: care.first, text: `${unknown > 0 ? "연락 기록이 있는 고객" : "고객"} ${kept + lost}곳 가운데 ${kept}곳(${share})이 관리되고 있습니다.` };
}

function resultTold({ result }: Best, { fees, rates }: TeamMoney): Told {
  if (!result) {
    if (!fees) return { who: [], none: "아직 모릅니다", text: "입금 기록을 아직 읽지 못했습니다." };
    if (fees.total === 0) return { who: [], none: "아직 없습니다", text: "이번 달에 받은 성공보수가 아직 없습니다." };
    return { who: [], none: CANNOT, text: `받은 성공보수로 ${TOO_FEW}` };
  }
  if (result.same) return { who: [], none: "모두 같습니다", text: result.by === "paid" ? "이번 달에 받은 성공보수가 모두 같습니다." : "성공보수를 받은 비율이 모두 같습니다." };
  const [first] = result.first;
  if (result.by === "paid") return { who: result.first, text: `이번 달에 성공보수 ${unbroken(wonText(first.paid ?? 0))}을 받았습니다.` };
  const rate = rates?.get(first.name);
  return { who: result.first, text: `이번 달에 받은 성공보수가 아직 없어, 받을 차례가 된 고객 ${rate?.d ?? 0}곳 가운데 ${rate?.n ?? 0}곳에서 받은 것으로 비교했습니다.` };
}

function lowTold({ both, care, result }: Best): Told {
  if (!care || !result) return { who: [], none: CANNOT, text: `관리와 성과를 모두 ${TOO_FEW}` };
  if (both.length > 0) {
    const [low] = both;
    const lost = `관리 안 되는 고객 ${low.care?.lost ?? 0}곳`;
    return { who: both, text: `${both.length > 1 ? `저마다 ${lost}` : lost} · 관리 ${care.of}명 중 ${care.rank.get(low.name)}위 · 성과 ${result.of}명 중 ${result.rank.get(low.name)}위` };
  }
  const lowest = (name: string, top: Top): string => (top.same ? `${name}는 모두 같습니다.` : `${name}가 가장 낮은 사람은 ${shortly(top.last)}입니다.`);
  return { who: [], none: "둘 다 낮은 사람은 없습니다", text: `${lowest("관리", care)} ${lowest("성과", result)}` };
}

export function TeamBest({ best, money, onOpen }: { best: Best; money: TeamMoney; onOpen: (name: string) => void }) {
  const { noRecord, few } = best;
  return (
    <Panel title="우리 팀 한눈에" note="이름을 누르면 그 사람의 할 일을 볼 수 있습니다." flat>
      <div className="grid gap-2.5 md:grid-cols-3">
        <Card icon={RiUserHeartLine} title="관리가 가장 잘 되는 사람" told={careTold(best)} onOpen={onOpen} />
        <Card icon={RiTrophyLine} title="성과가 가장 좋은 사람" told={resultTold(best, money)} onOpen={onOpen} />
        <Card icon={RiAlarmWarningLine} title="관리와 성과가 함께 낮은 사람" told={lowTold(best)} warn onOpen={onOpen} />
      </div>
      {(noRecord.length > 0 || few.length > 0) && (
        <div className="flex flex-col gap-0.5 break-keep px-1.5 pb-1 text-body-2-regular text-text-secondary">
          {noRecord.length > 0 && <p>{`통화·문자 기록이 모이지 않아 관리 순위에서 뺀 사람: ${listed(noRecord)}`}</p>}
          {few.length > 0 && <p>{`고객이 적어 관리 순위에서 뺀 사람: ${listed(few)}`}</p>}
        </div>
      )}
    </Panel>
  );
}

function Card({ icon: Icon, title, told: { who, none, text }, warn = false, onOpen }: { icon: KitIcon; title: string; told: Told; warn?: boolean; onOpen: (name: string) => void }) {
  const rest = who.length - NAMES;
  return (
    <Sheet>
      <h4 className="flex items-center gap-2 text-body-medium text-text-secondary">
        <span aria-hidden className={cx("inline-flex shrink-0 rounded-md p-1.5", warn ? "bg-status-rose-background text-status-rose-text" : "bg-stat-card-icon-background text-accent-600")}>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 break-keep">{title}</span>
      </h4>
      <p className="mt-2.5 flex flex-wrap items-baseline gap-x-2 break-keep text-title-1-semibold tracking-tight text-text-primary">
        {who.slice(0, NAMES).map(({ name }) => (
          <Name key={name} name={name} onOpen={onOpen}>
            {name}
          </Name>
        ))}
        {rest > 0 && <span className="text-body-medium text-text-secondary">{`외 ${rest}명`}</span>}
        {who.length === 0 && <span className="text-headline-semibold text-text-secondary">{none}</span>}
      </p>
      <p className="mt-1 break-keep text-body-regular text-text-secondary">{text}</p>
    </Sheet>
  );
}

/** 누르면 그 사람의 할 일로 가는 이름. */
export function Name({ name, className, onOpen, children }: { name: string; className?: string; onOpen: (name: string) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={name ? `${name} 할 일 보기` : "담당 없는 할 일 보기"}
      onClick={() => onOpen(name)}
      className={cx("min-w-0 break-keep rounded-md text-left underline-offset-4 transition-colors duration-150 hover:text-accent-600 hover:underline max-sm:min-h-10", FOCUS, className)}
    >
      {children}
    </button>
  );
}
