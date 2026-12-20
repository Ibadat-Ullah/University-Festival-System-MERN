const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "evaluation-route-test-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const User = require("../src/models/User");

const originalFindById = User.findById;
let server;
let baseUrl;
const accountId = new mongoose.Types.ObjectId();
let activeRole = "participant";

test.before(async () => {
  User.findById = (id) => ({
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(
        String(id) === String(accountId)
          ? {
              _id: accountId,
              role: activeRole,
              tokenVersion: 0,
            }
          : null,
      ).then(resolve, reject);
    },
  });
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  User.findById = originalFindById;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function authHeaders() {
  const token = jwt.sign(
    { sub: String(accountId), version: 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  return { authorization: `Bearer ${token}` };
}

test("evaluation routes require authentication and the judge role", async () => {
  activeRole = "participant";
  const path = `/api/judging/events/not-an-id/entries/${new mongoose.Types.ObjectId()}/evaluation`;
  const anonymous = await fetch(`${baseUrl}${path}`);
  const participant = await fetch(`${baseUrl}${path}`, {
    headers: authHeaders(),
  });
  activeRole = "judge";
  const judge = await fetch(`${baseUrl}${path}`, {
    headers: authHeaders(),
  });

  assert.equal(anonymous.status, 401);
  assert.equal(participant.status, 403);
  assert.equal(judge.status, 400);
});
