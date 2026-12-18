const assert = require("node:assert/strict");
const test = require("node:test");
const Event = require("../src/models/Event");
const migrateLegacyEvents = require("../src/services/eventMigrationService");

test("legacy event migration supplies valid defaults for null and missing fields", async () => {
  const originalCollection = Event.collection;
  const originalInit = Event.init;
  const originalExists = Event.exists;
  const updates = [];

  Event.init = async () => {};
  Event.exists = async () => false;
  Event.collection = {
    find: () => ({
      toArray: async () => [
        {
          _id: "legacy-null",
          eventCode: null,
          format: null,
          feePkr: null,
        },
        {
          _id: "legacy-missing",
          eventCode: "EVT-ABCDEF0123",
        },
      ],
    }),
    updateOne: async (filter, update) => updates.push({ filter, update }),
  };

  try {
    await migrateLegacyEvents();
    assert.equal(updates.length, 2);
    assert.match(updates[0].update.$set.eventCode, /^EVT[A-F0-9]{10}$/);
    assert.equal(updates[0].update.$set.format, "Workshop");
    assert.equal(updates[0].update.$set.feePkr, 0);
    assert.equal(updates[1].update.$set.eventCode, "EVTABCDEF0123");
    assert.equal(updates[1].update.$set.format, "Workshop");
    assert.equal(updates[1].update.$set.feePkr, 0);
  } finally {
    Event.collection = originalCollection;
    Event.init = originalInit;
    Event.exists = originalExists;
  }
});
