const express = require("express");
const teamInvitationController = require("../controllers/teamInvitationController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("participant"));
router.get("/", teamInvitationController.listMyInvitations);
router.post("/:invitationId/accept", teamInvitationController.acceptInvitation);
router.post("/:invitationId/decline", teamInvitationController.declineInvitation);

module.exports = router;
