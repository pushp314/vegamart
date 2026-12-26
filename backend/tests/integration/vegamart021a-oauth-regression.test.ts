import { randomUUID } from "crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { cacheService } from "../../src/database/cache";
import { emailService } from "../../src/services/email.service";
import * as googleOAuth from "../../src/services/google-oauth.service";
import { hashPassword } from "../../src/utils/password";
import { verifyAccessToken } from "../../src/services/token.service";
import { env } from "../../src/config";

describe("VEGAMART-021A Google OAuth complete regression suite (mocked provider, real Postgres)", () => {
  const createdEmails: string[] = [];
  const prevClientId = env.GOOGLE_CLIENT_ID;
  const prevClientSecret = env.GOOGLE_CLIENT_SECRET;
  const prevRedirectUri = env.GOOGLE_REDIRECT_URI;
  const prevStateRequired = process.env.OAUTH_STATE_REQUIRED;

  beforeAll(() => {
    const dbUrl = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(dbUrl.hostname) || !dbUrl.pathname.endsWith("_test")) {
      throw new Error(`Refusing to run against non-disposable DB: ${dbUrl.hostname}${dbUrl.pathname}`);
    }
    env.GOOGLE_CLIENT_ID = "mock-google-client-id.apps.googleusercontent.com";
    env.GOOGLE_CLIENT_SECRET = "mock-google-client-secret";
    env.GOOGLE_REDIRECT_URI = "https://local.vegamart.test/auth/callback";
    delete process.env.OAUTH_STATE_REQUIRED;
    jest.spyOn(emailService, "sendWelcomeEmail").mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(emailService, "sendWelcomeEmail").mockResolvedValue(undefined as any);
  });

  afterAll(async () => {
    env.GOOGLE_CLIENT_ID = prevClientId;
    env.GOOGLE_CLIENT_SECRET = prevClientSecret;
    env.GOOGLE_REDIRECT_URI = prevRedirectUri;
    if (prevStateRequired === undefined) delete process.env.OAUTH_STATE_REQUIRED;
    else process.env.OAUTH_STATE_REQUIRED = prevStateRequired;

    if (createdEmails.length > 0) {
      await prisma.refreshToken.deleteMany({ where: { user: { email: { in: createdEmails } } } });
      await prisma.session.deleteMany({ where: { user: { email: { in: createdEmails } } } });
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
  });

  async function initOAuthUrl() {
    const res = await request(app).get("/api/v1/auth/google/url");
    expect(res.status).toBe(200);
    const { url, state } = res.body.data as { url: string; state: string };
    expect(url).toContain("https://accounts.google.com/o/oauth2/v2/auth?");
    const parsed = new URL(url);
    expect(parsed.searchParams.get("state")).toBe(state);
    expect(parsed.searchParams.get("redirect_uri")).toBe("https://local.vegamart.test/auth/callback");
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("scope")).toBe("openid email profile");
    return { url, state };
  }

  it("registers a new Google customer, sets HttpOnly cookie, embeds session_id, refreshes, and logs out cleanly", async () => {
    const tag = randomUUID().slice(0, 8);
    const email = `oauth-new-${tag}@test.local`;
    createdEmails.push(email);

    const { state } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-new-${tag}`,
      email,
      name: "New Google Customer",
      picture: "https://lh3.googleusercontent.com/test.png",
      email_verified: true,
    });

    const cb = await request(app).post("/api/v1/auth/google/callback").send({ code: `code-${tag}`, state });
    expect(cb.status).toBe(200);
    expect(cb.body.data.user.email).toBe(email);
    expect(cb.body.data.user.role).toBe("customer");
    expect(cb.body.data.user.is_verified).toBe(true);
    const accessToken = cb.body.data.access_token as string;
    const refreshToken = cb.body.data.refresh_token as string;
    const claims = verifyAccessToken(accessToken);
    expect(claims.session_id).toBeTruthy();

    const setCookies = cb.headers["set-cookie"] as string[] | undefined;
    expect(setCookies?.some((c) => c.startsWith("refresh_token=") && /HttpOnly/i.test(c) && /Path=\//i.test(c))).toBe(true);

    // Protected route works with access token
    const meOk = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${accessToken}`);
    expect(meOk.status).toBe(200);

    // Refresh rotates tokens & revokes old refresh token
    const refRes = await request(app).post("/api/v1/auth/refresh").send({ refresh_token: refreshToken });
    expect(refRes.status).toBe(200);
    expect(refRes.body.data.refresh_token).not.toBe(refreshToken);
    const newAccess = refRes.body.data.access_token as string;
    const newRefresh = refRes.body.data.refresh_token as string;

    // Logout clears cookie and revokes session so access token fails immediately
    const outRes = await request(app).post("/api/v1/auth/logout").send({ refresh_token: newRefresh });
    expect(outRes.status).toBe(204);
    const outCookies = outRes.headers["set-cookie"] as string[] | undefined;
    expect(outCookies?.some((c) => c.startsWith("refresh_token=;") || /Max-Age=0/i.test(c))).toBe(true);

    const meRevoked = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${newAccess}`);
    expect(meRevoked.status).toBe(401);
  });

  it("allows existing Google user to log in repeatedly with fresh state", async () => {
    const tag = randomUUID().slice(0, 8);
    const email = `oauth-exist-${tag}@test.local`;
    createdEmails.push(email);

    const { state: s1 } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-exist-${tag}`,
      email,
      name: "Existing Google User",
      picture: null,
      email_verified: true,
    });
    const first = await request(app).post("/api/v1/auth/google/callback").send({ code: "c1", state: s1 });
    expect(first.status).toBe(200);

    const { state: s2 } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-exist-${tag}`,
      email,
      name: "Existing Google User",
      picture: null,
      email_verified: true,
    });
    const second = await request(app).post("/api/v1/auth/google/callback").send({ code: "c2", state: s2 });
    expect(second.status).toBe(200);
    expect(second.body.data.user.id).toBe(first.body.data.user.id);
  });

  it("links an existing local vendor account by verified Google email and preserves vendor role", async () => {
    const tag = randomUUID().slice(0, 8);
    const email = `oauth-link-${tag}@test.local`;
    createdEmails.push(email);

    const roleVend = await prisma.role.upsert({
      where: { slug: "vendor" },
      update: {},
      create: { name: "Vendor", slug: "vendor" },
    });
    const created = await prisma.user.create({
      data: {
        name: "Local Vendor",
        email,
        password_hash: await hashPassword("Vendor@12345"),
        role_id: roleVend.id,
        status: "ACTIVE",
        is_verified: false,
      },
    });

    const { state } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-link-${tag}`,
      email,
      name: "Local Vendor",
      picture: "https://lh3.googleusercontent.com/v.png",
      email_verified: true,
    });

    const cb = await request(app).post("/api/v1/auth/google/callback").send({ code: "link-c", state });
    expect(cb.status).toBe(200);
    expect(cb.body.data.user.id).toBe(created.id);
    expect(cb.body.data.user.role).toBe("vendor");
    expect(cb.body.data.user.is_verified).toBe(true);

    const persisted = await prisma.user.findUnique({ where: { id: created.id } });
    expect(persisted?.provider).toBe("google");
    expect(persisted?.provider_id).toBe(`gsub-link-${tag}`);
  });

  it("rejects invalid, missing, expired, replayed, and concurrent duplicate state values", async () => {
    const tag = randomUUID().slice(0, 8);
    const email = `oauth-sec-${tag}@test.local`;
    createdEmails.push(email);

    // Invalid state
    const bad = await request(app).post("/api/v1/auth/google/callback").send({ code: "c", state: "forged-state" });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("INVALID_OAUTH_STATE");

    // Missing state
    const missing = await request(app).post("/api/v1/auth/google/callback").send({ code: "c" });
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("INVALID_OAUTH_STATE");

    // Expired/deleted state
    const { state: expState } = await initOAuthUrl();
    await cacheService.delete("oauth_state", expState);
    const expired = await request(app).post("/api/v1/auth/google/callback").send({ code: "c", state: expState });
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe("INVALID_OAUTH_STATE");

    // Concurrent replay: exactly one succeeds
    const { state: raceState } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValue({
      sub: `gsub-race-${tag}`,
      email,
      name: "Race User",
      picture: null,
      email_verified: true,
    });
    const [r1, r2] = await Promise.all([
      request(app).post("/api/v1/auth/google/callback").send({ code: "c-race", state: raceState }),
      request(app).post("/api/v1/auth/google/callback").send({ code: "c-race", state: raceState }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);

    // Subsequent replay fails
    const replay = await request(app).post("/api/v1/auth/google/callback").send({ code: "c-race", state: raceState });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("INVALID_OAUTH_STATE");
  });

  it("rejects unverified Google email, soft-deleted accounts, and suspended accounts", async () => {
    const tag = randomUUID().slice(0, 8);
    const roleCust = await prisma.role.upsert({
      where: { slug: "customer" },
      update: {},
      create: { name: "Customer", slug: "customer" },
    });

    // Unverified Google email
    const { state: s1 } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-unv-${tag}`,
      email: `unv-${tag}@test.local`,
      name: "Unverified",
      picture: null,
      email_verified: false,
    });
    const unv = await request(app).post("/api/v1/auth/google/callback").send({ code: "c-unv", state: s1 });
    expect(unv.status).toBe(401);

    // Soft-deleted account (must NOT resurrect)
    const delEmail = `del-${tag}@test.local`;
    createdEmails.push(delEmail);
    await prisma.user.create({
      data: {
        name: "Deleted Admin",
        email: delEmail,
        password_hash: await hashPassword("Del@12345"),
        role_id: roleCust.id,
        status: "ACTIVE",
        deleted_at: new Date(),
      },
    });
    const { state: s2 } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-del-${tag}`,
      email: delEmail,
      name: "Deleted Admin",
      picture: null,
      email_verified: true,
    });
    const del = await request(app).post("/api/v1/auth/google/callback").send({ code: "c-del", state: s2 });
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe("ACCOUNT_DEACTIVATED");

    // Suspended account
    const susEmail = `sus-${tag}@test.local`;
    createdEmails.push(susEmail);
    await prisma.user.create({
      data: {
        name: "Suspended",
        email: susEmail,
        password_hash: await hashPassword("Sus@12345"),
        role_id: roleCust.id,
        status: "SUSPENDED",
      },
    });
    const { state: s3 } = await initOAuthUrl();
    jest.spyOn(googleOAuth, "exchangeGoogleCode").mockResolvedValueOnce({
      sub: `gsub-sus-${tag}`,
      email: susEmail,
      name: "Suspended",
      picture: null,
      email_verified: true,
    });
    const sus = await request(app).post("/api/v1/auth/google/callback").send({ code: "c-sus", state: s3 });
    expect(sus.status).toBe(401);
  });
});
