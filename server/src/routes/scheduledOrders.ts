import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { parseBody } from "../lib/http.js";
import {
  cancelScheduledOrder,
  createScheduledOrder,
  listScheduledOrders,
  processDueScheduledOrders,
} from "../services/scheduler.js";

export const scheduledOrdersRouter = Router();

const createScheduledSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).optional().default(1),
  max_budget: z.number().int().positive().optional(),
  scheduled_for: z.string().optional(),
  delay_minutes: z.number().positive().optional(),
  time_ist: z.string().optional(),
  high_value_confirmed: z.boolean().optional(),
});

scheduledOrdersRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  await processDueScheduledOrders();
  res.json({ scheduledOrders: await listScheduledOrders(req.user!.id) });
});

scheduledOrdersRouter.post("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const data = parseBody(createScheduledSchema, req.body, "Invalid scheduled order payload");
  const scheduledOrder = await createScheduledOrder(req.user!, {
    dishId: data.dish_id,
    quantity: data.quantity ?? 1,
    maxBudget: data.max_budget,
    scheduledFor: data.scheduled_for,
    delayMinutes: data.delay_minutes,
    timeIst: data.time_ist,
    highValueConfirmed: data.high_value_confirmed,
  });
  res.status(201).json({ scheduledOrder });
});

scheduledOrdersRouter.post("/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
  const scheduledOrder = await cancelScheduledOrder(req.user!.id, String(req.params.id));
  res.json({ scheduledOrder });
});
