const express = require("express");
const resultsController = require("../controllers/resultsController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser);
router.get("/", resultsController.listPublishedCompetitions);
router.get(
  "/admin/appeals",
  requireAuth,
  requireRoles("admin"),
  resultsController.getAdminAppeals,
);
router.post(
  "/admin/appeals/:appealId/decision",
  requireAuth,
  requireRoles("admin"),
  resultsController.decideAppeal,
);
router.post(
  "/events/:eventId/publish",
  requireAuth,
  requireRoles("organizer"),
  resultsController.publishResults,
);
router.post(
  "/events/:eventId/appeals",
  requireAuth,
  requireRoles("participant"),
  resultsController.submitAppeal,
);
router.get(
  "/:eventId/me",
  requireAuth,
  requireRoles("participant"),
  resultsController.getMyResults,
);
router.get("/:eventId", resultsController.getPublicResults);

module.exports = router;
