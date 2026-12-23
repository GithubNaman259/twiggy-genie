/**
 * @module web/lib/format
 * @requirement M4, G1, G3
 * @why  Shared INR formatting, spice indicators, and status badge colors matching
 *       docs/DESIGN.md tokens (never rely on color alone — always pair with labels).
 */

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees.toLocaleString("en-IN") : rupees.toFixed(2)}`;
}

export function spiceLabel(level: number): string {
  if (level <= 0) return "No spice";
  if (level === 1) return "Mild";
  if (level === 2) return "Light";
  if (level === 3) return "Medium";
  if (level === 4) return "Spicy";
  return "Fiery";
}

export const ORDER_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  PLACED: { label: "Order placed", badgeClass: "bg-genie-soft text-genie-dark" },
  ACCEPTED: { label: "Accepted by kitchen", badgeClass: "bg-twiggy-orange-soft text-twiggy-orange" },
  PREPARING: { label: "Preparing your food", badgeClass: "bg-amber-50 text-warning" },
  OUT_FOR_DELIVERY: { label: "Out for delivery", badgeClass: "bg-genie-soft text-genie-purple" },
  DELIVERED: { label: "Delivered", badgeClass: "bg-emerald-50 text-success" },
  CANCELLED: { label: "Cancelled", badgeClass: "bg-red-50 text-danger" },
};

export const DATASET_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export const ALLERGEN_OPTIONS = [
  { id: "peanut", label: "Peanut" },
  { id: "tree_nut", label: "Tree nut" },
  { id: "dairy", label: "Dairy" },
  { id: "gluten", label: "Gluten" },
  { id: "soy", label: "Soy" },
  { id: "egg", label: "Egg" },
  { id: "shellfish", label: "Shellfish" },
  { id: "fish", label: "Fish" },
] as const;

export const DIET_OPTIONS = [
  { id: "veg", label: "Vegetarian" },
  { id: "jain", label: "Jain" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "nonveg", label: "Non-Veg" },
] as const;
