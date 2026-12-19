const express = require("express");
const eventController = require("../controllers/eventController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser);
router.get(
  "/me",
  requireAuth,
  requireRoles("participant"),
  eventController.getMyEntries,
);
router.post(
  "/:entryId/withdraw",
  requireAuth,
  requireRoles("participant", "organizer"),
  eventController.withdrawEntry,
);

module.exports = router;
