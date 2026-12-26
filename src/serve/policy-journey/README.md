# 정책 한 건의 단계와 기록

고객 × 정책 한 건(`ConsultingPolicyJourney`)의 단계를 읽고, 옮기고, 남기는 한 벌이다. 오늘 안내 · 관제실 · 새벽 맞춤 · 통합 화면이 모두 여기를 쓴다.

| 파일 | 하는 일 |
| --- | --- |
| `rules.ts` | 지금 어느 자리인가(`placeOf`), 고른 동작이 되는가와 남길 이동(`movesFor`). 순수 함수 |
| `fields.ts` | 이동마다 적고 비울 칸(`changeAfter`), 저장하기 전 값(`snapshotOf`). 순수 함수 |
| `write.ts` | 단계 줄 · 기록 줄 · 감사 기록을 함께 저장(`writeStageMoves`), 맞는 정책 목록에서 빠지고 들어온 기록(`writeGoneEvents`) |

`one-way.test.ts` 가 규칙 밖에서 단계 이름을 견주는 줄과 쓰기 함수 밖에서 저장하는 줄을 막는다.

## 단계 옮기기

```ts
const plan = movesFor({ ...row, reviewed }, { action: "decide", decision: "go" });
if (!plan.ok) throw new Error(plan.message);

const change = changeAfter(row, plan.moves, { at: now, by: user.name, reason });
await prisma.$transaction((tx) =>
  writeStageMoves(tx, [{ journey: row, moves: plan.moves, change }], { actor, at: now, stale: conflict }),
);
```

- 권한은 부르는 쪽이 먼저 확인한다. 이 폴더는 앱도 로그인도 모른다.
- `stale` 은 읽은 뒤 다른 사람이 먼저 바꿨을 때 던질 오류다. 거래 안에서 불러야 아무것도 남지 않는다.
- 단계 줄이 없는 정책은 `journey` 에 번호 없이 `NewJourney` 를 넣는다. 같은 줄이 먼저 생겼으면 `stale` 이다.

## 자리

| `placeOf` | 단계 줄의 값 |
| --- | --- |
| `found` · `guided` | 찾음 · 안내함 |
| `hold` · `go` | 고객 답이 「생각해 봄」 · 「신청하기로 함」 |
| `declined` | 「신청 안 함」. 접수하기 전에 끝낸 옛 줄도 여기다 |
| `applied` | 신청함 |
| `won` · `lost` | 선정 · 탈락이나 신청 뒤 포기 |
| `unknown` | 모르는 값. 셈에서 빼고 고치지 않는다 |

## 기록 줄(`ConsultingPolicyJourneyEvent`)

| `action` | 언제 |
| --- | --- |
| `guide` · `decide` · `apply` · `result` | 안내 · 고객 답 · 신청 · 결과 |
| `review` · `retry` | 돌아보기 · 담당자가 다시 도전하기로 함 |
| `reopen` · `rewind` · `undo` | 답을 다시 받음 · 앞 단계로 되돌림 · 방금 저장을 되돌림 |
| `delay` · `stuck` · `missed` | 다음에 볼 날만 바꿈 · 막힘 · 연락이 안 됨 |
| `settle` · `link` · `unlink` | 성과 줄에 맞춤 · 성과 줄을 이음 · 풂 |
| `gone` | 맞는 정책 목록에서 빠짐 · 다시 들어옴. 「찾음」인 줄은 남기지 않는다 |

- `note` 는 화면에 보일 한 줄이다. **고객 사정은 넣지 않는다.** 사람이 적은 글은 `memo` 에 넣고, 그 고객사 담당자와 관리자에게만 보인다.
- `at` 은 일이 일어난 때다. 통화에서 찾은 안내는 통화한 때라서, 나중에 저장된 줄이 앞에 올 수 있다.
- 한 번에 저장한 줄은 `at` 이 같고 `seq` 로 차례를 가른다.
- `before` 는 저장하기 전 값이다. 되돌리기만 읽고 화면과 응답에는 싣지 않는다.
- 자동으로 옮긴 줄은 `byName` 이 비어 있고 `via` 가 `auto-` 로 시작한다. 사람이 되돌린 줄(`byName` 있음)보다 앞선 근거로는 다시 자동으로 옮기지 않는다.
