"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import { useSession } from "@/components/SessionProvider";

export default function TrackOrderPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = use(params);
  const { authenticated, loading } = useSession();

  if (loading) return <div className="mx-auto max-w-shell px-4 py-12 text-sm text-body">Loading…</div>;

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="card-surface p-8">
          <h1 className="text-xl font-bold text-ink">Sign in to track your order</h1>
          <Link href="/auth" className="btn-primary mt-5">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-8">
      <Link
        href="/orders"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-body hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to orders
      </Link>
      <OrderTrackerCard orderId={orderId} />
    </div>
  );
}
