// 「오늘 할 일」의 선 그림 한 벌. 뜻은 늘 옆 글자가 말하므로 읽기 도구에는 숨긴다.
import type { TodayTone } from "./today-look";
import { TONE_LOOK } from "./today-look";

const PHONE = "M5 4h4l1.6 4.4-2.3 1.5a12 12 0 0 0 5.8 5.8l1.5-2.3L20 15v4a1.6 1.6 0 0 1-1.7 1.6A15.4 15.4 0 0 1 3.4 5.7 1.6 1.6 0 0 1 5 4z";

const PATHS = {
  sms: ["M4 5.5h16v11H10l-4 3.5v-3.5H4z", "M8 9.5h8M8 12.5h5"],
  call: [PHONE],
  docs: ["M7 3h7l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19.5V4.5A1.5 1.5 0 0 1 7 3z", "M14 3v5h5M9.5 13h6M9.5 16.5h4"],
  apply: ["M20.5 3.5 3.5 10.2l6.3 2.6 2.7 6.7z", "m9.8 12.8 5-4.6"],
  result: ["M12 3 4.5 6v5.5c0 4.6 3.1 7.9 7.5 9.5 4.4-1.6 7.5-4.9 7.5-9.5V6z", "m8.8 11.9 2.3 2.3 4.2-4.5"],
  recv: ["M4 10h16M5.5 10v8M10 10v8M14 10v8M18.5 10v8M3.5 20.5h17M12 3.5 4 8v2h16V8z"],
  fee: ["M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z", "m7.8 9 1.9 6L12 9.5l2.3 5.5 1.9-6M7 12h10"],
  late: ["M20 12.5a8 8 0 1 1-16 0 8 8 0 0 1 16 0z", "M12 8v4.8l3 1.9M5 3.5 2.8 5.7M19 3.5l2.2 2.2"],
  rec: ["M4.5 5.5h15M4.5 10h15M4.5 14.5h9M4.5 19h6"],
  ok: ["m5 12.5 4.5 4.5L19 7.5"],
  no: ["M7 7l10 10M17 7 7 17"],
  think: [
    "M4.5 6.5A1.5 1.5 0 0 1 6 5h12a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 18 16h-6l-4.5 4v-4H6a1.5 1.5 0 0 1-1.5-1.5z",
    "M9 10.5h.01M12 10.5h.01M15 10.5h.01",
  ],
  clock: ["M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z", "M12 7.5V12l3 2"],
  missed: [PHONE, "m15 4 5 5M20 4l-5 5"],
  user: ["M15.8 8a3.8 3.8 0 1 1-7.6 0 3.8 3.8 0 0 1 7.6 0z", "M4.8 20c.8-3.7 3.6-5.6 7.2-5.6s6.4 1.9 7.2 5.6"],
  left: ["m14.5 6-6 6 6 6"],
  right: ["m9.5 6 6 6-6 6"],
  warn: ["M12 4 2.8 19.5h18.4z", "M12 10v4.5M12 17.2h.01"],
} as const;

export type TodayIconName = keyof typeof PATHS;

export function TodayIcon({ name, size = 18 }: { name: TodayIconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

const TILE = { sm: "h-5 w-5 rounded-md", md: "h-7 w-7 rounded-lg", lg: "h-9 w-9 rounded-[10px]" } as const;
const TILE_ICON = { sm: 14, md: 18, lg: 24 } as const;

/** 종류 색을 채운 네모 그림. `name` 을 주면 색은 그대로 두고 그림만 바꾼다(시각이 된 일). */
export function KindTile({ tone, name = tone, size = "md", className = "" }: { tone: TodayTone; name?: TodayIconName; size?: keyof typeof TILE; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${TILE[size]} ${TONE_LOOK[tone].tile} ${className}`}>
      <TodayIcon name={name} size={TILE_ICON[size]} />
    </span>
  );
}
