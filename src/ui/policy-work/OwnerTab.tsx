"use client";

import type { ReactNode } from "react";
import { NewcomerEffect } from "../policy-case";
import { sectionCardClass } from "../policy-deadline/classes";
import { MyKpi } from "./owner/MyKpi";
import { OwnerTable } from "./owner/OwnerTable";
import type { WorkView } from "./screen-types";

/** `board` 는 앱이 주는 관리자 구역. 있으면 내 성과 대신 그리고, 관리자에게는 그 위에 담당자별 성과 표를 둔다. */
export function OwnerTab({ view, board }: { view: WorkView; board?: ReactNode }) {
  const read = view.endpoints.kpi?.read;
  const table = board ? (
    <>
      {view.viewer.manager && read && <OwnerTable view={view} read={read} />}
      {board}
    </>
  ) : (
    read && <MyKpi view={view} read={read} />
  );
  const newcomer = view.viewer.manager ? view.endpoints.newcomer : undefined;
  return (
    <>
      {table}
      {newcomer && (
        // 볼 권한이 없으면 조각이 아무것도 그리지 않아 카드도 사라진다.
        <div className={sectionCardClass("none", "p-4 empty:hidden")}>
          <NewcomerEffect endpoint={newcomer} />
        </div>
      )}
    </>
  );
}
