export interface ShortReplyOptions {
  hinglish?: boolean;
  mealSlot?: string;
  userName?: string;
}

const CONFIRM_OR_INTENT_BLOCK =
  /\b(yes|yeah|yep|ok|okay|sure|confirm|confirmed|go ahead|place|order|haan|ha|kar do|kardo|theek|no|nope|nahi|cancel|stop|veg|jain|nonveg|egg|dosa|biryani|paneer|idly|idli|menu|cart|schedule|group|under|above|below)\b|\d/i;

const GREETING_RE = /^(hi+|hello+|hey+|helo+|yo|namaste+|hola|sup|good (morning|afternoon|evening|night))$/;
const STATUS_RE = /^(how are you|how r u|kaise ho|kya haal|who are you|what are you)$/;
const THANKS_RE = /^(thanks|thank you|thank u|thx|ty|tysm|shukriya|dhanyavaad|bahut shukriya)$/;
const HELP_RE = /^(help|what can you do|commands)$/;
const BYE_RE = /^(bye+|goodbye|see ya|see you|good night|tc|take care|bye bye)$/;

export function matchDeterministicShortReply(
  rawText: string,
  opts: ShortReplyOptions = {},
): string | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 40) return null;

  const normalized = trimmed
    .toLowerCase()
    .replace(/[!?.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized || CONFIRM_OR_INTENT_BLOCK.test(normalized)) {
    return null;
  }

  const firstName = opts.userName?.trim().split(/\s+/)[0];
  const nameTag = firstName ? ` ${firstName}` : "";
  const slot = (opts.mealSlot || "meal").toLowerCase();
  const hinglish = opts.hinglish === true;

  if (GREETING_RE.test(normalized)) {
    return hinglish
      ? `Namaste${nameTag}! Btao aaj ${slot} mein kya khana hai? Spicy, sweet, ya koi specific dish & budget btao — main safe options dhoondh dunga.`
      : `Hey${nameTag}! Ready for ${slot} — tell me what you're craving, your budget, or ask to check your cart.`;
  }

  if (STATUS_RE.test(normalized)) {
    return hinglish
      ? `Main bilkul badhiya hoon${nameTag}! Main Twiggy Genie hoon — safe dishes dhoondhne, group orders banane, aur scheduled orders lagane ke liye hamesha ready.`
      : `Doing great${nameTag}! I'm Twiggy Genie — tell me a dish, cuisine, or budget and I'll find safe matches in seconds.`;
  }

  if (THANKS_RE.test(normalized)) {
    return hinglish
      ? `Most welcome${nameTag}! Jab bhi kuch order karna ho, track karna ho, ya group link chahiye ho, bas btao.`
      : `You're welcome${nameTag}! Let me know anytime you want to search dishes, edit your cart, or start a group order.`;
  }

  if (HELP_RE.test(normalized)) {
    return hinglish
      ? `Main ye sab kar sakta hoon: 1) Safe dishes dhoondhna (diet & allergens ke saath), 2) Cart manage karke order confirm karna, 3) Group order link banana, 4) Specific time par food schedule karna.`
      : `Here's what I can help with: 1) Safe restaurant & dish search, 2) Cart edits & two-step checkout, 3) Group order links for friends, 4) Scheduled future orders by time or delay.`;
  }

  if (BYE_RE.test(normalized)) {
    return hinglish
      ? `Bye${nameTag}! Jab bhi bhook lage, Twiggy Genie hazir hai.`
      : `See you soon${nameTag}! Come back whenever you're hungry.`;
  }

  return null;
}
