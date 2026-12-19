const notificationService = require("../services/notificationService");
const asyncHandler = require("../utils/asyncHandler");

const listNotifications = asyncHandler(async (req, res) => {
  res.json(await notificationService.listNotifications(req.query, req.user));
});

const markRead = asyncHandler(async (req, res) => {
  res.json({
    notification: await notificationService.markNotificationRead(
      req.params.notificationId,
      req.user,
    ),
  });
});

module.exports = { listNotifications, markRead };
