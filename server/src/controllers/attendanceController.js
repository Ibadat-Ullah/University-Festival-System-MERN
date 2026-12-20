const attendanceService = require("../services/attendanceService");
const asyncHandler = require("../utils/asyncHandler");
const ApiError = require("../utils/ApiError");

function assertEmptyBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  if (Object.keys(body).length) {
    throw new ApiError(400, "This attendance action does not accept request fields");
  }
}

const getAttendance = asyncHandler(async (req, res) => {
  res.json({
    attendance: await attendanceService.getAttendance(req.params.id, req.user),
  });
});

const openAttendance = asyncHandler(async (req, res) => {
  assertEmptyBody(req.body);
  const result = await attendanceService.openAttendance(req.params.id, req.user);
  res.status(201).json({
    opened: true,
    attendanceRecordCount: result.records.length,
  });
});

const updateAttendanceDecision = asyncHandler(async (req, res) => {
  if (
    !req.body ||
    typeof req.body !== "object" ||
    Array.isArray(req.body) ||
    Object.keys(req.body).some((field) => field !== "status")
  ) {
    throw new ApiError(400, "Provide only the attendance status");
  }
  const result = await attendanceService.updateAttendanceDecision(
    req.params.id,
    req.params.entryId,
    {
      participantId: req.params.participantId,
      status: req.body.status,
    },
    req.user,
  );
  res.json({
    attendanceRecord: result.record,
    decision: result.decision,
  });
});

const finalizeAttendance = asyncHandler(async (req, res) => {
  assertEmptyBody(req.body);
  const result = await attendanceService.finalizeAttendance(
    req.params.id,
    req.user,
  );
  res.json({
    finalized: true,
    attendanceRecordCount: result.records.length,
  });
});

module.exports = {
  finalizeAttendance,
  getAttendance,
  openAttendance,
  updateAttendanceDecision,
};
