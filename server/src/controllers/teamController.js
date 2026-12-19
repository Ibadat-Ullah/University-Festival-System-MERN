const teamService = require("../services/teamService");
const asyncHandler = require("../utils/asyncHandler");

const listMyTeams = asyncHandler(async (req, res) => {
  res.json(await teamService.listMyTeams(req.query, req.user));
});

const createTeam = asyncHandler(async (req, res) => {
  const team = await teamService.createTeam(req.body, req.user);
  res.status(201).json({ team });
});

const getTeam = asyncHandler(async (req, res) => {
  res.json({ team: await teamService.getTeam(req.params.teamId, req.user) });
});

const inviteMember = asyncHandler(async (req, res) => {
  const invitation = await teamService.inviteMember(
    req.params.teamId,
    req.body,
    req.user,
  );
  res.status(201).json({ invitation });
});

const transferCaptaincy = asyncHandler(async (req, res) => {
  res.json({
    team: await teamService.transferCaptaincy(
      req.params.teamId,
      req.body,
      req.user,
    ),
  });
});

const leaveTeam = asyncHandler(async (req, res) => {
  res.json({ team: await teamService.leaveTeam(req.params.teamId, req.user) });
});

const revokeInvitation = asyncHandler(async (req, res) => {
  res.json({
    invitation: await teamService.revokeInvitation(
      req.params.teamId,
      req.params.invitationId,
      req.user,
    ),
  });
});

module.exports = {
  createTeam,
  getTeam,
  inviteMember,
  leaveTeam,
  listMyTeams,
  revokeInvitation,
  transferCaptaincy,
};
