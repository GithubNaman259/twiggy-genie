"use client";

import { CheckCircle2, Circle, Clock, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { formatInr, ORDER_STATUS_META } from "@/lib/format";

export interface TrackedOrderSnapshot {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  status: string;
  etaRemainingMinutes: number;
  timeline: Array<{ status: string; at: string; reached: boolean }>;
  totals: { totalPaise: number };
  items: Array<{ dishId: string; nameSnapshot: string; quantity: number; unitPricePaise: number }>;
  placedAt: string;
  cancelledAt: string | null;
}

export function OrderTrackerCard({
  orderId,
  initial,
  compact = false,
}: {
  orderId: string;
  initial?: TrackedOrderSnapshot;
  compact?: boolean;
}) {
  const [order, setOrder] = useState<TrackedOrderSnapshot | null>(initial ?? null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const es = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/stream`);

    es.addEventListener("order_status", (event) => {
      if (!active) return;
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as TrackedOrderSnapshot;
        setOrder(parsed);
        if (parsed.status === "DELIVERED" || parsed.status === "CANCELLED") {
          es.close();
        }
      } catch {
        // ignore malformed chunk
      }
    });

    es.onerror = () => {
      es.close();
    };

    return () => {
      active = false;
      es.close();
    };
  }, [orderId]);

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not cancel order.");
      } else {
        setOrder(data as TrackedOrderSnapshot);
      }
    } finally {
      setCancelling(false);
    }
  };

  if (!order) {
    return (
      <div className="card-surface p-5 text-sm text-body">
        Loading live order tracking…
      </div>
    );
  }

  const meta = ORDER_STATUS_META[order.status] ?? {
    label: order.status,
    badgeClass: "bg-soft-canvas text-ink",
  };
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";

  return (
    <div
      className={`rounded-card border border-genie-purple/20 bg-canvas shadow-card ${
        compact ? "p-4" : "p-6"
      }`}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Order #{order.orderId.slice(0, 8)}
          </p>
          <h3 className="mt-0.5 text-lg font-bold text-ink">{order.restaurantName}</h3>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}>
          {meta.label}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-body">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <Clock className="h-4 w-4 text-genie-purple" aria-hidden="true" />
          {order.status === "DELIVERED"
            ? "Delivered"
            : order.status === "CANCELLED"
              ? "Order cancelled"
              : `~${order.etaRemainingMinutes} min remaining`}
        </span>
        <span className="font-semibold text-ink">{formatInr(order.totals.totalPaise)}</span>
      </div>

      <ol className="mt-5 space-y-2.5">
        {order.timeline.map((step) => {
          const stepMeta = ORDER_STATUS_META[step.status]?.label ?? step.status;
          const isCancel = step.status === "CANCELLED";
          return (
            <li key={step.status} className="flex items-center gap-3 text-sm">
              {isCancel ? (
                <XCircle className="h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              ) : step.reached ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-borderline" aria-hidden="true" />
              )}
              <span className={step.reached ? "font-semibold text-ink" : "text-muted"}>
                {stepMeta}
              </span>
            </li>
          );
        })}
      </ol>

      {error && (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-danger">
          {error}
        </p>
      )}

      {canCancel && (
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={handleCancel}
            disabled={cancelling}
            className="btn-secondary text-xs text-danger hover:bg-red-50"
          >
            {cancelling ? "Cancelling…" : "Cancel order"}
          </button>
        </div>
      )}
    </div>
  );
}
