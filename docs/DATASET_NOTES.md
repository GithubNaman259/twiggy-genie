# Dataset Notes (Pending Official Dataset)

> Status: **Waiting for the official dataset to be placed in `data/`** (120 restaurants, 3,000 dishes, 40 sample user intents).
> Do not write dataset-dependent seed logic, allergen vocabulary assumptions, or spice-scale thresholds until every question below is answered from the real files.

## Open Audit Checklist (Day 1)

1. **Open/closed representation:** Is there an `is_open` boolean flag, opening/closing hours (and timezone), or both? What share of restaurants are open at off-peak IST (e.g. 03:00 IST)?
2. **Allergen vocabulary:** Exact canonical allergen tags across the 3,000 dishes. Is there a "may contain traces" field? Is `coconut` treated as a tree nut?
3. **Spice scale:** Exact values/range (e.g. 0–3, 1–5, or strings) and what counts as "spicy" vs "less spicy".
4. **Diet classification:** Is veg/non-veg dish-level? Is `egg` explicitly distinguishable from `veg` and `nonveg` for `eggetarian`? How clean is `jain_friendly` (e.g. check onion/garlic/potato/mushroom)?
5. **Cities & coordinates:** Exact 6 city names (and any aliases like Bangalore/Bengaluru), lat/lng validity, and per-city centroids.
6. **40 sample intents:** Does each include a profile and expected outcome (`order` / `clarify` / `refuse` / `edit`)? How is "under ₹N" defined (dish price vs total payable)?
7. **Prompt-injection findings:** Which fields contain injection payloads (restaurant descriptions, dish descriptions, names, categories)? Store exact sample patterns and count.
8. **Money & data quality:** Are prices in integer rupees or floats/strings? Any duplicate IDs, nulls, missing prep times, odd prices, or malformed rows?
9. **False-positive audit:** Run the word-boundary allergen scanner over all 3,000 dishes and record any false positives vs tags (e.g. `eggplant`, `butternut`, `nutmeg`, `water chestnut`).
