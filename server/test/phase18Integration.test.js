const assert = require("node:assert/strict");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";
process.env.MONGO_URI = "mongodb://127.0.0.1:27017/festival_phase18_test";
process.env.CLIENT_URL = "http://localhost:5173";

const app = require("../src/app");
const authService = require("../src/services/authService");
const User = require("../src/models/User");

const originalFindById = User.findById;

function makeUser(role) {
  return new User({
    name: `Phase 18 ${role}`,
    email: `${role}@example.test`,
    password: "test-password",
    role,
  });
}

test("public health and protected role boundaries remain stable", async (t) => {
  const usersById = new Map();
  User.findById = (id) => ({
    select: async () => usersById.get(String(id)) || null,
  });
  t.after(() => {
    User.findById = originalFindById;
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 503);
  const healthBody = await health.json();
  assert.equal(healthBody.database, "disconnected");

  const protectedPaths = [
    "/api/reports/financial",
    "/api/audit",
    "/api/payments/history",
  ];
  for (const path of protectedPaths) {
    const anonymous = await fetch(`${baseUrl}${path}`);
    assert.ok([401, 403].includes(anonymous.status), `${path} should require authentication`);
  }

  const judge = makeUser("judge");
  usersById.set(judge.id, judge);
  const judgeHeaders = {
    authorization: `Bearer ${authService.createToken(judge)}`,
  };
  for (const path of [
    "/api/reports/financial",
    "/api/audit",
    "/api/payments/history",
  ]) {
    const forbidden = await fetch(`${baseUrl}${path}`, { headers: judgeHeaders });
    assert.equal(forbidden.status, 403, `${path} should reject judges`);
  }

  const participant = makeUser("participant");
  usersById.set(participant.id, participant);
  const participantHeaders = {
    authorization: `Bearer ${authService.createToken(participant)}`,
  };
  for (const path of [
    "/api/reports/financial",
    "/api/audit",
    "/api/payments/history",
  ]) {
    const forbidden = await fetch(`${baseUrl}${path}`, { headers: participantHeaders });
    assert.equal(forbidden.status, 403, `${path} should reject participants`);
  }
});
