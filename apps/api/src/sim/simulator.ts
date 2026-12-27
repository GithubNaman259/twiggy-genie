/**
 * @module api/sim/simulator
 * @requirement M2, G3
 * @why  Derives order status purely from timestamps (placedAt, now, phase durations)
 *       scaled by SIM_SPEED. No cron jobs or background workers needed, so state
 *       survives restarts and works identically on serverless/free-tier hosting (ADR-006).
 */

import type { OrderStatus } from "@twiggy/shared";

export interface SimulatorOrderInput {
  readonly placedAt: Date;
  readonly cancelledAt: Date | null;
  readonly prepMinutes: number;
  readonly travelMinutes: number;
  readonly simSpeed: number;
}

export interface TimelineStep {
  readonly status: OrderStatus;
  readonly at: string;
  readonly reached: boolean;
}

export interface DerivedOrderState {
  readonly status: OrderStatus;
  readonly etaRemainingMinutes: number;
  readonly timeline: readonly TimelineStep[];
  readonly reachedEvents: ReadonlyArray<{ readonly status: OrderStatus; readonly at: Date }>;
}

// Real-time cancel window (NOT divided by SIM_SPEED) so agents always have >= 2 min to cancel.
const ACCEPT_REAL_SECONDS = 60;
const PREP_START_REAL_SECONDS = 120;
const HANDOFF_BUFFER_MINUTES = 5;

function addScaledMinutes(base: Date, minutes: number, simSpeed: number): Date {
  const speed = Math.max(1, simSpeed);
  const ms = (minutes * 60_000) / speed;
  return new Date(base.getTime() + ms);
}

/**
 * Computes the deterministic lifecycle state of an order at `now`.
 * PLACED (0..60s) and ACCEPTED (60..120s) run in real time so cancel_order never races SIM_SPEED.
 */
export function deriveOrderState(order: SimulatorOrderInput, now: Date): DerivedOrderState {
  const speed = Math.max(1, order.simSpeed);
  const acceptAt = new Date(order.placedAt.getTime() + ACCEPT_REAL_SECONDS * 1000);
  const prepAt = new Date(order.placedAt.getTime() + PREP_START_REAL_SECONDS * 1000);
  const outAt = addScaledMinutes(prepAt, Math.max(1, order.prepMinutes), speed);
  const deliveredAt = addScaledMinutes(
    prepAt,
    Math.max(1, order.prepMinutes) + Math.max(1, order.travelMinutes) + HANDOFF_BUFFER_MINUTES,
    speed,
  );

  if (order.cancelledAt !== null) {
    const timeline: TimelineStep[] = [
      { status: "PLACED", at: order.placedAt.toISOString(), reached: true },
      ...(order.cancelledAt.getTime() >= acceptAt.getTime()
        ? [{ status: "ACCEPTED" as const, at: acceptAt.toISOString(), reached: true }]
        : []),
      { status: "CANCELLED", at: order.cancelledAt.toISOString(), reached: true },
    ];
    return {
      status: "CANCELLED",
      etaRemainingMinutes: 0,
      timeline,
      reachedEvents: timeline.map((t) => ({ status: t.status, at: new Date(t.at) })),
    };
  }

  const schedule: ReadonlyArray<{ status: OrderStatus; at: Date }> = [
    { status: "PLACED", at: order.placedAt },
    { status: "ACCEPTED", at: acceptAt },
    { status: "PREPARING", at: prepAt },
    { status: "OUT_FOR_DELIVERY", at: outAt },
    { status: "DELIVERED", at: deliveredAt },
  ];

  let currentStatus: OrderStatus = "PLACED";
  const nowMs = now.getTime();
  const reachedEvents: Array<{ status: OrderStatus; at: Date }> = [];
  const timeline: TimelineStep[] = [];

  for (const step of schedule) {
    const reached = nowMs >= step.at.getTime();
    if (reached) {
      currentStatus = step.status;
      reachedEvents.push(step);
    }
    timeline.push({
      status: step.status,
      at: step.at.toISOString(),
      reached,
    });
  }

  const leadMs = Math.max(0, prepAt.getTime() - nowMs);
  const scaledMs = Math.max(0, deliveredAt.getTime() - Math.max(nowMs, prepAt.getTime()));
  const etaRemainingMinutes =
    currentStatus === "DELIVERED" ? 0 : Math.ceil((leadMs + scaledMs * speed) / 60_000);

  return {
    status: currentStatus,
    etaRemainingMinutes,
    timeline,
    reachedEvents,
  };
}
