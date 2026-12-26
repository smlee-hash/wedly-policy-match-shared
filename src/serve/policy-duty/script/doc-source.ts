// 서류를 떼는 곳. 고객이 어디서 받는지 몰라 다시 묻는 일을 줄인다.
const PLACES: readonly (readonly [words: readonly string[], place: string])[] = [
  [["지방세"], "위택스 누리집"],
  [["4대보험", "4대사회보험"], "4대사회보험 정보연계센터 누리집"],
  [["중소기업확인서", "소기업확인서", "소상공인확인서"], "중소기업현황정보시스템 누리집"],
  [["등기부", "등기사항"], "인터넷등기소 누리집"],
  [["고용보험"], "고용·산재보험 토탈서비스 누리집"],
  [["주민등록"], "정부24 누리집"],
  [["부가가치세", "부가세", "국세", "소득금액증명", "사업자등록증명", "표준재무제표"], "국세청 홈택스 누리집"],
  [["재무제표"], "거래하시는 세무사무소"],
];

/** 위에서부터 먼저 맞는 곳. 모르면 null. */
export function docSourceOf(name: string): string | null {
  const plain = name.replace(/\s/g, "");
  return PLACES.find(([words]) => words.some((word) => plain.includes(word)))?.[1] ?? null;
}
