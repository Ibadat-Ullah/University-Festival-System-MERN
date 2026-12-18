const { timingSafeEqual } = require("node:crypto");
const jwt = require("jsonwebtoken");
const FestivalSettings = require("../models/FestivalSettings");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { ensureDefaultSettings } = require("./settingsService");

function validateCredentials({ name, email, password }) {
  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string" ||
    !name.trim() ||
    !email.trim() ||
    password.length < 8
  ) {
    throw new ApiError(400, "A valid name, email, and password are required");
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new ApiError(400, "Password must not exceed 72 UTF-8 bytes");
  }
}

async function findExistingEmail(email) {
  const normalizedEmail = email.trim().toLowerCase();
  if (await User.findOne({ email: normalizedEmail })) {
    throw new ApiError(409, "An account with that email already exists");
  }
  return normalizedEmail;
}

async function register(input) {
  validateCredentials(input);
  if (Object.prototype.hasOwnProperty.call(input, "role")) {
    throw new ApiError(400, "Public registration does not accept a role");
  }
  if (
    typeof input.university !== "string" ||
    !input.university.trim() ||
    input.university.trim().length > 160
  ) {
    throw new ApiError(400, "A university is required and must be 160 characters or fewer");
  }
  if (!["A", "B", "C"].includes(input.academicDivision)) {
    throw new ApiError(400, "Academic division must be A, B, or C");
  }
  const email = await findExistingEmail(input.email);
  const user = await User.create({
    name: input.name,
    email,
    password: input.password,
    university: input.university.trim(),
    academicDivision: input.academicDivision,
    role: "participant",
  });
  return { user, token: createToken(user) };
}

async function login(input) {
  const { email, password } = input;
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new ApiError(400, "Email and password are required");
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select(
    "+password +tokenVersion",
  );
  const passwordMatches = user && (await user.comparePassword(password));
  if (!passwordMatches) throw new ApiError(401, "Email or password is incorrect");

  return { user, token: createToken(user) };
}

async function bootstrapAdmin(input) {
  validateCredentials(input);
  if (typeof input.bootstrapToken !== "string") {
    throw new ApiError(403, "Admin bootstrap is not authorized");
  }
  const configuredToken = process.env.ADMIN_BOOTSTRAP_TOKEN;
  if (
    !configuredToken ||
    !safeStringEqual(input.bootstrapToken, configuredToken)
  ) {
    throw new ApiError(403, "Admin bootstrap is not authorized");
  }
  if (await User.exists({ role: "admin" })) {
    throw new ApiError(409, "An administrator account already exists");
  }

  const email = await findExistingEmail(input.email);
  await ensureDefaultSettings();
  let settings;
  try {
    settings = await FestivalSettings.findOneAndUpdate(
      { key: "default", adminBootstrapUsed: { $ne: true } },
      { $set: { adminBootstrapUsed: true } },
      { new: true, runValidators: true },
    );
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Admin bootstrap has already been used");
    }
    throw error;
  }
  if (!settings) throw new ApiError(409, "Admin bootstrap has already been used");

  let user;
  try {
    user = await User.create({
      name: input.name,
      email,
      password: input.password,
      role: "admin",
    });
  } catch (error) {
    await FestivalSettings.updateOne(
      { key: "default", adminBootstrapUsed: true },
      { $set: { adminBootstrapUsed: false } },
    );
    if (error.code === 11000) {
      throw new ApiError(409, "An account with that email already exists");
    }
    throw error;
  }

  return { user, token: createToken(user) };
}

async function logout(user) {
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
}

function createToken(user) {
  return jwt.sign(
    { sub: user.id, version: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1d" },
  );
}

function safeStringEqual(candidate, expected) {
  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return (
    candidateBuffer.length === expectedBuffer.length &&
    timingSafeEqual(candidateBuffer, expectedBuffer)
  );
}

module.exports = { bootstrapAdmin, createToken, login, logout, register };
