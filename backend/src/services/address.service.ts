import * as addressRepo from "../repositories/address.repository";
import { ApiError, ForbiddenError, NotFoundError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";
import { hasValidCoordinates } from "../utils/geo";
import type { CreateAddressBody, UpdateAddressBody } from "../validators/address.validators";

export const addressService = {
  async list(userId: string): Promise<addressRepo.AddressRow[]> {
    return addressRepo.listByUser(userId);
  },

  async create(userId: string, input: CreateAddressBody): Promise<addressRepo.AddressRow> {
    const count = await this.list(userId);
    const isDefault = input.is_default ?? count.length === 0;
    if (isDefault) {
      await addressRepo.updateManyClearDefault(userId);
    }

    const label = (input.label || "Home").trim().slice(0, 60);
    const fullAddress = (input.full_address || "Address").trim().slice(0, 400);
    const landmark = input.landmark ? String(input.landmark).trim().slice(0, 200) : null;
    const city = (input.city || "City").trim().slice(0, 100);
    const state = (input.state || "State").trim().slice(0, 100);
    const pincode = (input.pincode || "000000").trim().slice(0, 10);
    const country = (input.country || "India").trim().slice(0, 60);
    const phone = input.phone ? String(input.phone).trim().slice(0, 20) : null;
    const resolvedLat = input.latitude !== undefined ? input.latitude : input.lat;
    const resolvedLng = input.longitude !== undefined ? input.longitude : input.lng;
    const hasCoords = hasValidCoordinates(resolvedLat, resolvedLng);
    const lat = hasCoords ? (resolvedLat as number) : null;
    const lng = hasCoords ? (resolvedLng as number) : null;
    const mapUrl =
      input.map_url && String(input.map_url).trim()
        ? String(input.map_url).trim().slice(0, 500)
        : hasCoords
        ? `https://www.google.com/maps?q=${lat},${lng}`.slice(0, 500)
        : null;
    const exactLocation = input.exact_location ? String(input.exact_location).trim().slice(0, 500) : null;

    return addressRepo.create({
      user_id: userId,
      label,
      full_address: fullAddress,
      landmark,
      city,
      state,
      pincode,
      country,
      latitude: lat,
      longitude: lng,
      map_url: mapUrl,
      exact_location: exactLocation,
      phone,
      is_default: isDefault,
    });
  },

  async update(userId: string, addressId: string, input: UpdateAddressBody): Promise<addressRepo.AddressRow> {
    const address = await this.ensureOwned(userId, addressId);
    if (input.is_default) {
      await addressRepo.updateManyClearDefault(userId);
    }

    const sanitized: Record<string, unknown> = {};
    if (input.label !== undefined) sanitized.label = String(input.label || "Home").trim().slice(0, 60);
    if (input.full_address !== undefined) sanitized.full_address = String(input.full_address || "Address").trim().slice(0, 400);
    if (input.landmark !== undefined) sanitized.landmark = input.landmark ? String(input.landmark).trim().slice(0, 200) : null;
    if (input.city !== undefined) sanitized.city = String(input.city || "City").trim().slice(0, 100);
    if (input.state !== undefined) sanitized.state = String(input.state || "State").trim().slice(0, 100);
    if (input.pincode !== undefined) sanitized.pincode = String(input.pincode || "000000").trim().slice(0, 10);
    if (input.country !== undefined) sanitized.country = String(input.country || "India").trim().slice(0, 60);
    if (input.phone !== undefined) sanitized.phone = input.phone ? String(input.phone).trim().slice(0, 20) : null;
    if (input.map_url !== undefined) sanitized.map_url = input.map_url ? String(input.map_url).trim().slice(0, 500) : null;
    if (input.exact_location !== undefined) sanitized.exact_location = input.exact_location ? String(input.exact_location).trim().slice(0, 500) : null;

    const rawLat = input.latitude !== undefined ? input.latitude : input.lat;
    const rawLng = input.longitude !== undefined ? input.longitude : input.lng;
    const coordUpdateRequested = rawLat !== undefined || rawLng !== undefined;
    if (coordUpdateRequested) {
      const nextLat = rawLat !== undefined ? rawLat : address.latitude;
      const nextLng = rawLng !== undefined ? rawLng : address.longitude;
      if (nextLat === null && nextLng === null) {
        sanitized.latitude = null;
        sanitized.longitude = null;
        if (input.map_url === undefined) sanitized.map_url = null;
      } else if (hasValidCoordinates(nextLat, nextLng)) {
        sanitized.latitude = nextLat;
        sanitized.longitude = nextLng;
        if (input.map_url === undefined) {
          sanitized.map_url = `https://www.google.com/maps?q=${nextLat},${nextLng}`.slice(0, 500);
        }
      } else {
        throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid coordinate pair: provide finite latitude and longitude together.", {
          code: "INVALID_COORDINATES",
        });
      }
    }

    if (input.is_default !== undefined) sanitized.is_default = input.is_default;

    return addressRepo.update(address.id, sanitized as never);
  },

  async remove(userId: string, addressId: string): Promise<void> {
    await this.ensureOwned(userId, addressId);
    await addressRepo.softDelete(addressId);
  },

  async setDefault(userId: string, addressId: string): Promise<addressRepo.AddressRow> {
    const address = await this.ensureOwned(userId, addressId);
    await addressRepo.updateManyClearDefault(userId);
    return addressRepo.update(address.id, { is_default: true });
  },

  async ensureOwned(userId: string, addressId: string): Promise<addressRepo.AddressRow> {
    const address = await addressRepo.findById(addressId);
    if (!address || address.deleted_at) {
      throw new NotFoundError("Address not found.");
    }
    if (address.user_id !== userId) {
      throw new ForbiddenError("You do not own this address.");
    }
    return address;
  },
};
