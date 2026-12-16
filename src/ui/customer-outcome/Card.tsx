/**
 * 이중 베젤 카드 — ERP `components/ui/Card.tsx` 의 기본 모양(바깥 연파랑 셸 + 안쪽 흰 카드)과 같은 클래스를 그린다.
 * 클래스 글자는 `ui/policy-deadline/classes.ts` 한 곳에서 가져온다(source-rules.test.ts 가 지킨다).
 */
import type { HTMLAttributes } from "react";
import { bezelCoreClass, bezelShellClass, type CardPadding } from "../policy-deadline/classes";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: CardPadding;
  clip?: boolean;
}

export function Card({ padding = "md", clip = true, className, children, ...props }: CardProps) {
  return (
    <div className={bezelShellClass(className)} {...props}>
      <div className={bezelCoreClass(padding, clip)}>{children}</div>
    </div>
  );
}
