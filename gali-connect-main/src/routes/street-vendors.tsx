import { useMemo } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { StreetVendorMap } from "@/components/marketplace/street-vendor-map";
import { Store, Phone, Star, Sparkles, Navigation, MapPin } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocation } from "@/hooks/use-location";
import { checkVendorDeliverability, hasValidCoordinates } from "@/lib/deliverability";
import { CitySelectorModal } from "@/components/layout/CitySelectorModal";

export const Route = createFileRoute("/street-vendors")({
  head: () => ({ meta: [{ title: "Live Street Vendors & Roaming Carts — Vegamart" }] }),
  component: StreetVendorsRoute,
});

function StreetVendorsRoute() {
  const navigate = useNavigate();
  const { selectedCity, activeAddress, isCityModalOpen, setIsCityModalOpen } = useLocation();

  const hasCoords = hasValidCoordinates(activeAddress?.latitude, activeAddress?.longitude);
  const { data: vendorsRes, isLoading } = useQuery({
    queryKey: [
      "allVendors",
      hasCoords ? `${activeAddress?.latitude},${activeAddress?.longitude}` : selectedCity,
    ],
    queryFn: () => {
      if (hasCoords) {
        return api.get<any[]>(
          `/vendors?lat=${activeAddress!.latitude}&lng=${activeAddress!.longitude}&per_page=100`
        );
      }
      const cityParam = selectedCity ? `?city=${encodeURIComponent(selectedCity)}` : "";
      return api.get<any[]>(`/vendors${cityParam}`);
    },
  });

  const vendorList: any[] = Array.isArray(vendorsRes?.data)
    ? vendorsRes.data
    : Array.isArray((vendorsRes?.data as any)?.data)
      ? (vendorsRes?.data as any).data
      : [];

  const filteredVendors = useMemo(() => {
    return vendorList.filter((v) => {
      if (v.status === "rejected" || v.status === "suspended") return false;
      const d = checkVendorDeliverability(v, activeAddress);
      return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
    });
  }, [vendorList, activeAddress]);

  return (
    <div className="min-h-screen bg-background text-foreground pb-8">
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 space-y-4">
        {/* Map Section */}
        <div className="rounded-3xl border bg-card overflow-hidden shadow-soft relative h-[420px] md:h-[520px]">
          <StreetVendorMap />
        </div>

        {/* Live Vendors Cards */}
        <div className="flex items-center justify-between px-1 gap-2">
          <h2 className="font-display text-lg font-black text-foreground flex items-center gap-2">
            <Navigation className="h-5 w-5 text-emerald-600" />
            Live Street Vendors {selectedCity ? `in ${selectedCity}` : ""}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCityModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs font-bold text-primary hover:bg-muted transition-colors"
            >
              <MapPin className="h-3 w-3" /> {selectedCity || "Change City"}
            </button>
            <span className="text-xs font-bold text-muted-foreground">
              {filteredVendors.length} nearby
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <div className="text-xs font-semibold text-muted-foreground">Loading vendors...</div>
          </div>
        ) : filteredVendors.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-2xl border border-dashed border-border bg-card/50">
            <Store className="h-12 w-12 text-muted-foreground/40 mb-3" />
            <h3 className="text-sm font-bold text-foreground">
              No street vendors available in {selectedCity || "your area"} right now
            </h3>
            <p className="text-xs text-muted-foreground max-w-xs mt-1">
              There are currently no active street vendors or shops within delivery range in {selectedCity || "this city"}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredVendors.map((vendor) => {
              const profile = vendor.profile || {};
              const isRoaming = vendor.roaming === true || profile.roaming === true;
              const isOpen = vendor.is_open !== false && vendor.store_availability?.isOpen !== false;
              const phoneNum = (profile.phone || vendor.phone || "").trim();

              return (
                <div
                  key={vendor.id}
                  onClick={() => navigate({ to: "/vendors/$vendorId", params: { vendorId: vendor.id } })}
                  className={`rounded-2xl border bg-card p-4 shadow-soft hover:shadow-glow hover:border-emerald-500/40 transition-all space-y-3 cursor-pointer ${!isOpen ? "opacity-75" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 border ${
                            isRoaming
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-emerald-50 text-emerald-800 border-emerald-200"
                          }`}
                        >
                          {isRoaming ? (
                            <>
                              <Sparkles className="h-3 w-3 text-amber-600" /> Roaming
                            </>
                          ) : (
                            <>
                              <Store className="h-3 w-3 text-emerald-600" /> Fixed
                            </>
                          )}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isOpen
                              ? "text-emerald-700 bg-emerald-100/70"
                              : "text-rose-700 bg-rose-100/80"
                          }`}
                        >
                          {isOpen ? "🟢 Live" : "🔴 Closed"}
                        </span>
                      </div>
                      <h3 className="font-display text-sm font-bold text-foreground truncate">
                        {vendor.business_name || vendor.name}
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1 font-semibold text-amber-500">
                          <Star className="h-3 w-3 fill-amber-400" />
                          {profile.rating || "4.8"}
                        </span>
                        <span>•</span>
                        <span className="capitalize font-medium">
                          {profile.category || vendor.category || "General"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-muted/60 rounded-xl p-2 text-xs text-muted-foreground flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      📍 {profile.address || vendor.address || vendor.city || "Local Store"}
                    </span>
                    <span className={`text-[10px] font-bold shrink-0 ${isOpen ? "text-emerald-700" : "text-rose-600"}`}>
                      {!isOpen ? "Closed" : isRoaming ? "Moving" : "Open Now"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {phoneNum ? (
                      <a
                        href={`tel:${phoneNum}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-border bg-muted hover:bg-muted/80 text-foreground font-bold text-[11px] h-9 transition-colors"
                      >
                        <Phone className="h-3 w-3 text-emerald-600" /> Call
                      </a>
                    ) : (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/40 text-muted-foreground font-medium text-[11px] h-9 cursor-not-allowed opacity-60"
                        title="No phone number available"
                      >
                        <Phone className="h-3 w-3" /> No Phone
                      </div>
                    )}
                    <Link
                      to="/vendors/$vendorId"
                      params={{ vendorId: vendor.id }}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-primary text-primary-foreground font-bold text-[11px] h-9 shadow-xs hover:bg-primary/90 transition-colors"
                    >
                      View Stock →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
      <CitySelectorModal open={isCityModalOpen} onOpenChange={setIsCityModalOpen} />
    </div>
  );
}
