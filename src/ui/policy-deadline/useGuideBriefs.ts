"use client";

// 오늘 안내 상세의 공고 내용·필요한 자료 읽기(NO.1061) — 지금 보는 (업체, 정책)만 읽고, 읽은 것은 다시 읽지 않으며, 안 쓰게 된 요청은 끊는다.
import { useEffect, useRef, useState } from "react";
import type { PolicyBriefView } from "../../serve/policy-deadline/brief-types";
import { fetchPolicyBrief } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";

/** 값이 없으면 읽는 중. */
export type GuideBrief = { view: PolicyBriefView; since: number } | { failed: true } | undefined;

const keyOf = (revision: number, customerKey: string, bucketKey: string) => JSON.stringify([revision, customerKey, bucketKey]);

/** `stamp` 는 읽기를 시작한 때를 남긴다 — 그 뒤에 저장한 서류 표시가 이긴다. */
export function useGuideBriefs(endpoints: DeadlineEndpoints, revision: number, customerKey: string, bucketKeys: readonly string[], stamp: () => number) {
  const [briefs, setBriefs] = useState<Record<string, GuideBrief>>({});
  const running = useRef(new Map<string, AbortController>());
  const wanted = JSON.stringify(customerKey ? bucketKeys.map((bucketKey) => keyOf(revision, customerKey, bucketKey)) : []);

  useEffect(() => {
    const keys = JSON.parse(wanted) as string[];
    for (const [key, controller] of running.current) {
      if (keys.includes(key)) continue;
      controller.abort();
      running.current.delete(key);
    }
    for (const key of keys) {
      if (briefs[key] || running.current.has(key)) continue;
      const controller = new AbortController();
      running.current.set(key, controller);
      const [, who, bucketKey] = JSON.parse(key) as [number, string, string];
      const settle = (value: GuideBrief) => {
        if (controller.signal.aborted) return;
        running.current.delete(key);
        setBriefs((current) => ({ ...current, [key]: value }));
      };
      const since = stamp();
      fetchPolicyBrief(endpoints, { bucketKey, customerKey: who }, controller.signal).then(
        (view) => settle({ view, since }),
        () => settle({ failed: true }),
      );
    }
  }, [wanted, briefs]);

  useEffect(() => {
    const controllers = running.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, []);

  return {
    briefOf: (bucketKey: string): GuideBrief => briefs[keyOf(revision, customerKey, bucketKey)],
    /** 실패한 것을 지우면 위 효과가 다시 읽는다. */
    retry: (bucketKey: string) => setBriefs((current) => ({ ...current, [keyOf(revision, customerKey, bucketKey)]: undefined })),
  };
}
