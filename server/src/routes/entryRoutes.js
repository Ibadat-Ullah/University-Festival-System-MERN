const express = require("express");
const eventController = require("../controllers/eventController");
const paymentController = require("../controllers/paymentController");
const refundController = require("../controllers/refundController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser);
router.get(
  "/me/timetable",
  requireAuth,
  requireRoles("participant"),
  eventController.getMyTimetable,
);
router.get(
  "/me",
  requireAuth,
  requireRoles("participant"),
  eventController.getMyEntries,
);
router.get(
  "/:entryId/statement",
  requireAuth,
  requireRoles("participant"),
  paymentController.getEntryStatement,
);
router.post(
  "/:entryId/payments",
  requireAuth,
  requireRoles("participant"),
  paymentController.submitPayment,
);
router.post(
  "/:entryId/refunds",
  requireAuth,
  requireRoles("admin"),
  refundController.recordRefundInstallment,
);
router.post(
  "/:entryId/withdraw",
  requireAuth,
  requireRoles("participant", "organizer"),
  eventController.withdrawEntry,
);

module.exports = router;
