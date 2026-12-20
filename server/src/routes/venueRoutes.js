const express = require("express");
const venueController = require("../controllers/venueController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.get(
  "/",
  loadUser,
  requireRoles("organizer", "admin"),
  venueController.listVenues,
);
router.post(
  "/",
  loadUser,
  requireRoles("admin"),
  venueController.createVenue,
);
router.get(
  "/:id",
  loadUser,
  requireRoles("organizer", "admin"),
  venueController.getVenue,
);
router.patch(
  "/:id",
  loadUser,
  requireRoles("admin"),
  venueController.updateVenue,
);

module.exports = router;
