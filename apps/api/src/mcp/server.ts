/**
 * @module api/mcp/server
 * @requirement M3, M5
 * @why  Registers the EXACT 8 required MCP tools over the shared domain services
 *       (never bypassing @twiggy/policy). Provides typed zod input & output schemas,
 *       structuredContent + readable ₹ text fallbacks, annotations, and clean
 *       isError:true payloads (no schema-violating structuredContent on errors).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { DomainError, formatInr } from "@twiggy/shared";
import { z } from "zod";
import type { CartService, CartView } from "../domain/cart.js";
import type { CatalogService } from "../domain/catalog.js";
import type { OrderService } from "../domain/orders.js";
import type { AuthenticatedContext } from "../domain/types.js";
import { TWIGGY_MCP_INSTRUCTIONS } from "./instructions.js";

export const EXACT_MCP_TOOL_NAMES = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
] as const;

export interface McpDomainServices {
  readonly catalogService: CatalogService;
  readonly cartService: CartService;
  readonly orderService: OrderService;
}

const compactDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  vegType: z.enum(["veg", "egg", "nonveg"]),
  jainFriendly: z.boolean(),
  spiceLevel: z.number(),
  allergens: z.array(z.string()),
  pricePaise: z.number().describe("integer paise; ₹1 = 100 paise"),
  estimatedTotalPaise: z.number().describe("estimated total payable in integer paise (dish + delivery + platform + 5% GST); ₹1 = 100 paise"),
  prepMinutes: z.number(),
  etaMinutes: z.number(),
  rating: z.number(),
  safeForYou: z.boolean(),
});

const totalsSchema = z.object({
  subtotalPaise: z.number().describe("integer paise; ₹1 = 100 paise"),
  deliveryFeePaise: z.number().describe("integer paise; ₹1 = 100 paise"),
  platformFeePaise: z.number().describe("integer paise; ₹1 = 100 paise"),
  gstPaise: z.number().describe("integer paise (5% GST rounded once); ₹1 = 100 paise"),
  totalPaise: z.number().describe("total payable in integer paise; ₹1 = 100 paise"),
});

const warningSchema = z.object({
  code: z.enum(["OVER_BUDGET", "HIGH_VALUE"]),
  message: z.string(),
});

const cartViewOutputSchema = {
  empty: z.boolean(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      isOpen: z.boolean(),
      openHours: z.string(),
      roadDistanceKm: z.number(),
      deliverable: z.boolean(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      vegType: z.enum(["veg", "egg", "nonveg"]),
      spiceLevel: z.number(),
      quantity: z.number(),
      unitPricePaise: z.number(),
      livePricePaise: z.number(),
      priceChanged: z.boolean(),
      lineTotalPaise: z.number(),
      notes: z.string(),
    }),
  ),
  totals: totalsSchema,
  etaMinutes: z.number(),
  prepMinutes: z.number(),
  travelMinutes: z.number(),
  warnings: z.array(warningSchema),
  requiredAcks: z.array(z.enum(["OVER_BUDGET", "HIGH_VALUE"])),
  sessionAvoidAllergens: z.array(z.string()),
  message: z.string().optional(),
};

const timelineStepSchema = z.object({
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  at: z.string(),
  reached: z.boolean(),
});

const orderTrackOutputSchema = {
  orderId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  etaRemainingMinutes: z.number(),
  timeline: z.array(timelineStepSchema),
  totals: totalsSchema,
  items: z.array(
    z.object({
      orderId: z.string(),
      dishId: z.string(),
      nameSnapshot: z.string(),
      quantity: z.number(),
      unitPricePaise: z.number(),
      notes: z.string(),
    }),
  ),
  placedAt: z.string(),
  cancelledAt: z.string().nullable(),
};

function okResult<T extends Record<string, unknown>>(structured: T, summary: string) {
  return {
    content: [
      {
        type: "text" as const,
        text: `${summary}\n\n${JSON.stringify(structured)}`,
      },
    ],
    structuredContent: structured,
  };
}

/**
 * Formats domain/unexpected errors as MCP isError:true text payloads WITHOUT
 * structuredContent so strict outputSchema validators never reject error replies.
 */
function errorResult(err: unknown) {
  if (err instanceof DomainError) {
    return {
      isError: true as const,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ error: err.toPayload() }),
        },
      ],
    };
  }
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: {
            code: "INTERNAL_ERROR",
            message: err instanceof Error ? err.message : "Unexpected error.",
            hint: "Retry or check server logs.",
            retryable: true,
          },
        }),
      },
    ],
  };
}

function summarizeCart(view: CartView): string {
  if (view.empty || !view.restaurant) {
    return "Your cart is currently empty.";
  }
  const lines = view.items.map(
    (i) => `- ${i.quantity}x ${i.name} (${i.dishId}): ${formatInr(i.lineTotalPaise)}`,
  );
  const ackNote =
    view.requiredAcks.length > 0
      ? ` | Required acks: ${view.requiredAcks.join(", ")}`
      : "";
  return [
    `${view.message ? `${view.message}\n` : ""}Cart from ${view.restaurant.name} (${view.restaurant.id}):`,
    ...lines,
    `Total payable: ${formatInr(view.totals.totalPaise)} (Subtotal ${formatInr(view.totals.subtotalPaise)} + Delivery ${formatInr(view.totals.deliveryFeePaise)} + Platform ${formatInr(view.totals.platformFeePaise)} + GST ${formatInr(view.totals.gstPaise)}) · ETA ~${view.etaMinutes} min${ackNote}`,
  ].join("\n");
}

/**
 * Builds a fresh stateless McpServer bound strictly to one authenticated user.
 */
export function createTwiggyMcpServer(
  auth: AuthenticatedContext,
  services: McpDomainServices,
): McpServer {
  const server = new McpServer(
    {
      name: "twiggy-genie-mcp",
      version: "0.1.0",
    },
    {
      instructions: TWIGGY_MCP_INSTRUCTIONS,
    },
  );

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants & Matching Dishes",
      description:
        "Search restaurants in the user's city with dish-level filters (price in INR, spice 0..5, ETA, cuisine, veg_only, min_rating, avoid_allergens). Implicitly enforces the user's profile diet and allergens. Returns compact restaurant rows with topMatchingDishes (including estimatedTotalPaise).",
      inputSchema: {
        query: z.string().optional().describe("Dish, restaurant, or cuisine search term."),
        cuisine: z.string().optional().describe("Cuisine filter (e.g. South Indian, Biryani, Chinese)."),
        veg_only: z.boolean().optional().describe("Restrict dishes to veg only."),
        max_price: z.number().nonnegative().optional().describe("Max dish price in rupees (INR)."),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0..5)."),
        max_eta_minutes: z.number().positive().optional().describe("Maximum delivery ETA in minutes."),
        spice_min: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0..5)."),
        spice_max: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0..5)."),
        open_now: z.boolean().optional().describe("Default true. Set false to include closed restaurants."),
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Extra allergens to exclude in addition to user profile (additive only)."),
        limit: z.number().int().min(1).max(25).optional().describe("Page size (default 10, max 25)."),
        cursor: z.string().optional().describe("Pagination cursor from previous nextCursor."),
      },
      outputSchema: {
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            rating: z.number(),
            isOpen: z.boolean(),
            openHours: z.string(),
            priceBand: z.number(),
            roadDistanceKm: z.number(),
            etaMinutes: z.number(),
            topMatchingDishes: z.array(compactDishSchema),
            matchingDishCount: z.number(),
          }),
        ),
        totalMatches: z.number(),
        hasMore: z.boolean(),
        nextCursor: z.string().nullable(),
        appliedAllergens: z.array(z.string()),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = await services.catalogService.searchRestaurants(auth.profile, {
          query: args.query,
          cuisine: args.cuisine,
          vegOnly: args.veg_only,
          maxPriceRupees: args.max_price,
          minRating: args.min_rating,
          maxEtaMinutes: args.max_eta_minutes,
          spiceMin: args.spice_min,
          spiceMax: args.spice_max,
          openNow: args.open_now,
          avoidAllergens: args.avoid_allergens,
          limit: args.limit,
          cursor: args.cursor,
        });
        const topNames = result.restaurants
          .slice(0, 3)
          .map((r) => `${r.name} (${r.id}, ~${r.etaMinutes} min)`)
          .join(", ");
        const summary =
          result.totalMatches === 0
            ? `No matching restaurants found in ${auth.profile.city} for those filters.`
            : `Found ${result.totalMatches} restaurant(s) in ${auth.profile.city} (showing ${result.restaurants.length}): ${topNames}.`;
        return okResult({ ...result, restaurants: [...result.restaurants], appliedAllergens: [...result.appliedAllergens] }, summary);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Fetch a restaurant's menu by dataset ID (e.g. R001). Implicitly checks the user's diet and allergens. Defaults hide_unsafe=true and reports hiddenUnsafeCount. Flagged descriptions are replaced with a neutral placeholder.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Restaurant ID (e.g. R001)."),
        veg_only: z.boolean().optional().describe("Restrict menu to veg dishes."),
        max_price: z.number().nonnegative().optional().describe("Max dish price in rupees (INR)."),
        spice_max: z.number().int().min(0).max(5).optional().describe("Max spice level (0..5)."),
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Extra allergens to exclude additively with profile."),
        hide_unsafe: z
          .boolean()
          .optional()
          .describe("Default true. Hide dishes violating diet/allergens and return hiddenUnsafeCount."),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          rating: z.number(),
          isOpen: z.boolean(),
          openHours: z.string(),
          roadDistanceKm: z.number(),
          deliverable: z.boolean(),
        }),
        dishes: z.array(compactDishSchema),
        hiddenUnsafeCount: z.number(),
        appliedAllergens: z.array(z.string()),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = await services.catalogService.getMenu(auth.profile, args.restaurant_id, {
          vegOnly: args.veg_only,
          maxPriceRupees: args.max_price,
          spiceMax: args.spice_max,
          avoidAllergens: args.avoid_allergens,
          hideUnsafe: args.hide_unsafe,
        });
        const summary = `${result.restaurant.name} (${result.restaurant.id}, ${result.restaurant.isOpen ? "open" : "closed"}): returned ${result.dishes.length} dish(es), hid ${result.hiddenUnsafeCount} unsafe item(s).`;
        return okResult(
          {
            ...result,
            dishes: [...result.dishes],
            appliedAllergens: [...result.appliedAllergens],
          },
          summary,
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. add_to_cart (supports add | set | remove)
  server.registerTool(
    "add_to_cart",
    {
      title: "Add, Set Quantity, or Remove Cart Item",
      description:
        "Modify the user's single-restaurant cart. Supports mode='add' (default, increments qty), mode='set' (sets exact qty, e.g. 'make it two'), and mode='remove' (deletes dish). Enforces diet, allergens (profile ∪ session ∪ avoid_allergens), closed-restaurant check, and note sanitization in code. Returns safeAlternatives on policy blocks.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Exact dataset dish ID (e.g. D0001)."),
        quantity: z
          .number()
          .int()
          .min(0)
          .max(50)
          .optional()
          .describe("Quantity for add (>=1) or set (0 removes the item); default 1."),
        mode: z
          .enum(["add", "set", "remove"])
          .optional()
          .describe("add (default, increment), set (exact quantity), or remove (delete line item)."),
        notes: z.string().max(200).optional().describe("Optional cooking instruction (injection-sanitized)."),
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Extra allergens to block and persist additively on this cart."),
        replace_cart: z
          .boolean()
          .optional()
          .describe("Set true only after user confirms replacing items from another restaurant."),
      },
      outputSchema: cartViewOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const view = await services.cartService.modifyCart(
          auth.userId,
          auth.profile,
          {
            dish_id: args.dish_id,
            quantity: args.quantity,
            mode: args.mode ?? "add",
            notes: args.notes,
            avoid_allergens: args.avoid_allergens ?? [],
            replace_cart: args.replace_cart ?? false,
          },
          "add_to_cart",
        );
        return okResult(
          {
            ...view,
            items: [...view.items],
            warnings: [...view.warnings],
            requiredAcks: [...view.requiredAcks],
            sessionAvoidAllergens: [...view.sessionAvoidAllergens],
          },
          summarizeCart(view),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      title: "View Active Cart",
      description:
        "Inspect the current user's cart items, live vs snapshot prices, fee/GST breakdown, ETA, policy warnings, required acknowledgements, and active session avoid_allergens.",
      inputSchema: {
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Optional extra allergens to evaluate against current cart."),
      },
      outputSchema: cartViewOutputSchema,
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const view = await services.cartService.viewCart(
          auth.userId,
          auth.profile,
          args.avoid_allergens ?? [],
        );
        return okResult(
          {
            ...view,
            items: [...view.items],
            warnings: [...view.warnings],
            requiredAcks: [...view.requiredAcks],
            sessionAvoidAllergens: [...view.sessionAvoidAllergens],
          },
          summarizeCart(view),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      title: "Preview Order & Issue Confirmation ID",
      description:
        "Re-validate the entire cart against diet, allergens, availability, open status, and delivery radius, detect live price drift, and issue a short-lived single-use confirmationId bound to this user and exact cart snapshot. Always show the breakdown and warnings to the user and obtain explicit consent before calling place_order.",
      inputSchema: {
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Optional extra allergens to persist and re-validate."),
      },
      outputSchema: {
        confirmationId: z.string(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        items: z.array(
          z.object({
            dishId: z.string(),
            name: z.string(),
            quantity: z.number(),
            unitPricePaise: z.number(),
            lineTotalPaise: z.number(),
            notes: z.string(),
          }),
        ),
        totals: totalsSchema,
        etaMinutes: z.number(),
        address: z.object({
          city: z.string(),
          addressLine: z.string(),
          lat: z.number(),
          lng: z.number(),
        }),
        warnings: z.array(warningSchema),
        requiredAcknowledgements: z.array(z.enum(["OVER_BUDGET", "HIGH_VALUE"])),
        priceChangedItems: z.array(z.string()),
        expiresAt: z.string(),
      },
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const preview = await services.orderService.previewOrder(
          auth.userId,
          auth.profile,
          { avoid_allergens: args.avoid_allergens ?? [] },
          "preview_order",
        );
        const ackLine =
          preview.requiredAcknowledgements.length > 0
            ? `\nREQUIRED SECOND CONFIRMATION: ${preview.requiredAcknowledgements.join(", ")}`
            : "";
        const summary = [
          `Order preview for ${preview.restaurantName} (${preview.restaurantId})`,
          ...preview.items.map(
            (i) => `- ${i.quantity}x ${i.name}: ${formatInr(i.lineTotalPaise)}`,
          ),
          `Subtotal: ${formatInr(preview.totals.subtotalPaise)} | Delivery: ${formatInr(preview.totals.deliveryFeePaise)} | Platform: ${formatInr(preview.totals.platformFeePaise)} | GST (5%): ${formatInr(preview.totals.gstPaise)}`,
          `Total payable: ${formatInr(preview.totals.totalPaise)} · ETA ~${preview.etaMinutes} min`,
          `Confirmation ID: ${preview.confirmationId} (expires ${preview.expiresAt})${ackLine}`,
        ].join("\n");
        return okResult(
          {
            ...preview,
            items: [...preview.items],
            warnings: [...preview.warnings],
            requiredAcknowledgements: [...preview.requiredAcknowledgements],
            priceChangedItems: [...preview.priceChangedItems],
          },
          summary,
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Finalize an order using a valid, unexpired confirmation_id returned by preview_order. Re-validates the full cart and policy (TOCTOU) and consumes the confirmation ID atomically (single use). Replaying a consumed confirmation_id returns the original order with idempotentReplay=true. Requires acknowledged codes if preview_order returned OVER_BUDGET or HIGH_VALUE.",
      inputSchema: {
        confirmation_id: z.string().min(1).describe("Unexpired confirmationId returned by preview_order."),
        acknowledged: z
          .array(z.string())
          .optional()
          .describe("Explicitly acknowledged warning codes (e.g. ['OVER_BUDGET', 'HIGH_VALUE'])."),
        avoid_allergens: z
          .array(z.string())
          .optional()
          .describe("Optional extra allergens to re-check at placement time."),
      },
      outputSchema: {
        orderId: z.string(),
        status: z.enum([
          "PLACED",
          "ACCEPTED",
          "PREPARING",
          "OUT_FOR_DELIVERY",
          "DELIVERED",
          "CANCELLED",
        ]),
        restaurantId: z.string(),
        restaurantName: z.string(),
        totals: totalsSchema,
        etaMinutes: z.number(),
        placedAt: z.string(),
        idempotentReplay: z.boolean(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const order = await services.orderService.placeOrder(
          auth.userId,
          auth.profile,
          {
            confirmation_id: args.confirmation_id,
            acknowledged: args.acknowledged ?? [],
            avoid_allergens: args.avoid_allergens ?? [],
          },
          "place_order",
        );
        const prefix = order.idempotentReplay ? "Idempotent replay — existing order" : "Order placed";
        const summary = `${prefix} ${order.orderId} from ${order.restaurantName}: ${formatInr(order.totals.totalPaise)} · status ${order.status} · ETA ~${order.etaMinutes} min.`;
        return okResult({ ...order }, summary);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      title: "Track Order Status",
      description:
        "Retrieve the live simulated status, timeline, and remaining ETA for an order belonging to the current user. Returns NOT_FOUND for unknown or cross-user order IDs.",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID returned by place_order."),
      },
      outputSchema: orderTrackOutputSchema,
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const track = await services.orderService.trackOrder(auth.userId, args.order_id);
        const summary = `Order ${track.orderId} (${track.restaurantName}): ${track.status} · ETA remaining ${track.etaRemainingMinutes} min.`;
        return okResult(
          {
            ...track,
            timeline: [...track.timeline],
            items: [...track.items],
          },
          summary,
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order owned by the current user while status is PLACED or ACCEPTED. Already-cancelled orders succeed idempotently. Later statuses return CANNOT_CANCEL.",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID to cancel."),
      },
      outputSchema: orderTrackOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const cancelled = await services.orderService.cancelOrder(auth.userId, args.order_id);
        const summary = `Order ${cancelled.orderId} (${cancelled.restaurantName}) is now ${cancelled.status}.`;
        return okResult(
          {
            ...cancelled,
            timeline: [...cancelled.timeline],
            items: [...cancelled.items],
          },
          summary,
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}
