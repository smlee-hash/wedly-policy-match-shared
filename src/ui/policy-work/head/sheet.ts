// 「엑셀 내려받기」 — 지금 보이는 목록을 표 한 장으로 만든다. 연락처 · 금액은 넣지 않는다.
import { SUPPORT_TYPE_LABEL } from "../../../engine/support-type";
import { kstDateKey } from "../../../serve/policy-deadline/kst";
import type { DeadlineSheet } from "../../policy-deadline/endpoints";
import { dutyText } from "../duty-text";
import type { WorkView } from "../screen-types";
import { companyRows, policyRows, seeksCompanies } from "../work-rows";

/** 판정이 끝나기 전의 0은 「없다」가 아니다. */
const CHECKING = "확인 중";

export function workSheet(view: WorkView): DeadlineSheet {
  const { index, state, signals, today } = view;
  const day = kstDateKey(new Date());
  if (state.tab === "policy") {
    return {
      fileName: `정책_${day}.xlsx`,
      sheetName: "정책",
      headers: ["정책", "분야", "신청 마감", "맞는 곳", "안내함", "신청하기로 함", "신청함", "결과 나옴"],
      body: policyRows(index, state, today).flatMap((group) =>
        group.rows.map(({ policy, reach, reading }) => [
          policy.title,
          policy.supportType ? SUPPORT_TYPE_LABEL[policy.supportType] : policy.category,
          // 접수 목록에서 빠진 정책은 마감일을 모른다. 「상시 접수」로 적지 않는다.
          policy.applyEnd ?? (policy.gone ? "" : "상시 접수"),
          reach.all === 0 && (reading > 0 || seeksCompanies(index, policy.bucketKey)) ? CHECKING : reach.all,
          reach.told,
          reach.yes,
          reach.sent,
          reach.result,
        ]),
      ),
    };
  }
  return {
    fileName: `고객사_${day}.xlsx`,
    sheetName: "고객사",
    headers: ["고객사", "담당", "지역", "업종", "다음 할 일", "기한", "맞는 정책", "안내할 것"],
    body: companyRows(index, state, signals).map(({ company, next, unread, fits, toGuide }) => {
      const checking = fits === 0 && company.checking;
      return [
        company.companyName,
        company.owner,
        company.region ?? "",
        company.industry ?? "",
        next ? dutyText(next).title : unread ? "할 일을 읽지 못함" : "",
        next?.dueOn ?? "",
        checking ? CHECKING : fits,
        checking ? CHECKING : toGuide,
      ];
    }),
  };
}
