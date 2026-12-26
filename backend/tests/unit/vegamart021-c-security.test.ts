import { requireToggleAccess } from "../../src/modules/maintenance/maintenance.middleware";
import { authenticate } from "../../src/middlewares/auth.middleware";
import { adminUserService } from "../../src/services/admin-user.service";
import { verifyAccessToken, signAccessToken } from "../../src/services/token.service";
import { authService } from "../../src/services/auth.service";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    user: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    session: { findFirst: jest.fn(), updateMany: jest.fn() },
    refreshToken: { updateMany: jest.fn() },
  },
}));

jest.mock("../../src/repositories/user.repository", () => ({
  findById: jest.fn(),
  findByEmail: jest.fn(),
  updateStatus: jest.fn(),
  softDelete: jest.fn(),
  updatePassword: jest.fn(),
  update: jest.fn(),
}));

jest.mock("../../src/repositories/session.repository", () => ({
  findActiveById: jest.fn(),
  revokeAllForUser: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../src/repositories/refresh-token.repository", () => ({
  revokeAllForUser: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../src/services/audit.service", () => ({
  auditService: { record: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/services/google-oauth.service", () => ({
  exchangeGoogleCode: jest.fn(),
  buildGoogleAuthUrl: jest.fn(),
  isGoogleOAuthConfigured: jest.fn().mockReturnValue(true),
}));

import jwt from "jsonwebtoken";
import { env } from "../../src/config";
import * as userRepo from "../../src/repositories/user.repository";
import { signRiderToken, verifyRiderToken } from "../../src/utils/rider-token";
import { exchangeGoogleCode } from "../../src/services/google-oauth.service";

const userRepoMock = userRepo as jest.Mocked<typeof userRepo>;
const googleMock = exchangeGoogleCode as jest.Mock;

describe("VEGAMART-021 Phase C — Security & Access Control", () => {
  const origToggle = process.env.MAINTENANCE_TOGGLE_TOKEN;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.MAINTENANCE_TOGGLE_TOKEN;
  });

  afterAll(() => {
    if (origToggle !== undefined) process.env.MAINTENANCE_TOGGLE_TOKEN = origToggle;
  });

  it("F-04: rejects loopback maintenance toggle carrying X-Forwarded-For or X-Real-IP when no token is configured", () => {
    const req = {
      query: {},
      headers: { "x-forwarded-for": "203.0.113.9" },
      socket: { remoteAddress: "127.0.0.1" },
    } as any;
    const json = jest.fn();
    const res = { status: jest.fn().mockReturnValue({ json }) } as any;
    const next = jest.fn();

    requireToggleAccess(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("F-08: authenticate rejects non-guest access token missing session_id", async () => {
    const forgedWithoutSession = jwt.sign(
      { sub: "user-1", email: "a@b.com", role: "admin", type: "access" },
      env.JWT_ACCESS_SECRET,
      { expiresIn: "15m", issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );
    const req = { headers: { authorization: `Bearer ${forgedWithoutSession}` } } as any;
    const next = jest.fn();

    await authenticate(req, {} as any, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });

  it("F-09: admin cannot suspend or reset password of a super_admin", async () => {
    userRepoMock.findById
      .mockResolvedValueOnce({ id: "super-1", role: { slug: "super_admin" }, password_hash: "x", password_history: [] } as any)
      .mockResolvedValueOnce({ id: "admin-1", role: { slug: "admin" } } as any);

    await expect(
      adminUserService.suspend("admin-1", "super-1", "test", {} as any)
    ).rejects.toMatchObject({ statusCode: 403, code: "INSUFFICIENT_PERMISSION" });

    userRepoMock.findById
      .mockResolvedValueOnce({ id: "super-1", role: { slug: "super_admin" }, password_hash: "x", password_history: [] } as any)
      .mockResolvedValueOnce({ id: "admin-1", role: { slug: "admin" } } as any);

    await expect(
      adminUserService.resetPassword("admin-1", "super-1", "NewStrong!Pass123", {} as any)
    ).rejects.toMatchObject({ statusCode: 403, code: "INSUFFICIENT_PERMISSION" });
  });

  it("F-12: Google OAuth rejects unverified email and refuses to resurrect deleted accounts", async () => {
    googleMock.mockResolvedValueOnce({
      sub: "g-1",
      email: "unverified@example.com",
      name: "Bad",
      picture: null,
      email_verified: false,
    });
    await expect(authService.googleLogin("code-1", {} as any)).rejects.toMatchObject({
      statusCode: 401,
    });

    googleMock.mockResolvedValueOnce({
      sub: "g-2",
      email: "deleted-admin@example.com",
      name: "Deleted Admin",
      picture: null,
      email_verified: true,
    });
    userRepoMock.findByEmail.mockResolvedValueOnce({
      id: "u-del",
      email: "deleted-admin@example.com",
      deleted_at: new Date(),
      status: "ACTIVE",
    } as any);
    await expect(authService.googleLogin("code-2", { headers: {}, ip: "127.0.0.1" } as any)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("F-14: rider tokens expire cleanly and reject tampered order IDs", () => {
    const valid = signRiderToken("order-abc", 60);
    expect(verifyRiderToken("order-abc", valid)).toBe(true);
    expect(verifyRiderToken("order-other", valid)).toBe(false);

    const expired = signRiderToken("order-abc", -10);
    expect(verifyRiderToken("order-abc", expired)).toBe(false);
  });

  it("M-07: verifyAccessToken accepts previous secret during rotation when configured", () => {
    const prevSecret = "previous_rotation_secret_at_least_32_chars_long";
    const oldToken = jwt.sign(
      { sub: "u1", email: "a@b.com", role: "customer", session_id: "s1", type: "access" },
      prevSecret,
      { expiresIn: "15m", issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );
    const saved = env.JWT_ACCESS_SECRET_PREVIOUS;
    (env as any).JWT_ACCESS_SECRET_PREVIOUS = prevSecret;
    try {
      const claims = verifyAccessToken(oldToken);
      expect(claims.sub).toBe("u1");
    } finally {
      (env as any).JWT_ACCESS_SECRET_PREVIOUS = saved;
    }
    const fresh = signAccessToken({ sub: "u2", email: "b@c.com", role: "customer", session_id: "s2" });
    expect(verifyAccessToken(fresh).sub).toBe("u2");
  });
});
