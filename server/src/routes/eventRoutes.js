const express = require("express");
const eventController = require("../controllers/eventController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser);
router.get(
  "/stats",
  requireRoles("organizer", "admin"),
  eventController.getEventStats,
);
router.get("/summary", eventController.getPublicEventSummary);
router.get("/", eventController.listEvents);
router.get(
  "/:id/registration-summary",
  eventController.getRegistrationSummary,
);
router.get(
  "/:id/entries",
  requireRoles("organizer"),
  eventController.getOwnedEventEntries,
);
router.get("/:id", eventController.getEvent);
router.post(
  "/:id/entries",
  requireRoles("participant"),
  eventController.registerEntry,
);
router.post("/", requireRoles("organizer"), eventController.createEvent);
router.patch(
  "/:id",
  requireRoles("organizer"),
  eventController.updateEvent,
);
router.post(
  "/:id/publish",
  requireRoles("organizer"),
  eventController.publishEvent,
);
router.post(
  "/:id/unpublish",
  requireRoles("organizer"),
  eventController.unpublishEvent,
);
router.post(
  "/:id/cancel",
  requireRoles("organizer"),
  eventController.cancelEvent,
);
router.delete(
  "/:id",
  requireRoles("organizer"),
  eventController.deleteEvent,
);

module.exports = router;
