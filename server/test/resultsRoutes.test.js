const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "results-route-test-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const User = require("../src/models/User");
const resultsService = require("../src/services/resultsService");

const originalUserFindById = User.findById;
const originals = {
  getAdminAppeals: resultsService.getAdminAppeals,
  getPublicResults: resultsService.getPublicResults,
  listPublishedCompetitions: resultsService.listPublishedCompetitions,
};
let server;
let baseUrl;
const userId = new mongoose.Types.ObjectId();
let activeRole = "participant";

test.before(async () => {
  User.findById = (id) => ({
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(
        String(id) === String(userId)
          ? {
              _id: userId,
              role: activeRole,
              tokenVersion: 0,
            }
          : null,
      ).then(resolve, reject);
    },
  });
  resultsService.getAdminAppeals = async () => ({ appeals: [] });
  resultsService.getPublicResults = async (eventId) => ({
    eventId: String(eventId),
  });
  resultsService.listPublishedCompetitions = async () => ({
    competitions: [],
  });
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  User.findById = originalUserFindById;
  resultsService.getAdminAppeals = originals.getAdminAppeals;
  resultsService.getPublicResults = originals.getPublicResults;
  resultsService.listPublishedCompetitions = originals.listPublishedCompetitions;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function authHeaders() {
  const token = jwt.sign(
    { sub: String(userId), version: 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  return { authorization: `Bearer ${token}` };
}

test("public results are readable without authentication", async () => {
  const response = await fetch(
    `${baseUrl}/api/results/${new mongoose.Types.ObjectId()}`,
  );
  assert.equal(response.status, 200);
});

test("appeal administration requires the administrator role", async () => {
  const path = `${baseUrl}/api/results/admin/appeals`;
  const anonymous = await fetch(path);
  activeRole = "participant";
  const participant = await fetch(path, { headers: authHeaders() });
  activeRole = "admin";
  const admin = await fetch(path, { headers: authHeaders() });

  assert.equal(anonymous.status, 401);
  assert.equal(participant.status, 403);
  assert.equal(admin.status, 200);
});

test("organizer publication and participant appeals enforce role scopes", async () => {
  const eventId = new mongoose.Types.ObjectId();
  const publishPath = `${baseUrl}/api/results/events/${eventId}/publish`;
  const appealPath = `${baseUrl}/api/results/events/${eventId}/appeals`;
  activeRole = "participant";
  const participantPublish = await fetch(publishPath, {
    method: "POST",
    headers: { ...authHeaders(), "content-type": "application/json" },
    body: "{}",
  });
  activeRole = "organizer";
  const organizerAppeal = await fetch(appealPath, {
    method: "POST",
    headers: { ...authHeaders(), "content-type": "application/json" },
    body: "{}",
  });

  assert.equal(participantPublish.status, 403);
  assert.equal(organizerAppeal.status, 403);
});
