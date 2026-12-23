import request from "supertest";
import app from "../../src/app";
import { addCartItemSchema } from "../../src/validators/cart.validators";
import {
  checkoutPreviewSchema,
  createOrderFromCartSchema,
} from "../../src/validators/checkout.validators";
import { initiateCheckoutPaymentSchema } from "../../src/validators/payment.validators";
import {
  getDefaultProductImage,
  resolveValidatedProductImage,
} from "../../src/utils/product-image";

const IMG_1_ID = "11111111-1111-4111-8111-111111111111";
const IMG_2_ID = "22222222-2222-4222-8222-222222222222";
const IMG_3_ID = "33333333-3333-4333-8333-333333333333";
const FOREIGN_IMG_ID = "99999999-9999-4999-8999-999999999999";

const SAMPLE_IMAGES = [
  { id: IMG_1_ID, url: "https://cdn.example.com/prod/img1.jpg", is_primary: false, sort_order: 0 },
  { id: IMG_2_ID, url: "https://cdn.example.com/prod/img2.jpg", is_primary: true, sort_order: 1 },
  { id: IMG_3_ID, url: "https://cdn.example.com/prod/img3.jpg", is_primary: false, sort_order: 2 },
];

describe("selected product image resolution & validation (VEGAMART-004)", () => {
  it("picks primary image first as default fallback for products without selection", () => {
    expect(getDefaultProductImage(SAMPLE_IMAGES)).toEqual({
      id: IMG_2_ID,
      url: "https://cdn.example.com/prod/img2.jpg",
      is_primary: true,
      sort_order: 1,
    });

    const resolved = resolveValidatedProductImage(SAMPLE_IMAGES, null);
    expect(resolved).toEqual({
      selected_image_id: IMG_2_ID,
      image_url: "https://cdn.example.com/prod/img2.jpg",
    });
  });

  it("handles single-image products gracefully", () => {
    const single = [
      { id: IMG_1_ID, url: "https://cdn.example.com/prod/only.jpg", is_primary: false, sort_order: 0 },
    ];
    expect(resolveValidatedProductImage(single)).toEqual({
      selected_image_id: IMG_1_ID,
      image_url: "https://cdn.example.com/prod/only.jpg",
    });
  });

  it("returns null safely when a product has zero images", () => {
    expect(resolveValidatedProductImage([])).toEqual({
      selected_image_id: null,
      image_url: null,
    });
  });

  it("preserves customer-selected non-primary image by id and url", () => {
    const byIdAndUrl = resolveValidatedProductImage(SAMPLE_IMAGES, {
      selected_image_id: IMG_3_ID,
      selected_image_url: "https://cdn.example.com/prod/img3.jpg",
    });
    expect(byIdAndUrl).toEqual({
      selected_image_id: IMG_3_ID,
      image_url: "https://cdn.example.com/prod/img3.jpg",
    });

    const byUrlOnly = resolveValidatedProductImage(SAMPLE_IMAGES, {
      selected_image_url: "https://cdn.example.com/prod/img1.jpg",
    });
    expect(byUrlOnly).toEqual({
      selected_image_id: IMG_1_ID,
      image_url: "https://cdn.example.com/prod/img1.jpg",
    });
  });

  it("rejects selected_image_id belonging to another product", () => {
    expect(() =>
      resolveValidatedProductImage(SAMPLE_IMAGES, {
        selected_image_id: FOREIGN_IMG_ID,
      }),
    ).toThrow(
      expect.objectContaining({
        statusCode: 422,
        code: "INVALID_PRODUCT_IMAGE",
      }),
    );
  });

  it("rejects selected_image_url not belonging to the ordered product", () => {
    expect(() =>
      resolveValidatedProductImage(SAMPLE_IMAGES, {
        selected_image_url: "https://evil.example.com/spoof.jpg",
      }),
    ).toThrow(
      expect.objectContaining({
        statusCode: 422,
        code: "INVALID_PRODUCT_IMAGE",
      }),
    );
  });

  it("rejects mismatched selected_image_id and selected_image_url", () => {
    expect(() =>
      resolveValidatedProductImage(SAMPLE_IMAGES, {
        selected_image_id: IMG_1_ID,
        selected_image_url: "https://cdn.example.com/prod/img3.jpg",
      }),
    ).toThrow(
      expect.objectContaining({
        statusCode: 422,
        code: "INVALID_PRODUCT_IMAGE",
      }),
    );
  });

  it("validates selected_image_id and selected_image_url across cart, checkout, and payment schemas", async () => {
    const unauthCart = await request(app).post("/api/v1/cart/items").send({
      product_id: IMG_1_ID,
      quantity: 1,
      selected_image_id: "not-a-uuid",
    });
    expect(unauthCart.status).toBe(401);

    expect(
      addCartItemSchema.safeParse({
        product_id: IMG_1_ID,
        quantity: 1,
        selected_image_id: "not-a-uuid",
      }).success,
    ).toBe(false);

    expect(
      addCartItemSchema.safeParse({
        product_id: IMG_1_ID,
        quantity: 1,
        selected_image_url: "not-a-valid-url",
      }).success,
    ).toBe(false);

    expect(
      checkoutPreviewSchema.safeParse({
        items: [
          {
            product_id: IMG_1_ID,
            quantity: 2,
            selected_image_id: IMG_2_ID,
            selected_image_url: "https://cdn.example.com/prod/img2.jpg",
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      createOrderFromCartSchema.safeParse({
        address_id: IMG_1_ID,
        items: [
          {
            product_id: IMG_1_ID,
            quantity: 1,
            selected_image_id: IMG_3_ID,
            selected_image_url: "https://cdn.example.com/prod/img3.jpg",
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      initiateCheckoutPaymentSchema.safeParse({
        address_id: IMG_1_ID,
        items: [
          {
            product_id: IMG_1_ID,
            quantity: 1,
            selected_image_id: "bad-uuid",
          },
        ],
      }).success,
    ).toBe(false);
  });
});
