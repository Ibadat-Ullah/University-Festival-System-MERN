const judgeService = require("../services/judgeService");
const evaluationService = require("../services/evaluationService");
const asyncHandler = require("../utils/asyncHandler");

const getEventJudges = asyncHandler(async (req, res) => {
  res.json(await judgeService.getEventJudges(req.params.id, req.user));
});

const updateEventJudges = asyncHandler(async (req, res) => {
  res.json(
    await judgeService.updateEventJudges(req.params.id, req.body, req.user),
  );
});

const getJudgeDashboard = asyncHandler(async (req, res) => {
  res.json(await judgeService.getJudgeDashboard(req.user));
});

const getEvaluation = asyncHandler(async (req, res) => {
  res.json(
    await evaluationService.getEvaluation(
      req.params.eventId,
      req.params.entryId,
      req.user,
    ),
  );
});

const saveEvaluationDraft = asyncHandler(async (req, res) => {
  res.json(
    await evaluationService.saveDraft(
      req.params.eventId,
      req.params.entryId,
      req.body,
      req.user,
    ),
  );
});

const submitEvaluation = asyncHandler(async (req, res) => {
  res.json(
    await evaluationService.submitEvaluation(
      req.params.eventId,
      req.params.entryId,
      req.body,
      req.user,
    ),
  );
});

module.exports = {
  getEventJudges,
  getEvaluation,
  getJudgeDashboard,
  saveEvaluationDraft,
  submitEvaluation,
  updateEventJudges,
};
