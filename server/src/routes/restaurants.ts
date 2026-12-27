import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { getRestaurantMenu, searchRestaurants } from "../services/commerce.js";

export const restaurantsRouter = Router();

restaurantsRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const q = req.query;
  const results = await searchRestaurants(req.user!, {
    query: typeof q.query === "string" ? q.query : undefined,
    city: typeof q.city === "string" ? q.city : undefined,
    cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
    veg_type: typeof q.veg_type === "string" ? q.veg_type : undefined,
    max_price: q.max_price ? Number(q.max_price) : undefined,
    min_spice: q.min_spice ? Number(q.min_spice) : undefined,
    min_rating: q.min_rating ? Number(q.min_rating) : undefined,
    max_eta: q.max_eta ? Number(q.max_eta) : undefined,
    only_open: q.only_open !== undefined ? q.only_open !== "false" : true,
  });
  res.json({ restaurants: results });
});

restaurantsRouter.get("/:id/menu", requireAuth, async (req: AuthenticatedRequest, res) => {
  const q = req.query;
  const id = String(req.params.id);
  const menu = await getRestaurantMenu(req.user!, id, {
    max_price: q.max_price ? Number(q.max_price) : undefined,
    min_spice: q.min_spice ? Number(q.min_spice) : undefined,
    max_spice: q.max_spice ? Number(q.max_spice) : undefined,
    only_safe: q.only_safe === "true",
  });
  if (!menu) {
    res.status(404).json({ error: "Restaurant not found" });
    return;
  }
  res.json(menu);
});
