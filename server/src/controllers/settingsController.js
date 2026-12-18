const settingsService = require("../services/settingsService");
const asyncHandler = require("../utils/asyncHandler");

const getSettings = asyncHandler(async (_req, res) => {
  res.json({ settings: await settingsService.getSettings() });
});

const updateSettings = asyncHandler(async (req, res) => {
  const settings = await settingsService.updateSettings(req.body, req.user);
  res.json({ settings });
});

const advanceClock = asyncHandler(async (req, res) => {
  const settings = await settingsService.advanceClock(req.body, req.user);
  res.json({ settings });
});

module.exports = { advanceClock, getSettings, updateSettings };
