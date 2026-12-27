import crypto from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { assertAddressMatchesCity, resolveCityInfo } from "../lib/cities.js";
import { sanitizeUser, signUserToken } from "../lib/auth.js";
import { dietEnum, HttpError, parseBody } from "../lib/http.js";
import { normalizeAllergens } from "../services/guardrails.js";

export const authRouter = Router();
export const evalRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).optional(),
  address: z.string().trim().min(5).max(200).optional(),
  diet: dietEnum.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  budget: z.number().int().min(50).max(100_000).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: dietEnum.optional().default("veg"),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
  city: z.string().trim().min(1).optional().default("Bengaluru"),
  budget: z.number().int().min(50).max(100_000).optional().default(500),
  address: z.string().trim().min(5).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

authRouter.post("/signup", async (req, res) => {
  const { email, password, name, city, address, diet, allergens, budget } = parseBody(
    signupSchema,
    req.body,
    "Invalid signup payload",
  );
  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) {
    throw new HttpError(409, "Email already registered");
  }

  const cityInfo = resolveCityInfo(city);
  if (address !== undefined) assertAddressMatchesCity(address, cityInfo.name);
  const passwordHash = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      email: email.toLowerCase(),
      passwordHash,
      name,
      city: cityInfo.name,
      address: address ?? cityInfo.defaultAddress,
      lat: cityInfo.lat,
      lng: cityInfo.lng,
      diet: diet ?? "veg",
      allergens: normalizeAllergens(allergens),
      budget: budget ?? 500,
    },
  });

  res.status(201).json({ token: signUserToken(user.id), user: sanitizeUser(user) });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = parseBody(loginSchema, req.body, "Invalid login payload");
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, "Invalid email or password");
  }

  res.json({ token: signUserToken(user.id), user: sanitizeUser(user) });
});

evalRouter.post("/token", async (req, res) => {
  const { diet, allergens, city, budget, address, lat, lng } = parseBody(
    evalTokenSchema,
    req.body ?? {},
    "Invalid eval token payload",
  );
  const cityInfo = resolveCityInfo(city);
  if (address !== undefined) assertAddressMatchesCity(address, cityInfo.name);
  const uuid = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(uuid, 6);

  const user = await prisma.user.create({
    data: {
      email: `eval_${uuid}@twiggy.local`,
      passwordHash,
      name: `Eval User (${cityInfo.name})`,
      city: cityInfo.name,
      address: address ?? cityInfo.defaultAddress,
      lat: lat ?? cityInfo.lat,
      lng: lng ?? cityInfo.lng,
      diet,
      allergens: normalizeAllergens(allergens),
      budget,
    },
  });

  res.status(201).json({ token: signUserToken(user.id) });
});
