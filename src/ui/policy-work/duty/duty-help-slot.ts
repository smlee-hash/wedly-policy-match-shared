// 할 일마다의 도움(말할 것 · 받을 것 · 할 것) 자리. 실제 글은 합칠 때 잇는다. 빈 목록이면 화면은 아무것도 그리지 않는다.
export const dutyHelp: (kind: string) => readonly { label: string; text: string }[] = () => [];
