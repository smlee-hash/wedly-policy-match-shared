// 「단계 도움」은 처음에 펼쳐 있다. 접은 것은 이 기기에 사람마다 기억한다.
import { useEffect, useState } from "react";

export function useHelpFold(name: string): [open: boolean, toggle: () => void] {
  const key = `policy-work:help-closed:${name}`;
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(key) !== "1");
    } catch {
      // 저장 자리를 못 쓰는 브라우저에서는 늘 펼친 채로 시작한다.
    }
  }, [key]);
  const toggle = () => {
    setOpen(!open);
    try {
      if (open) window.localStorage.setItem(key, "1");
      else window.localStorage.removeItem(key);
    } catch {
      // 기억하지 못해도 접고 펴기는 된다.
    }
  };
  return [open, toggle];
}
