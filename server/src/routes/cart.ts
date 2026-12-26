import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { clearCart, getCartDetails, setCartItem } from "../services/commerce.js";
import { GuardrailError } from "../services/guardrails.js";

export const cartRouter = Router();

const setCartItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

cartRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const cart = await getCartDetails(req.user!);
  res.json(cart);
});

cartRouter.post("/items", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = setCartItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid cart item payload", details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await setCartItem(req.user!, parsed.data.dish_id, parsed.data.quantity);
    res.json(result);
  } catch (err) {
    if (err instanceof GuardrailError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to update cart" });
  }
});

cartRouter.delete("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  await clearCart(req.user!.id);
  res.json({ ok: true });
});
