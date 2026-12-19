const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const ApiError = require("../utils/ApiError");

function assertParticipant(user) {
  if (!user || user.role !== "participant") {
    throw new ApiError(403, "Only participants can access notifications");
  }
}

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

async function listNotifications(query, user) {
  assertParticipant(user);
  const pageInfo = pagination(query);
  const filter = { recipient: user._id };
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(pageInfo.skip)
      .limit(pageInfo.limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, readAt: null }),
  ]);
  return {
    notifications,
    unreadCount,
    pagination: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit),
    },
  };
}

async function markNotificationRead(notificationId, user) {
  assertParticipant(user);
  if (!mongoose.isValidObjectId(notificationId)) {
    throw new ApiError(400, "Notification ID is invalid");
  }
  const notification = await Notification.findOne({
    _id: notificationId,
    recipient: user._id,
  });
  if (!notification) throw new ApiError(404, "Notification was not found");
  if (!notification.readAt) {
    notification.readAt = new Date(
      Math.max(Date.now(), notification.createdAt.getTime()),
    );
    await notification.save();
  }
  return notification;
}

module.exports = { listNotifications, markNotificationRead };
