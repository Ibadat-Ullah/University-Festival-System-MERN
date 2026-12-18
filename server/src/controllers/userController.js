const userService = require("../services/userService");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");

const listUsers = asyncHandler(async (req, res) => {
  res.json(
    await userService.listUsers({
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
      role: req.query.role,
    }),
  );
});

const getUserStats = asyncHandler(async (_req, res) => {
  res.json({ stats: await userService.getUserStats() });
});

const createStaffAccount = asyncHandler(async (req, res) => {
  res.status(201).json({
    user: await userService.createStaffAccount(req.body),
  });
});

const updateUserRole = asyncHandler(async (req, res) => {
  const unsupportedFields = Object.keys(req.body).filter(
    (field) => field !== "role",
  );
  if (unsupportedFields.length > 0) {
    throw new ApiError(400, `Unsupported user fields: ${unsupportedFields.join(", ")}`);
  }
  res.json({
    user: await userService.updateUserRole(
      req.params.id,
      req.body.role,
      req.user.id,
    ),
  });
});

module.exports = {
  createStaffAccount,
  getUserStats,
  listUsers,
  updateUserRole,
};
