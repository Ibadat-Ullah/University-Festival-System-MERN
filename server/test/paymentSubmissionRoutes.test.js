const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "payment-route-test-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const User = require("../src/models/User");

const originalFindById = User.findById;
let server;
let baseUrl;
let staffId;

test.before(async () => {
  staffId = new mongoose.Types.ObjectId();
  const staff = { _id: staffId, role: "organizer", tokenVersion: 0 };
  User.findById = () => ({
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(staff).then(resolve, reject);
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

test("payment submission API rejects anonymous and non-participant accounts", async () => {
  const entryId = new mongoose.Types.ObjectId();
  const path = `/api/entries/${entryId}/payments`;
  const body = {
    reference: "staff-payment",
    idempotencyKey: "staff-request-001",
  };
  const anonymous = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const staffToken = jwt.sign(
    { sub: String(staffId), version: 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  const staffResponse = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${staffToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  assert.equal(anonymous.status, 401);
  assert.equal(staffResponse.status, 403);
});

test("administrator payment endpoints reject non-admin roles", async () => {
  const staffToken = jwt.sign(
    { sub: String(staffId), version: 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  const response = await fetch(`${baseUrl}/api/payments`, {
    headers: { authorization: `Bearer ${staffToken}` },
  });

  assert.equal(response.status, 403);
});

test("refund administration endpoints reject non-admin roles", async () => {
  const staffToken = jwt.sign(
    { sub: String(staffId), version: 0 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  const headers = { authorization: `Bearer ${staffToken}` };
  const listResponse = await fetch(`${baseUrl}/api/refunds`, { headers });
  const installmentResponse = await fetch(
    `${baseUrl}/api/entries/${new mongoose.Types.ObjectId()}/refunds`,
    {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        transactionId: "untrusted",
        amountPkr: 1,
        idempotencyKey: "untrusted-key",
      }),
    },
  );

  assert.equal(listResponse.status, 403);
  assert.equal(installmentResponse.status, 403);
});
