// 「할 일로 만들기」와 그 알림.
import { toast } from "@wedly/ui-shared/design/toast";
import type { GuideActions, GuidePolicy } from "./guide-types";
import { keyOf, unopened } from "./verdict";

export function madeNotice(p: GuidePolicy): { title: string; description: string } {
  const n = p.lacks.length;
  // 조건을 아직 모르는 정책은 모자란 것이 있는지도 모르므로 무슨 일인지 단정하지 않는다.
  const what = n ? `모자란 ${n}가지를 ` : unopened(p) ? "" : "신청하기를 ";
  return { title: `${what}할 일로 만들었습니다.`, description: `${p.customerName}, ${p.name}` };
}

// 화면이 단추를 잠그기 전에 두 번 눌려도 일이 두 개 생기지 않게 한다. 뒤에 누른 쪽도 같은 일이 끝날 때까지 기다린다.
const making = new Map<string, Promise<void>>();

export function announceMake(policy: GuidePolicy, actions: GuideActions): Promise<void> {
  const key = keyOf(policy);
  const { makeJob } = actions;
  if (!makeJob) return Promise.resolve();
  const going = making.get(key);
  if (going) return going;
  const run = makeOnce(policy, makeJob, actions).finally(() => making.delete(key));
  making.set(key, run);
  return run;
}

async function makeOnce(policy: GuidePolicy, makeJob: NonNullable<GuideActions["makeJob"]>, actions: GuideActions): Promise<void> {
  let id: string | null = null;
  try {
    id = await makeJob(policy);
  } catch {
    id = null;
  }
  if (!id) {
    toast.error("할 일로 만들지 못했습니다.", { description: "잠시 뒤 다시 눌러 주세요." });
    return;
  }
  const made = id;
  const { title, description } = madeNotice(policy);
  toast.success(title, { description, actions: [{ label: "지금 하기", onClick: () => actions.openJob(made) }] });
}
