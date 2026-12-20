const mongoose = require("mongoose");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");

const roles = ["participant", "organizer", "admin", "judge"];
const staffRoles = ["organizer", "judge"];

async function updateProfile(user, input) {
  if (user.role !== "participant") {
    throw new ApiError(403, "Only participants can update profile details");
  }
  const allowedFields = ["name", "university"];
  const unknownFields = Object.keys(input).filter(
    (field) => !allowedFields.includes(field),
  );
  if (unknownFields.length > 0) {
    throw new ApiError(400, `Unsupported profile fields: ${unknownFields.join(", ")}`);
  }
  if (Object.keys(input).length === 0) {
    throw new ApiError(400, "Provide a name or university to update");
  }

  if (Object.prototype.hasOwnProperty.call(input, "name")) {
    if (
      typeof input.name !== "string" ||
      input.name.trim().length < 2 ||
      input.name.trim().length > 80
    ) {
      throw new ApiError(400, "Name must be between 2 and 80 characters");
    }
    user.name = input.name;
  }
  if (Object.prototype.hasOwnProperty.call(input, "university")) {
    if (
      typeof input.university !== "string" ||
      !input.university.trim() ||
      input.university.trim().length > 160
    ) {
      throw new ApiError(400, "University is required and must be 160 characters or fewer");
    }
    user.university = input.university.trim();
  }
  await user.save();
  return user;
}

async function listUsers({ page = "1", limit = "20", search, role }) {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const query = {};

  if (role) {
    if (!roles.includes(role)) {
      throw new ApiError(400, "Unsupported user role filter");
    }
    query.role = role;
  }

  if (typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
    ];
  }

  const [users, total] = await Promise.all([
    User.find(query)
      .select("name email role createdAt")
      .sort({ createdAt: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize),
    User.countDocuments(query),
  ]);
  return {
    users,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: Math.ceil(total / pageSize),
    },
  };
}

async function getUserStats() {
  const counts = await Promise.all(
    roles.map((role) => User.countDocuments({ role })),
  );
  const stats = Object.fromEntries(
    roles.map((role, index) => [role, counts[index]]),
  );
  return { ...stats, total: counts.reduce((total, count) => total + count, 0) };
}

async function createStaffAccount(input) {
  const allowedFields = ["name", "email", "password", "role"];
  const unknownFields = Object.keys(input).filter(
    (field) => !allowedFields.includes(field),
  );
  if (unknownFields.length > 0) {
    throw new ApiError(400, `Unsupported account fields: ${unknownFields.join(", ")}`);
  }
  if (
    typeof input.name !== "string" ||
    input.name.trim().length < 2 ||
    input.name.trim().length > 80 ||
    typeof input.email !== "string" ||
    !input.email.trim() ||
    typeof input.password !== "string" ||
    input.password.length < 8 ||
    Buffer.byteLength(input.password, "utf8") > 72
  ) {
    throw new ApiError(400, "Provide a valid name, email, and password");
  }
  if (!staffRoles.includes(input.role)) {
    throw new ApiError(400, "Staff role must be organizer or judge");
  }

  const email = input.email.trim().toLowerCase();
  if (await User.findOne({ email })) {
    throw new ApiError(409, "An account with that email already exists");
  }
  try {
    return await User.create({
      name: input.name,
      email,
      password: input.password,
      role: input.role,
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "An account with that email already exists");
    }
    throw error;
  }
}

async function updateUserRole(id, role, actorId) {
  if (!roles.includes(role)) {
    throw new ApiError(400, "Role must be participant, organizer, admin, or judge");
  }
  if (id === actorId && role !== "admin") {
    throw new ApiError(400, "Administrators cannot change their own role");
  }

  return mongoose.connection.transaction(async (session) => {
    const user = await User.findById(id)
      .select("+tokenVersion")
      .session(session);
    if (!user) throw new ApiError(404, "User not found");
    if (user.role === role) return user;

    if (user.role === "admin" && role !== "admin") {
      const adminCount = await User.countDocuments({ role: "admin" }).session(
        session,
      );
      if (adminCount <= 1) {
        throw new ApiError(409, "The last administrator cannot be demoted");
      }
    }

    const tokenVersion = user.tokenVersion || 0;
    const userLock = await User.updateOne(
      {
        _id: user._id,
        role: user.role,
        ...(tokenVersion === 0
          ? {
              $or: [
                { tokenVersion: 0 },
                { tokenVersion: { $exists: false } },
              ],
            }
          : { tokenVersion }),
      },
      { $inc: { registrationLockVersion: 1 } },
      { session, timestamps: false },
    );
    if (userLock.matchedCount !== 1) {
      throw new ApiError(409, "Account changed; reload and retry");
    }

    if (
      user.role === "judge" &&
      role !== "judge" &&
      (await EventJudgeAssignment.exists({
        judge: user._id,
        state: "active",
      }).session(session))
    ) {
      throw new ApiError(
        409,
        "A judge with active competition assignments cannot be demoted",
      );
    }

    user.role = role;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save({ session });
    return user;
  });
}

module.exports = {
  createStaffAccount,
  getUserStats,
  listUsers,
  updateProfile,
  updateUserRole,
};
