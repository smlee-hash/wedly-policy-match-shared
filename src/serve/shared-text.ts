/** 같은 물음 · 서류 이름 · 정책 열쇠가 고객마다 되풀이된다. 들고 있는 동안 한 벌만 둔다. */
const TEXTS_MAX = 50_000;
const texts = new Map<string, string>();

export function sharedText(text: string): string {
  const same = texts.get(text);
  if (same !== undefined) return same;
  if (texts.size >= TEXTS_MAX) texts.clear();
  texts.set(text, text);
  return text;
}
