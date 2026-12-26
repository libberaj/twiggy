import type { NextFunction, Request, Response } from "express";
import { z, type ZodSchema } from "zod";
import { GuardrailError } from "../services/guardrails.js";

export const dietEnum = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function parseBody<T>(schema: ZodSchema<T>, body: unknown, label = "Invalid payload"): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, label, parsed.error.flatten());
  }
  return parsed.data;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof GuardrailError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  res.status(400).json({ error: message });
}
