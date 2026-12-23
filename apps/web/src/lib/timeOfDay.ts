/**
 * @module web/lib/timeOfDay
 * @requirement Bonus (time-of-day suggestions in IST)
 * @why  Returns Asia/Kolkata meal-period label and quick-prompt chips for Genie so
 *       starters feel context-aware with zero external API keys ($0).
 */

const IST_OFFSET_MS = 330 * 60_000;

export interface MealSuggestions {
  readonly period: "Breakfast" | "Lunch" | "Evening Snacks" | "Dinner" | "Late Night";
  readonly chips: readonly string[];
}

export function getIstMealSuggestions(now: Date = new Date()): MealSuggestions {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const hour = ist.getUTCHours();

  if (hour >= 6 && hour < 11) {
    return {
      period: "Breakfast",
      chips: [
        "Light South Indian breakfast under ₹250",
        "Mild Jain breakfast near me",
        "Quick dosa arriving in 30 min",
        "Make it two",
      ],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      period: "Lunch",
      chips: [
        "Something spicy under ₹300, no peanuts",
        "Light Jain lunch under ₹250",
        "Order 10 paneer biryanis for the office",
        "Bina soy ke Chinese lunch chahiye",
      ],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      period: "Evening Snacks",
      chips: [
        "Crispy street food snack under ₹200",
        "Spicy evening snack, no peanuts",
        "Dessert under ₹150",
        "Make it two",
      ],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      period: "Dinner",
      chips: [
        "Something spicy under ₹300, no peanuts",
        "Vegetarian dinner without dairy under ₹350",
        "Order 10 paneer biryanis for the office",
        "Bina soy ke Chinese dinner chahiye",
      ],
    };
  }
  return {
    period: "Late Night",
    chips: [
      "What's open right now near me?",
      "Spicy biryani under ₹350",
      "Dessert under ₹200",
      "Make it two",
    ],
  };
}
