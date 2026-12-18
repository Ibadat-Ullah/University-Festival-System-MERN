const express = require("express");
const userController = require("../controllers/userController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireRoles("admin"));
router.get("/stats", userController.getUserStats);
router.post("/staff", userController.createStaffAccount);
router.get("/", userController.listUsers);
router.patch("/:id/role", userController.updateUserRole);

module.exports = router;
