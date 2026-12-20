const express = require("express");
const refundController = require("../controllers/refundController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireRoles("admin"));
router.get("/", refundController.listRefundEntitlements);

module.exports = router;
