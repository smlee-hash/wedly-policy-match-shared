# @wedly/policy-match-shared

WEDLY **정책매칭 판정 + 자금 조달 지도** 공용 보관함. ERP·일루아가 **같은 커밋을 물어** 코드가 글자 단위로 같아지게 하는 것이 이 보관함의 존재 이유다.

> 설계서: `docs/2026-09-04-design.md` — 경계 규칙·인자화·위험 대비가 전부 거기 있다.

## 1. 무엇이 들어 있나

| 층 | 폴더 | 내용 |
|---|---|---|
| 판정 엔진 | `src/engine/` | `structure-types` · `match-engine` · `recommend-score` · `region-augment` · `rule-extract` · `wedly-category` · `support-type`(무상지원금 지원 형태 — 값·이름표·정렬·AI 답 검증) · `required-docs`(신청 자료 — 공고 서류 글·첨부 파일 이름을 같은 표로 읽어 가진 것·받을 것을 나눈다) · `types` · `profile-summary` |
| 자금 규칙 | `src/funding/` | `funding-group` · `funding-map`(낱말 도우미·필터·정렬·집계) · `amount-rate-extract` · `source-directory` · `products/{types, rules-to-conditions, sources/manual}` |
| 지도 조립 | `src/build/` | `buildFundingMap(profile, now, opts, loaders)` |
| 화면 | `src/ui/` | `FundingMap` · `FundingDrawer` · `FundingRecommendPanel` · `Badge` · `SidePanel` · `CustomSelect` |

**경계 규칙 하나 — 이 보관함 안에는 「어느 앱인지」를 묻는 코드가 한 줄도 없다.** 앱마다 다른 것은 전부 인자로 받는다. `if (app === "erp")` 같은 분기가 생기면 그건 경계를 잘못 그은 것이다.

**여기 안 들어오는 것**(앱 몫): Prisma 클라이언트·자료 읽기 구현 · 통로(route) · 인증·회사 접근 검사 · 회사 프로필 조립 · 스키마.

## 2. 앱이 쓰는 법 — 「같은 자리에 한 줄 껍데기」

기존 소비자 파일은 **한 줄도 고치지 않는다.** 원래 있던 파일의 내용만 껍데기로 바꾼다(ERP 가 이미 쓰는 관례 — `src/components/ui/Table.tsx`).

```ts
// ERP src/lib/policy-match/match-engine.ts
export * from "@wedly/policy-match-shared/match-engine";
```

**기본 내보내기가 있는 부품**(2026-09-07 실측 8개 — `FundingMap` · `FundingDrawer` · `CustomSelect` · `ui/policy` 의 `PolicyMatchScreen` · `ProfileForm` · `ResultList` · `DetailPanel` · `SourceDirectoryPanel`)은 두 줄로 적어야 기본 내보내기가 넘어간다:

```ts
export { default } from "@wedly/policy-match-shared/ui/FundingMap";
export * from "@wedly/policy-match-shared/ui/FundingMap";
```

부를 수 있는 주소는 `package.json` 의 `exports` 지도에 **47개**가 전부 적혀 있다(2026-09-07 P4 에서 17개 추가 — `./ai*` 4 · `./ui/policy*` 10 · `./serve` 2 · `./collect/source-names` 1. 그 전 값은 30개였고 이 문서가 25개로 낡아 있었다). 지도에 없는 깊은 경로(`.../src/engine/...`)를 직접 부르지 마라 — 지도가 계약이다. **지도와 실물이 어긋나는지는 `src/exports-map.test.ts` 가 잰다** — 안 재면 잘못이 소비 앱 배포에서만 터진다(`ERR_PACKAGE_PATH_NOT_EXPORTED`).

### 2-b. 지원정책 매칭 화면 한 벌(`./ui/policy/*`) — 2026-09-07 P4

ERP `/policy-match` 화면(조립기 `PolicyMatchScreen` + 조각 넷 + `Modal`)이 이 보관함으로 왔다. **부품 안에 「어느 앱인지」를 묻는 코드는 없다** — 앱마다 다른 것은 전부 세 묶음으로 받는다(`./ui/policy/endpoints`):

| 묶음 | 무엇 | 없을 때 |
|---|---|---|
| `endpoints` | 부를 통로 주소 10개 | **그 단추·칸을 아예 안 그린다**(`verdict`·`breakthrough`·`askInstructor`·`sync`·`prefill`) |
| `slots` | 앱만 아는 조각(`verdictFeedback`·`sourcesActions`·`sourcesHeader`) | 아무것도 안 그린다 |

`slots.verdictFeedback` 은 **세 자리**에 같은 조각을 끼운다 — 목록 카드 아래(`place:"card"`) · 상세 머리(`"detail"`) · **자금 조달 지도의 공고 카드 바닥**(`"map"`, 2026-09-07 추가). 진단 결과의 기본 보기가 지도라 지도를 빼면 랩의 핵심 기능이 「목록·상세」 탭 뒤에 숨는다(승인 시안 `2026-09-04-policy-lab-preview.html` 297·344~393줄). 지도 카드는 `FundingMap` 의 `renderCardFooter` 인자로 들어가고 **공고 카드에만** 그려진다(상품 줄은 `refId` 가 상품 id 라 공고 번호 자리에 넣을 수 없다 — `cardFooterOf`). 그 인자를 안 넘기는 앱(ERP·일루아)의 지도는 한 글자도 안 바뀐다.
| `features` | 앱이 대신 하는 일(`exportSources`·`parseError`·`sourcesTrailingPaddingClass`·`serverStructurizes`) | ERP 규약·엑셀 단추 없음·여백 0·true(서버가 상세를 열면 AI 구조화, 저장본만 주는 랩은 false로 「읽는 중」 폴링·안내를 끈다 — AI 판정 단추는 `endpoints.verdict` 로 따로 결정) |

```tsx
import PolicyMatchScreen from "@wedly/policy-match-shared/ui/policy/PolicyMatchScreen";
import { ERP_POLICY_MATCH_ENDPOINTS } from "@wedly/policy-match-shared/ui/policy/endpoints";

<PolicyMatchScreen
  endpoints={ERP_POLICY_MATCH_ENDPOINTS}
  features={{ exportSources: (rows, fileName) => downloadSheet({ /* … */ }), sourcesTrailingPaddingClass: "pr-14" }}
/>
```

`SourceDirectoryPanel` 을 **낱개로 쓰는 화면**(랩 `/sources`)은 `defaultOpen` 을 켠다 — 기본은 접힘(ERP `/policy-match` 동작 그대로)이라, 안 켜면 머리줄만 보이고 요약 카드(`header`)·「빠진 수집원 신고」(`actions`)가 통째로 안 보인다(2026-09-07 실측 결함).

**이 여섯 부품은 `./ui`(배럴)에 넣지 않았다** — "use client" 부품을 통째로 끌고 오기 때문이다. 낱개 주소로 부른다.

`PolicyMatchScreen` 은 **기본 내보내기**다(위 예제). 이름으로 쓰고 싶으면 배럴(`…/ui/policy`)이나 같은 파일의 이름 내보내기(`import { PolicyMatchScreen } from "…/ui/policy/PolicyMatchScreen"`) 둘 다 된다 — 셋이 같은 부품을 가리킨다. **README 의 가져오기 예제가 실물과 맞는지는 `src/readme-imports.test.ts` 가 실제로 불러서 잰다**(예제를 고칠 땐 그 시험도 함께 돌린다).

### 2-a. 자료 읽기는 인자로 받는다

`buildFundingMap` 은 DB 를 직접 부르지 않는다. **행 모양(타입)은 이 보관함이 정하고, 읽는 방법은 앱이 낸다.**

```ts
export interface FundingMapLoaders {
  loadAnnouncements(now: Date): Promise<AnnouncementRow[]>;
  loadProducts(): Promise<FinanceProductRow[]>;
}
```

### 2-d. 서류 올려 회사 정보 채우기(`./documents`)

사업자등록증·기업상태표·재무제표·부가세 신고서·고용보험 서류를 읽어 프로필 칸 후보를 만든다. **서버 전용**이다(pdf·엑셀·zip 을 읽는다) — 화면(`src/ui`)은 결과 모양만 든 `./documents/types` 하나만 가져온다(`src/documents/ui-boundary.test.ts` 가 잰다).

```ts
import { readDocuments } from "@wedly/policy-match-shared/documents";
import { DOCUMENT_UPLOAD_LIMITS } from "@wedly/policy-match-shared/documents/types";
import { deriveProfileFlags } from "@wedly/policy-match-shared/profile-derive";

// aiReader 는 사진·스캔본을 읽는 앱의 함수다. 안 넘기면(랩) 사진은 「글자 있는 PDF로 올려 주세요」 안내만 한다.
const result = await readDocuments(files, { aiReader });
const profile = deriveProfileFlags({ ...saved, ...result.fields });
```

- 값이 서류끼리 다르면 `result.conflicts` 에 값마다 한 줄이 있고, `result.fields` 에는 추천 값(연도가 가장 최근인 값 → 같으면 사업자등록증 > 재무제표·부가세 > 고용보험 > 기업상태표)이 들어 있다.
- 주민번호·대표자 이름·도로명 주소는 결과 어디에도 없다. 소재지는 시도+시군구까지만(`businessAddress`).
- `deriveProfileFlags` 는 새 칸(`certTypes`·`patentCount`·`creditScoreNice` …)을 판정이 읽는 옛 칸(`hasCert`·`hasPatent`·`creditScore` …)으로 옮긴다. 새 칸이 없으면 옛 값을 건드리지 않는다.

### 2-e. 고객사 성과·환불 판단 화면(`./ui/customer-outcome`)

판정 함수(`./customer-outcome/*`)와 화면(`./ui/customer-outcome`)이 여기 한 곳에만 있다(NO.919). 앱은 통로 주소와 보기 범위만 넘긴다.

```tsx
import { CustomerOutcomesScreen } from "@wedly/policy-match-shared/ui/customer-outcome";

// 주소 묶음은 모듈 상수로 둔다 — 그릴 때마다 새로 만들지 않는다.
const ENDPOINTS = { read: "/api/...", terms: "/api/.../terms", feeRates: "/api/.../fee-rates" };

// 직원 화면: access 를 "view" 로 주면 읽기만 된다(안 주면 저장까지).
<CustomerOutcomesScreen endpoints={ENDPOINTS} access={access} />;
// 파트너 화면: 읽기 주소만 받는다. 저장 단추·입력칸·내부 메모 칸·요율 설정·담당별 표를 그리지 않는다.
<CustomerOutcomesScreen partnerView endpoints={{ read: "/api/..." }} scopeLabel="○○ 영업 고객사만 · 보기 전용" />;
```

- **파트너 설정은 자리만 안 그린다.** 다른 고객 줄은 서버가 빼고, 감출 값은 칸을 지우지 말고 빈 값(`""`·`[]`)으로 보낸다. 판정은 비운 뒤의 값으로 계산한다(판단 근거 글에 메모가 들어가기 때문).
- 서버가 `customer.judgment` 를 실어 보내면 그 판정을 쓴다. 없으면 화면이 같은 함수로 계산한다.
- 파트너 화면은 갈래를 오가도 「성과 모아 보기」에서 고른 기간·담당·소속·종류가 남는다. 직원 화면은 열 때마다 처음 값이다.

### 2-b. Tailwind — 앱 `globals.css` 에 한 줄

```css
@import "@wedly/policy-match-shared/styles.css";
```

이 줄이 있어야 보관함 안 부품의 클래스가 앱 빌드 결과 CSS 에 들어간다(안 하면 화면이 통째 깨져 보인다). `node_modules/@wedly` 아래를 통째로 훑는 와일드카드 `@source` 를 이미 걸어 둔 앱은 자동으로 잡힌다.

### 2-c. 바탕 부품은 `@wedly/ui-shared` (peer dependency)

`EmptyState · SegmentedControl · Skeleton · StatCard · StatusBox · Table` 과 `cn` 은 `@wedly/ui-shared` 에서 가져온다. **두 앱의 ui-shared 핀이 갈라져 있어도 안전하다** — 이 7개는 두 핀에서 코드가 글자 단위로 같다(2026-09-04 실측). `Badge · SidePanel · CustomSelect` 는 ui-shared 에 없어서 이 보관함이 가져간다.

### 2-d. 새 화면 부품은 고정 입구에서 가져온다

디자인 시스템 부품은 `@wedly/ui-shared/design/<역할>` 로만 가져온다(예: `@wedly/ui-shared/design/data-table`). 디자인 키트가 바뀌어도 이 이름은 그대로다.

- 감싸개·스타일·표식은 앱이 이미 갖고 있다. 이 꾸러미에서 다시 감싸거나 스타일을 불러오지 않는다.
- 키트 내부 폴더(`@wedly/ui-shared/boardui/*`·`@wedly/ui-shared/sources/*`)는 직접 가져오지 않는다. 린트 규칙 `no-shared-deep-import`(`@wedly/eslint-plugin`)가 막는다. 화면 폴더가 가져와도 되는 바깥 꾸러미 목록(`src/ui/policy-journey/guard.test.ts`)에도 고정 입구를 넣어 두었다.
- 유료(Pro) 부품은 이 꾸러미에 넣지 않는다.
- 이미 있는 화면은 그대로 둔다. 새로 만드는 화면부터 따른다.

## 3. ★갈래는 `main` 하나 — 앱별 갈래 금지

**`-erp` / `-illua` 같은 앱별 갈래를 만들지 않는다.** 그게 `@wedly/ui-shared` 를 3중 포크로 만든 원인이고, 「ERP 를 고치면 일루아도 바뀌나?」의 답을 영원히 **아니오**로 만든다.

- 앱마다 다른 정책이 필요하면 **갈래가 아니라 인자로** 푼다(§2-a·§2-b).
- 작업은 `main` 에서 갈라진 짧은 가지에서 하고, 합치면 곧바로 `main` 으로 되돌린다.
- 임시로라도 앱 이름이 붙은 갈래를 밀지 마라 — 남아 있으면 다음 사람이 그걸 문다.

## 4. 핀 올리는 법 — **두 앱을 같은 회차에 함께**

> **평소에는 이 절을 볼 일이 없다 — 봇이 대신 한다(§5).** 아래 손 절차는 봇을 껐을 때·봇이 실패해
> 사람이 맞춰야 할 때를 위한 것이다. 봇이 켜져 있는 동안 손으로 핀을 올리면 봇의 푸시와 부딪친다.

이 보관함을 고쳤으면 **ERP 와 일루아의 핀을 같은 커밋으로 함께 올린다.** 한쪽만 올리면 그 순간부터 두 앱의 판정이 갈린다.

1. 이 저장소에서 고치고 `main` 에 push → CI(§6) 초록 확인
2. 올릴 커밋 해시를 딴다: `git rev-parse HEAD`
3. **두 앱 모두** `package.json` 의 의존을 같은 해시로 바꾼다

   ```json
   "@wedly/policy-match-shared": "github:smlee-hash/wedly-policy-match-shared#<커밋해시>"
   ```

4. 두 앱에서 각각 `npm install` → `npm run build`(각 앱의 배포 전 관문 시험 포함) → 배포
5. 두 앱의 **얇은 계약 시험**이 초록인지 확인 — 핀을 올리다 판정이 뒤집히면 여기서 막힌다

**핀 어긋남 관문**(`~/.claude/hooks/shared-pin-guard.sh`)이 두 앱 `package.json` 의 핀이 다르면 답변을 끝낼 수 없게 막는다. 메모리에 기대지 않고 훅으로 지킨다.

## 5. 자동 반영 봇 — 핀은 사람이 아니라 봇이 올린다

§4 를 **사람이 손으로 하지 않아도 되게** 만든 것이 이 절이다. 설계서 §6 D1·D2, 계획서
`docs/superpowers/plans/2026-09-07-p5-propagate-bot.md`.

**언제 도나.** 이 저장소 `main` 에 커밋이 올라가 CI(§6)가 초록이 되면, GitHub Actions 의
`Propagate` 워크플로우(`.github/workflows/propagate.yml`)가 앱 3곳의 핀을 그 커밋으로 올려
**커밋·푸시**한다. Railway 가 그 push 를 보고 3앱을 배포한다. 다른 가지의 CI 나 실패한 CI 로는 돌지 않는다.
남의 복제본(fork)에서 돌린 CI 로도 돌지 않는다.

**한 번에 두 걸음으로 움직인다(2026-09-08 리뷰 R2).** 열쇠를 쥔 자리에서 앱 코드를 돌리지 않으려고 나눴다.

| 걸음 | 하는 일 | 쥐는 열쇠 |
|---|---|---|
| `prepare` | 앱 저장소를 클론한 뒤 **열쇠 없는 자리**에서 핀을 올리고 `npm`·후처리를 돌려, 커밋할 파일만 꾸러미(artifact)로 올린다 | 클론에만 **읽기 전용** PAT |
| `push` | 그 파일을 받아 **새로 깨끗하게 클론**한 자리에 얹어 커밋·푸시한다. `npm` 도 앱 코드도 여기서는 한 줄도 돌지 않는다 | 쓰기 PAT |

왜 이렇게까지 하나: 한 프로세스가 열쇠를 쥔 채 앱 코드를 돌리면, 그 코드가 부모 프로세스의 환경을 읽거나
자격 도우미·`.git/config` 를 바꿔치기해 **뒤에 오는 푸시에서 열쇠를 가로챌** 수 있다. 걸음을 나누면
앱 코드가 도는 자리에는 열쇠가 아예 없다. `scripts/propagate/__tests__/propagate.test.ts` 가
「밀기 걸음은 npm 을 한 번도 부르지 않는다」를 실제로 잰다.

**밀기 걸음은 준비 걸음의 결과를 「믿을 수 없는 자료」로 다룬다**(2026-09-08 2차 검토). 준비 걸음에서는
앱의 `npm` 스크립트와 그 의존성이 도는데, 그 코드는 꾸러미(artifact) 안의 파일을 마음대로 고칠 수 있다.
그래서 밀기 걸음은 **`resolve` 가 정한 커밋 하나만** 믿고 나머지는 자기 눈으로 다시 본다.

- **어느 커밋으로 가는지** — 꾸러미가 말하는 SHA 가 이번 반영 커밋과 같은지, 앱의 지금 핀이 정말 그것인지,
  그 핀이 이번 커밋의 **조상**인지(핀이 뒤로 가지 않게)를 밀기 걸음이 직접 확인한다.
- **파일 안에 무엇이 들었는지** — `scripts/propagate/verify-artifact.mjs` 가 **앱 저장소의 원래 파일에서
  「핀 한 줄만 바꾼 것」을 만들어 통째로 대조**한다. 그래서 `package.json` 에 `postinstall` 이 하나 붙거나,
  잠금 파일의 `resolved` 가 남의 주소로 바뀌거나, 모르는 꾸러미 항목이 끼어들면 **아무것도 밀지 않는다.**
- **파일을 어디에 쓰는지** — 덮어쓸 자리와 그 위 폴더가 전부 진짜 파일·폴더인지 본다. 심볼릭 링크면 멈춘다
  (링크를 따라가 클론의 `.git/config` 를 덮으면 그다음 git 호출에서 열쇠가 샌다).

**꾸러미(artifact)는 봉인돼 올라간다.** 이 보관함은 **공개**라 GitHub Actions 가 남기는 꾸러미는
누구나 내려받을 수 있는데, 그 안에는 **비공개** 앱 3곳의 `package.json`·잠금 파일·설계 등록부가 들어간다
(= 그 앱이 쓰는 꾸러미 목록과 사내 주소가 통째로 공개된다). 그래서 준비 걸음은 파일을 그대로 올리지 않고
**공개키로 잠근 두 장**(`bundle.enc`·`key.enc`)만 올리고, 밀기 걸음만 비밀키로 그것을 연다.
공개키(변수 `PROPAGATE_ARTIFACT_PUBKEY`)가 비어 있으면 준비 걸음은 **아무것도 올리지 않고 실패한다** —
실수로라도 평문이 올라가는 길을 두지 않는다. 준비가 죽었을 때의 **실패 사유도 같은 봉인**을 거치고,
봉인이 안 되면 그것마저 올리지 않는다(그때 밀기 걸음이 「꾸러미를 받지 못했다」로 빨갛게 끝나 알림이 간다).
잠그는 열쇠는 **누구나 아는 공개키**라 봉인은 「엿보기」만 막고 위조는 막지 못한다 — 그래서 밀기 걸음은
봉인을 푼 **뒤에도** 위에 적은 대조를 전부 다시 한다. 같은 이유로 **로그에도 파일 내용을 찍지 않는다**
(Actions 로그도 공개다 — 어긋난 자리의 **이름과 개수**만 적는다).

**★봇이 「모르는 꾸러미 항목」으로 멈추면** — 그건 고장이 아니라 설계다. 이유는 둘 중 하나다.

1. **이 보관함이 런타임 의존을 새로 더했다**(`dependencies` 에 추가) → 앱 잠금 파일에도 그 꾸러미가 새로 생긴다.
   사람이 §4 대로 한 번 손으로 올리고, 그 의존을 앱에 들여도 되는지 판단한 뒤 규칙을 넓힐지 정한다.
2. **그 앱의 잠금 파일이 `npm` 판과 어긋나 있다** → 핀과 상관없이 `npm install --package-lock-only` 만 돌려도
   항목이 늘거나 준다. 그 앱에서 그 명령을 한 번 돌려 **사람이 커밋**해 두면 그다음부터 조용해진다.
   (2026-09-08 실측: 랩 저장소가 이 경우 6건, ERP·일루아는 0건.)

| 앱 | 저장소 | 봇이 고치는 것 |
|---|---|---|
| ERP | `wedly-erp` | `package.json`·`package-lock.json` + `npm ci` 뒤 설계 등록부 `src/lib/design-system/registry.generated.json`·부품 예제 묶음 `public/design-system-demos/sandbox.js`·`sandbox.css` 재생성 → **`npm run design:check`**(Railway 가 ERP `build` 첫 단계로 돌리는 바로 그 명령 — 예제 묶음을 원본에서 다시 묶어 대조한다) |
| 일루아 | `wedly-illua-collab` | `package.json`·`package-lock.json` |
| 랩 | `wedly-policy-lab` | `package.json`·`package-lock.json` |

봇 커밋은 이렇게 생겼다 — **저자가 `WEDLY 정책매칭 봇 <policy-bot@wedly.kr>` 이면 봇이 만든 것이다.**

```
chore(정책매칭 공용): 핀 b404b4b — <이 저장소의 커밋 제목>
```

**봇이 하지 않는 일**(사고를 막는 네 가지 · `scripts/propagate/__tests__/propagate.test.ts` 가 실제로 잰다)

- **핀이 뒤로 가지 않는다.** 새 커밋이 지금 핀의 후손이 아니면(늦게 도착한 옛 반영·다른 갈래) 그 앱은 건너뛴다. 실패가 아니라 「건너뜀」이다.
- **위 표의 파일 말고 다른 것이 바뀌면 멈춘다.** 무엇이 바뀌었는지 로그에 적고 아무것도 밀지 않는다.
- **사람 커밋을 덮어쓰지 않는다.** 같은 순간에 사람이 밀어 푸시가 거부되면 `origin/main` 위로 다시 얹어 최대 3번 다시 민다. 충돌하면 멈추고 사람을 부른다.
- **실패를 조용히 넘기지 않는다.** 어느 걸음에서 죽든 슬랙(ERP 내부 알림 통로)으로 **한 번** 알린다. 그때 그 앱의 `main` 은 **옛 핀 그대로**다 — 반쯤 반영된 상태가 남지 않는다.

**알림은 밀기 걸음 한 곳에서만 보낸다.** 준비 걸음은 앱 코드가 이미 한 번 돈 자리라, 거기서 알림 열쇠를
쓰면 **바꿔치기한 알림 스크립트 하나로 열쇠가 샌다.** 그래서 준비 걸음에는 알림이 없고(열쇠도 없고),
준비가 죽으면 **그 사유를 꾸러미에 적어** 보낸다. 밀기 걸음이 그 사유를 읽어 빨갛게 끝내고 슬랙 글에
그대로 적는다 — 그래서 「준비가 죽어 꾸러미가 없는 실패」도 빠짐없이 알려진다.

**배포까지 확인한다.** 핀을 민 뒤 봇은 그 앱이 공개로 내놓는 `GET /api/build-id`(`{commitSha}`)를
**30초마다 최대 30분** 물어, 방금 만든 봇 커밋이 배포본에 나타나는지 본다. 나타나면 거기서 끝이고,
안 나타나면 슬랙(위와 같은 통로)으로 **「배포 확인 못 함」** 이 온다. 그때도 **반영 자체는 성공**이다 —
앱 `main` 에는 새 핀이 이미 들어가 있다. 이 방법은 비밀값이 하나도 필요 없는 대신
**「빌드 실패」와 「그냥 늦음」을 구분하지 못한다**. 알림이 오면 Railway 화면에서 그 서비스의 배포를 본다.
빌드가 실패한 것이면 **옛 배포가 그대로 살아 있고**(새 핀은 코드에만 있다), 고칠 곳은 앱이 아니라
대개 이 저장소다. Railway 토큰은 일부러 쓰지 않는다 — 프로젝트 토큰 하나면 그 환경의 **모든 변수**
(운영 DB 주소·AI 열쇠까지)를 읽을 수 있어 공개 저장소 시크릿에 두기엔 위험이 너무 크다.

**끄기 · 켜기** — 저장소 변수 하나다. 변수가 **아예 없으면 켜진 것**이고, `false` 일 때만 꺼진다.
**이 스위치는 「CI 성공 뒤 자동으로 도는 것」만 막는다** — 꺼 둔 동안에도 아래 「예행연습」처럼 **손으로
돌리는 것은 된다**(그래야 처음 켜기 전에 예행으로 확인할 수 있고, 꺼 둔 동안 급한 한 앱을 손으로 맞출 수 있다).

```bash
gh variable set PROPAGATE_ENABLED -b false -R smlee-hash/wedly-policy-match-shared   # 끄기
gh variable set PROPAGATE_ENABLED -b true  -R smlee-hash/wedly-policy-match-shared   # 다시 켜기
```

**예행연습(푸시 없이 보기)** — 손으로 돌리면 예행이 기본이다. 커밋까지 만들어 보고 **밀지는 않는다.**

```bash
gh workflow run Propagate -R smlee-hash/wedly-policy-match-shared -f dry_run=true
gh run watch -R smlee-hash/wedly-policy-match-shared            # 로그에 result=dry-run 과 바뀐 줄이 보인다
gh workflow run Propagate -R … -f dry_run=true -f sha=<40자리>  # 특정 커밋으로 해 보기
```

**되돌리기 — 앱이 아니라 여기서 되돌린다.**

1. 이 저장소에서 `git revert <되돌릴 커밋>` → `main` 에 push
2. CI 초록 → 봇이 3앱 핀을 **되돌린 커밋**으로 다시 올린다

앱 저장소에서 봇 커밋을 revert 하지 마라. 그러면 앱 핀만 옛 커밋으로 돌아가고 이 저장소는 그대로라,
다음 반영 때 「후손이 아님」으로 건너뛰어 그 앱만 조용히 뒤처진다. 급할 때는 `PROPAGATE_ENABLED=false`
로 끄고 §4 대로 손으로 맞춘 뒤, 정리되면 다시 켠다.

**★봇 커밋을 손으로 고치지 마라.** rebase·amend·강제 푸시로 봇 커밋을 바꾸면 앱의 핀과 이 저장소의
이력이 어긋나 위 「후손」 판정이 무너진다. 고칠 것이 있으면 **이 저장소에 새 커밋**을 올린다.

**열쇠(PAT)와 알림 설정** — 값은 채팅·문서·커밋 어디에도 적지 않는다.

| 이름 | 무엇 | 없으면 |
|---|---|---|
| 시크릿 `PROPAGATE_READ_TOKEN` | 세밀 권한 PAT · 앱 3저장소 **Contents: Read only** · 클론(준비 걸음)에만 쓴다 | 봇이 클론부터 실패한다 |
| 시크릿 `PROPAGATE_TOKEN` | 세밀 권한 PAT(`wedly-policy-propagate-bot`) · 앱 3저장소 Contents: Read and write · **밀기 걸음에만** 쓴다 · 만료 1년 | 준비까지는 되고 밀기에서 실패한다 |
| 시크릿 `WEDLY_NOTIFY_KEY` | ERP 내부 알림 열쇠(= ERP `POLICY_LAB_INTERNAL_KEY`) | 알림을 못 보낸다(아래 「알림이 실패하면」) |
| 시크릿 `PROPAGATE_ARTIFACT_PRIVKEY` | 꾸러미 봉인을 **푸는** 비밀키(PEM) · 밀기 걸음에만 쓴다 | 준비까지는 되고 밀기가 봉인을 못 열어 실패한다 |
| 변수 `WEDLY_NOTIFY_URL` | ERP 주소 | 위와 같다 |
| 변수 `PROPAGATE_ENABLED` | 끄는 스위치 | 켜진 것으로 본다 |
| 변수 `PROPAGATE_ARTIFACT_PUBKEY` | 꾸러미를 **봉인하는** 공개키(PEM) · 비밀이 아니라서 변수다 | 준비 걸음이 **아무것도 올리지 않고** 실패한다(아래 「꾸러미는 봉인돼 올라간다」) |

**PAT 만료 = 봇 정지.** 만료되면 3앱 모두 클론에서 인증 실패로 죽고 슬랙 알림이 온다.
만료일은 **발급일 + 1년**이며, 재발급 절차는 메모 `github-token-rotation-via-aside` 에 있다.
발급한 뒤 이 자리에 **실제 만료일을 적어 둔다**(2026-09-08 현재 아직 발급 전 — 첫 가동 순서는 계획서 Task 6).

**봉인 열쇠쌍은 첫 가동 전에 사람이 한 번 만든다.** RSA 2048 키쌍을 만들어 **공개키는 변수**
`PROPAGATE_ARTIFACT_PUBKEY` 에, **비밀키는 시크릿** `PROPAGATE_ARTIFACT_PRIVKEY` 에 넣는다(둘 다 PEM 글자 그대로).
공개키는 감출 것이 아니지만 비밀키는 **이 보관함 시크릿과 사람의 열쇠 보관 자리 밖으로 내보내지 않는다.**
바꿀 때는 **공개키를 먼저** 바꾸고 그다음 비밀키를 바꾼다(반대로 하면 이미 올라간 꾸러미를 못 연다).

**알림이 실패하면**(2026-09-08 리뷰 R4). `notify.sh` 는 보냈으면 0, **못 보냈으면 1** 로 끝난다.
이미 빨간 job 의 「실패 알림」은 `|| true` 로 감싸 무시하지만, 「배포 확인 못 함」 알림은 감싸지 않는다 —
그 자리는 알림 말고는 아무도 모르는 자리라, 알림까지 실패하면 job 을 빨갛게 만들어 GitHub 실패 메일이 가게 한다.

**동시에 여러 번 돌면.** 줄이 셋으로 나뉜다 — 자동 반영은 `propagate-main`, 손으로 돌린 **실제 반영**은
`propagate-manual`, 손으로 돌린 **예행**은 `propagate-dry`. 예행이 **대기 중인 진짜 반영을 취소하지 못하게**
갈라 둔 것이다. 한 줄에서 대기 중인 실행은 GitHub 가 최신 것 하나만 남기는데, `main` 은 직선이라
최신 커밋이 앞 커밋을 포함하므로 결과는 같다.

**늦게 끝난 옛 CI 는 최신 핀을 묻지 못한다.** 옛 커밋의 CI 가 한참 뒤에 끝나 그때서야 반영이 도착하면,
그 실행이 최신 커밋의 대기 실행을 밀어내고 **한 커밋 뒤에서 멈출** 수 있다. 그래서 봇은 그럴 때
그 커밋 **뒤에 온 커밋들을 최신부터(최대 30개) 훑어** CI 를 통과한 첫 커밋으로 올려 반영한다.
끝 커밋 하나만 보면, 그 커밋의 CI 가 아직 안 끝났거나 빨간 동안 **그 앞의 통과한 커밋을 아무도 반영하지
못한다.** 물어보다 실패하거나 통과한 커밋이 없으면 원래 커밋 그대로 간다 — 확인 실패가 반영을 막지는 않는다.

## 6. 시험과 CI

- `npm test` — `src/**/*.test.ts(x)` 전량 + `scripts/**/*.test.ts`(자동 반영 봇 시험) — vitest, 환경 `node`
- `npm run typecheck` — `tsc --noEmit`, **검사 범위는 `src` 전체 + `scripts/**/*.ts`**
- CI(`.github/workflows/ci.yml`)가 push·pull request 마다 위 둘을 돌린다

★봇 시험(`scripts/propagate/__tests__/`)이 `src` 밖에 있는 이유: `package.json` 의 `files` 가 `src` 를 통째로 포장해 앱 3곳으로 보내고, 세 앱은 그 시험을 **자기 배포 관문에서 돌린다**(ERP `vitest.shared.config.ts` 등). 봇 시험은 앱에 없는 `scripts/propagate/*.sh` 를 실행하므로 거기 있으면 3앱 배포가 막힌다. 포장에 다시 새지 않는지는 `pack-excludes.test.ts` 가 진짜 `npm pack` 으로 잰다.

★`tsconfig.json` 의 `include` 를 **좁히지 마라.** `@wedly/ui-shared` 가 `include` 를 두 폴더로 좁혀 두는 바람에 상세창 코드가 타입 검사 없이 앱으로 나간 사고가 있었다. 이 보관함은 `src` 전체를 검사한다.

★화면 시험은 브라우저 흉내(jsdom)가 아니라 `react-dom/server` 의 `renderToStaticMarkup` 으로 **그려서 잰다.** ERP 와 같은 방식이다(ERP 에 jsdom·@testing-library/react·@vitejs/plugin-react 가 없다 — 2026-09-04 실측).

## 7. 하지 않는 것

- `@wedly/ui-shared`·`@wedly/detail-modal-shared` 포크 통합 — 별건(§2-c)
- 정책매칭 화면 본체(`/policy-match`)를 일루아에 만들기 — 상세창 탭만
- 수집기·AI 구조화·슬랙 알림을 일루아에 두기 — 공고 자료는 공유 DB 에서 읽는다

<!-- 자동 반영 봇 인수 시험 2026-09-08: 이 줄 하나의 커밋으로 앱 3곳의 핀이 봇에 의해 올라가야 한다 -->
