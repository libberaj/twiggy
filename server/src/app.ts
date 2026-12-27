import express from "express";
import cors from "cors";
import { requireAuth } from "./lib/auth.js";
import { errorHandler } from "./lib/http.js";
import { handleMcpRequest } from "./mcp/server.js";
import { authRouter, evalRouter } from "./routes/auth.js";
import { cartRouter } from "./routes/cart.js";
import { groupOrdersRouter } from "./routes/groupOrders.js";
import { ordersRouter } from "./routes/orders.js";
import { profileRouter } from "./routes/profile.js";
import { restaurantsRouter } from "./routes/restaurants.js";
import { scheduledOrdersRouter } from "./routes/scheduledOrders.js";

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "*",
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/eval", evalRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/restaurants", restaurantsRouter);
  app.use("/api/cart", cartRouter);
  app.use("/api/orders", ordersRouter);
  app.use("/api/group-orders", groupOrdersRouter);
  app.use("/api/scheduled-orders", scheduledOrdersRouter);
  app.all("/mcp", requireAuth, (req, res, next) => {
    handleMcpRequest(req, res).catch(next);
  });

  app.use(errorHandler);

  return app;
}
