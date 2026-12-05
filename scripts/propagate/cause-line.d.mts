// scripts/propagate/cause-line.mjs 의 타입 — `npm run typecheck` 가 시험 파일을 검사할 수 있게.
// (왜 `.d.mts` 를 따로 두는지는 watch-deploy.d.mts 머리주석과 같다 — 구현은 `.mjs` 한 곳뿐이다.)

/** 로그 글에서 「실제 오류 문장」 한 줄을 고른다(400자 이내, 없으면 빈 문자열) */
export declare function causeLine(text: string): string;

/** 보통 파일의 끝 `maxBytes`(기본 64KB)만 글로 읽는다. 보통 파일이 아니거나 못 읽으면 빈 문자열 */
export declare function readTail(file: string, maxBytes?: number): string;
