const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

process.env.VERCEL = "1";
process.env.NODE_ENV = "test";
process.env.MONGO_URI = "mongodb://127.0.0.1:27017/festival_test";
process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";
process.env.CLIENT_URL = "https://festival.example.test";

const calls = { connect: 0, migrate: 0, settings: 0, indexes: 0 };
const databasePath = require.resolve("../src/config/database");
const migrationPath = require.resolve("../src/services/eventMigrationService");
const settingsPath = require.resolve("../src/services/settingsService");
const task2Models = [
  require("../src/models/EventEntry"),
  require("../src/models/Team"),
  require("../src/models/TeamInvitation"),
  require("../src/models/Notification"),
];

require(databasePath);
require(migrationPath);
require(settingsPath);

require.cache[databasePath].exports = async () => {
  calls.connect += 1;
  await new Promise((resolve) => setTimeout(resolve, 20));
  mongoose.connection.readyState = 1;
};
require.cache[migrationPath].exports = async () => {
  calls.migrate += 1;
};
require.cache[settingsPath].exports.ensureDefaultSettings = async () => {
  calls.settings += 1;
};
for (const model of task2Models) {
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
    assert.deepEqual(calls, { connect: 1, migrate: 1, settings: 1, indexes: 4 });
  } finally {
    mongoose.connection.readyState = 0;
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
