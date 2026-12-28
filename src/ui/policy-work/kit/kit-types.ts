// 「컨설팅 진행 관리」의 다섯 탭이 함께 쓰는 부품이 받는 값. 부품은 이 값만 그리고 스스로 셈하거나 채우지 않는다.
// 자료에 없는 값은 null 로 넘긴다. 이름은 서버가 주는 값과 같다.
import type { DutyCard, TalkKind } from "../../../serve/policy-duty/today-types";

/** 일의 종류 여섯 가지. 색과 그림이 이것으로 정해진다. */
export type JobKind = DutyCard;

/** 고객과 나눈 이야기 하나. */
export interface TalkNote {
  id: string;
  /** 한국 날짜 `YYYY-MM-DD`. */
  day: string;
  how: "phone" | "talk";
  text: string;
  /** 걸었지만 받지 않은 전화. 이야기한 것으로 세지 않는다. */
  missed?: boolean;
}

/** 부탁할 것 하나. 이름과 함께 어디서 어떻게 받는지까지 말한다. */
export interface AskWord {
  name: string;
  say: string;
}

/** 카톡 글 두 가지. after = 통화한 뒤 정리해서 보내는 글, missed = 전화를 안 받을 때 통화하려고 보내는 글. */
export type KakaoWay = TalkKind;

/** 대표님께 하는 말 한 벌. */
export interface CallWords {
  /** 전화로 하는 말. */
  say: readonly string[];
  /** 전화로 하나씩 부탁할 것. 비면 번호 목록을 그리지 않는다. */
  needs: readonly AskWord[];
  /** 전화를 끊기 전에 하는 말. */
  end: string | null;
  /** 보낼 글이 없으면 null. */
  talk: Readonly<Record<KakaoWay, string | null>>;
}

/** 결과 후보 하나. */
export interface PickChoice {
  id: string;
  title: string;
  /** 고르면 무슨 일이 이어지는지. */
  desc: string;
}

/** 표시할 것 하나. */
export interface CheckItem {
  id: string;
  name: string;
  /** 이름 아래 덧붙이는 꼬리표나 설명. */
  text?: string;
}
