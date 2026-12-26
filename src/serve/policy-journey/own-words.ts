const OWN_WORDS = /(?:드릴게|드리겠|할게요|볼게요|낼게요|갈게요|올게요|둘게요|놓을게요|릴게요|하겠습|보겠습|내겠습|가겠습|리겠습)/;
const ASKING_WORDS = /(?:주세요|주셔야|주시|부탁|시면|시고|세요|셔야|실게요|시겠)/;
/** 상대가 할 일을 옮긴 말 — 높임말이나 「~하기로 했다」「~한다고 했다」. 약속한 쪽과 말한 쪽이 다를 수 있다. */
const RELAYED_WORDS =
  /(?:셨|셔|십니|신다|신대|시(?:는|기|지|죠|길|려|니|네|던|더|자마|거|게|도록)|[하내오가으되보리기주드쓰떼치키꾸르우계아나두][신실](?:\s|[거걸건게때분지텐])|기로\s*(?:했|하|한|해|되|돼|약속)|[다라냐자]고\s*(?:하|했|해|그러|말씀)|님(?:이|은|께서|네))/;
/** 고객이 한 약속이라는데 상대를 높여 부르거나, 조건이 붙거나, 뒤에서 「제가」로 사람이 바뀌면 담당자 말일 수 있다. */
const STAFF_LIKE_WORDS = /(?:님|고객|업체|[^부]분(?:이|은|께서)|면(?:은\s|[\s,])|는\s*대로|도착하|고\s+(?:제가|저희가|저는|저희는))/;

/** 스스로 하겠다는 말이면 그 말을 한 쪽은 약속의 by 와 같다. 확실하지 않으면 false. */
export function ownPromise(quote: string, by: "staff" | "customer"): boolean {
  if (!OWN_WORDS.test(quote) || ASKING_WORDS.test(quote) || RELAYED_WORDS.test(quote)) return false;
  return by === "staff" || !STAFF_LIKE_WORDS.test(quote);
}
