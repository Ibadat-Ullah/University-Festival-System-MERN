const resultsService = require("../services/resultsService");
const asyncHandler = require("../utils/asyncHandler");

const listPublishedCompetitions = asyncHandler(async (_req, res) => {
  res.json(await resultsService.listPublishedCompetitions());
});

const getPublicResults = asyncHandler(async (req, res) => {
  res.json(
    await resultsService.getPublicResults(req.params.eventId, req.query.version),
  );
});

const getMyResults = asyncHandler(async (req, res) => {
  res.json(
    await resultsService.getMyResults(
      req.params.eventId,
      req.query.version,
      req.user,
    ),
  );
});

const publishResults = asyncHandler(async (req, res) => {
  res.status(201).json(
    await resultsService.publishResults(req.params.eventId, req.user),
  );
});

const submitAppeal = asyncHandler(async (req, res) => {
  res.status(201).json(
    await resultsService.submitAppeal(
      req.params.eventId,
      req.body,
      req.user,
    ),
  );
});

const getAdminAppeals = asyncHandler(async (req, res) => {
  res.json(await resultsService.getAdminAppeals({ eventId: req.query.eventId }));
});

const decideAppeal = asyncHandler(async (req, res) => {
  res.json(
    await resultsService.decideAppeal(
      req.params.appealId,
      req.body,
      req.user,
    ),
  );
});

module.exports = {
  decideAppeal,
  getAdminAppeals,
  getMyResults,
  getPublicResults,
  listPublishedCompetitions,
  publishResults,
  submitAppeal,
};
