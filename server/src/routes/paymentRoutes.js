const express = require("express");
const paymentVerificationController = require("../controllers/paymentVerificationController");
const { loadUser, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireRoles("admin"));
router.get("/history", paymentVerificationController.getFinancialHistory);
router.get("/", paymentVerificationController.listPaymentSubmissions);
router.post(
  "/:submissionId/decision",
  paymentVerificationController.decidePayment,
);

module.exports = router;
