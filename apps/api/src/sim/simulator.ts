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

const ACCEPT_BASE_MINUTES = 2;
const HANDOFF_BUFFER_MINUTES = 5;

function addScaledMinutes(base: Date, minutes: number, simSpeed: number): Date {
  const speed = Math.max(1, simSpeed);
  const ms = (minutes * 60_000) / speed;
  return new Date(base.getTime() + ms);
}

/**
 * Computes the deterministic lifecycle state of an order at `now`.
 */
export function deriveOrderState(order: SimulatorOrderInput, now: Date): DerivedOrderState {
  const speed = Math.max(1, order.simSpeed);
  const acceptAt = addScaledMinutes(order.placedAt, ACCEPT_BASE_MINUTES, speed);
  const prepAt = addScaledMinutes(order.placedAt, ACCEPT_BASE_MINUTES + 1, speed);
  const outAt = addScaledMinutes(
    order.placedAt,
    ACCEPT_BASE_MINUTES + 1 + Math.max(1, order.prepMinutes),
    speed,
  );
  const deliveredAt = addScaledMinutes(
    order.placedAt,
    ACCEPT_BASE_MINUTES + 1 + Math.max(1, order.prepMinutes) + Math.max(1, order.travelMinutes) + HANDOFF_BUFFER_MINUTES,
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

  const remainingMs = Math.max(0, deliveredAt.getTime() - nowMs);
  const etaRemainingMinutes =
    currentStatus === "DELIVERED" ? 0 : Math.ceil((remainingMs * speed) / 60_000);

  return {
    status: currentStatus,
    etaRemainingMinutes,
    timeline,
    reachedEvents,
  };
}
