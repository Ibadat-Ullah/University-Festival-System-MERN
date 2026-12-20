const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

process.env.VERCEL = "1";
process.env.NODE_ENV = "test";
process.env.MONGO_URI = "mongodb://127.0.0.1:27017/festival_test";
process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";
process.env.CLIENT_URL = "https://festival.example.test";

const calls = {
  connect: 0,
  migrate: 0,
  invoiceMigration: 0,
  auditMigration: 0,
  settings: 0,
  indexes: 0,
};
const databasePath = require.resolve("../src/config/database");
const migrationPath = require.resolve("../src/services/eventMigrationService");
const invoiceMigrationPath = require.resolve("../src/services/invoiceMigrationService");
const settingsPath = require.resolve("../src/services/settingsService");
const auditService = require("../src/services/auditService");
const AuditRecord = require("../src/models/AuditRecord");
const AttendanceRecord = require("../src/models/AttendanceRecord");
const Invoice = require("../src/models/Invoice");
const PaymentVerification = require("../src/models/PaymentVerification");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const indexedModels = [
  AttendanceRecord,
  require("../src/models/EventEntry"),
  require("../src/models/EventSessionAllocation"),
  AuditRecord,
  Invoice,
  require("../src/models/Team"),
  require("../src/models/TeamInvitation"),
  require("../src/models/Notification"),
  require("../src/models/PaymentSubmission"),
  PaymentVerification,
  RefundEntitlement,
  RefundInstallment,
  require("../src/models/Venue"),
];

require(databasePath);
require(migrationPath);
require(invoiceMigrationPath);
require(settingsPath);

require.cache[databasePath].exports = async () => {
  calls.connect += 1;
  await new Promise((resolve) => setTimeout(resolve, 20));
  mongoose.connection.readyState = 1;
};
require.cache[migrationPath].exports = async () => {
  calls.migrate += 1;
};
require.cache[invoiceMigrationPath].exports = async () => {
  calls.invoiceMigration += 1;
};
require.cache[settingsPath].exports.ensureDefaultSettings = async () => {
  calls.settings += 1;
};
auditService.ensureAllocationAuditRecords = async () => {
  calls.auditMigration += 1;
};
for (const model of indexedModels) {
  model.init = async () => {
    calls.indexes += 1;
  };
}

const app = require("../src/app");

test("Vercel requests wait for one shared database initialization", async () => {
  const server = app.listen(0);

  try {
    const url = `http://127.0.0.1:${server.address().port}/api/health`;
    const responses = await Promise.all([fetch(url), fetch(url)]);
    const bodies = await Promise.all(responses.map((response) => response.json()));

    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    assert.deepEqual(
      bodies.map((body) => body.database),
      ["connected", "connected"],
    );
    assert.deepEqual(calls, {
      connect: 1,
      migrate: 1,
      invoiceMigration: 1,
      auditMigration: 1,
      settings: 1,
      indexes: 13,
    });
  } finally {
    mongoose.connection.readyState = 0;
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
