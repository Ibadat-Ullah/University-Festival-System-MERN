const express = require("express");
const notificationController = require("../controllers/notificationController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("participant"));
router.get("/", notificationController.listNotifications);
router.patch("/:notificationId/read", notificationController.markRead);

module.exports = router;
