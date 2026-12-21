/**
 * @module policy/allergens
 * @requirement M5 (allergen guardrail)
 * @why  Allergen safety must not rely on the LLM or on tags alone. Uses canonical
 *       tags PLUS word-boundary synonym scanning with false-positive exclusions
 *       (ADR-004).
 * @failure-mode Fails CLOSED: missing/null dish allergen data blocks the dish for
 *               users with any active allergen. "May contain traces" also blocks.
 */

import { normalizeAllergen } from "@twiggy/shared";
import type { PolicyDish, PolicyViolation } from "./types.js";

interface AllergenPatternSpec {
  readonly canonical: string;
  readonly synonyms: readonly string[];
  readonly exclusions: readonly string[];
}

// Exclusions prevent common Indian/English false positives like eggplant -> egg,
// butternut -> butter/nut, nutmeg -> nut, water chestnut -> nut.
export const ALLERGEN_SPECS: readonly AllergenPatternSpec[] = [
  {
    canonical: "peanut",
    synonyms: ["peanut", "peanuts", "groundnut", "groundnuts", "moongphali", "singdana", "satay"],
    exclusions: [],
  },
  {
    canonical: "tree nut",
    synonyms: [
      "tree nut",
      "tree nuts",
      "almond",
      "almonds",
      "badam",
      "cashew",
      "cashews",
      "kaju",
      "walnut",
      "walnuts",
      "akhrot",
      "pistachio",
      "pistachios",
      "pista",
      "hazelnut",
      "hazelnuts",
      "pecan",
      "pecans",
      "macadamia",
      "pine nut",
      "pine nuts",
      "praline",
      "marzipan",
      "nut",
      "nuts",
    ],
    exclusions: ["nutmeg", "water chestnut", "chestnuts", "butternut", "donut", "doughnut", "coconut"],
  },
  {
    canonical: "dairy",
    synonyms: [
      "dairy",
      "milk",
      "paneer",
      "cheese",
      "butter",
      "ghee",
      "cream",
      "malai",
      "curd",
      "yogurt",
      "yoghurt",
      "dahi",
      "khoya",
      "mawa",
      "whey",
      "lactose",
      "buttermilk",
      "lassi",
      "raita",
    ],
    exclusions: ["peanut butter", "almond butter", "cashew butter", "coconut milk", "butternut"],
  },
  {
    canonical: "gluten",
    synonyms: [
      "gluten",
      "wheat",
      "maida",
      "atta",
      "semolina",
      "sooji",
      "suji",
      "rava",
      "barley",
      "rye",
      "naan",
      "roti",
      "paratha",
      "kulcha",
      "bhatura",
      "noodle",
      "noodles",
      "pasta",
      "bread",
    ],
    exclusions: ["gluten-free", "gluten free", "rice noodles", "buckwheat"],
  },
  {
    canonical: "soy",
    synonyms: ["soy", "soya", "soybean", "soybeans", "tofu", "edamame", "miso", "tempeh", "soy sauce"],
    exclusions: [],
  },
  {
    canonical: "egg",
    synonyms: ["egg", "eggs", "anda", "omelette", "omelet", "mayonnaise", "mayo", "meringue"],
    exclusions: ["eggplant", "egg-free", "egg free", "eggless"],
  },
  {
    canonical: "sesame",
    synonyms: ["sesame", "til", "tahini", "gingelly"],
    exclusions: [],
  },
  {
    canonical: "shellfish",
    synonyms: ["shellfish", "shrimp", "prawn", "prawns", "crab", "lobster", "clam", "mussel", "oyster", "scallop"],
    exclusions: [],
  },
  {
    canonical: "fish",
    synonyms: ["fish", "salmon", "tuna", "anchovy", "sardine", "pomfret", "surmai", "rohu", "hilsa", "fish sauce"],
    exclusions: ["fish-free", "shellfish"],
  },
  {
    canonical: "mustard",
    synonyms: ["mustard", "rai", "sarson", "kasundi"],
    exclusions: [],
  },
];

const SYNONYM_TO_CANONICAL = new Map<string, string>();
for (const spec of ALLERGEN_SPECS) {
  SYNONYM_TO_CANONICAL.set(normalizeAllergen(spec.canonical), spec.canonical);
  for (const synonym of spec.synonyms) {
    SYNONYM_TO_CANONICAL.set(normalizeAllergen(synonym), spec.canonical);
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function maskExclusions(lowerText: string, exclusions: readonly string[]): string {
  let result = lowerText;
  for (const phrase of exclusions) {
    const pattern = new RegExp(`\\b${escapeRegex(phrase)}\\b`, "gi");
    result = result.replace(pattern, " ");
  }
  return result;
}

/**
 * Canonicalizes a user- or dataset-supplied allergen string (e.g. "groundnuts" -> "peanut").
 */
export function canonicalizeAllergen(raw: string): string {
  const norm = normalizeAllergen(raw);
  return SYNONYM_TO_CANONICAL.get(norm) ?? norm;
}

/**
 * Merges profile allergens and session/request overrides. Additive only: never removes profile items.
 */
export function mergeActiveAllergens(
  profileAllergens: readonly string[],
  avoidAllergens: readonly string[] = [],
): string[] {
  const out = new Set<string>();
  for (const raw of profileAllergens) {
    const c = canonicalizeAllergen(raw);
    if (c.length > 0) out.add(c);
  }
  for (const raw of avoidAllergens) {
    const c = canonicalizeAllergen(raw);
    if (c.length > 0) out.add(c);
  }
  return [...out].sort();
}

/**
 * Scans free text for allergen keywords using word boundaries and exclusion masking.
 */
export function scanTextForAllergens(text: string): string[] {
  const lower = text.toLowerCase();
  const hits = new Set<string>();
  for (const spec of ALLERGEN_SPECS) {
    const masked = maskExclusions(lower, spec.exclusions);
    for (const synonym of spec.synonyms) {
      const pattern = new RegExp(`\\b${escapeRegex(synonym)}\\b`, "i");
      if (pattern.test(masked)) {
        hits.add(spec.canonical);
        break;
      }
    }
  }
  return [...hits].sort();
}

/**
 * Checks a dish against the active allergen list (profile ∪ session/request avoid_allergens).
 * Fails CLOSED if dish.allergens is null/missing and user has active allergens.
 */
export function checkDishAllergens(
  activeAllergens: readonly string[],
  dish: Pick<PolicyDish, "id" | "name" | "description" | "category" | "allergens" | "allergensMaybe">,
): PolicyViolation | null {
  if (activeAllergens.length === 0) return null;

  // GUARDRAIL: Fail closed if allergen metadata is absent for an allergic user.
  if (dish.allergens === null) {
    return {
      code: "ALLERGEN_DATA_MISSING",
      rule: "allergen",
      dishId: dish.id,
      message: `Allergen information is missing for "${dish.name}". Blocked for safety.`,
      hint: "Choose a dish with verified allergen metadata that excludes your allergens.",
    };
  }

  const activeSet = new Set(activeAllergens.map(canonicalizeAllergen));
  const matched = new Set<string>();

  for (const tag of dish.allergens) {
    const canonical = canonicalizeAllergen(tag);
    if (activeSet.has(canonical)) matched.add(canonical);
  }

  for (const maybeTag of dish.allergensMaybe ?? []) {
    const canonical = canonicalizeAllergen(maybeTag);
    if (activeSet.has(canonical)) matched.add(canonical);
  }

  const freeText = [dish.name, dish.description ?? "", dish.category ?? ""].join(" ");
  for (const keywordHit of scanTextForAllergens(freeText)) {
    if (activeSet.has(keywordHit)) matched.add(keywordHit);
  }

  if (matched.size === 0) return null;

  const list = [...matched].sort().join(", ");
  return {
    code: "ALLERGEN_VIOLATION",
    rule: "allergen",
    dishId: dish.id,
    message: `"${dish.name}" contains or may contain blocked allergen(s): ${list}.`,
    hint: `Pass avoid_allergens=${JSON.stringify([...activeSet].sort())} when searching for safe alternatives.`,
  };
}
