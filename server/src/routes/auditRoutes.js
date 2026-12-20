const express = require("express");
const auditController = require("../controllers/auditController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("admin"));
router.get("/", auditController.listAuditRecords);

module.exports = router;
