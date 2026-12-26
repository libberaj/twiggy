import type { NextFunction, Request, Response } from "express";
import type { User } from "@prisma/client";
import jwt from "jsonwebtoken";
import { prisma } from "./prisma.js";

export interface AuthenticatedRequest extends Request {
  user?: User;
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev-twiggy-jwt-secret-change-in-prod";
}

export function signUserToken(userId: string): string {
  return jwt.sign({ userId }, getJwtSecret(), { expiresIn: "7d" });
}

export function extractBearerToken(header?: string): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export async function verifyTokenAndLoadUser(token: string): Promise<User | null> {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as { userId?: string };
    if (!payload.userId) return null;
    return await prisma.user.findUnique({ where: { id: payload.userId } });
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: "Missing or invalid Authorization Bearer token" });
    return;
  }
  const user = await verifyTokenAndLoadUser(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }
  req.user = user;
  next();
}

export function sanitizeUser(user: User) {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}
