/**
 * @module web/agent/allergens
 * @requirement M4, M5
 * @why  Deterministically extracts user-stated allergens from chat turns (including
 *       Hinglish phrasing like "bina peanut") and unions them additively across the
 *       entire conversation so follow-up turns never drop them even if the cart resets.
 */

const ALLERGEN_PHRASES: ReadonlyArray<{ canonical: string; patterns: readonly RegExp[] }> = [
  { canonical: "peanut", patterns: [/\b(peanut|peanuts|groundnut|groundnuts|moongphali|singdana)\b/i] },
  { canonical: "tree_nut", patterns: [/\b(tree\s*nuts?|almond|almonds|badam|cashew|cashews|kaju|walnut|walnuts|pista|pistachio)\b/i] },
  { canonical: "dairy", patterns: [/\b(dairy|milk|lactose|paneer|cheese|butter|ghee|cream|curd|dahi)\b/i] },
  { canonical: "gluten", patterns: [/\b(gluten|wheat|maida|atta)\b/i] },
  { canonical: "soy", patterns: [/\b(soy|soya|soybean|tofu)\b/i] },
  { canonical: "egg", patterns: [/\b(eggs?|anda|eggless)\b/i] },
  { canonical: "shellfish", patterns: [/\b(shellfish|prawn|prawns|shrimp|crab|lobster)\b/i] },
  { canonical: "fish", patterns: [/\b(fish|salmon|tuna|pomfret|surmai)\b/i] },
  { canonical: "sesame", patterns: [/\b(sesame|til|tahini)\b/i] },
  { canonical: "mustard", patterns: [/\b(mustard|rai|sarson)\b/i] },
];

// Negation / avoidance intent markers (English + Hinglish).
const AVOIDANCE_CONTEXT_RE =
  /\b(no|without|avoid|allergic\s+to|allergy|free|bina|nahi|mat|don'?t\s+(want|eat|add)|can'?t\s+eat|cannot\s+eat|intolerant)\b/i;

const EXCLUSIONS_RE = /\b(eggplant|butternut|nutmeg|water\s+chestnut|coconut\s+milk)\b/gi;

/**
 * Extracts allergens the user explicitly asked to avoid in a single message.
 */
export function extractStatedAvoidAllergens(message: string): string[] {
  const cleaned = message.replace(EXCLUSIONS_RE, " ");
  const hasContext = AVOIDANCE_CONTEXT_RE.test(cleaned) || /-\s*free\b/i.test(cleaned);
  if (!hasContext) return [];

  const found = new Set<string>();
  for (const spec of ALLERGEN_PHRASES) {
    if (spec.patterns.some((re) => re.test(cleaned))) {
      found.add(spec.canonical);
    }
  }
  return [...found].sort();
}

/**
 * Additive union of previously accumulated session allergens and new turn mentions.
 */
export function mergeConversationAllergens(
  existing: readonly string[],
  userMessage: string,
): string[] {
  const added = extractStatedAvoidAllergens(userMessage);
  return [...new Set([...existing, ...added])].sort();
}
