import crypto from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { resolveCityInfo } from "../lib/cities.js";
import { sanitizeUser, signUserToken } from "../lib/auth.js";
import { dietEnum, HttpError, parseBody } from "../lib/http.js";
import { normalizeAllergens } from "../services/guardrails.js";

export const authRouter = Router();
export const evalRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(100),
  city: z.string().optional(),
  address: z.string().optional(),
  diet: dietEnum.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: dietEnum.optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default("Bengaluru"),
  budget: z.number().int().positive().optional().default(500),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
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
