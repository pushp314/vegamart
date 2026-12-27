import {
  DirectHaversineFallbackProvider,
  OsrmRouteProvider,
  RoutingService,
  type IRouteProvider,
  type RouteResult,
} from "../../src/modules/tracking/route.provider";

const mockCalculateRoute = jest.fn();

jest.mock("../../src/modules/tracking/route.provider", () => {
  const actual = jest.requireActual("../../src/modules/tracking/route.provider");
  return {
    ...actual,
    routingService: {
      calculateRoute: (...args: unknown[]) => mockCalculateRoute(...args),
    },
  };
});

import { getDirections } from "../../src/controllers/location.controller";

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("VEGAMART-024 Backend Routing Reliability", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCalculateRoute.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe("OsrmRouteProvider", () => {
    it("deduplicates default baseUrl and accepts valid 2-point road geometry", async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          routes: [
            {
              distance: 850,
              duration: 140,
              geometry: {
                coordinates: [
                  [82.9588, 21.9588],
                  [82.965, 21.962],
                ],
              },
            },
          ],
        }),
      });
      global.fetch = fetchMock as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.962, lng: 82.965 },
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.provider).toBe("osrm");
      expect(result.routeType).toBe("road");
      expect(result.isVerifiedRoad).toBe(true);
      expect(result.isApproximate).toBe(false);
      expect(result.points).toHaveLength(2);
      // GeoJSON [lng, lat] converted to Leaflet [lat, lng]
      expect(result.points[0]).toEqual([21.9588, 82.9588]);
      expect(result.points[1]).toEqual([21.962, 82.965]);
    });

    it("accepts valid 3-point road geometry and legitimate rural detours (3.2x)", async () => {
      // ~600m straight distance; 1950m real road detour around rail crossing/river
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          routes: [
            {
              distance: 1950,
              duration: 300,
              geometry: {
                coordinates: [
                  [82.9588, 21.9588],
                  [82.964, 21.955],
                  [82.9645, 21.9588],
                ],
              },
            },
          ],
        }),
      }) as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.9588, lng: 82.9645 },
      ]);

      expect(result.isVerifiedRoad).toBe(true);
      expect(result.routeType).toBe("road");
      expect(result.distanceMeters).toBe(1950);
      expect(result.points).toHaveLength(3);
    });

    it("falls back to alternative mirror when primary times out", async () => {
      const fetchMock = jest
        .fn()
        .mockImplementationOnce(() => {
          const err = new Error("aborted");
          err.name = "AbortError";
          return Promise.reject(err);
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            routes: [
              {
                distance: 1100,
                duration: 180,
                geometry: {
                  coordinates: [
                    [82.9588, 21.9588],
                    [82.961, 21.961],
                    [82.966, 21.963],
                  ],
                },
              },
            ],
          }),
        });
      global.fetch = fetchMock as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.963, lng: 82.966 },
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[1][0])).toContain("routing.openstreetmap.de/routed-car");
      expect(result.isVerifiedRoad).toBe(true);
      expect(result.distanceMeters).toBe(1100);
    });

    it("retries transient 503 once on primary before moving to mirrors", async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 503 })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            routes: [
              {
                distance: 900,
                duration: 150,
                geometry: {
                  coordinates: [
                    [82.9588, 21.9588],
                    [82.965, 21.962],
                  ],
                },
              },
            ],
          }),
        });
      global.fetch = fetchMock as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.962, lng: 82.965 },
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0][0]).toBe(fetchMock.mock.calls[1][0]);
      expect(result.isVerifiedRoad).toBe(true);
    });

    it("keeps shortest plausible road route if every mirror exceeds extreme detour ratio", async () => {
      // ~500m straight line; mirror 1 returns 2600m (5.2x), mirror 2 returns 2200m (4.4x)
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            routes: [
              {
                distance: 2600,
                duration: 420,
                geometry: {
                  coordinates: [
                    [82.9588, 21.9588],
                    [82.97, 21.9588],
                    [82.9636, 21.9588],
                  ],
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            routes: [
              {
                distance: 2200,
                duration: 360,
                geometry: {
                  coordinates: [
                    [82.9588, 21.9588],
                    [82.968, 21.9588],
                    [82.9636, 21.9588],
                  ],
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({ ok: false, status: 500 });
      global.fetch = fetchMock as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.9588, lng: 82.9636 },
      ]);

      expect(result.isVerifiedRoad).toBe(true);
      expect(result.routeType).toBe("road");
      expect(result.distanceMeters).toBe(2200);
    });

    it("returns doorstep status without calling external network under 45m", async () => {
      const fetchMock = jest.fn();
      global.fetch = fetchMock as any;

      const provider = new OsrmRouteProvider("https://router.project-osrm.org");
      const result = await provider.calculateRoute([
        { lat: 21.9588, lng: 82.9588 },
        { lat: 21.95895, lng: 82.95895 },
      ]);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.routeType).toBe("doorstep");
      expect(result.isVerifiedRoad).toBe(false);
      expect(result.isApproximate).toBe(true);
    });
  });

  describe("RoutingService fallback chain & caching", () => {
    const waypoints = [
      { lat: 21.9588, lng: 82.9588 },
      { lat: 21.965, lng: 82.966 },
    ];

    it("falls back from failing primary (google) to secondary (osrm) instead of straight Haversine", async () => {
      const googleMock: IRouteProvider = {
        name: "google",
        calculateRoute: jest.fn().mockRejectedValue(new Error("REQUEST_DENIED")),
      };
      const osrmMock: IRouteProvider = {
        name: "osrm",
        calculateRoute: jest.fn().mockResolvedValue({
          points: [
            [21.9588, 82.9588],
            [21.965, 82.966],
          ],
          distanceMeters: 1200,
          durationSeconds: 180,
          provider: "osrm",
          routeType: "road",
          isVerifiedRoad: true,
          isApproximate: false,
        } satisfies RouteResult),
      };

      const service = new RoutingService([googleMock, osrmMock]);
      const res = await service.calculateRoute(waypoints);

      expect(googleMock.calculateRoute).toHaveBeenCalledTimes(1);
      expect(osrmMock.calculateRoute).toHaveBeenCalledTimes(1);
      expect(res.provider).toBe("osrm");
      expect(res.isVerifiedRoad).toBe(true);
      expect(res.routeType).toBe("road");
      expect(res.attemptedProviders).toEqual(["google", "osrm"]);

      // Second call hits 30s verified route cache
      const cached = await service.calculateRoute(waypoints);
      expect(cached.provider).toBe("osrm");
      expect(osrmMock.calculateRoute).toHaveBeenCalledTimes(1);
    });

    it("skips unverified Haversine result from primary and continues to next road provider", async () => {
      const haversineReturning: IRouteProvider = {
        name: "ors",
        calculateRoute: jest.fn().mockResolvedValue(
          await new DirectHaversineFallbackProvider().calculateRoute(waypoints)
        ),
      };
      const osrmMock: IRouteProvider = {
        name: "osrm",
        calculateRoute: jest.fn().mockResolvedValue({
          points: [
            [21.9588, 82.9588],
            [21.961, 82.962],
            [21.965, 82.966],
          ],
          distanceMeters: 1250,
          durationSeconds: 200,
          provider: "osrm",
          routeType: "road",
          isVerifiedRoad: true,
          isApproximate: false,
        }),
      };

      const service = new RoutingService([haversineReturning, osrmMock]);
      const res = await service.calculateRoute(waypoints);

      expect(res.provider).toBe("osrm");
      expect(res.isVerifiedRoad).toBe(true);
      expect(res.attemptedProviders).toEqual(["ors", "osrm"]);
    });

    it("flags routeType=unavailable, isVerifiedRoad=false when all providers fail, and does not cache failure", async () => {
      const failA: IRouteProvider = {
        name: "google",
        calculateRoute: jest.fn().mockRejectedValue(new Error("timeout")),
      };
      const failB: IRouteProvider = {
        name: "osrm",
        calculateRoute: jest.fn().mockRejectedValue(new Error("502 Bad Gateway")),
      };

      const service = new RoutingService([failA, failB]);
      const res1 = await service.calculateRoute(waypoints);

      expect(res1.provider).toBe("haversine");
      expect(res1.routeType).toBe("unavailable");
      expect(res1.isVerifiedRoad).toBe(false);
      expect(res1.isApproximate).toBe(true);
      expect(res1.attemptedProviders).toEqual(["google", "osrm"]);
      expect(res1.distanceMeters).toBeGreaterThan(0);

      // Should retry providers on next call since unavailable is not cached
      await service.calculateRoute(waypoints);
      expect(failA.calculateRoute).toHaveBeenCalledTimes(2);
      expect(failB.calculateRoute).toHaveBeenCalledTimes(2);
    });
  });

  describe("location.controller getDirections", () => {
    const runController = (query: Record<string, string>) =>
      new Promise<any>((resolve, reject) => {
        const req: any = { query };
        const res = makeRes();
        const origJson = res.json.bind(res);
        res.json = (payload: any) => {
          origJson(payload);
          resolve(res);
          return res;
        };
        getDirections(req, res, (err: any) => {
          if (err) reject(err);
        });
      });

    it("returns additive metadata and hides fake straight-line coordinates when unavailable", async () => {
      mockCalculateRoute.mockResolvedValue({
        points: [
          [21.9588, 82.9588],
          [21.965, 82.966],
        ],
        distanceMeters: 1000,
        durationSeconds: 180,
        provider: "haversine",
        routeType: "unavailable",
        isVerifiedRoad: false,
        isApproximate: true,
        straightLineDistanceMeters: 1000,
        attemptedProviders: ["osrm"],
      });

      const res = await runController({
        origin: "21.9588,82.9588",
        destination: "21.965,82.966",
      });

      expect(res.body.success).toBe(true);
      expect(res.body.data.coordinates).toEqual([]);
      expect(res.body.data.provider).toBe("haversine");
      expect(res.body.data.routeType).toBe("unavailable");
      expect(res.body.data.isVerifiedRoad).toBe(false);
      expect(res.body.data.isApproximate).toBe(true);
      expect(res.body.data.status).toBe("unavailable");
      expect(res.body.data.attemptedProviders).toEqual(["osrm"]);
    });

    it("preserves valid 2-point verified road coordinates with ok status", async () => {
      mockCalculateRoute.mockResolvedValue({
        points: [
          [21.9588, 82.9588],
          [21.965, 82.966],
        ],
        distanceMeters: 1200,
        durationSeconds: 150,
        provider: "osrm",
        routeType: "road",
        isVerifiedRoad: true,
        isApproximate: false,
        straightLineDistanceMeters: 1000,
        attemptedProviders: ["osrm"],
      });

      const res = await runController({
        origin: "21.9588,82.9588",
        destination: "21.965,82.966",
      });

      expect(res.body.success).toBe(true);
      expect(res.body.data.coordinates).toEqual([
        [21.9588, 82.9588],
        [21.965, 82.966],
      ]);
      expect(res.body.data.routeType).toBe("road");
      expect(res.body.data.isVerifiedRoad).toBe(true);
      expect(res.body.data.isApproximate).toBe(false);
      expect(res.body.data.status).toBe("ok");
      expect(res.body.data.distanceKm).toBe(1.2);
      expect(res.body.data.straightLineDistanceKm).toBe(1);
    });

    it("safely rejects invalid/NaN/out-of-range coordinates", async () => {
      const res = await runController({
        origin: "999,82.9588",
        destination: "abc,82.966",
      });

      expect(mockCalculateRoute).not.toHaveBeenCalled();
      expect(res.body.success).toBe(true);
      expect(res.body.data.coordinates).toEqual([]);
      expect(res.body.data.routeType).toBe("unavailable");
      expect(res.body.data.isVerifiedRoad).toBe(false);
    });
  });
});
