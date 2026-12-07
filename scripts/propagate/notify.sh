#!/usr/bin/env bash
# scripts/propagate/notify.sh <제목> <주소> [줄...]                          — 자동 반영 실패를 슬랙에 알린다(옛 방식).
# scripts/propagate/notify.sh --report <종류> <실행 주소> <report.json 경로> — 칸(report)만 보내는 새 방식.
# 계획서: docs/superpowers/plans/2026-09-07-p5-propagate-bot.md (Task 4)
#
# 어디로 보내나: ERP 내부 통로 `POST {WEDLY_NOTIFY_URL}/api/internal/policy-lab/notify`
#   헤더 `x-internal-key: {WEDLY_NOTIFY_KEY}` · 본문 `{kind:"status", title, lines[, url]}`(옛 방식).
#   실제 슬랙 발송은 ERP 가 한다(이 저장소는 슬랙 토큰을 갖지 않는다). 방은 ERP 서버 변수가 정한다.
#
# ★`--report` 방식(2026-12 ERP 계약): 본문은 `{kind, report[, url]}` 이다.
#   kind 는 `propagate-failed`(자동 반영 실패) · `deploy-unconfirmed`(배포 미확인) 둘 중 하나, report 는
#   failure-report.mjs 가 만든 칸(app·stage·step·error·cause·commit·subject·appCommit)이다.
#   **글(⚠️ 머리·무슨 일·영향·막힌 이유·할 일)은 ERP 가 칸을 보고 만든다 — 새 종류에는 title·lines 를 싣지 않는다.**
#   바깥·report 둘 다 `.strict()` 라 모르는 칸이 하나만 있어도 400 이므로, 파일의 내용은 여기서 한 번 더
#   허용된 칸만 남기고(제어문자→공백·칸별 상한·16진수 커밋·4값 stage) 비었거나 틀린 칸은 뺀다.
#   report.json 은 보통 파일일 때만 읽고(FIFO 앞에서 멈추지 않게) 64KB 를 넘으면 못 읽은 것으로 본다.
#   app 이 없거나 erp·illua·lab 이 아니면 본문을 못 만든 것으로 보고 1 로 끝난다(알림 통로가 400 으로 거절할 본문).
#   종료 코드·재시도·설정 없음 처리는 옛 방식과 같다.
#
# ★종료 코드(2026-09-08 리뷰 R4 로 바뀐 부분 — 계획서 총괄 결정 5 갱신):
#   0 = 보냈다 · 1 = 못 보냈다(설정 없음·3회 실패·본문 만들기 실패).
#   **알림 자체는 실패를 실패라고 알린다. 그것을 무시할지는 부르는 쪽이 정한다.**
#   - 이미 빨간 job 의 「실패 알림」 단계는 `|| true` 로 부른다(어차피 빨갛다).
#   - 「배포 확인 못 함」 알림처럼 **그것 말고는 아무도 모르는** 자리는 `|| true` 없이 부른다 —
#     알림까지 실패하면 job 이 빨개지고 GitHub 가 실패 메일을 보낸다.
#   옛 동작(무조건 0)은 「배포 확인 실패 + 알림 실패」가 겹치면 아무 표시 없이 초록으로 끝났다.
# ★설정(주소·열쇠) 둘 중 하나라도 없으면 아무것도 보내지 않고 「설정 없음」을 찍은 뒤 1 로 끝난다.
#   시크릿을 아직 안 넣은 저장소에서는 부르는 쪽이 `|| true` 로 감싸 넘긴다.
# ★열쇠는 화면에 찍지 않는다(`set -x` 금지). curl 도 헤더를 되찍지 않게 `-o /dev/null` 로 몸통을 버리고
#   http 코드만 받는다.
set -uo pipefail

NOTIFY_PATH="/api/internal/policy-lab/notify"
TRIES=3
# 계획서 규격: 30초 간격 3회(ERP 배포창 동안 502·503 이 나는 것을 넘기려는 값).
# 시험만 0 으로 줄인다 — 시험이 60초를 자게 두면 아무도 그 시험을 돌리지 않는다.
RETRY_SLEEP="${WEDLY_NOTIFY_RETRY_SLEEP:-30}"
# 제목이 비면 ERP 가 400(`title` 은 1자 이상)으로 거절하고, 이 스크립트는 항상 0 이라
# 알림만 조용히 사라진다. 그래서 빈 제목은 여기서 메운다.
DEFAULT_TITLE="정책매칭 공용 자동 반영 알림"

MODE="status"
REPORT_KIND=""
REPORT_FILE=""
if [ "${1:-}" = "--report" ]; then
  # 새 방식 — 인자: --report <종류> <실행 주소> <report.json 경로>
  MODE="report"
  REPORT_KIND="${2:-}"
  URL="${3:-}"
  REPORT_FILE="${4:-}"
  TITLE=""
else
  TITLE="${1:-}"
  URL="${2:-}"
  # `shift 2` 는 인자가 2개 미만이면 실패하고 **인자를 그대로 남긴다** — 그러면 제목이 줄에 한 번 더 들어간다
  # (2026-09-08 bash 3.2 실측). 그래서 개수를 보고 나눈다.
  if [ "$#" -gt 2 ]; then shift 2; else set --; fi
fi

if [ -z "${WEDLY_NOTIFY_URL:-}" ] || [ -z "${WEDLY_NOTIFY_KEY:-}" ]; then
  echo "notify: 설정 없음(WEDLY_NOTIFY_URL·WEDLY_NOTIFY_KEY) — 알림을 보내지 못했습니다"
  exit 1
fi

# 본문은 node 가 만든다 — 글자 수 자르기와 JSON 이스케이프를 셸에서 하면 반드시 어긋난다.
if [ "$MODE" = "report" ]; then
  # ★새 방식: `{kind, report[, url]}` — title·lines 는 싣지 않는다(ERP 가 글을 만든다).
  BODY="$(
    node -e '
      const fs = require("node:fs");
      const [kind, url, file] = process.argv.slice(1);
      const fail = (msg) => { process.stderr.write("notify: " + msg + "\n"); process.exit(1); };
      if (kind !== "propagate-failed" && kind !== "deploy-unconfirmed") fail("알 수 없는 알림 종류입니다(--report)");
      // 보통 파일만 읽는다 — FIFO·링크·폴더 앞에서 멈추지 않게 lstat 으로 보고, 열 때도 O_NONBLOCK·O_NOFOLLOW.
      let raw = "";
      try {
        if (!file || !fs.lstatSync(file).isFile()) fail("칸 파일이 보통 파일이 아닙니다");
        const flags = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0);
        const fd = fs.openSync(file, flags);
        try {
          const st = fs.fstatSync(fd);
          if (!st.isFile() || st.size > 65536) fail("칸 파일을 읽을 수 없습니다");
          const buf = Buffer.alloc(st.size);
          let done = 0;
          while (done < st.size) {
            const n = fs.readSync(fd, buf, done, st.size - done, done);
            if (n === 0) break;
            done += n;
          }
          raw = buf.toString("utf8", 0, done);
        } finally {
          fs.closeSync(fd);
        }
      } catch (e) {
        fail("칸 파일을 읽지 못했습니다");
      }
      let input;
      try { input = JSON.parse(raw); } catch (e) { fail("칸 파일이 JSON 이 아닙니다"); }
      if (input === null || typeof input !== "object" || Array.isArray(input)) fail("칸 파일이 개체가 아닙니다");
      // 상한은 ERP 가 세는 단위(UTF-16 길이)로 잰다 — 글자 수로 자르면 이모지(2칸)가 섞인 글이 넘어 400 이 난다.
      //  이모지를 반으로 가르지 않고, 앞 단계가 반으로 잘라 남긴 짝 잃은 반쪽 글자는 지운다(failure-report.mjs 와 같은 규칙).
      const tidy = (v, max) => {
        if (typeof v !== "string") return "";
        const t = v.replace(/[\uD800-\uDFFF]/gu, "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
        if (t.length <= max) return t;
        let out = "";
        for (const ch of t) {
          if (out.length + ch.length > max) break;
          out += ch;
        }
        return out.trim();
      };
      const hex = (v) => { const t = tidy(v, 64); return /^[0-9a-f]{7,40}$/i.test(t) ? t : ""; };
      const app = tidy(input.app, 20);
      if (app !== "erp" && app !== "illua" && app !== "lab") fail("칸의 app 이 erp·illua·lab 이 아닙니다");
      const stage = tidy(input.stage, 20);
      const report = { app };
      const put = (key, value) => { if (value) report[key] = value; };
      put("stage", ["prepare", "push", "artifact", "deploy"].includes(stage) ? stage : "");
      put("step", tidy(input.step, 200));
      put("error", tidy(input.error, 500));
      put("cause", tidy(input.cause, 500));
      put("commit", hex(input.commit));
      put("subject", tidy(input.subject, 300));
      put("appCommit", hex(input.appCommit));
      const body = { kind, report };
      // ERP 는 http/https 주소만 받는다(javascript: 같은 것은 거절) — 아니면 아예 넣지 않는다.
      if (/^https?:\/\//.test(url)) body.url = url.slice(0, 2000);
      process.stdout.write(JSON.stringify(body));
    ' "$REPORT_KIND" "$URL" "$REPORT_FILE"
  )" || {
    echo "notify: 알림 본문을 만들지 못했습니다 — 알림을 보내지 못했습니다" >&2
    exit 1
  }
else
# 옛 방식 — 아래 블록은 새 방식을 넣기 전과 한 글자도 다르지 않다.
# ERP 통로는 `.strict()` 라 모르는 칸이 하나만 있어도 400 이다: kind·title·lines(·url) 만 넣는다.
BODY="$(
  NOTIFY_DEFAULT_TITLE="$DEFAULT_TITLE" node -e '
    const [title, url, ...lines] = process.argv.slice(1);
    const body = {
      kind: "status",
      title: (title || process.env.NOTIFY_DEFAULT_TITLE || "알림").slice(0, 200),
      lines: lines.filter((l) => l !== "").slice(0, 10).map((l) => l.slice(0, 500)),
    };
    // ERP 는 http/https 주소만 받는다(javascript: 같은 것은 거절) — 아니면 아예 넣지 않는다.
    if (/^https?:\/\//.test(url)) body.url = url.slice(0, 2000);
    process.stdout.write(JSON.stringify(body));
  ' "$TITLE" "$URL" ${@+"$@"}
)" || {
  echo "notify: 알림 본문을 만들지 못했습니다 — 알림을 보내지 못했습니다" >&2
  exit 1
}
fi

ENDPOINT="${WEDLY_NOTIFY_URL%/}${NOTIFY_PATH}"
I=1
while [ "$I" -le "$TRIES" ]; do
  # 연결 자체가 안 되면 curl 은 `000` 을 찍고 0 이 아닌 코드로 끝난다 — 둘 다 실패로 본다.
  CODE="$(
    curl -sS -o /dev/null -w '%{http_code}' -m 20 -X POST "$ENDPOINT" \
      -H 'content-type: application/json' \
      -H "x-internal-key: ${WEDLY_NOTIFY_KEY}" \
      --data "$BODY" || true
  )"
  CODE="${CODE:-000}"
  if [ "$CODE" = "200" ]; then
    echo "notify: 보냈습니다 (${I}회차)"
    exit 0
  fi
  echo "notify: 실패 http=${CODE} (${I}/${TRIES})"
  if [ "$I" -lt "$TRIES" ]; then sleep "$RETRY_SLEEP"; fi
  I=$((I + 1))
done

echo "notify: ${TRIES}회 모두 실패 — 이 단계를 빨갛게 남깁니다(부르는 쪽이 무시할지 정합니다)" >&2
exit 1
