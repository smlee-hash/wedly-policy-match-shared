"use client";

import type { ReactNode } from "react";
import { MyKpi } from "./owner/MyKpi";
import type { WorkView } from "./screen-types";

/** `board` 는 앱이 주는 관리자 구역. 있으면 그것만 그린다. */
export function OwnerTab({ view, board }: { view: WorkView; board?: ReactNode }) {
  if (board) return <>{board}</>;
  const read = view.endpoints.kpi?.read;
  return read ? <MyKpi view={view} read={read} /> : null;
}
