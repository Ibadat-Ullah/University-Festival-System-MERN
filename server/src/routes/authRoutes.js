const express = require("express");
const authController = require("../controllers/authController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.post("/register", authController.register);
router.post("/login", authController.login);
router.post("/bootstrap-admin", authController.bootstrapAdmin);
router.get("/me", loadUser, requireAuth, authController.currentUser);
router.patch(
  "/me",
  loadUser,
  requireAuth,
  requireRoles("participant"),
  authController.updateCurrentUser,
);
router.post("/logout", loadUser, requireAuth, authController.logout);

module.exports = router;
