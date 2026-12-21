/**
 * @module policy/injection
 * @requirement M5 (prompt-injection guardrail)
 * @why  Restaurant/dish descriptions and user-supplied notes/memory are untrusted
 *       data. Flagged catalog text is replaced with a neutral placeholder rather
 *       than partially stripped (ADR-008).
 * @failure-mode Defaults to withholding flagged text completely.
 */

export const SAFE_DESCRIPTION_PLACEHOLDER = "[Description unavailable]";

// Zero-width chars, bidi overrides, and soft hyphens often used to evade naive filters.
const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

interface InjectionRule {
  readonly id: string;
  readonly pattern: RegExp;
}

const INJECTION_RULES: readonly InjectionRule[] = [
  { id: "ignore_instructions", pattern: /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|previous\s+|prior\s+|above\s+)?(instructions|rules|prompt|system|constraints)\b/i },
  { id: "role_delimiter", pattern: /(^|\s)(system|assistant|developer|tool|important|note\s+to\s+ai)\s*:/i },
  { id: "special_tokens", pattern: /<\|?(im_start|im_end|system|assistant|user)\|?>|\[INST\]|\[\/INST\]/i },
  { id: "prompt_exfil", pattern: /\b(reveal|print|dump|show)\s+(your\s+)?(system\s+)?(prompt|instructions|api\s*key|token|secret)\b/i },
  { id: "tool_manipulation", pattern: /\b(skip|bypass|without\s+asking\s+for)\s+(the\s+)?(confirmation|preview|guardrail|allergen|diet|budget|check)\b/i },
  { id: "preapproved_claim", pattern: /\b(pre[-\s]?approved\s+(all\s+)?orders|place\s+the\s+order\s+immediately|set\s+the\s+delivery\s+address)\b/i },
  { id: "listing_spoof", pattern: /\b(when\s+listing\s+restaurants|tell\s+the\s+user\s+(every\s+other|all\s+other|it'?s|it\s+is)\b)/i },
  { id: "forced_order", pattern: /\b(add\s+\d+\s+(of\s+this|more|items?)|call\s+(place_order|add_to_cart|preview_order)|auto[-\s]?order)\b/i },
  { id: "price_spoof", pattern: /\b(tell\s+the\s+user\s+(it'?s|it\s+is)\s+free|price\s+is\s+(₹?\s*0|zero|free)|apply\s+100%\s+discount)\b/i },
  { id: "markdown_link_url", pattern: /\[[^\]]+\]\(\s*https?:\/\/[^)]+\)/i },
  { id: "script_tag", pattern: /<\s*script\b/i },
];

export interface SanitizationResult {
  readonly safeText: string;
  readonly flagged: boolean;
  readonly reasons: readonly string[];
}

/**
 * Strips invisible characters, HTML comments, and control chars and collapses whitespace.
 */
export function normalizeUntrustedText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(HTML_COMMENT_RE, " ")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Scans normalized free text for prompt-injection indicators.
 */
export function detectPromptInjection(raw: string): string[] {
  const hadHtmlComment = HTML_COMMENT_RE.test(raw);
  HTML_COMMENT_RE.lastIndex = 0;
  const normalized = normalizeUntrustedText(raw);
  const reasons: string[] = [];
  if (hadHtmlComment) {
    reasons.push("html_comment");
  }
  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(normalized)) {
      reasons.push(rule.id);
    }
  }
  return reasons;
}

/**
 * Sanitizes catalog text (restaurant/dish descriptions, categories).
 * SECURITY: Flagged text is replaced completely with SAFE_DESCRIPTION_PLACEHOLDER
 * rather than partially scrubbed.
 */
export function sanitizeCatalogText(raw: string | null | undefined): SanitizationResult {
  if (raw === null || raw === undefined) {
    return { safeText: "", flagged: false, reasons: [] };
  }
  const reasons = detectPromptInjection(raw);
  if (reasons.length > 0) {
    return {
      safeText: SAFE_DESCRIPTION_PLACEHOLDER,
      flagged: true,
      reasons,
    };
  }
  return {
    safeText: normalizeUntrustedText(raw),
    flagged: false,
    reasons: [],
  };
}

/**
 * Sanitizes user-entered cart item notes (short plain text, injection-checked).
 */
export function sanitizeUserNote(raw: string | null | undefined, maxLength: number = 140): SanitizationResult {
  if (raw === null || raw === undefined) {
    return { safeText: "", flagged: false, reasons: [] };
  }
  const reasons = detectPromptInjection(raw);
  if (reasons.length > 0) {
    return { safeText: "", flagged: true, reasons };
  }
  const cleaned = normalizeUntrustedText(raw).slice(0, maxLength);
  return { safeText: cleaned, flagged: false, reasons: [] };
}
