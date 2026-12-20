const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const authService = require("../src/services/authService");
const User = require("../src/models/User");

const originals = {
  countDocuments: User.countDocuments,
  create: User.create,
  find: User.find,
  findById: User.findById,
  findOne: User.findOne,
};
const accounts = [];
let server;
let baseUrl;

function findUsers(query = {}) {
  return accounts.filter((account) => {
    if (query.role && account.role !== query.role) return false;
    if (query.$or) {
      const search = query.$or[0].name.$regex.toLowerCase();
      return (
        account.name.toLowerCase().includes(search) ||
        account.email.toLowerCase().includes(search)
      );
    }
    return true;
  });
}

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const admin = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Festival Admin",
    email: "admin@example.com",
    password: "admin-password",
    role: "admin",
  });
  const judge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Festival Judge",
    email: "judge@example.com",
    password: "judge-password",
    role: "judge",
  });
  accounts.push(admin, judge);

  User.findById = (id) => ({
    select: async () => accounts.find((account) => account.id === id) || null,
  });
  User.findOne = async ({ email }) =>
    accounts.find((account) => account.email === email) || null;
  User.create = async (input) => {
    const account = new User(input);
    accounts.push(account);
    return account;
  };
  User.countDocuments = async (query = {}) => findUsers(query).length;
  User.find = (query = {}) => {
    const results = findUsers(query);
    const cursor = {
      select() {
        return cursor;
      },
      sort() {
        return cursor;
      },
      skip(amount) {
        cursor.offset = amount;
        return cursor;
      },
      async limit(amount) {
        return results.slice(cursor.offset || 0, (cursor.offset || 0) + amount);
      },
      offset: 0,
    };
    return cursor;
  };
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  User.countDocuments = originals.countDocuments;
  User.create = originals.create;
  User.find = originals.find;
  User.findById = originals.findById;
  User.findOne = originals.findOne;
});

test("admin user tools are denied to anonymous users and judges", async () => {
  const judgeToken = authService.createToken(accounts[1]);
  const judgeHeaders = { authorization: `Bearer ${judgeToken}` };

  for (const [path, init] of [
    ["/api/users", { headers: judgeHeaders }],
    ["/api/users/stats", { headers: judgeHeaders }],
    [
      "/api/users/staff",
      {
        method: "POST",
        headers: { ...judgeHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          name: "New Organizer",
          email: "new@example.com",
          password: "initial-password",
          role: "organizer",
        }),
      },
    ],
    [
      "/api/settings",
      {
        method: "PATCH",
        headers: { ...judgeHeaders, "content-type": "application/json" },
        body: JSON.stringify({ festivalName: "Not allowed" }),
      },
    ],
    [
      "/api/events",
      {
        method: "POST",
        headers: { ...judgeHeaders, "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    ],
    ["/api/events/stats", { headers: judgeHeaders }],
    ["/api/reports/financial", { headers: judgeHeaders }],
    ["/api/audit", { headers: judgeHeaders }],
    ["/api/payments/history?entryId=000000000000000000000000", { headers: judgeHeaders }],
  ]) {
    const response = await fetch(`${baseUrl}${path}`, init);
    assert.equal(response.status, 403, `${path} should reject a judge`);
  }

  const anonymousStats = await fetch(`${baseUrl}/api/users/stats`);
  assert.equal(anonymousStats.status, 401);
  assert.equal((await fetch(`${baseUrl}/api/reports/financial`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/audit`)).status, 401);
});

test("admins can create organizer and judge accounts and filter users by role", async () => {
  const adminToken = authService.createToken(accounts[0]);
  const headers = {
    authorization: `Bearer ${adminToken}`,
    "content-type": "application/json",
  };

  const created = await fetch(`${baseUrl}/api/users/staff`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "New Organizer",
      email: " Organizer@Example.com ",
      password: "initial-password",
      role: "organizer",
    }),
  });
  assert.equal(created.status, 201);
  const createdUser = (await created.json()).user;
  assert.equal(createdUser.email, "organizer@example.com");
  assert.equal(createdUser.role, "organizer");
  assert.equal("password" in createdUser, false);

  const createdJudge = await fetch(`${baseUrl}/api/users/staff`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "New Judge",
      email: "new-judge@example.com",
      password: "initial-password",
      role: "judge",
    }),
  });
  assert.equal(createdJudge.status, 201);
  assert.equal((await createdJudge.json()).user.role, "judge");

  const forbiddenAdminCreation = await fetch(`${baseUrl}/api/users/staff`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "Another Admin",
      email: "another-admin@example.com",
      password: "initial-password",
      role: "admin",
    }),
  });
  assert.equal(forbiddenAdminCreation.status, 400);

  const judgeFilter = await fetch(`${baseUrl}/api/users?role=judge`, {
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(judgeFilter.status, 200);
  const judgeResults = await judgeFilter.json();
  assert.equal(judgeResults.users.length, 2);
  assert.equal(judgeResults.users[0].role, "judge");

  const statsResponse = await fetch(`${baseUrl}/api/users/stats`, {
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(statsResponse.status, 200);
  assert.deepEqual((await statsResponse.json()).stats, {
    participant: 0,
    organizer: 1,
    admin: 1,
    judge: 2,
    total: 4,
  });
});
