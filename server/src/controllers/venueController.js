const venueService = require("../services/venueService");
const asyncHandler = require("../utils/asyncHandler");

const listVenues = asyncHandler(async (req, res) => {
  res.json({ venues: await venueService.listVenues(req.user) });
});

const getVenue = asyncHandler(async (req, res) => {
  res.json({ venue: await venueService.getVenue(req.params.id, req.user) });
});

const createVenue = asyncHandler(async (req, res) => {
  res.status(201).json({ venue: await venueService.createVenue(req.body) });
});

const updateVenue = asyncHandler(async (req, res) => {
  res.json({
    venue: await venueService.updateVenue(req.params.id, req.body),
  });
});

module.exports = { createVenue, getVenue, listVenues, updateVenue };
