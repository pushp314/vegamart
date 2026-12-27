import type { Prisma, PrismaClient } from "@prisma/client";

import prisma from "../database/prisma";

type DbClient = PrismaClient | Prisma.TransactionClient;

const baseSelect = {
  id: true,
  order_number: true,
  master_order_id: true,
  user_id: true,
  vendor_id: true,
  delivery_partner_id: true,
  address_id: true,
  coupon_id: true,
  status: true,
  items_subtotal: true,
  delivery_fee: true,
  discount: true,
  tax: true,
  total: true,
  payment_method: true,
  payment_status: true,
  invoice_number: true,
  otp_code: true,
  otp_expires_at: true,
  otp_attempts: true,
  delivery_note: true,
  delivered_at: true,
  cancelled_at: true,
  cancel_reason: true,
  refunded_at: true,
  refund_reason: true,
  accepted_at: true,
  prepared_at: true,
  packed_at: true,
  picked_up_at: true,
  started_at: true,
  eta_minutes: true,
  customer_lat: true,
  customer_lng: true,
  estimated_distance_km: true,
  created_at: true,
  updated_at: true,
} as const;

export type OrderRow = {
  id: string;
  order_number: string;
  master_order_id?: string;
  user_id: string;
  vendor_id: string;
  delivery_partner_id: string | null;
  address_id: string;
  coupon_id: string | null;
  status: string;
  items_subtotal: import("@prisma/client").Prisma.Decimal;
  delivery_fee: import("@prisma/client").Prisma.Decimal;
  discount: import("@prisma/client").Prisma.Decimal;
  tax: import("@prisma/client").Prisma.Decimal;
  total: import("@prisma/client").Prisma.Decimal;
  payment_method: string;
  payment_status: string;
  invoice_number: string | null;
  otp_code: string | null;
  otp_expires_at: Date | null;
  otp_attempts: number;
  delivery_note: string | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  refunded_at: Date | null;
  refund_reason: string | null;
  accepted_at: Date | null;
  prepared_at: Date | null;
  packed_at: Date | null;
  picked_up_at: Date | null;
  started_at: Date | null;
  eta_minutes: number | null;
  customer_lat: number | null;
  customer_lng: number | null;
  estimated_distance_km: number | null;
  created_at: Date;
  updated_at: Date;
};

export interface OrderDetail extends OrderRow {
  items: Array<{
    id: string;
    product_id: string;
    product_name: string;
    unit: string;
    selected_unit: string | null;
    selected_image_id: string | null;
    quantity: number;
    unit_price: import("@prisma/client").Prisma.Decimal;
    total_price: import("@prisma/client").Prisma.Decimal;
    image_url: string | null;
    status: string;
  }>;
  events: Array<{
    id: string;
    status: string;
    note: string | null;
    actor_type: string | null;
    actor_id: string | null;
    created_at: Date;
  }>;
  payment: {
    id: string;
    razorpay_order_id: string | null;
    razorpay_payment_id: string | null;
    method: string;
    amount: import("@prisma/client").Prisma.Decimal;
    status: string;
    refund_id: string | null;
    refund_amount: import("@prisma/client").Prisma.Decimal | null;
    refund_status: string | null;
    created_at: Date;
  } | null;
  coupon: {
    id: string;
    code: string;
    type: string;
  } | null;
  vendor: {
    id: string;
    user_id?: string;
    business_name: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    roaming?: boolean | null;
  } | null;
  delivery_partner?: {
    id: string;
    vehicle_type?: string | null;
    vehicle_number?: string | null;
    user?: {
      name: string | null;
      phone: string | null;
    } | null;
  } | null;
  customer?: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  address: {
    id: string;
    label: string;
    full_address: string;
    landmark: string | null;
    city: string;
    state: string;
    pincode: string;
    country: string | null;
    phone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  master_order?: {
    _count: { orders: number };
  } | null;
}

export const detailSelect = {
  ...baseSelect,
  items: {
    select: {
      id: true,
      product_id: true,
      product_name: true,
      unit: true,
      selected_unit: true,
      selected_image_id: true,
      quantity: true,
      unit_price: true,
      total_price: true,
      image_url: true,
      status: true,
      product: {
        select: {
          images: {
            select: { url: true },
            take: 1,
            orderBy: [
              { is_primary: "desc" },
              { sort_order: "asc" },
            ] as Prisma.ProductImageOrderByWithRelationInput[],
          },
        },
      },
    },
    orderBy: { created_at: "asc" as const },
  },
  events: {
    select: { id: true, status: true, note: true, actor_type: true, actor_id: true, created_at: true },
    orderBy: { created_at: "asc" as const },
  },
  payment: {
    select: {
      id: true,
      razorpay_order_id: true,
      razorpay_payment_id: true,
      method: true,
      amount: true,
      status: true,
      refund_id: true,
      refund_amount: true,
      refund_status: true,
      created_at: true,
    },
  },
  coupon: { select: { id: true, code: true, type: true } },
  vendor: {
    select: {
      id: true,
      user_id: true,
      business_name: true,
      phone: true,
      address: true,
      city: true,
      state: true,
      pincode: true,
      latitude: true,
      longitude: true,
      roaming: true,
    },
  },
  delivery_partner: {
    select: {
      id: true,
      vehicle_type: true,
      vehicle_number: true,
      user: { select: { name: true, phone: true } },
    },
  },
  customer: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
    },
  },
  address: {
    select: {
      id: true,
      label: true,
      full_address: true,
      landmark: true,
      city: true,
      state: true,
      pincode: true,
      country: true,
      phone: true,
      latitude: true,
      longitude: true,
    },
  },
  master_order: {
    select: {
      id: true,
      order_number: true,
      total_amount: true,
      delivery_fee: true,
      tax: true,
      platform_fee: true,
      additional_charges: true,
      payment_status: true,
      payment_method: true,
      payment: {
        select: {
          id: true,
          razorpay_order_id: true,
          razorpay_payment_id: true,
          method: true,
          amount: true,
          status: true,
          refund_id: true,
          refund_amount: true,
          refund_status: true,
          created_at: true,
        },
      },
      _count: {
        select: { orders: true }
      }
    }
  },
} as const;

export interface CreateOrderInput {
  master_order_id?: string;
  order_number: string;
  user_id: string;
  vendor_id: string;
  address_id: string;
  coupon_id: string | null;
  coupon_discount: number;
  items_subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  status?: string;
  payment_status?: string;
  payment_method: string;
  delivery_note?: string | null;
  customer_lat?: number | null;
  customer_lng?: number | null;
  estimated_distance_km?: number | null;
  items: Array<{
    product_id: string;
    product_name: string;
    unit: string;
    selected_unit?: string | null;
    selected_image_id?: string | null;
    quantity: number;
    unit_price: number;
    total_price: number;
    image_url?: string | null;
  }>;
}


export interface CreateMasterOrderInput {
  order_number: string;
  user_id: string;
  address_id: string;
  total_amount: number;
  delivery_fee: number;
  tax: number;
  platform_fee?: number;
  additional_charges?: any;
  payment_method: string;
}

export async function createMasterOrder(input: CreateMasterOrderInput, db: DbClient = prisma) {
  return await db.masterOrder.create({
    data: {
      order_number: input.order_number,
      user_id: input.user_id,
      address_id: input.address_id,
      total_amount: input.total_amount,
      delivery_fee: input.delivery_fee,
      tax: input.tax,
      platform_fee: input.platform_fee || 0,
      additional_charges: input.additional_charges || [],
      payment_method: input.payment_method as Prisma.MasterOrderCreateInput["payment_method"],
    }
  });
}

export async function createOrder(input: CreateOrderInput, db: DbClient = prisma): Promise<OrderRow> {
  const itemsWithoutImage = input.items.filter((item) => !item.image_url);
  const productImageMap: Record<string, { id: string; url: string }> = {};
  if (itemsWithoutImage.length > 0) {
    try {
      const pImages = await db.productImage.findMany({
        where: { product_id: { in: itemsWithoutImage.map((it) => it.product_id) } },
        orderBy: [{ is_primary: "desc" }, { sort_order: "asc" }],
      });
      for (const img of pImages) {
        if (!productImageMap[img.product_id]) {
          productImageMap[img.product_id] = { id: img.id, url: img.url };
        }
      }
    } catch (_err) {
      // fallback gracefully if productImage query fails
    }
  }

  const row = await db.order.create({
    data: {
      master_order_id: input.master_order_id,
      order_number: input.order_number,
      user_id: input.user_id,
      vendor_id: input.vendor_id,
      address_id: input.address_id,
      coupon_id: input.coupon_id,
      discount: input.coupon_discount,
      items_subtotal: input.items_subtotal,
      delivery_fee: input.delivery_fee,
      tax: input.tax,
      total: input.total,
      payment_method: input.payment_method as Prisma.OrderCreateInput["payment_method"],
      ...(input.status ? { status: input.status as Prisma.OrderCreateInput["status"] } : {}),
      ...(input.payment_status ? { payment_status: input.payment_status as Prisma.OrderCreateInput["payment_status"] } : {}),
      delivery_note: input.delivery_note ?? null,
      customer_lat: input.customer_lat ?? null,
      customer_lng: input.customer_lng ?? null,
      estimated_distance_km: input.estimated_distance_km ?? null,
      items: {
        create: input.items.map((item) => ({
          product: { connect: { id: item.product_id } },
          product_name: item.product_name,
          unit: item.unit,
          selected_unit: item.selected_unit ?? null,
          selected_image_id: item.selected_image_id ?? productImageMap[item.product_id]?.id ?? null,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: item.total_price,
          image_url: item.image_url || productImageMap[item.product_id]?.url || null,
        })),
      },
    },
    select: baseSelect,
  });
  return row as unknown as OrderRow;
}

function mapOrderDetail(row: any): OrderDetail | null {
  if (!row) return null;
  const payment = row.payment || row.master_order?.payment || null;
  const effectivePaymentStatus =
    row.payment_status === "PAID" || row.master_order?.payment_status === "PAID" || payment?.status === "PAID"
      ? "PAID"
      : row.payment_status;

  return {
    ...row,
    payment_status: effectivePaymentStatus,
    payment,
    items: (row.items || []).map((item: any) => ({
      id: item.id,
      product_id: item.product_id,
      product_name: item.product_name,
      unit: item.unit,
      selected_unit: item.selected_unit ?? null,
      selected_image_id: item.selected_image_id ?? null,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total_price: item.total_price,
      image_url: item.image_url || item.product?.images?.[0]?.url || null,
      status: item.status || "active",
    })),
  } as OrderDetail;
}

export async function findById(id: string): Promise<OrderDetail | null> {
  const row = await prisma.order.findUnique({
    where: { id, deleted_at: null },
    select: detailSelect,
  });
  return mapOrderDetail(row);
}

export async function findByOrderNumber(orderNumber: string): Promise<OrderRow | null> {
  const row = await prisma.order.findFirst({
    where: { order_number: orderNumber, deleted_at: null },
    select: baseSelect,
  });
  return row ? (row as unknown as OrderRow) : null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function findByIdentifier(
  rawIdentifier: string,
): Promise<{
  order: OrderDetail | null;
  siblingOrders: Array<{ id: string; order_number: string; invoice_number: string | null; total: number; status: string }>;
  matchType: "order_id" | "order_number" | "invoice_number" | "master_order" | null;
}> {
  const cleaned = rawIdentifier.trim().replace(/^#/, "");
  if (!cleaned) {
    return { order: null, siblingOrders: [], matchType: null };
  }

  if (UUID_PATTERN.test(cleaned)) {
    const byId = await findById(cleaned);
    if (byId) {
      return { order: byId, siblingOrders: [], matchType: "order_id" };
    }
    const masterById = await prisma.masterOrder.findUnique({
      where: { id: cleaned },
      select: {
        id: true,
        orders: {
          where: { deleted_at: null },
          select: { id: true, order_number: true, invoice_number: true, total: true, status: true },
          orderBy: { created_at: "asc" },
        },
      },
    });
    if (masterById && masterById.orders.length > 0) {
      const first = await findById(masterById.orders[0]!.id);
      return {
        order: first,
        siblingOrders: masterById.orders.map((o) => ({
          id: o.id,
          order_number: o.order_number,
          invoice_number: o.invoice_number,
          total: Number(o.total),
          status: o.status,
        })),
        matchType: "master_order",
      };
    }
    return { order: null, siblingOrders: [], matchType: null };
  }

  const byOrderNumber = await prisma.order.findFirst({
    where: { order_number: { equals: cleaned, mode: "insensitive" }, deleted_at: null },
    select: detailSelect,
  });
  if (byOrderNumber) {
    return { order: mapOrderDetail(byOrderNumber), siblingOrders: [], matchType: "order_number" };
  }

  const byInvoice = await prisma.order.findFirst({
    where: { invoice_number: { equals: cleaned, mode: "insensitive" }, deleted_at: null },
    select: detailSelect,
  });
  if (byInvoice) {
    return { order: mapOrderDetail(byInvoice), siblingOrders: [], matchType: "invoice_number" };
  }

  const byMasterNumber = await prisma.masterOrder.findFirst({
    where: { order_number: { equals: cleaned, mode: "insensitive" } },
    select: {
      id: true,
      orders: {
        where: { deleted_at: null },
        select: { id: true, order_number: true, invoice_number: true, total: true, status: true },
        orderBy: { created_at: "asc" },
      },
    },
  });
  if (byMasterNumber && byMasterNumber.orders.length > 0) {
    const first = await findById(byMasterNumber.orders[0]!.id);
    return {
      order: first,
      siblingOrders: byMasterNumber.orders.map((o) => ({
        id: o.id,
        order_number: o.order_number,
        invoice_number: o.invoice_number,
        total: Number(o.total),
        status: o.status,
      })),
      matchType: "master_order",
    };
  }

  return { order: null, siblingOrders: [], matchType: null };
}

export interface OrderListFilter {
  userId?: string;
  vendorId?: string;
  status?: string;
}

export async function listOrders(
  filter: OrderListFilter,
  skip: number,
  take: number
): Promise<{ rows: OrderDetail[]; total: number }> {
  const where: Prisma.OrderWhereInput = { deleted_at: null };
  if (filter.userId) where.user_id = filter.userId;
  if (filter.vendorId) {
    where.vendor_id = filter.vendorId;
    // Exclude unpaid online checkout attempts from vendor view
    where.NOT = {
      status: "PENDING",
      payment_method: "RAZORPAY",
      payment_status: { in: ["PENDING", "FAILED"] },
      OR: [
        { master_order_id: null },
        { master_order: { payment_status: { not: "PAID" } } },
      ],
    };
  }
  if (filter.status) {
    if (filter.status.includes(",")) {
      where.status = { in: filter.status.split(",") as import("@prisma/client").OrderStatus[] };
    } else {
      where.status = filter.status as Prisma.OrderWhereInput["status"];
    }
  }

  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      select: detailSelect,
      orderBy: { created_at: "desc" },
      skip,
      take,
    }),
    prisma.order.count({ where }),
  ]);
  return { rows: rows.map(mapOrderDetail).filter(Boolean) as OrderDetail[], total };
}

export async function updateOrderStatus(
  id: string,
  data: {
    status: string;
    note?: string | null;
    actorType?: string | null;
    actorId?: string | null;
    timestamps?: Record<string, Date | string | null>;
    otp_code?: string | null;
  },
  db: DbClient = prisma
): Promise<OrderRow> {
  const eventData: Prisma.OrderEventUncheckedCreateWithoutOrderInput = {
    status: data.status as Prisma.OrderEventCreateInput["status"],
    note: data.note ?? null,
    actor_type: data.actorType ?? null,
    actor_id: data.actorId ?? null,
  };
  const orderData: Prisma.OrderUpdateInput = {
    status: data.status as Prisma.OrderUpdateInput["status"],
    ...(data.timestamps ?? {}),
    ...(data.otp_code !== undefined ? { otp_code: data.otp_code } : {}),
  };
  const apply = async (tx: DbClient) => {
    await tx.orderEvent.create({
      data: { ...eventData, order: { connect: { id } } },
    });
    return tx.order.update({
      where: { id },
      data: orderData,
      select: baseSelect,
    });
  };
  const row =
    db === prisma ? await prisma.$transaction((tx) => apply(tx)) : await apply(db);
  return row as unknown as OrderRow;
}

export async function updateOrder(id: string, data: Prisma.OrderUpdateInput, db: DbClient = prisma): Promise<OrderRow> {
  const row = await db.order.update({
    where: { id },
    data,
    select: baseSelect,
  });
  return row as unknown as OrderRow;
}

export async function listOrderEvents(orderId: string): Promise<OrderDetail["events"]> {
  const rows = await prisma.orderEvent.findMany({
    where: { order_id: orderId },
    orderBy: { created_at: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    note: r.note,
    actor_type: r.actor_type,
    actor_id: r.actor_id,
    created_at: r.created_at,
  }));
}
import { MasterOrderStatus } from "@prisma/client";

export async function findMasterOrderById(id: string, db: DbClient = prisma) {
  return await db.masterOrder.findUnique({
    where: { id },
    include: {
      orders: {
        include: {
          items: true,
          vendor: true,
        },
      },
    },
  });
}

export async function updateMasterOrderStatus(id: string, status: MasterOrderStatus, db: DbClient = prisma) {
  return await db.masterOrder.update({
    where: { id },
    data: { status },
  });
}
