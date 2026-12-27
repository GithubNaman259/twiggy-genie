/**
 * @module web/agent/confirmationGate
 * @requirement M4, M5
 * @why  Enforces human consent IN CODE (not just the prompt) inside Genie.
 *       place_order is blocked unless:
 *         (a) a preview was shown for confirmationId X,
 *         (b) a NEW user message arrived after that preview, and
 *         (c) that message is an unambiguous affirmative (UI Confirm button OR clean
 *             yes/haan/confirm text containing NO edit/negation/question markers).
 *       For HIGH_VALUE (> ₹2,000), requires an explicit second confirmation.
 */

export interface PendingPreviewState {
  readonly confirmationId: string;
  readonly totalPaise: number;
  readonly requiredAcknowledgements: readonly string[];
  readonly highValuePrompted: boolean;
}

export interface ConfirmationAction {
  readonly type: "confirm_order" | "confirm_high_value";
  readonly confirmationId: string;
}

export interface GateDecision {
  readonly allowed: boolean;
  readonly reason: string;
  readonly acknowledged: string[];
  readonly needsHighValueSecondConfirm: boolean;
}

const AFFIRMATIVE_RE =
  /^\s*(yes|yep|yeah|yup|ok|okay|sure|confirm|confirmed|go\s+ahead|place\s+it|order\s+it|order\s+kar\s+do|haan|ha|han|theek\s+hai|kar\s+do|book\s+it|proceed|looks\s+good|sounds\s+good)([,\s]+(yes|ok|okay|please|go\s+ahead|confirm|place\s+it|order\s+it|kar\s+do|order\s+kar\s+do|book\s+it|proceed|bhai|ji))*[\s!.]*$/i;

// Reject any message that looks like an edit, hesitation, negation, or question.
const MODIFICATION_OR_NEGATION_RE =
  /\b(but|wait|except|change|swap|remove|delete|add|instead|cancel|stop|hold|no|nope|nah|nahi|mat|less|more|make\s+it|actually|only|maybe|hmm)\b|\?/i;

export function isCleanAffirmative(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  if (MODIFICATION_OR_NEGATION_RE.test(trimmed)) return false;
  return AFFIRMATIVE_RE.test(trimmed);
}

/**
 * Evaluates whether place_order may proceed for the current turn.
 */
export function evaluateConfirmationGate(input: {
  pendingPreview: PendingPreviewState | null;
  requestedConfirmationId: string;
  userMessage: string;
  uiAction?: ConfirmationAction | null;
  previewShownInThisTurn: boolean;
  highValuePromptedInThisTurn?: boolean;
}): GateDecision {
  const {
    pendingPreview,
    requestedConfirmationId,
    userMessage,
    uiAction,
    previewShownInThisTurn,
    highValuePromptedInThisTurn = false,
  } = input;

  if (!pendingPreview) {
    return {
      allowed: false,
      reason: "No order preview has been shown yet. Call preview_order first and wait for user consent.",
      acknowledged: [],
      needsHighValueSecondConfirm: false,
    };
  }

  if (previewShownInThisTurn) {
    return {
      allowed: false,
      reason: "Preview was just created in this turn. Show the preview card and wait for a new user confirmation message.",
      acknowledged: [],
      needsHighValueSecondConfirm: false,
    };
  }

  if (requestedConfirmationId !== pendingPreview.confirmationId) {
    return {
      allowed: false,
      reason: "confirmation_id does not match the latest preview shown to the user.",
      acknowledged: [],
      needsHighValueSecondConfirm: false,
    };
  }

  const requiresHighValue = pendingPreview.requiredAcknowledgements.includes("HIGH_VALUE");
  const allRequired = [...pendingPreview.requiredAcknowledgements];

  // Fast, unambiguous path: explicit UI button click.
  if (uiAction && uiAction.confirmationId === pendingPreview.confirmationId) {
    if (requiresHighValue && uiAction.type !== "confirm_high_value") {
      return {
        allowed: false,
        reason: "This order exceeds ₹2,000. Ask the user for a second explicit confirmation of the total amount.",
        acknowledged: [],
        needsHighValueSecondConfirm: true,
      };
    }
    return {
      allowed: true,
      reason: "Explicit UI confirmation received.",
      acknowledged: allRequired,
      needsHighValueSecondConfirm: false,
    };
  }

  // Text path: strict affirmative check rejecting negations/edits/questions.
  if (!isCleanAffirmative(userMessage)) {
    return {
      allowed: false,
      reason: "User message is not an unambiguous confirmation (may contain edits, negation, or hesitation). Confirm again before placing.",
      acknowledged: [],
      needsHighValueSecondConfirm: false,
    };
  }

  // High-value orders require a second distinct affirmative in a NEW user turn after prompting.
  if (requiresHighValue && (!pendingPreview.highValuePrompted || highValuePromptedInThisTurn)) {
    return {
      allowed: false,
      reason: "Order exceeds ₹2,000 (HIGH_VALUE). Ask the user one more time with the exact total amount and wait for a new reply before placing.",
      acknowledged: [],
      needsHighValueSecondConfirm: true,
    };
  }

  return {
    allowed: true,
    reason: requiresHighValue
      ? "Explicit second confirmation received for high-value order."
      : "Explicit affirmative user reply received.",
    acknowledged: allRequired,
    needsHighValueSecondConfirm: false,
  };
}
