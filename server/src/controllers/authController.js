const authService = require("../services/authService");
const userService = require("../services/userService");
const asyncHandler = require("../utils/asyncHandler");

const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api",
  maxAge: 24 * 60 * 60 * 1000,
};

function setSessionCookie(res, token) {
  res.cookie("festival_session", token, sessionCookieOptions);
}

const register = asyncHandler(async (req, res) => {
  const result = await authService.register(req.body);
  setSessionCookie(res, result.token);
  res.status(201).json({ user: result.user });
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body);
  setSessionCookie(res, result.token);
  res.json({ user: result.user });
});

const bootstrapAdmin = asyncHandler(async (req, res) => {
  const result = await authService.bootstrapAdmin(req.body);
  setSessionCookie(res, result.token);
  res.status(201).json({ user: result.user });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user);
  res.clearCookie("festival_session", sessionCookieOptions);
  res.status(204).end();
});

const currentUser = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

const updateCurrentUser = asyncHandler(async (req, res) => {
  res.json({ user: await userService.updateProfile(req.user, req.body) });
});

module.exports = {
  bootstrapAdmin,
  currentUser,
  login,
  logout,
  register,
  updateCurrentUser,
};
