import type { Order, OrderStatus } from "@prisma/client";
import { EventEmitter } from "node:events";
import { prisma } from "../lib/prisma.js";

const STEP_INTERVAL_MS = 15_000;
const PROGRESSION: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const orderEmitter = new EventEmitter();
orderEmitter.setMaxListeners(200);
const activeTimers = new Map<string, NodeJS.Timeout>();

export function computeElapsedStatus(order: Pick<Order, "status" | "createdAt">): OrderStatus {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    return order.status;
  }
  const elapsedMs = Math.max(0, Date.now() - new Date(order.createdAt).getTime());
  const stepIndex = Math.min(PROGRESSION.length - 1, Math.floor(elapsedMs / STEP_INTERVAL_MS));
  const computed = PROGRESSION[stepIndex];
  const currentIdx = PROGRESSION.indexOf(order.status);
  return stepIndex > currentIdx ? computed : order.status;
}

export async function syncOrderStatus(order: Order): Promise<Order> {
  const target = computeElapsedStatus(order);
  if (target === order.status) return order;
  return prisma.order.update({
    where: { id: order.id },
    data: { status: target },
  });
}

export function startOrderSimulator(orderId: string): void {
  if (activeTimers.has(orderId)) return;

  const timer = setInterval(async () => {
    try {
      const order = await prisma.order.findUnique({ where: { id: orderId } });
      if (!order || order.status === "CANCELLED" || order.status === "DELIVERED") {
        stopOrderSimulator(orderId);
        return;
      }
      const next = computeElapsedStatus(order);
      if (next !== order.status) {
        const updated = await prisma.order.update({
          where: { id: orderId },
          data: { status: next },
        });
        orderEmitter.emit(`order:${orderId}`, updated);
        if (updated.status === "DELIVERED") {
          stopOrderSimulator(orderId);
        }
      }
    } catch {
      stopOrderSimulator(orderId);
    }
  }, 5_000);

  timer.unref?.();
  activeTimers.set(orderId, timer);
}

export function stopOrderSimulator(orderId: string): void {
  const existing = activeTimers.get(orderId);
  if (existing) {
    clearInterval(existing);
    activeTimers.delete(orderId);
  }
}

export function subscribeOrderUpdates(
  orderId: string,
  listener: (order: Order) => void,
): () => void {
  const channel = `order:${orderId}`;
  orderEmitter.on(channel, listener);
  return () => orderEmitter.off(channel, listener);
}

export function buildOrderTimeline(order: Pick<Order, "status" | "createdAt" | "etaMinutes">) {
  const createdMs = new Date(order.createdAt).getTime();
  const activeIdx =
    order.status === "CANCELLED" ? -1 : PROGRESSION.indexOf(order.status);

  return PROGRESSION.map((step, idx) => ({
    status: step,
    completed: activeIdx >= idx,
    current: order.status === step,
    estimatedAt: new Date(createdMs + idx * STEP_INTERVAL_MS).toISOString(),
  }));
}
