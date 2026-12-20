const programService = require("../services/programService");
const publicProgramService = require("../services/publicProgramService");
const asyncHandler = require("../utils/asyncHandler");

const getPublicProgram = asyncHandler(async (req, res) => {
  res.json(await publicProgramService.getPublicProgram(req.query));
});

const getCurrentAllocation = asyncHandler(async (req, res) => {
  res.json(
    await programService.getCurrentAllocation(req.params.id, req.user),
  );
});

const scheduleEvent = asyncHandler(async (req, res) => {
  res.json(
    await programService.scheduleEvent(req.params.id, req.body, req.user),
  );
});

module.exports = { getCurrentAllocation, getPublicProgram, scheduleEvent };
