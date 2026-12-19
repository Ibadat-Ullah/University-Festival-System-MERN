const express = require("express");
const teamController = require("../controllers/teamController");
const { loadUser, requireAuth, requireRoles } = require("../middleware/auth");

const router = express.Router();

router.use(loadUser, requireAuth, requireRoles("participant"));
router.get("/", teamController.listMyTeams);
router.post("/", teamController.createTeam);
router.get("/:teamId", teamController.getTeam);
router.post("/:teamId/invitations", teamController.inviteMember);
router.post(
  "/:teamId/invitations/:invitationId/revoke",
  teamController.revokeInvitation,
);
router.patch("/:teamId/captain", teamController.transferCaptaincy);
router.delete("/:teamId/members/me", teamController.leaveTeam);

module.exports = router;
