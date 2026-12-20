const express = require("express");
const judgeController = require("../controllers/judgeController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("judge"));
router.get("/", judgeController.getJudgeDashboard);
router.get(
  "/events/:eventId/entries/:entryId/evaluation",
  judgeController.getEvaluation,
);
router.put(
  "/events/:eventId/entries/:entryId/evaluation/draft",
  judgeController.saveEvaluationDraft,
);
router.post(
  "/events/:eventId/entries/:entryId/evaluation/submit",
  judgeController.submitEvaluation,
);

module.exports = router;
