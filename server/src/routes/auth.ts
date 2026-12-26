import crypto from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { resolveCityInfo } from "../lib/cities.js";
import { sanitizeUser, signUserToken } from "../lib/auth.js";

export const authRouter = Router();
export const evalRouter = Router();

const dietEnum = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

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
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid signup payload", details: parsed.error.flatten() });
    return;
  }

  const { email, password, name, city, address, diet, allergens, budget } = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) {
    res.status(409).json({ error: "Email already registered" });
    return;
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
      allergens: allergens ?? [],
      budget: budget ?? 500,
    },
  });

  res.status(201).json({ token: signUserToken(user.id), user: sanitizeUser(user) });
});

authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid login payload", details: parsed.error.flatten() });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  res.json({ token: signUserToken(user.id), user: sanitizeUser(user) });
});

evalRouter.post("/token", async (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid eval token payload", details: parsed.error.flatten() });
    return;
  }

  const { diet, allergens, city, budget, address, lat, lng } = parsed.data;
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
      allergens: allergens.map((a) => a.trim().toLowerCase()).filter(Boolean),
      budget,
    },
  });

  res.status(201).json({ token: signUserToken(user.id) });
});
