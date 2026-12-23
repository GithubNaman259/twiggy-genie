/**
 * @module api/domain/preferences
 * @requirement G2 (preference memory, suggestion only)
 * @why  Computes a user's top restaurants and dishes strictly from their own
 *       completed/non-cancelled order history. Exposed as suggestions only —
 *       never triggers an auto-order.
 */

import type { OrderRecord } from "./types.js";

export interface UserPreferencesSummary {
  readonly orderCount: number;
  readonly topRestaurants: ReadonlyArray<{
    readonly restaurantId: string;
    readonly restaurantName: string;
    readonly count: number;
  }>;
  readonly topDishes: ReadonlyArray<{
    readonly dishId: string;
    readonly dishName: string;
    readonly restaurantId: string;
    readonly restaurantName: string;
    readonly count: number;
  }>;
  readonly usualPrompt: string | null;
}

export function computeUserPreferences(orders: readonly OrderRecord[]): UserPreferencesSummary {
  const validOrders = orders.filter((o) => o.cancelledAt === null);
  const restCounts = new Map<string, { restaurantName: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dishName: string; restaurantId: string; restaurantName: string; count: number }
  >();

  for (const order of validOrders) {
    const r = restCounts.get(order.restaurantId) ?? {
      restaurantName: order.restaurantNameSnapshot,
      count: 0,
    };
    r.count++;
    restCounts.set(order.restaurantId, r);

    for (const item of order.items) {
      const d = dishCounts.get(item.dishId) ?? {
        dishName: item.nameSnapshot,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantNameSnapshot,
        count: 0,
      };
      d.count += item.quantity;
      dishCounts.set(item.dishId, d);
    }
  }

  const topRestaurants = [...restCounts.entries()]
    .map(([restaurantId, v]) => ({ restaurantId, ...v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const topDishes = [...dishCounts.entries()]
    .map(([dishId, v]) => ({ dishId, ...v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const topDish = topDishes[0];
  const usualPrompt = topDish
    ? `Order my usual: ${topDish.dishName} from ${topDish.restaurantName}`
    : null;

  return {
    orderCount: validOrders.length,
    topRestaurants,
    topDishes,
    usualPrompt,
  };
}
