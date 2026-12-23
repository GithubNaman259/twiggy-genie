/**
 * @module web/agent/trace
 * @requirement G1
 * @why  Produces concise, human-readable one-line summaries for every MCP/local
 *       tool call rendered in Genie's collapsible tool-call trace panel.
 */

import { formatInr } from "../lib/format";

export function summarizeToolCall(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "search_restaurants": {
      const parts: string[] = [];
      if (typeof args["query"] === "string" && args["query"]) parts.push(`"${args["query"]}"`);
      if (typeof args["cuisine"] === "string" && args["cuisine"]) parts.push(args["cuisine"]);
      if (args["veg_only"]) parts.push("veg");
      if (typeof args["max_price"] === "number") parts.push(`≤₹${args["max_price"]}`);
      if (typeof args["max_eta_minutes"] === "number") parts.push(`≤${args["max_eta_minutes"]} min`);
      if (Array.isArray(args["avoid_allergens"]) && args["avoid_allergens"].length > 0) {
        parts.push(`no ${(args["avoid_allergens"] as string[]).join("/")}`);
      }
      return `Searched restaurants${parts.length ? ` · ${parts.join(" · ")}` : ""}`;
    }
    case "get_menu":
      return `Checked menu for ${String(args["restaurant_id"] ?? "restaurant")}`;
    case "add_to_cart": {
      const mode = String(args["mode"] ?? "add");
      if (mode === "remove") return `Removed ${String(args["dish_id"] ?? "dish")} from cart`;
      if (mode === "set") return `Set ${String(args["dish_id"] ?? "dish")} qty to ${String(args["quantity"] ?? 1)}`;
      return `Added ${String(args["quantity"] ?? 1)}× ${String(args["dish_id"] ?? "dish")} to cart`;
    }
    case "view_cart":
      return "Checked current cart";
    case "preview_order":
      return "Generated order preview & total breakdown";
    case "place_order":
      return "Attempted to place confirmed order";
    case "track_order":
      return `Tracked order ${String(args["order_id"] ?? "").slice(0, 8)}`;
    case "cancel_order":
      return `Cancelled order ${String(args["order_id"] ?? "").slice(0, 8)}`;
    case "ask_clarification":
      return "Asked one clarifying question";
    default:
      return `Called ${name}`;
  }
}

export function summarizeToolResult(
  name: string,
  isError: boolean,
  data: Record<string, unknown> | null,
): string {
  if (isError) {
    const err = data?.["error"] as { code?: string; message?: string } | undefined;
    return `Blocked (${err?.code ?? "ERROR"}): ${err?.message ?? "Tool returned an error"}`;
  }
  if (!data) return "Done";
  switch (name) {
    case "search_restaurants":
      return `→ Found ${String(data["totalMatches"] ?? 0)} restaurant(s)`;
    case "get_menu": {
      const dishes = Array.isArray(data["dishes"]) ? data["dishes"].length : 0;
      const hidden = Number(data["hiddenUnsafeCount"] ?? 0);
      return `→ ${dishes} safe dish(es)${hidden > 0 ? ` (${hidden} unsafe hidden)` : ""}`;
    }
    case "add_to_cart":
    case "view_cart": {
      const totals = data["totals"] as { totalPaise?: number } | undefined;
      return data["empty"]
        ? "→ Cart is empty"
        : `→ Cart total ${formatInr(Number(totals?.totalPaise ?? 0))}`;
    }
    case "preview_order": {
      const totals = data["totals"] as { totalPaise?: number } | undefined;
      const acks = Array.isArray(data["requiredAcknowledgements"])
        ? (data["requiredAcknowledgements"] as string[])
        : [];
      return `→ Preview ready: ${formatInr(Number(totals?.totalPaise ?? 0))}${acks.length ? ` (needs ${acks.join(" + ")})` : ""}`;
    }
    case "place_order":
      return `→ Order ${String(data["orderId"] ?? "").slice(0, 8)} · ${String(data["status"] ?? "PLACED")}`;
    case "track_order":
      return `→ ${String(data["status"] ?? "UNKNOWN")} · ${String(data["etaRemainingMinutes"] ?? 0)} min left`;
    case "cancel_order":
      return `→ Status: ${String(data["status"] ?? "CANCELLED")}`;
    default:
      return "→ Done";
  }
}
