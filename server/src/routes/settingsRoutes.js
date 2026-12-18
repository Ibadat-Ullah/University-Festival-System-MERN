const express = require("express");
const settingsController = require("../controllers/settingsController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.get("/", settingsController.getSettings);
router.patch(
  "/",
  loadUser,
  requireRoles("admin"),
  settingsController.updateSettings,
);
router.post(
  "/clock/advance",
  loadUser,
  requireRoles("admin"),
  settingsController.advanceClock,
);

module.exports = router;
