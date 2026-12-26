import express from "express";
import cors from "cors";
import { authRouter, evalRouter } from "./routes/auth.js";
import { cartRouter } from "./routes/cart.js";
import { ordersRouter } from "./routes/orders.js";
import { profileRouter } from "./routes/profile.js";
import { restaurantsRouter } from "./routes/restaurants.js";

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

  return app;
}
