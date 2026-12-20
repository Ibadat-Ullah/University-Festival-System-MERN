const express = require("express");
const reportController = require("../controllers/reportController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("admin"));
router.get("/financial", reportController.getFinancialReport);

module.exports = router;
