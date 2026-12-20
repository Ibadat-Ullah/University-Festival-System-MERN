const express = require("express");
const attendanceController = require("../controllers/attendanceController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireRoles("organizer"));
router.get("/:id/attendance", attendanceController.getAttendance);
router.post("/:id/attendance/open", attendanceController.openAttendance);
router.patch(
  "/:id/attendance/entries/:entryId/members/:participantId",
  attendanceController.updateAttendanceDecision,
);
router.post(
  "/:id/attendance/finalize",
  attendanceController.finalizeAttendance,
);

module.exports = router;
