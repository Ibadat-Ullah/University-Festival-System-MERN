const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const Invoice = require("../models/Invoice");
const invoiceService = require("./invoiceService");

async function ensureInvoicesForConfirmedEntries() {
  const cursor = EventEntry.find({ status: "confirmed" })
    .select("_id")
    .cursor();
  let created = 0;

  for await (const { _id } of cursor) {
    try {
      const wasCreated = await mongoose.connection.transaction(async (session) => {
        const entry = await EventEntry.findOne({
          _id,
          status: "confirmed",
        }).session(session);
        if (!entry) return false;
        const event = await Event.findById(entry.event).session(session);
        if (!event) {
          throw new Error(
            `Confirmed entry ${String(entry._id)} references a missing event`,
          );
        }
        const existing = await Invoice.findOne({ entry: entry._id }).session(session);
        if (existing) return false;
        await invoiceService.createForConfirmedEntry(entry, event, session);
        return true;
      });
      if (wasCreated) created += 1;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const invoiceExists = await Invoice.exists({ entry: _id });
      if (!invoiceExists) throw error;
    }
  }

  if (created > 0) {
    console.log(`Created ${created} invoice(s) for confirmed entries`);
  }
  return { created };
}

module.exports = ensureInvoicesForConfirmedEntries;
