import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { resolveCityInfo } from "../lib/cities.js";
import { parseBody } from "../lib/http.js";
import { getRestaurantMenu, searchRestaurants } from "../services/commerce.js";

export const restaurantsRouter = Router();

const searchQuerySchema = z.object({
  query: z.string().trim().max(100).optional(),
  city: z.string().trim().min(1).optional(),
  cuisine: z.string().trim().max(60).optional(),
  veg_type: z.enum(["veg", "egg", "nonveg"]).optional(),
  max_price: z.coerce.number().int().min(1).max(100_000).optional(),
  min_spice: z.coerce.number().int().min(0).max(5).optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta: z.coerce.number().int().min(1).max(300).optional(),
  only_open: z.enum(["true", "false"]).optional(),
});

const menuQuerySchema = z.object({
  max_price: z.coerce.number().int().min(1).max(100_000).optional(),
  min_spice: z.coerce.number().int().min(0).max(5).optional(),
  max_spice: z.coerce.number().int().min(0).max(5).optional(),
  only_safe: z.enum(["true", "false"]).optional(),
});

restaurantsRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const q = parseBody(searchQuerySchema, req.query, "Invalid restaurant search parameters");
  const city = q.city ? resolveCityInfo(q.city).name : undefined;
  const results = await searchRestaurants(req.user!, {
    query: q.query,
    city,
    cuisine: q.cuisine,
    veg_type: q.veg_type,
    max_price: q.max_price,
    min_spice: q.min_spice,
    min_rating: q.min_rating,
    max_eta: q.max_eta,
    only_open: q.only_open !== undefined ? q.only_open !== "false" : true,
  });
  res.json({ restaurants: results });
});

restaurantsRouter.get("/:id/menu", requireAuth, async (req: AuthenticatedRequest, res) => {
  const q = parseBody(menuQuerySchema, req.query, "Invalid menu filter parameters");
  const id = String(req.params.id);
  const menu = await getRestaurantMenu(req.user!, id, {
    max_price: q.max_price,
    min_spice: q.min_spice,
    max_spice: q.max_spice,
    only_safe: q.only_safe === "true",
  });
  if (!menu) {
    res.status(404).json({ error: "Restaurant not found" });
    return;
  }
  res.json(menu);
});
