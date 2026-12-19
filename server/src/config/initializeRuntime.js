const { validateEnv } = require("./env");
const connectDatabase = require("./database");
const migrateLegacyEvents = require("../services/eventMigrationService");
const { ensureDefaultSettings } = require("../services/settingsService");
const EventEntry = require("../models/EventEntry");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const TeamInvitation = require("../models/TeamInvitation");

let initializationPromise;

function initializeRuntime() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      validateEnv();
      await connectDatabase();
      await migrateLegacyEvents();
      await Promise.all([
        EventEntry.init(),
        Team.init(),
        TeamInvitation.init(),
        Notification.init(),
      ]);
      await ensureDefaultSettings();
    })().catch((error) => {
      initializationPromise = undefined;
      throw error;
    });
  }
  return initializationPromise;
}

module.exports = initializeRuntime;
