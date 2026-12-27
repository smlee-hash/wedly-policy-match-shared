import { SaveProblemLine } from "../parts";
import type { Log } from "./use-log";

/** 못 저장한 까닭은 누른 줄 아래에만. 저장기의 되돌리기는 처음 저장한 자리를 적어 두므로 자리를 가리지 않는다. */
export function PressedProblem({ log, at }: { log: Log; at: string }) {
  return log.pressed === at ? <SaveProblemLine saver={log.saver} from={log.saver.problem?.from} /> : null;
}
