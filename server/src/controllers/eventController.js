const eventService = require("../services/eventService");
const entryService = require("../services/entryService");
const registrationService = require("../services/registrationService");
const asyncHandler = require("../utils/asyncHandler");

const listEvents = asyncHandler(async (req, res) => {
  res.json(
    await eventService.listEvents({
      user: req.user,
      search: req.query.search,
      format: req.query.format,
      state: req.query.state,
      deadlinesOnly: req.query.deadlinesOnly === "true",
      sort: req.query.sort,
      page: req.query.page,
      limit: req.query.limit,
    }),
  );
});

const getPublicEventSummary = asyncHandler(async (_req, res) => {
  res.json(await eventService.getPublicEventSummary());
});

const getEventStats = asyncHandler(async (req, res) => {
  res.json({ stats: await eventService.getEventStats(req.user) });
});

const getEvent = asyncHandler(async (req, res) => {
  res.json({ event: await eventService.getEvent(req.params.id, req.user) });
});

const registerEntry = asyncHandler(async (req, res) => {
  const entry = await registrationService.registerEntry(
    req.params.id,
    req.body,
    req.user,
  );
  res.status(201).json({ entry });
});

const withdrawEntry = asyncHandler(async (req, res) => {
  const result = await entryService.withdrawEntry(
    req.params.entryId,
    req.body,
    req.user,
  );
  res.json(result);
});

const getMyEntries = asyncHandler(async (req, res) => {
  res.json(await entryService.getMyEntries(req.user));
});

const getMyTimetable = asyncHandler(async (req, res) => {
  res.json(await entryService.getMyTimetable(req.user));
});

const getOwnedEventEntries = asyncHandler(async (req, res) => {
  res.json(await entryService.getOwnedEventEntries(req.params.id, req.user));
});

const getRegistrationSummary = asyncHandler(async (req, res) => {
  res.json(await entryService.getRegistrationSummary(req.params.id));
});

const createEvent = asyncHandler(async (req, res) => {
  const event = await eventService.createEvent(req.body, req.user);
  res.status(201).json({ event });
});

const updateEvent = asyncHandler(async (req, res) => {
  const event = await eventService.updateEvent(req.params.id, req.body, req.user);
  res.json({ event });
});

const deleteEvent = asyncHandler(async (req, res) => {
  await eventService.deleteEvent(req.params.id, req.user);
  res.status(204).end();
});

const publishEvent = asyncHandler(async (req, res) => {
  res.json({ event: await eventService.publishEvent(req.params.id, req.user) });
});

const unpublishEvent = asyncHandler(async (req, res) => {
  res.json({ event: await eventService.unpublishEvent(req.params.id, req.user) });
});

const cancelEvent = asyncHandler(async (req, res) => {
  res.json(
    await eventService.cancelEvent(req.params.id, req.body, req.user),
  );
});

module.exports = {
  cancelEvent,
  createEvent,
  deleteEvent,
  getEvent,
  getEventStats,
  getMyEntries,
  getMyTimetable,
  getOwnedEventEntries,
  getPublicEventSummary,
  listEvents,
  getRegistrationSummary,
  publishEvent,
  registerEntry,
  unpublishEvent,
  updateEvent,
  withdrawEntry,
};
