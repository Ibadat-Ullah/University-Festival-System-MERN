const teamService = require("../services/teamService");
const asyncHandler = require("../utils/asyncHandler");

const listMyInvitations = asyncHandler(async (req, res) => {
  res.json(await teamService.listMyInvitations(req.query, req.user));
});

const acceptInvitation = asyncHandler(async (req, res) => {
  res.json({
    team: await teamService.acceptInvitation(req.params.invitationId, req.user),
  });
});

const declineInvitation = asyncHandler(async (req, res) => {
  res.json({
    invitation: await teamService.declineInvitation(
      req.params.invitationId,
      req.user,
    ),
  });
});

module.exports = { acceptInvitation, declineInvitation, listMyInvitations };
