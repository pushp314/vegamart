import {
  createAddressSchema,
  updateAddressSchema,
} from "../../src/validators/address.validators";
import { addressService } from "../../src/services/address.service";
import { deliveryService } from "../../src/services/delivery.service";
import { orderService } from "../../src/services/order.service";
import { trackingService } from "../../src/modules/tracking/tracking.service";
import prisma from "../../src/database/prisma";
import * as addressRepo from "../../src/repositories/address.repository";
import * as deliveryRepo from "../../src/repositories/delivery.repository";
import * as orderRepo from "../../src/repositories/order.repository";
import * as userRepo from "../../src/repositories/user.repository";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    order: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
    },
    masterOrder: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    address: {
      findUnique: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    deliveryProfile: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    deliveryTracking: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    vendorProfile: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    orderEvent: {
      create: jest.fn().mockResolvedValue({}),
    },
  },
}));

jest.mock("../../src/repositories/address.repository", () => ({
  findById: jest.fn(),
  listByUser: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  updateManyClearDefault: jest.fn(),
  softDelete: jest.fn(),
}));

jest.mock("../../src/repositories/vendor.repository", () => ({
  findByUserId: jest.fn(),
  findById: jest.fn(),
}));

jest.mock("../../src/repositories/delivery.repository", () => ({
  findByUserId: jest.fn(),
}));

jest.mock("../../src/repositories/user.repository", () => ({
  findById: jest.fn(),
}));

jest.mock("../../src/services/notification.service", () => ({
  notificationService: { notifyOrderStatus: jest.fn().mockResolvedValue(undefined) },
}));

const db = prisma as any;

describe("VEGAMART-025 Location Integrity & Canonical Destinations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("address.validators strict coordinate validation", () => {
    const base = {
      label: "Home",
      full_address: "House 12, Main Road, Sakti",
      city: "Sakti",
      state: "Chhattisgarh",
      pincode: "495689",
    };

    it("accepts full-precision finite coordinate pair without rounding", () => {
      const parsed = createAddressSchema.safeParse({
        ...base,
        latitude: 21.96123456,
        longitude: 82.96345678,
        map_url: "https://www.google.com/maps?q=21.96123456,82.96345678",
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.latitude).toBe(21.96123456);
        expect(parsed.data.longitude).toBe(82.96345678);
      }
    });

    it("rejects empty string instead of silently coercing to 0", () => {
      const parsed = createAddressSchema.safeParse({
        ...base,
        latitude: "",
        longitude: "",
      });
      expect(parsed.success).toBe(false);
    });

    it("rejects unpaired latitude without longitude", () => {
      const parsed = createAddressSchema.safeParse({
        ...base,
        latitude: 21.9612,
      });
      expect(parsed.success).toBe(false);
    });

    it("rejects (0, 0), NaN, Infinity, and out-of-range coordinates", () => {
      expect(createAddressSchema.safeParse({ ...base, latitude: 0, longitude: 0 }).success).toBe(false);
      expect(createAddressSchema.safeParse({ ...base, latitude: Number.NaN, longitude: 82.96 }).success).toBe(false);
      expect(createAddressSchema.safeParse({ ...base, latitude: Number.POSITIVE_INFINITY, longitude: 82.96 }).success).toBe(false);
      expect(createAddressSchema.safeParse({ ...base, latitude: 95, longitude: 82.96 }).success).toBe(false);
      expect(createAddressSchema.safeParse({ ...base, latitude: 21.96, longitude: 190 }).success).toBe(false);
    });

    it("rejects unsafe map_url schemes", () => {
      expect(
        createAddressSchema.safeParse({
          ...base,
          latitude: 21.96,
          longitude: 82.96,
          map_url: "javascript:alert(1)",
        }).success
      ).toBe(false);
      expect(
        updateAddressSchema.safeParse({
          map_url: "data:text/html,<script>alert(1)</script>",
        }).success
      ).toBe(false);
    });
  });

  describe("addressService ownership & pairing enforcement", () => {
    it("prevents another user from updating someone else's address", async () => {
      (addressRepo.findById as jest.Mock).mockResolvedValue({
        id: "addr-1",
        user_id: "user-owner",
        latitude: 21.961,
        longitude: 82.962,
        deleted_at: null,
      });

      await expect(
        addressService.update("user-attacker", "addr-1", { latitude: 21.97, longitude: 82.98 })
      ).rejects.toThrow("You do not own this address.");
    });

    it("rejects updating only latitude when stored address lacks longitude", async () => {
      (addressRepo.findById as jest.Mock).mockResolvedValue({
        id: "addr-1",
        user_id: "user-owner",
        latitude: null,
        longitude: null,
        deleted_at: null,
      });

      await expect(
        addressService.update("user-owner", "addr-1", { latitude: 21.97 })
      ).rejects.toThrow("Invalid coordinate pair");
    });
  });

  describe("order.repository.createOrder persists canonical coordinates", () => {
    it("writes customer_lat, customer_lng, and estimated_distance_km to db.order.create", async () => {
      db.order.create.mockResolvedValue({ id: "ord-1" });
      await orderRepo.createOrder({
        master_order_id: "mo-1",
        order_number: "VM-001",
        user_id: "user-1",
        vendor_id: "vendor-1",
        address_id: "addr-1",
        coupon_id: null,
        coupon_discount: 0,
        items_subtotal: 100,
        delivery_fee: 20,
        tax: 0,
        total: 120,
        payment_method: "COD",
        customer_lat: 21.971234,
        customer_lng: 82.981234,
        estimated_distance_km: 2.34,
        items: [],
      });

      expect(db.order.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customer_lat: 21.971234,
            customer_lng: 82.981234,
            estimated_distance_km: 2.34,
          }),
        })
      );
    });
  });

  describe("order.service assignShopRider canonical destination & no fallback", () => {
    it("uses immutable order.customer_lat/lng instead of edited saved address", async () => {
      db.vendorProfile.findFirst.mockResolvedValue({
        id: "vendor-1",
        business_name: "Test Shop",
        phone: "9999999999",
        latitude: 21.96,
        longitude: 82.96,
        delivery_configs: {},
      });
      db.order.findUnique.mockResolvedValue({
        id: "ord-inhouse-1",
        vendor_id: "vendor-1",
        master_order_id: null,
        user_id: "cust-1",
        order_number: "VM-100",
        status: "PACKED",
        customer_lat: 21.9755,
        customer_lng: 82.9855,
        address: { latitude: 21.1111, longitude: 81.1111 }, // customer edited saved address later!
      });
      db.order.update.mockResolvedValue({ id: "ord-inhouse-1", status: "OUT_FOR_DELIVERY" });
      db.deliveryTracking.upsert.mockResolvedValue({ id: "dt-1" });
      db.vendorProfile.update.mockResolvedValue({});

      await orderService.assignShopRider("vendor-user-1", "ord-inhouse-1", {
        rider_name: "Shop Boy",
        rider_phone: "9876543210",
        vehicle_number: "CG-11",
        estimated_minutes: 20,
      });

      expect(db.deliveryTracking.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            dropoff_lat: 21.9755,
            dropoff_lng: 82.9855,
            pickup_lat: 21.96,
            pickup_lng: 82.96,
          }),
        })
      );
    });

    it("stores null (never vendor coords or Sakti default) when coordinates are missing", async () => {
      db.vendorProfile.findFirst.mockResolvedValue({
        id: "vendor-1",
        business_name: "Test Shop",
        phone: "9999999999",
        latitude: null,
        longitude: null,
        delivery_configs: {},
      });
      db.order.findUnique.mockResolvedValue({
        id: "ord-inhouse-2",
        vendor_id: "vendor-1",
        master_order_id: null,
        user_id: "cust-1",
        order_number: "VM-101",
        status: "PACKED",
        customer_lat: null,
        customer_lng: null,
        address: { latitude: null, longitude: null },
      });
      db.order.update.mockResolvedValue({ id: "ord-inhouse-2", status: "OUT_FOR_DELIVERY" });
      db.deliveryTracking.upsert.mockResolvedValue({ id: "dt-2" });
      db.vendorProfile.update.mockResolvedValue({});

      await orderService.assignShopRider("vendor-user-1", "ord-inhouse-2", {
        rider_name: "Shop Boy",
        rider_phone: "9876543210",
        vehicle_number: "CG-11",
        estimated_minutes: 20,
      });

      expect(db.deliveryTracking.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            pickup_lat: null,
            pickup_lng: null,
            dropoff_lat: null,
            dropoff_lng: null,
          }),
        })
      );
    });
  });

  describe("deliveryService.getDeliveryTracking snapshot & privacy", () => {
    const MO_UUID = "11111111-1111-4111-8111-111111111111";
    const baseMasterOrder = {
      id: MO_UUID,
      user_id: "cust-1",
      address_id: "addr-1",
      delivery_partner_id: "partner-1",
      status: "OUT_FOR_DELIVERY",
      orders: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          vendor_id: "vendor-1",
          customer_lat: 21.9744,
          customer_lng: 82.9844,
          vendor: {
            id: "vendor-1",
            business_name: "Test Shop",
            full_address: "Market Rd",
            latitude: 21.96,
            longitude: 82.96,
            phone: "9000000000",
          },
        },
      ],
    };

    beforeEach(() => {
      db.masterOrder.findUnique.mockResolvedValue(baseMasterOrder);
      db.masterOrder.findFirst.mockResolvedValue(baseMasterOrder);
      // Saved address was mutated after order creation!
      (addressRepo.findById as jest.Mock).mockResolvedValue({
        id: "addr-1",
        full_address: "Original House, Sakti",
        landmark: "Old Temple",
        exact_location: "Blue Gate",
        city: "Sakti",
        state: "Chhattisgarh",
        pincode: "495689",
        phone: "9999999999",
        latitude: 21.2514, // Raipur (edited later!)
        longitude: 81.6296,
      });
      db.user.findUnique.mockResolvedValue({ name: "Amit", phone: "9999999999" });
      db.deliveryTracking.findUnique.mockResolvedValue({ status: "OUT_FOR_DELIVERY", updated_at: new Date() });
      db.deliveryProfile.findUnique.mockResolvedValue({
        id: "partner-1",
        user_id: "rider-user-1",
        rating: 4.9,
        review_count: 5,
        vehicle_type: "Bike",
        vehicle_number: "CG-11-AA-1111",
      });
      db.deliveryProfile.findFirst.mockResolvedValue({ id: "partner-1" });
      (userRepo.findById as jest.Mock).mockResolvedValue({ name: "Rider", phone: "8888888888" });
    });

    it("assigned rider receives immutable order snapshot coords even after saved address edit", async () => {
      (deliveryRepo.findByUserId as jest.Mock).mockResolvedValue({
        id: "partner-1",
        approval_status: "APPROVED",
      });

      const res: any = await deliveryService.getDeliveryTracking(
        { id: "rider-user-1", role: "DELIVERY" },
        MO_UUID
      );

      expect(res.dropoff_lat).toBe(21.9744);
      expect(res.dropoff_lng).toBe(82.9844);
      expect(res.destination_source).toBe("order_snapshot");
      expect(res.delivery_location.map_url).toBe(
        "https://www.google.com/maps/dir/?api=1&destination=21.9744,82.9844&travelmode=driving"
      );
    });

    it("unassigned rider cannot access exact snapshot coordinates, phone, landmark, or map_url", async () => {
      const unassignedOrder = {
        ...baseMasterOrder,
        delivery_partner_id: null,
        status: "CONFIRMED",
      };
      db.masterOrder.findUnique.mockResolvedValue(unassignedOrder);
      db.masterOrder.findFirst.mockResolvedValue(unassignedOrder);
      (deliveryRepo.findByUserId as jest.Mock).mockResolvedValue({
        id: "partner-unassigned",
        approval_status: "APPROVED",
      });

      db.deliveryProfile.findFirst.mockResolvedValue({ id: "partner-unassigned" });
      const res: any = await deliveryService.getDeliveryTracking(
        { id: "other-rider-user", role: "DELIVERY" },
        MO_UUID
      );

      expect(res.dropoff_lat).toBeNull();
      expect(res.dropoff_lng).toBeNull();
      expect(res.delivery_location.lat).toBeNull();
      expect(res.delivery_location.lng).toBeNull();
      expect(res.delivery_location.map_url).toBeNull();
      expect(res.delivery_location.landmark).toBeNull();
      expect(res.delivery_location.exact_location).toBeNull();
      expect(res.customer_phone).toBeNull();
      expect(res.destination_source).toBeNull();
    });
  });

  describe("trackingService warmRouteOnOrderAccepted no Sakti fallback", () => {
    it("returns cleanly without fabricating coordinates when both rider and vendor lack coords", async () => {
      db.masterOrder.findUnique.mockResolvedValue({
        id: "mo-no-coords",
        delivery_partner_id: "partner-1",
        orders: [{ id: "ord-1", vendor: { latitude: null, longitude: null } }],
      });
      db.deliveryProfile.findUnique.mockResolvedValue({ current_lat: null, current_lng: null });

      await expect(trackingService.warmRouteOnOrderAccepted("mo-no-coords")).resolves.toBeUndefined();
      expect(db.address.findUnique).not.toHaveBeenCalled();
    });
  });
});
