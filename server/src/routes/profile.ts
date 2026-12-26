import { Router } from "express";
import { z } from "zod";
import { requireAuth, sanitizeUser, type AuthenticatedRequest } from "../lib/auth.js";
import { resolveCityInfo } from "../lib/cities.js";
import { prisma } from "../lib/prisma.js";

export const profileRouter = Router();

const updateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().optional(),
});

profileRouter.get("/", requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: sanitizeUser(req.user!) });
});

profileRouter.patch("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid profile payload", details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  const updateData: Record<string, unknown> = {};

  if (data.name !== undefined) updateData.name = data.name;
  if (data.diet !== undefined) updateData.diet = data.diet;
  if (data.budget !== undefined) updateData.budget = data.budget;
  if (data.allergens !== undefined) {
    updateData.allergens = data.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean);
  }

  if (data.city !== undefined) {
    const cityInfo = resolveCityInfo(data.city);
    updateData.city = cityInfo.name;
    if (data.lat === undefined) updateData.lat = cityInfo.lat;
    if (data.lng === undefined) updateData.lng = cityInfo.lng;
    if (data.address === undefined) updateData.address = cityInfo.defaultAddress;
  }
  if (data.address !== undefined) updateData.address = data.address;
  if (data.lat !== undefined) updateData.lat = data.lat;
  if (data.lng !== undefined) updateData.lng = data.lng;

  const updated = await prisma.user.update({
    where: { id: req.user!.id },
    data: updateData,
  });

  res.json({ user: sanitizeUser(updated) });
});
