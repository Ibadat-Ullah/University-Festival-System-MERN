const { validateEnv } = require("./env");
const connectDatabase = require("./database");
const migrateLegacyEvents = require("../services/eventMigrationService");
const { ensureDefaultSettings } = require("../services/settingsService");

let initializationPromise;

function initializeRuntime() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      validateEnv();
      await connectDatabase();
      await migrateLegacyEvents();
      await ensureDefaultSettings();
    })().catch((error) => {
      initializationPromise = undefined;
      throw error;
    });
  }
  return initializationPromise;
}

module.exports = initializeRuntime;
