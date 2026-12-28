/**
 * 할 일 기한 한 벌(NO.1092). 다른 파일에 숫자를 적지 않는다 — 화면에 적힌 기한과 실제 기한이 어긋난다.
 * `…Workdays` 는 쉬는 날을 뺀 날수, `…Days` 는 달력 날수다.
 */
export const DUTY_LIMITS = {
  /** 이 시각(KST) 뒤에 배정된 고객의 첫 연락은 다음 근무일이다. */
  lateAssignHour: 17,
  /** 받을 자료: 생긴 날부터, 그리고 접수 마감 며칠 전까지 — 둘 가운데 이른 날. */
  materialWorkdays: 5,
  materialBeforeCloseWorkdays: 7,
  /** 신청: 접수 마감 며칠 전까지. 마감이 없으면 정한 날부터. */
  applyBeforeCloseWorkdays: 3,
  applyOpenWorkdays: 5,
  answerWorkdays: 3,
  /** 날짜를 말하지 않은 약속은 말한 날부터 이만큼 안에 날짜를 정한다. */
  setDateWorkdays: 5,
  /** 고객이 때를 모른다고 하면 이만큼 뒤를 약속 날짜로 적는다. */
  unknownDateWorkdays: 20,
  /** 다음 일정 없이 고객과 주고받은 지 이만큼 지나면 연락이 끊긴 고객이다(2026-12-28 대표 결정). */
  silentDays: 7,
  /** 고객과 정하지 않고 우리가 미룬 날은 마지막으로 주고받은 날부터 이만큼까지만 일정으로 본다. */
  delayMaxDays: 14,
  /** 시작한 지 이만큼 지났는데 연결된 연락이 없으면 새 배정이 아니라 밀린 첫 연락이다. */
  neverLinkedWorkdays: 20,
  /** 신청 → 결과, 선정 → 약정 · 보증, 약정 · 보증 → 수령. */
  resultDays: 14,
  invoiceWorkdays: 1,
  /** 청구에 기한이 적혀 있지 않을 때. */
  paidDays: 7,
  proofWorkdays: 5,
  /** 빠진 날짜 · 계약 정보 · 계획 · 통화 내용을 채우는 기한. */
  fillWorkdays: 3,
  /** 이 날수보다 오래된 통화의 내용은 적어 달라고 하지 않는다. */
  callDays: 30,
  /** 끝난 고객 · 더 신청할 정책이 없는 고객을 다시 보는 간격. */
  nextChanceDays: 60,
  /** 「처리함」을 눌렀는데 그대로면 다시 뜨는 날. */
  againWorkdays: 3,
  /** 「안 함」으로 정한 일을 다시 묻는 날. 영영 숨기지는 않는다. */
  droppedWorkdays: 20,
  /** 이미 지난 안부 연락 · 채우기를 이 날수에 나눠 보인다. 하루에 적어도 `spreadMin` 건. */
  spreadWorkdays: 20,
  spreadMin: 3,
  /** 「가장 먼저」에 담당마다 두는 일의 수. 넘친 일이 「오늘 안에」로 가야 연락 끊긴 고객이 아래로 밀리지 않는다. */
  firstMax: 5,
  /** 마감이 이만큼 남으면 「가장 먼저」에 들고, 뒤의 값부터는 빨간 꼬리표다. */
  nearCloseDays: 10,
  lateCloseDays: 3,
  /** 부탁한 답과 서류를 받기로 하는 날 — 「모레까지 보내 주세요」. */
  askWorkdays: 2,
  /** 서류 받는 데 걸리는 날을 모를 때 넉넉히 잡는 날수. */
  docsWorkdays: 5,
  /** 강사에게 물은 뒤 답이 왔는지 보는 날. */
  coachAnswerWorkdays: 2,
} as const;
