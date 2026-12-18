const jwt = require("jsonwebtoken");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");

const loadUser = asyncHandler(async (req, _res, next) => {
  const authorization = req.get("authorization");
  let token = req.cookies?.festival_session;
  const cookieOnlySession = Boolean(token) && !authorization;
  if (!token && authorization) {
    const parts = authorization.trim().split(/\s+/);
    const [scheme, bearerToken] = parts;
    if (parts.length !== 2 || scheme !== "Bearer" || !bearerToken) {
      throw new ApiError(401, "A valid bearer token is required");
    }
    token = bearerToken;
  }
  if (!token) return next();

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    if (cookieOnlySession) return next();
    throw new ApiError(401, "Invalid or expired authentication token");
  }

  const user = await User.findById(payload.sub).select("+tokenVersion");
  if (!user) {
    if (cookieOnlySession) return next();
    throw new ApiError(401, "Authentication account was not found");
  }
  if (payload.version !== (user.tokenVersion || 0)) {
    if (cookieOnlySession) return next();
    throw new ApiError(401, "Session is no longer valid");
  }
  req.user = user;
  next();
});

function requireAuth(req, _res, next) {
  if (!req.user) return next(new ApiError(401, "Authentication is required"));
  next();
}

function requireRoles(...roles) {
  return function authorizeRole(req, _res, next) {
    if (!req.user) return next(new ApiError(401, "Authentication is required"));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, "You are not allowed to perform this action"));
    }
    next();
  };
}

module.exports = { loadUser, requireAuth, requireRoles };
