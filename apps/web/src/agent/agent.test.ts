import { describe, expect, it } from "vitest";
import { extractStatedAvoidAllergens, mergeConversationAllergens } from "./allergens";
import { evaluateConfirmationGate, isCleanAffirmative } from "./confirmationGate";
import { summarizeToolCall, summarizeToolResult } from "./trace";
import { getIstMealSuggestions } from "../lib/timeOfDay";

describe("agent/allergens", () => {
  it("extracts stated allergens across English and Hinglish and ignores false positives", () => {
    expect(extractStatedAvoidAllergens("Thai food, no peanuts please")).toEqual(["peanut"]);
    expect(extractStatedAvoidAllergens("I am allergic to soy and dairy")).toEqual(["dairy", "soy"]);
    expect(extractStatedAvoidAllergens("jain food, gluten-free")).toEqual(["gluten"]);
    expect(extractStatedAvoidAllergens("bina peanut aur egg")).toEqual(["egg", "peanut"]);
    expect(extractStatedAvoidAllergens("no eggplant please")).toEqual([]);
    expect(extractStatedAvoidAllergens("I love peanut butter")).toEqual([]);

    expect(mergeConversationAllergens(["peanut"], "without dairy")).toEqual(["dairy", "peanut"]);
  });
});

describe("agent/confirmationGate", () => {
  const normalPreview = {
    confirmationId: "conf-1",
    totalPaise: 45000,
    requiredAcknowledgements: [],
    highValuePrompted: false,
  };
  const highValuePreview = {
    confirmationId: "conf-2",
    totalPaise: 250000,
    requiredAcknowledgements: ["HIGH_VALUE", "OVER_BUDGET"],
    highValuePrompted: false,
  };

  it("rejects ambiguous, edited, negated, or question replies", () => {
    expect(isCleanAffirmative("yes")).toBe(true);
    expect(isCleanAffirmative("haan kar do")).toBe(true);
    expect(isCleanAffirmative("Confirm!")).toBe(true);
    expect(isCleanAffirmative("yes, wait, remove the raita")).toBe(false);
    expect(isCleanAffirmative("ok but swap paneer for something less spicy")).toBe(false);
    expect(isCleanAffirmative("nahi cancel")).toBe(false);
    expect(isCleanAffirmative("yes?")).toBe(false);
    expect(isCleanAffirmative("done")).toBe(false);
  });

  it("blocks same-turn, missing-preview, mismatched-id, and enforces HIGH_VALUE second confirm", () => {
    expect(
      evaluateConfirmationGate({
        pendingPreview: null,
        requestedConfirmationId: "conf-1",
        userMessage: "yes",
        previewShownInThisTurn: false,
      }).allowed,
    ).toBe(false);

    expect(
      evaluateConfirmationGate({
        pendingPreview: normalPreview,
        requestedConfirmationId: "conf-1",
        userMessage: "yes",
        previewShownInThisTurn: true,
      }).allowed,
    ).toBe(false);

    expect(
      evaluateConfirmationGate({
        pendingPreview: normalPreview,
        requestedConfirmationId: "conf-1",
        userMessage: "yes, wait make it two",
        previewShownInThisTurn: false,
      }).allowed,
    ).toBe(false);

    const okNormal = evaluateConfirmationGate({
      pendingPreview: normalPreview,
      requestedConfirmationId: "conf-1",
      userMessage: "yes",
      previewShownInThisTurn: false,
    });
    expect(okNormal.allowed).toBe(true);

    // First "yes" on HIGH_VALUE must block and request a second explicit confirmation!
    const firstHigh = evaluateConfirmationGate({
      pendingPreview: highValuePreview,
      requestedConfirmationId: "conf-2",
      userMessage: "yes",
      previewShownInThisTurn: false,
    });
    expect(firstHigh.allowed).toBe(false);
    expect(firstHigh.needsHighValueSecondConfirm).toBe(true);

    // Same-turn retry after HIGH_VALUE prompt MUST remain blocked until a new user turn!
    const sameTurnHighRetry = evaluateConfirmationGate({
      pendingPreview: { ...highValuePreview, highValuePrompted: true },
      requestedConfirmationId: "conf-2",
      userMessage: "yes",
      previewShownInThisTurn: false,
      highValuePromptedInThisTurn: true,
    });
    expect(sameTurnHighRetry.allowed).toBe(false);
    expect(sameTurnHighRetry.needsHighValueSecondConfirm).toBe(true);

    // Second confirmation after prompting succeeds with all required acks.
    const secondHigh = evaluateConfirmationGate({
      pendingPreview: { ...highValuePreview, highValuePrompted: true },
      requestedConfirmationId: "conf-2",
      userMessage: "confirm",
      previewShownInThisTurn: false,
    });
    expect(secondHigh.allowed).toBe(true);
    expect(secondHigh.acknowledged).toEqual(["HIGH_VALUE", "OVER_BUDGET"]);

    // UI explicit high-value confirm button succeeds directly.
    const uiHigh = evaluateConfirmationGate({
      pendingPreview: highValuePreview,
      requestedConfirmationId: "conf-2",
      userMessage: "",
      uiAction: { type: "confirm_high_value", confirmationId: "conf-2" },
      previewShownInThisTurn: false,
    });
    expect(uiHigh.allowed).toBe(true);
    expect(uiHigh.acknowledged).toEqual(["HIGH_VALUE", "OVER_BUDGET"]);
  });
});

describe("agent/trace", () => {
  it("formats readable one-liners for G1 tool trace", () => {
    expect(
      summarizeToolCall("search_restaurants", { veg_only: true, max_price: 300, avoid_allergens: ["peanut"] }),
    ).toContain("veg");
    expect(
      summarizeToolResult("preview_order", false, { totals: { totalPaise: 32500 }, requiredAcknowledgements: [] }),
    ).toContain("₹325");
  });
});

describe("lib/timeOfDay", () => {
  it("selects meal period based on IST (+05:30)", () => {
    // 2026-12-24T03:00:00Z = 08:30 IST -> Breakfast
    expect(getIstMealSuggestions(new Date("2026-12-24T03:00:00Z")).period).toBe("Breakfast");
    // 2026-12-24T07:30:00Z = 13:00 IST -> Lunch
    expect(getIstMealSuggestions(new Date("2026-12-24T07:30:00Z")).period).toBe("Lunch");
    // 2026-12-24T15:00:00Z = 20:30 IST -> Dinner
    expect(getIstMealSuggestions(new Date("2026-12-24T15:00:00Z")).period).toBe("Dinner");
    // 2026-12-24T19:00:00Z = 00:30 IST -> Late Night
    expect(getIstMealSuggestions(new Date("2026-12-24T19:00:00Z")).period).toBe("Late Night");
  });
});
