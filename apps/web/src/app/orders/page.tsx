"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";
import { formatInr, ORDER_STATUS_META } from "@/lib/format";

interface OrderRow {
  orderId: string;
  restaurantName: string;
  status: string;
  etaRemainingMinutes: number;
  totals: { totalPaise: number };
  items: Array<{ dishId: string; nameSnapshot: string; quantity: number }>;
  placedAt: string;
}

export default function OrdersPage() {
  const { authenticated, loading, startDemoSession } = useSession();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!authenticated) return;
    setFetching(true);
    fetch("/api/orders", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { orders: [] }))
      .then((d: { orders?: OrderRow[] }) => setOrders(d.orders ?? []))
      .finally(() => setFetching(false));
  }, [authenticated]);

  if (loading) return <div className="mx-auto max-w-shell px-4 py-12 text-sm text-body">Loading…</div>;

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="card-surface p-8">
          <h1 className="text-xl font-bold text-ink">Sign in to view your orders</h1>
          <p className="mt-2 text-sm text-body">
            Start a 1-click demo session or sign in to track live simulated orders.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void startDemoSession("Bengaluru")}
              className="btn-genie"
            >
              Try Demo in 1 Click
            </button>
            <Link href="/auth" className="btn-primary">
              Sign in / Sign up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-shell px-4 py-8 sm:px-8">
      <h1 className="text-3xl font-bold text-ink">Your orders</h1>
      {fetching ? (
        <p className="mt-6 text-sm text-body">Loading orders…</p>
      ) : orders.length === 0 ? (
        <div className="card-surface mt-6 p-10 text-center text-sm text-body">
          No orders yet. Ask{" "}
          <Link href="/genie" className="font-semibold text-genie-purple underline">
            Genie
          </Link>{" "}
          to build your first order!
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((order) => {
            const meta = ORDER_STATUS_META[order.status] ?? {
              label: order.status,
              badgeClass: "bg-soft-canvas text-ink",
            };
            return (
              <Link
                key={order.orderId}
                href={`/track/${order.orderId}`}
                className="card-surface flex flex-wrap items-center justify-between gap-4 p-5 transition hover:border-genie-purple/40 hover:shadow-soft"
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    #{order.orderId.slice(0, 8)} · {new Date(order.placedAt).toLocaleString()}
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-ink">{order.restaurantName}</h2>
                  <p className="mt-1 text-xs text-body">
                    {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-sm font-bold text-ink">
                    {formatInr(order.totals.totalPaise)}
                  </span>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}>
                    {meta.label}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
