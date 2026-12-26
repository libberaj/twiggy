import { Router } from "express";
import { z } from "zod";
import {
  extractBearerToken,
  requireAuth,
  verifyTokenAndLoadUser,
  type AuthenticatedRequest,
} from "../lib/auth.js";
import { HttpError, parseBody } from "../lib/http.js";
import {
  cancelUserOrder,
  createPreviewConfirmation,
  finalizeOrder,
  getUserOrder,
  listUserOrders,
} from "../services/commerce.js";
import {
  buildOrderTimeline,
  subscribeOrderUpdates,
  syncOrderStatus,
} from "../services/orderSimulator.js";
import { prisma } from "../lib/prisma.js";

export const ordersRouter = Router();

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional(),
});

ordersRouter.post("/preview", requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json(await createPreviewConfirmation(req.user!));
});

ordersRouter.post("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const { confirmation_id, high_value_confirmed } = parseBody(
    placeOrderSchema,
    req.body,
    "Invalid order payload",
  );
  const order = await finalizeOrder(req.user!, confirmation_id, high_value_confirmed);
  res.status(201).json({ order });
});

ordersRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const orders = await listUserOrders(req.user!.id);
  res.json({ orders });
});

ordersRouter.get("/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  const order = await getUserOrder(req.user!.id, String(req.params.id));
  if (!order) throw new HttpError(404, "Order not found");
  res.json({ order });
});

ordersRouter.post("/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
  const result = await cancelUserOrder(req.user!.id, String(req.params.id));
  if (!result.ok) throw new HttpError(result.code, result.error);
  res.json({ order: result.order });
});

ordersRouter.get("/:id/stream", async (req, res) => {
  const token =
    extractBearerToken(req.headers.authorization) ??
    (typeof req.query.token === "string" ? req.query.token : null);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const user = await verifyTokenAndLoadUser(token);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const orderId = String(req.params.id);
  const existing = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existing || existing.userId !== user.id) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const sendEvent = (order: typeof existing) => {
    res.write(
      `data: ${JSON.stringify({
        orderId: order.id,
        status: order.status,
        etaMinutes: order.etaMinutes,
        timeline: buildOrderTimeline(order),
      })}\n\n`,
    );
  };

  const current = await syncOrderStatus(existing);
  sendEvent(current);

  const unsubscribe = subscribeOrderUpdates(orderId, (updated) => {
    sendEvent(updated);
    if (updated.status === "DELIVERED" || updated.status === "CANCELLED") {
      res.end();
    }
  });

  const poll = setInterval(async () => {
    const latest = await prisma.order.findUnique({ where: { id: orderId } });
    if (!latest) return;
    const synced = await syncOrderStatus(latest);
    sendEvent(synced);
    if (synced.status === "DELIVERED" || synced.status === "CANCELLED") {
      clearInterval(poll);
      unsubscribe();
      res.end();
    }
  }, 5_000);

  req.on("close", () => {
    clearInterval(poll);
    unsubscribe();
  });
});
