const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const Event = require("../src/models/Event");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const FestivalSettings = require("../src/models/FestivalSettings");
const eventService = require("../src/services/eventService");

const originals = {
  eventFindById: Event.findById,
  assignmentExists: EventJudgeAssignment.exists,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
};

function query(value) {
  return {
    then(onFulfilled, onRejected) {
      return Promise.resolve(value).then(onFulfilled, onRejected);
    },
  };
}

test.after(() => {
  Event.findById = originals.eventFindById;
  EventJudgeAssignment.exists = originals.assignmentExists;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
});

test("a competition with active judges cannot be changed into a workshop", async () => {
  const ownerId = new mongoose.Types.ObjectId();
  const event = new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: "COMP001",
    title: "Innovation Competition",
    description: "A judged competition",
    format: "Competition",
    startsAt: new Date("2027-06-30T04:00:00.000Z"),
    endsAt: new Date("2027-06-30T05:00:00.000Z"),
    venue: "Hall",
    capacity: 10,
    feePkr: 100,
    status: "draft",
    createdBy: ownerId,
    festival: new mongoose.Types.ObjectId(),
  });
  Event.findById = () => query(event);
  EventJudgeAssignment.exists = async () => ({
    _id: new mongoose.Types.ObjectId(),
  });
  FestivalSettings.findOneAndUpdate = async () => ({
    festivalClock: new Date("2027-06-01T04:00:00.000Z"),
  });

  await assert.rejects(
    eventService.updateEvent(
      event.id,
      { format: "Workshop" },
      { id: String(ownerId), _id: ownerId, role: "organizer" },
    ),
    {
      statusCode: 409,
      message: "Remove judge assignments before changing a competition to a workshop",
    },
  );
  assert.equal(event.format, "Competition");
});
