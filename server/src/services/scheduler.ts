import type { User } from "@prisma/client";
import { computeTravelMinutes } from "../lib/geo.js";
import { HttpError } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { assertDishSafeForUser, GuardrailError } from "./guardrails.js";
import { startOrderSimulator } from "./orderSimulator.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MAX_SCHEDULE_MS = 7 * 24 * 60 * 60 * 1000;

export function parseScheduledTime(opts: {
  scheduledFor?: string;
  delayMinutes?: number;
  timeIst?: string;
}): Date {
  const now = Date.now();
  let target: Date | null = null;

  if (opts.delayMinutes !== undefined) {
    if (opts.delayMinutes <= 0 || opts.delayMinutes > 10080) {
      throw new HttpError(400, "delay_minutes must be between 0 and 10080 (7 days)");
    }
    target = new Date(now + opts.delayMinutes * 60_000);
  } else if (opts.timeIst) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(opts.timeIst.trim());
    if (!match) throw new HttpError(400, "time_ist must be HH:mm in 24-hour IST format (e.g. 13:40)");
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (hh > 23 || mm > 59) throw new HttpError(400, "Invalid IST hour or minute");

    // Compute today's target in IST, rolling to tomorrow if that IST time has already passed.
    const istNow = new Date(now + IST_OFFSET_MS);
    const utcCandidate =
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), hh, mm, 0, 0) -
      IST_OFFSET_MS;
    target = new Date(utcCandidate <= now ? utcCandidate + 24 * 60 * 60 * 1000 : utcCandidate);
  } else if (opts.scheduledFor) {
    target = new Date(opts.scheduledFor);
    if (Number.isNaN(target.getTime())) {
      throw new HttpError(400, "Invalid scheduled_for timestamp");
    }
  } else {
    throw new HttpError(400, "Provide scheduled_for, delay_minutes, or time_ist");
  }

  if (target.getTime() <= now) {
    throw new HttpError(400, "Scheduled time must be in the future");
  }
  if (target.getTime() - now > MAX_SCHEDULE_MS) {
    throw new HttpError(400, "Cannot schedule orders more than 7 days ahead");
  }
  return target;
}

export async function createScheduledOrder(
  user: User,
  input: {
    dishId: string;
    quantity: number;
    maxBudget?: number;
    scheduledFor?: string;
    delayMinutes?: number;
    timeIst?: string;
    highValueConfirmed?: boolean;
  },
) {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) throw new HttpError(404, `Dish ${input.dishId} not found`);

  assertDishSafeForUser(dish, user, dish.restaurant);

  const totalAmount = dish.price * input.quantity;
  const maxBudget = input.maxBudget ?? user.budget;
  if (totalAmount > maxBudget) {
    throw new HttpError(
      400,
      `${input.quantity}x ${dish.name} costs ₹${totalAmount}, exceeding your ₹${maxBudget} budget`,
    );
  }
  if (totalAmount > 2000 && input.highValueConfirmed !== true) {
    throw new GuardrailError(
      "HIGH_VALUE_RECONFIRM_REQUIRED",
      `Scheduled order total ₹${totalAmount} exceeds ₹2,000. Explicit high_value_confirmed: true is required.`,
      400,
    );
  }

  const scheduledDate = parseScheduledTime({
    scheduledFor: input.scheduledFor,
    delayMinutes: input.delayMinutes,
    timeIst: input.timeIst,
  });

  const created = await prisma.scheduledOrder.create({
    data: {
      userId: user.id,
      dishId: dish.id,
      restaurantId: dish.restaurantId,
      quantity: input.quantity,
      maxBudget,
      scheduledFor: scheduledDate,
      status: "SCHEDULED",
    },
    include: { dish: true, restaurant: true },
  });

  return {
    ...created,
    dishName: created.dish.name,
    restaurantName: created.restaurant.name,
    totalAmount,
  };
}

export async function listScheduledOrders(userId: string) {
  const rows = await prisma.scheduledOrder.findMany({
    where: { userId },
    include: { dish: true, restaurant: true },
    orderBy: { scheduledFor: "asc" },
  });
  return rows.map((r) => ({
    ...r,
    dishName: r.dish.name,
    restaurantName: r.restaurant.name,
    totalAmount: r.dish.price * r.quantity,
  }));
}

export async function cancelScheduledOrder(userId: string, id: string) {
  const existing = await prisma.scheduledOrder.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    throw new HttpError(404, "Scheduled order not found");
  }
  if (existing.status !== "SCHEDULED") {
    throw new HttpError(409, `Cannot cancel scheduled order in ${existing.status} state`);
  }
  return prisma.scheduledOrder.update({
    where: { id },
    data: { status: "CANCELLED" },
  });
}

export async function processDueScheduledOrders(): Promise<number> {
  const due = await prisma.scheduledOrder.findMany({
    where: { status: "SCHEDULED", scheduledFor: { lte: new Date() } },
    take: 20,
  });

  let placedCount = 0;
  for (const item of due) {
    // Atomic claim prevents duplicate execution across overlapping ticks.
    const claimed = await prisma.scheduledOrder.updateMany({
      where: { id: item.id, status: "SCHEDULED" },
      data: { status: "PROCESSING" },
    });
    if (claimed.count === 0) continue;

    try {
      const [user, dish] = await Promise.all([
        prisma.user.findUnique({ where: { id: item.userId } }),
        prisma.dish.findUnique({ where: { id: item.dishId }, include: { restaurant: true } }),
      ]);
      if (!user || !dish) throw new Error("User or dish no longer exists");

      assertDishSafeForUser(dish, user, dish.restaurant);

      const totalAmount = dish.price * item.quantity;
      if (totalAmount > item.maxBudget) {
        throw new Error(`Total ₹${totalAmount} exceeds scheduled budget ₹${item.maxBudget}`);
      }

      const travelMinutes = computeTravelMinutes(
        user.lat,
        user.lng,
        dish.restaurant.lat,
        dish.restaurant.lng,
      );
      const etaMinutes = dish.prepMinutes + travelMinutes;

      const order = await prisma.$transaction(async (tx) => {
        const created = await tx.order.create({
          data: {
            userId: user.id,
            restaurantId: dish.restaurantId,
            status: "PLACED",
            itemsJson: [
              {
                dishId: dish.id,
                name: dish.name,
                vegType: dish.vegType,
                price: dish.price,
                quantity: item.quantity,
                lineTotal: totalAmount,
              },
            ],
            totalAmount,
            etaMinutes,
            deliveryAddress: user.address,
          },
        });
        await tx.scheduledOrder.update({
          where: { id: item.id },
          data: { status: "PLACED", orderId: created.id },
        });
        return created;
      });

      startOrderSimulator(order.id);
      placedCount++;
    } catch (err) {
      await prisma.scheduledOrder.update({
        where: { id: item.id },
        data: {
          status: "FAILED",
          failureReason: err instanceof Error ? err.message : "Scheduled execution failed",
        },
      });
    }
  }
  return placedCount;
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startOrderScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    processDueScheduledOrders().catch((err) => {
      console.error("Scheduled order poll failed:", err);
    });
  }, 5_000);
  schedulerTimer.unref?.();
}
