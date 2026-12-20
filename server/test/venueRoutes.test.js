const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const Event = require("../src/models/Event");
const User = require("../src/models/User");
const Venue = require("../src/models/Venue");
const authService = require("../src/services/authService");

const originals = {
  eventFind: Event.find,
  userFindById: User.findById,
  venueCreate: Venue.create,
  venueFind: Venue.find,
  venueFindById: Venue.findById,
  venueFindOneAndUpdate: Venue.findOneAndUpdate,
  transaction: mongoose.connection.transaction,
};
const venues = [];
const accounts = [];
let allocatedEvents = [];
let server;
let baseUrl;
let admin;
let organizer;
let participant;
let judge;

function query(resolve) {
  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    sort(sortBy) {
      this.sortBy = sortBy;
      return this;
    },
    then(resolveResult, rejectResult) {
      return Promise.resolve(resolve()).then(resolveResult, rejectResult);
    },
  };
}

function matchId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function makeUser(name, email, role) {
  return new User({
    _id: new mongoose.Types.ObjectId(),
    name,
    email,
    password: "example-password",
    role,
  });
}

test.before(async () => {
  admin = makeUser("Festival Admin", "admin@example.com", "admin");
  organizer = makeUser("Event Organizer", "organizer@example.com", "organizer");
  participant = makeUser("Festival Participant", "participant@example.com", "participant");
  judge = makeUser("Festival Judge", "judge@example.com", "judge");
  accounts.push(admin, organizer, participant, judge);

  User.findById = (id) => ({
    select: async () => accounts.find((account) => matchId(account, id)) || null,
  });

  Venue.create = async (input) => {
    const document = new Venue(input);
    await document.validate();
    if (venues.some((venue) => venue.code === document.code)) {
      const error = new Error("duplicate venue code");
      error.code = 11000;
      throw error;
    }
    venues.push(document);
    return document;
  };
  Venue.find = (filter = {}) =>
    query(() =>
      venues
        .filter((venue) => !filter.status || venue.status === filter.status)
        .sort((left, right) => left.code.localeCompare(right.code)),
    );
  Venue.findById = (id) =>
    query(() => venues.find((venue) => matchId(venue, id)) || null);
  Venue.findOneAndUpdate = async (filter, update) => {
    const current = venues.find(
      (venue) =>
        matchId(venue, filter._id) &&
        venue.allocationLockVersion === filter.allocationLockVersion,
    );
    if (!current) return null;
    const nextCode = update.$set.code || current.code;
    if (venues.some((venue) => venue !== current && venue.code === nextCode)) {
      const error = new Error("duplicate venue code");
      error.code = 11000;
      throw error;
    }
    current.set(update.$set);
    current.allocationLockVersion += update.$inc.allocationLockVersion;
    await current.validate();
    return current;
  };

  Event.find = (filter) =>
    query(() =>
      allocatedEvents.filter(
        (event) =>
          matchId(event.venueRef, filter.venueRef) &&
          event.programState === filter.programState &&
          event.status !== "cancelled",
      ),
    );
  mongoose.connection.transaction = (operation) => operation({ mocked: true });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.find = originals.eventFind;
  User.findById = originals.userFindById;
  Venue.create = originals.venueCreate;
  Venue.find = originals.venueFind;
  Venue.findById = originals.venueFindById;
  Venue.findOneAndUpdate = originals.venueFindOneAndUpdate;
  mongoose.connection.transaction = originals.transaction;
});

function headersFor(user) {
  return { authorization: `Bearer ${authService.createToken(user)}` };
}

async function request(path, { user, method = "GET", body } = {}) {
  const headers = user ? headersFor(user) : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}/api/venues${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

test("venue reads support organizers while management stays administrator-only", async () => {
  for (const user of [undefined, organizer, participant, judge]) {
    const listResponse = await request("", { user });
    assert.equal(
      listResponse.status,
      !user ? 401 : user.role === "organizer" ? 200 : 403,
    );
    const createResponse = await request("", {
      user,
      method: "POST",
      body: { code: "BLOCKED-1", name: "Blocked venue", seatCount: 20 },
    });
    assert.equal(createResponse.status, user ? 403 : 401);
    const detailResponse = await request("/000000000000000000000001", { user });
    assert.equal(
      detailResponse.status,
      !user ? 401 : user.role === "organizer" ? 404 : 403,
    );
    if (user === organizer) {
      const updateResponse = await request("/000000000000000000000001", {
        user,
        method: "PATCH",
        body: { name: "Unauthorized update" },
      });
      assert.equal(updateResponse.status, 403);
    }
  }
  assert.equal(venues.length, 0);
});

test("administrators create, list, retrieve, and update normalized venues", async () => {
  const created = await request("", {
    user: admin,
    method: "POST",
    body: { code: "  lab-a1 ", name: "Software Lab", seatCount: 60 },
  });
  assert.equal(created.status, 201);
  const venue = (await created.json()).venue;
  assert.equal(venue.code, "LAB-A1");
  assert.equal(venue.name, "Software Lab");
  assert.equal(venue.seatCount, 60);

  const organizerList = await request("", { user: organizer });
  assert.equal(organizerList.status, 200);
  assert.equal((await organizerList.json()).venues.length, 1);
  const organizerDetail = await request(`/${venue._id}`, { user: organizer });
  assert.equal(organizerDetail.status, 200);

  const listed = await request("", { user: admin });
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).venues.length, 1);

  const retrieved = await request(`/${venue._id}`, { user: admin });
  assert.equal(retrieved.status, 200);
  assert.equal((await retrieved.json()).venue._id, venue._id);

  const updated = await request(`/${venue._id}`, {
    user: admin,
    method: "PATCH",
    body: { name: "Innovation Lab", seatCount: 72 },
  });
  assert.equal(updated.status, 200);
  const updatedVenue = (await updated.json()).venue;
  assert.equal(updatedVenue.name, "Innovation Lab");
  assert.equal(updatedVenue.seatCount, 72);

  const secondVenue = await request("", {
    user: admin,
    method: "POST",
    body: { code: "HALL-01", name: "Main Hall", seatCount: 150 },
  });
  assert.equal(secondVenue.status, 201);

  const archivedVenue = new Venue({
    _id: new mongoose.Types.ObjectId(),
    code: "OLD-01",
    name: "Archived Hall",
    seatCount: 80,
    status: "archived",
    archivedAt: new Date("2027-01-01T00:00:00.000Z"),
  });
  venues.push(archivedVenue);
  const organizerVenues = await request("", { user: organizer });
  assert.equal((await organizerVenues.json()).venues.length, 2);
  const hiddenArchived = await request(`/${archivedVenue._id}`, {
    user: organizer,
  });
  assert.equal(hiddenArchived.status, 404);
  const adminArchived = await request(`/${archivedVenue._id}`, { user: admin });
  assert.equal(adminArchived.status, 200);
});

test("venue creation rejects duplicate normalized codes, invalid values, and unknown fields", async () => {
  const duplicate = await request("", {
    user: admin,
    method: "POST",
    body: { code: "lab-a1", name: "Duplicate Lab", seatCount: 25 },
  });
  assert.equal(duplicate.status, 409);

  const duplicateUpdate = await request(`/${venues[1]._id}`, {
    user: admin,
    method: "PATCH",
    body: { code: "lab-a1" },
  });
  assert.equal(duplicateUpdate.status, 409);
  assert.equal(venues[1].code, "HALL-01");

  for (const [index, seatCount] of [0, -2, 1.5, "12", null].entries()) {
    const response = await request("", {
      user: admin,
      method: "POST",
      body: { code: `INVALID-${index}`, name: "Invalid Capacity", seatCount },
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error.message, /positive whole number/i);
  }

  const unsupported = await request("", {
    user: admin,
    method: "POST",
    body: { code: "EXTRA-1", name: "Extra Field", seatCount: 10, status: "archived" },
  });
  assert.equal(unsupported.status, 400);
});

test("seat reductions cannot invalidate scheduled workshop or competition allocations", async () => {
  const venue = venues[0];
  allocatedEvents = [
    {
      venueRef: venue._id,
      programState: "scheduled",
      status: "published",
      eventCode: "EVT-COMP",
      format: "Competition",
      capacity: 12,
    },
    {
      venueRef: venue._id,
      programState: "scheduled",
      status: "draft",
      eventCode: "EVT-WORK",
      format: "Workshop",
      capacity: 20,
    },
    {
      venueRef: new mongoose.Types.ObjectId(),
      programState: "scheduled",
      status: "published",
      eventCode: "EVT-OTHER",
      format: "Competition",
      capacity: 20,
    },
    {
      venueRef: venue._id,
      programState: "scheduled",
      status: "cancelled",
      eventCode: "EVT-CANCELLED",
      format: "Competition",
      capacity: 20,
    },
  ];

  const blockedCompetition = await request(`/${venue._id}`, {
    user: admin,
    method: "PATCH",
    body: { seatCount: 47 },
  });
  assert.equal(blockedCompetition.status, 409);
  assert.match((await blockedCompetition.json()).error.message, /EVT-COMP requires 48/);
  assert.equal(venues[0].seatCount, 72);

  const blockedWorkshop = await request(`/${venue._id}`, {
    user: admin,
    method: "PATCH",
    body: { seatCount: 19 },
  });
  assert.equal(blockedWorkshop.status, 409);
  assert.match((await blockedWorkshop.json()).error.message, /EVT-WORK requires 20/);
  assert.equal(venues[0].seatCount, 72);

  const allowedReduction = await request(`/${venue._id}`, {
    user: admin,
    method: "PATCH",
    body: { seatCount: 48 },
  });
  assert.equal(allowedReduction.status, 200);
  assert.equal((await allowedReduction.json()).venue.seatCount, 48);
  allocatedEvents = [];
});

test("venue updates reject invalid IDs and empty patches", async () => {
  const invalidId = await request("/not-an-id", { user: admin });
  assert.equal(invalidId.status, 400);

  const emptyUpdate = await request(`/${venues[0]._id}`, {
    user: admin,
    method: "PATCH",
    body: {},
  });
  assert.equal(emptyUpdate.status, 400);
});
