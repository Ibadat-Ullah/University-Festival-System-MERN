const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const Invoice = require("../src/models/Invoice");
const ensureInvoicesForConfirmedEntries = require("../src/services/invoiceMigrationService");

const originals = {
  eventFindById: Event.findById,
  entryFind: EventEntry.find,
  entryFindOne: EventEntry.findOne,
  invoiceFindOne: Invoice.findOne,
  invoiceExists: Invoice.exists,
  invoiceCreate: Invoice.create,
  transaction: mongoose.connection.transaction,
};
const entries = [];
const events = new Map();
const invoices = new Map();

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function query(resolve) {
  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
}

test.before(() => {
  EventEntry.find = () => ({
    select() {
      return this;
    },
    cursor() {
      return (async function* cursor() {
        for (const entry of entries) yield { _id: entry._id };
      })();
    },
  });
  EventEntry.findOne = (filter) =>
    query(() =>
      entries.find(
        (entry) =>
          sameId(entry._id, filter._id) &&
          entry.status === filter.status,
      ) || null,
    );
  Event.findById = (id) => query(() => events.get(String(id)) || null);
  Invoice.findOne = (filter) =>
    query(() =>
      [...invoices.values()].find((invoice) => sameId(invoice.entry, filter.entry)) ||
      null,
    );
  Invoice.exists = async (filter) =>
    [...invoices.values()].some((invoice) => sameId(invoice.entry, filter.entry))
      ? { _id: filter.entry }
      : null;
  Invoice.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const invoice = new Invoice(document);
      await invoice.validate();
      invoices.set(invoice.id, invoice);
      created.push(invoice);
    }
    return created;
  };
  mongoose.connection.transaction = (operation) =>
    operation({ inTransaction: () => true });
});

test.beforeEach(() => {
  entries.length = 0;
  events.clear();
  invoices.clear();
});

test.after(() => {
  Event.findById = originals.eventFindById;
  EventEntry.find = originals.entryFind;
  EventEntry.findOne = originals.entryFindOne;
  Invoice.findOne = originals.invoiceFindOne;
  Invoice.exists = originals.invoiceExists;
  Invoice.create = originals.invoiceCreate;
  mongoose.connection.transaction = originals.transaction;
});

function addConfirmedEntry({ event, confirmedAt, feePkr }) {
  const eventId = new mongoose.Types.ObjectId();
  const entryId = new mongoose.Types.ObjectId();
  const personId = new mongoose.Types.ObjectId();
  const eventRecord = {
    _id: eventId,
    eventCode: `EVT${event}`,
    format: "Workshop",
    feePkr,
    startsAt: new Date("2027-01-01T08:00:00.000Z"),
    endsAt: new Date("2027-01-01T12:00:00.000Z"),
  };
  events.set(String(eventId), eventRecord);
  entries.push({
    _id: entryId,
    event: eventId,
    eventCode: eventRecord.eventCode,
    status: "confirmed",
    confirmedAt: new Date(confirmedAt),
    roster: [{ participant: personId }],
  });
  return { entryId, eventRecord, personId };
}

test("backfills invoices for confirmed pre-existing entries and remains idempotent", async () => {
  const early = addConfirmedEntry({
    event: "EARLY1",
    confirmedAt: "2027-01-01T09:00:00.000Z",
    feePkr: 1001,
  });
  const noCharge = addConfirmedEntry({
    event: "FREE001",
    confirmedAt: "2027-01-01T10:00:00.000Z",
    feePkr: 0,
  });

  const firstRun = await ensureInvoicesForConfirmedEntries();
  assert.deepEqual(firstRun, { created: 2 });
  const earlyInvoice = [...invoices.values()].find(
    (invoice) => sameId(invoice.entry, early.entryId),
  );
  assert.ok(earlyInvoice);
  assert.equal(earlyInvoice.discountPercent, 10);
  assert.equal(earlyInvoice.discountPkr, 100);
  assert.equal(earlyInvoice.amountDuePkr, 901);
  assert.equal(earlyInvoice.balancePkr, 901);
  assert.equal(earlyInvoice.verifiedAmountPkr, 0);

  const freeInvoice = [...invoices.values()].find(
    (invoice) => sameId(invoice.entry, noCharge.entryId),
  );
  assert.equal(freeInvoice.status, "settled");
  assert.equal(freeInvoice.balancePkr, 0);

  const secondRun = await ensureInvoicesForConfirmedEntries();
  assert.deepEqual(secondRun, { created: 0 });
  assert.equal(invoices.size, 2);
});
