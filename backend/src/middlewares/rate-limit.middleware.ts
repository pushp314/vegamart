import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import type { SendCommandFn } from "rate-limit-redis";
import type { Request } from "express";

import { env } from "../config";
import { isRedisAvailable, redis } from "../database/redis";
import { HttpStatus } from "../utils/httpStatus";

interface RateLimitConfig {
  prefix: string;
  windowMs: number;
  max: number;
  message: string;
  keyGenerator?: (req: Request) => string;
}

function rateLimitResponse(message: string) {
  return (_req: Request, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    res.status(HttpStatus.TOO_MANY_REQUESTS).json({
      success: false,
      error: {
        code: "RATE_LIMITED",
        message,
      },
    });
  };
}

function buildStore(prefix: string) {
  if (isRedisAvailable() && redis) {
    const client = redis as import("ioredis").Redis;
    const sendCommand: SendCommandFn = (command, ...args) =>
      client.call(command, ...args) as ReturnType<SendCommandFn>;
    // D-08: Distinct prefix per limiter so counters never collide in Redis.
    return new RedisStore({
      sendCommand,
      prefix: `rl:${prefix}:`,
    });
  }
  return undefined;
}

function createLimiter(config: RateLimitConfig) {
  return rateLimit({
    windowMs: config.windowMs,
    limit: config.max,
    standardHeaders: true,
    legacyHeaders: false,
    store: buildStore(config.prefix),
    keyGenerator: config.keyGenerator,
    handler: rateLimitResponse(config.message),
    message: {
      success: false,
      error: { code: "RATE_LIMITED", message: config.message },
    },
  });
}

export const apiLimiter = createLimiter({
  prefix: "api",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  message: "Too many requests, please slow down.",
});

export const authLimiter = createLimiter({
  prefix: "auth",
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: "Too many authentication attempts, please slow down.",
  keyGenerator: identifierKeyGenerator,
});

// D-08: Per-IP brute-force guard independent of email/identifier.
export const authIpLimiter = createLimiter({
  prefix: "auth-ip",
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: Math.max(60, env.AUTH_RATE_LIMIT_MAX * 2),
  message: "Too many authentication attempts from this IP, please try again later.",
  keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? "unknown"),
});

export const guestLimiter = createLimiter({
  prefix: "guest",
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: 30,
  message: "Too many guest sessions created, please try again later.",
  keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? "unknown"),
});

export const refreshLimiter = createLimiter({
  prefix: "refresh",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: 40,
  message: "Too many token refresh requests, please slow down.",
  keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? "unknown"),
});

function identifierKeyGenerator(req: Request): string {
  const body = (req.body ?? {}) as { email?: unknown; identifier?: unknown };
  const id = String(body.email ?? body.identifier ?? "anonymous").toLowerCase().trim();
  return `${ipKeyGenerator(req.ip ?? "unknown")}:${id}`;
}

export const otpLimiter = createLimiter({
  prefix: "otp",
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: Math.max(5, env.AUTH_RATE_LIMIT_MAX),
  message: "Too many OTP attempts for this account, please try again later.",
  keyGenerator: identifierKeyGenerator,
});

export const paymentLimiter = createLimiter({
  prefix: "payment",
  windowMs: env.PAYMENT_RATE_LIMIT_WINDOW_MS,
  max: env.PAYMENT_RATE_LIMIT_MAX,
  message: "Too many payment requests, please slow down.",
});

export const uploadLimiter = createLimiter({
  prefix: "upload",
  windowMs: env.UPLOAD_RATE_LIMIT_WINDOW_MS,
  max: env.UPLOAD_RATE_LIMIT_MAX,
  message: "Too many uploads, please slow down.",
});

export const adminLimiter = createLimiter({
  prefix: "admin",
  windowMs: env.ADMIN_RATE_LIMIT_WINDOW_MS,
  max: env.ADMIN_RATE_LIMIT_MAX,
  message: "Too many admin requests, please slow down.",
});

export const vendorLimiter = createLimiter({
  prefix: "vendor",
  windowMs: env.VENDOR_RATE_LIMIT_WINDOW_MS,
  max: env.VENDOR_RATE_LIMIT_MAX,
  message: "Too many vendor requests, please slow down.",
});
