import { Router } from "express";
import {
  getServiceableCities,
  reverseGeocode,
  getDirections,
  getNearbyPlacesPreview,
} from "../../controllers/location.controller";

const router = Router();

router.get("/cities", getServiceableCities);
router.get("/reverse-geocode", reverseGeocode);
router.get("/directions", getDirections);
router.get("/nearby-places", getNearbyPlacesPreview);

export default router;
