/**
 * @module api/http/middleware
 * @requirement M1, M3, Eng
 * @why  Shared bearer-auth middleware (used by both /api/* and /mcp), per-IP
 *       fixed-window rate limiter, request ID correlation, and structured error mapping.
 * @failure-mode Omits WWW-Authenticate resource_metadata until an OAuth metadata endpoint
 *               actually exists (avoids 404 probes in MCP Inspector/Cursor).
 */

import { randomUUID } from "node:crypto";
import { DomainError } from "@twiggy/shared";
import type { NextFunction, Request, Response } from "express";
import type { AuthService } from "../domain/auth.js";
import type { AuthenticatedContext } from "../domain/types.js";
import { logger } from "../logger.js";

export interface AuthedRequest extends Request {
  requestId?: string;
  auth?: AuthenticatedContext;
}

export function requestIdMiddleware(req: AuthedRequest, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const requestId = incoming && incoming.length <= 64 ? incoming : randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  const start = Date.now();
  res.on("finish", () => {
    logger.info("http_request", {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
}

/**
 * Simple in-memory fixed-window rate limiter (documented limitation for single-instance free tier).
 */
export function createRateLimiter(maxPerMinute: number, keyPrefix: string) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${keyPrefix}:${req.ip ?? "unknown"}`;
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (current.count >= maxPerMinute) {
      const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader("retry-after", String(retryAfter));
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests. Please slow down.",
          hint: `Retry after ${retryAfter}s.`,
          retryable: true,
        },
      });
      return;
    }
    current.count++;
    next();
  };
}

export function createAuthMiddleware(authService: AuthService) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const header = req.header("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    const rawToken = match?.[1];
    if (!rawToken) {
      res.setHeader("www-authenticate", 'Bearer realm="twiggy-genie"');
      res.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "Missing bearer token.",
          hint: "Pass Authorization: Bearer <token> from /api/auth/login or POST /api/eval/token.",
          retryable: false,
        },
      });
      return;
    }
    try {
      const ctx = await authService.authenticateBearer(rawToken);
      if (!ctx) {
        res.setHeader("www-authenticate", 'Bearer realm="twiggy-genie", error="invalid_token"');
        res.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Invalid or expired bearer token.",
            hint: "Request a fresh token via /api/auth/login or POST /api/eval/token.",
            retryable: false,
          },
        });
        return;
      }
      req.auth = ctx;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function errorHandler(
  err: unknown,
  req: AuthedRequest,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof DomainError) {
    res.status(err.httpStatus).json({ error: err.toPayload() });
    return;
  }
  logger.error("unhandled_error", {
    requestId: req.requestId,
    message: err instanceof Error ? err.message : String(err),
  });
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected server error occurred.",
      hint: "Retry the request or check server logs using x-request-id.",
      retryable: true,
    },
  });
}
