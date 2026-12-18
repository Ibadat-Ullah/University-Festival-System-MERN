const { randomBytes } = require("node:crypto");
const Event = require("../models/Event");

async function migrateLegacyEvents() {
  await Event.init();
  const legacyEvents = await Event.collection
    .find({
      $or: [
        { eventCode: { $exists: false } },
        { eventCode: null },
        { eventCode: "" },
        { eventCode: { $type: "string", $not: /^[A-Z0-9]+$/ } },
        { format: { $exists: false } },
        { format: null },
        { feePkr: { $exists: false } },
        { feePkr: null },
      ],
    })
    .toArray();

  for (const legacyEvent of legacyEvents) {
    const updates = {};
    const normalizedCode =
      typeof legacyEvent.eventCode === "string"
        ? legacyEvent.eventCode.toUpperCase().replace(/-/g, "")
        : "";
    if (
      normalizedCode !== legacyEvent.eventCode ||
      !/^[A-Z0-9]+$/.test(normalizedCode)
    ) {
      updates.eventCode = /^[A-Z0-9]+$/.test(normalizedCode) &&
        !(await Event.exists({ eventCode: normalizedCode }))
        ? normalizedCode
        : await generateUnusedCode();
    }
    if (!legacyEvent.format) updates.format = "Workshop";
    if (legacyEvent.feePkr === undefined || legacyEvent.feePkr === null) {
      updates.feePkr = 0;
    }

    await Event.collection.updateOne(
      { _id: legacyEvent._id, eventCode: legacyEvent.eventCode ?? null },
      { $set: updates },
    );
  }

  if (legacyEvents.length > 0) {
    console.log(`Migrated ${legacyEvents.length} legacy event record(s)`);
  }
}

async function generateUnusedCode() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const eventCode = `EVT${randomBytes(5).toString("hex").toUpperCase()}`;
    if (!(await Event.exists({ eventCode }))) return eventCode;
  }
  throw new Error("Unable to generate a unique event code during migration");
}

module.exports = migrateLegacyEvents;
