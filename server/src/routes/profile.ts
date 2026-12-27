import { Router } from "express";
import { z } from "zod";
import { requireAuth, sanitizeUser, type AuthenticatedRequest } from "../lib/auth.js";
import { assertAddressMatchesCity, resolveCityInfo } from "../lib/cities.js";
import { dietEnum, parseBody } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { normalizeAllergens } from "../services/guardrails.js";

export const profileRouter = Router();

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).optional(),
  address: z.string().trim().min(5).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: dietEnum.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  budget: z.number().int().min(50).max(100_000).optional(),
});

profileRouter.get("/", requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: sanitizeUser(req.user!) });
});

profileRouter.patch("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const data = parseBody(updateProfileSchema, req.body, "Invalid profile payload");
  const updateData: Record<string, unknown> = {};

  if (data.name !== undefined) updateData.name = data.name;
  if (data.diet !== undefined) updateData.diet = data.diet;
  if (data.budget !== undefined) updateData.budget = data.budget;
  if (data.allergens !== undefined) {
    updateData.allergens = normalizeAllergens(data.allergens);
  }

  let effectiveCity = req.user!.city;
  if (data.city !== undefined) {
    const cityInfo = resolveCityInfo(data.city);
    effectiveCity = cityInfo.name;
    updateData.city = cityInfo.name;
    if (data.lat === undefined) updateData.lat = cityInfo.lat;
    if (data.lng === undefined) updateData.lng = cityInfo.lng;
    if (data.address === undefined) updateData.address = cityInfo.defaultAddress;
  }

  const targetAddress =
    data.address !== undefined
      ? data.address
      : data.city !== undefined
        ? (updateData.address as string)
        : req.user!.address;
  if (data.address !== undefined || data.city !== undefined) {
    assertAddressMatchesCity(targetAddress, effectiveCity);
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
