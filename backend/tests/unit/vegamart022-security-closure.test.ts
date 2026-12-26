import { randomUUID } from "crypto";
import { Decimal } from "@prisma/client/runtime/library";

jest.mock("../../src/database/redis", () => ({
  redis: null,
  isRedisAvailable: () => false,
  buildKey: (...parts: string[]) => parts.join(":"),
}));

import { cacheService } from "../../src/database/cache";
import {
  welcomeTemplate,
  vendorWelcomeTemplate,
  vendorRejectedTemplate,
  orderConfirmationTemplate,
  paymentSuccessTemplate,
} from "../../src/emails/templates";
import { toCsv, contentDisposition } from "../../src/utils/report-export";
import { buildObjectKey, hasValidMagicBytes } from "../../src/utils/file-validation";
import { sanitizePublicVendor } from "../../src/services/vendor.service";
import { signRiderToken, verifyRiderToken } from "../../src/utils/rider-token";
import { createRealtimeTicket, consumeRealtimeTicket } from "../../src/services/realtime-ticket.service";

describe("VEGAMART-022 security closure unit tests", () => {
  it("OAuth/cache atomic consume returns value once and rejects replay", async () => {
    const state = randomUUID();
    await cacheService.set("oauth_state", state, true, 60);
    const [first, second] = await Promise.all([
      cacheService.consume<boolean>("oauth_state", state),
      cacheService.consume<boolean>("oauth_state", state),
    ]);
    expect([first, second].filter((v) => v === true).length).toBe(1);
    expect(await cacheService.consume<boolean>("oauth_state", state)).toBeNull();
  });

  it("email templates escape HTML tags and strip CR/LF header injection", () => {
    const payload = '<script>alert("xss")</script>\r\nBcc: evil@example.com';
    const welcome = welcomeTemplate(payload);
    expect(welcome.html).not.toContain("<script>");
    expect(welcome.html).toContain("&lt;script&gt;");
    expect(welcome.subject).not.toMatch(/[\r\n]/);

    const vWelcome = vendorWelcomeTemplate({ name: payload, businessName: '<b>Shop</b>' });
    expect(vWelcome.html).not.toContain("<b>Shop</b>");
    expect(vWelcome.html).toContain("&lt;b&gt;Shop&lt;/b&gt;");

    const vRej = vendorRejectedTemplate({ name: "Owner", businessName: "Shop", reason: "<img src=x onerror=alert(1)>" });
    expect(vRej.html).not.toContain("<img ");
    expect(vRej.html).toContain("&lt;img ");

    const order = orderConfirmationTemplate({ name: "<b>C</b>", orderNumber: "VM-1", total: "₹100", itemsSummary: "<i>Item</i>" });
    expect(order.html).not.toContain("<b>C</b>");
    expect(order.html).not.toContain("<i>Item</i>");

    const pay = paymentSuccessTemplate({ name: "C", orderNumber: "VM-1", amount: "₹100", paymentId: "<svg onload=x>" });
    expect(pay.html).not.toContain("<svg ");
  });

  it("toCsv neutralizes formula injection (including leading whitespace) and sanitizes filename", () => {
    const csv = toCsv(
      [{ key: "name", header: "Vendor" }, { key: "note", header: "Note" }],
      [
        { name: "=CMD|' /C calc'!A0", note: '  +1+1,"test"' },
        { name: "-100", note: "@SUM(A1:A2)" },
      ]
    );
    expect(csv).toContain("\"'=CMD|' /C calc'!A0\"");
    expect(csv).toContain("\"'  +1+1,\"\"test\"\"\"");
    expect(csv).toContain("\"'-100\"");
    expect(csv).toContain("\"'@SUM(A1:A2)\"");
    expect(contentDisposition('../evil\r\n"report', "csv")).toBe('attachment; filename=".._evil___report.csv"');
  });

  it("sanitizePublicVendor removes bank, UPI, Razorpay, commission, and rejection fields", () => {
    const sanitized = sanitizePublicVendor({
      id: "v-1",
      business_name: "Fresh Store",
      phone: "9999999999",
      bank_account_number: "123456789012",
      bank_ifsc: "SBIN0001234",
      bank_account_holder_name: "Owner Name",
      bank_name: "SBI",
      upi_id: "owner@upi",
      razorpay_account_id: "acc_12345",
      payout_enabled: true,
      commission_rate: new Decimal(10),
      rejection_reason: "Internal KYC note",
    });
    expect(sanitized.business_name).toBe("Fresh Store");
    expect(sanitized.phone).toBe("9999999999");
    expect((sanitized as any).bank_account_number).toBeUndefined();
    expect((sanitized as any).bank_ifsc).toBeUndefined();
    expect((sanitized as any).bank_account_holder_name).toBeUndefined();
    expect((sanitized as any).bank_name).toBeUndefined();
    expect((sanitized as any).upi_id).toBeUndefined();
    expect((sanitized as any).razorpay_account_id).toBeUndefined();
    expect((sanitized as any).payout_enabled).toBeUndefined();
    expect((sanitized as any).commission_rate).toBeUndefined();
    expect((sanitized as any).rejection_reason).toBeUndefined();
  });

  it("file-validation rejects HTML/SVG smuggling in text/plain, checks ftyp for MP4/AVIF, and derives MIME extension", () => {
    expect(hasValidMagicBytes("text/plain", Buffer.from("<script>alert(1)</script>"))).toBe(false);
    expect(hasValidMagicBytes("text/plain", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBe(false);
    expect(hasValidMagicBytes("text/plain", Buffer.from("hello\x00world"))).toBe(false);
    expect(hasValidMagicBytes("text/plain", Buffer.from("Plain grocery note"))).toBe(true);

    const ftyp = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    expect(hasValidMagicBytes("video/mp4", ftyp)).toBe(true);
    expect(hasValidMagicBytes("video/mp4", Buffer.from("<html>fake</html>"))).toBe(false);
    expect(hasValidMagicBytes("image/avif", ftyp)).toBe(true);

    expect(buildObjectKey("documents", "evil.html", "text/plain")).toMatch(/^documents\/[0-9a-f-]{36}\.txt$/);
    expect(buildObjectKey("documents", "evil.svg", "application/pdf")).toMatch(/^documents\/[0-9a-f-]{36}\.pdf$/);
    expect(buildObjectKey("documents", "evil.html")).not.toMatch(/\.html$/);
  });

  it("rider tokens enforce v2 expiry and RIDER_TOKEN_ALLOW_LEGACY=false blocks legacy v1 tokens", () => {
    const orderId = randomUUID();
    const v2 = signRiderToken(orderId, 60);
    expect(v2).toContain(".");
    expect(verifyRiderToken(orderId, v2)).toBe(true);
    expect(verifyRiderToken(randomUUID(), v2)).toBe(false);
    const expired = signRiderToken(orderId, -10);
    expect(verifyRiderToken(orderId, expired)).toBe(false);

    const prev = process.env.RIDER_TOKEN_ALLOW_LEGACY;
    process.env.RIDER_TOKEN_ALLOW_LEGACY = "false";
    try {
      expect(verifyRiderToken(orderId, "0".repeat(64))).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.RIDER_TOKEN_ALLOW_LEGACY;
      else process.env.RIDER_TOKEN_ALLOW_LEGACY = prev;
    }
  });

  it("realtime ticket preserves session_id and is strictly single-use", async () => {
    const ticket = await createRealtimeTicket({ id: "u-1", role: "vendor", email: "v@test.local", session_id: "sess-99" });
    const first = await consumeRealtimeTicket(ticket);
    expect(first?.session_id).toBe("sess-99");
    expect(await consumeRealtimeTicket(ticket)).toBeNull();
  });
});
