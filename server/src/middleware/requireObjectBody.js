const ApiError = require("../utils/ApiError");

function requireObjectBody(req, _res, next) {
  const isLogoutWithoutBody =
    req.method === "POST" && req.path === "/api/auth/logout";
  if (
    !isLogoutWithoutBody &&
    ["POST", "PUT", "PATCH"].includes(req.method) &&
    (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
  ) {
    return next(new ApiError(400, "Request body must be a JSON object"));
  }
  next();
}

module.exports = { requireObjectBody };
