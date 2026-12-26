// 할 일 제목 앞 그림 — 같은 뜻은 어느 화면에서나 같은 그림이어야 해서 한곳에 둔다.
import type { IconType } from "react-icons";
import { IoBusiness, IoCall, IoChatbubble, IoClipboard, IoDocumentText, IoFlag } from "react-icons/io5";
import type { DutyLine } from "../../../serve/policy-work/duty";

const CONTACT_ICON = { phone: IoCall, docs: IoDocumentText, talk: IoChatbubble } as const;
/** 제목 앞 그림 — 어떤 일인지로 고른다. 여기 없는 일은 연락 방법을 따른다. */
const KIND_ICON: Readonly<Record<string, IconType>> = {
  owner: IoBusiness,
  first_contact: IoCall,
  first_guide: IoCall,
  promise: IoCall,
  set_date: IoCall,
  check_in: IoCall,
  basics: IoDocumentText,
  docs: IoDocumentText,
  contract: IoFlag,
  received: IoFlag,
  invoice: IoFlag,
  paid: IoFlag,
};
export const dutyIcon = ({ kind, contact }: Pick<DutyLine, "kind" | "contact">): IconType =>
  (Object.hasOwn(KIND_ICON, kind) ? KIND_ICON[kind] : undefined) ?? (contact ? CONTACT_ICON[contact] : IoClipboard);
