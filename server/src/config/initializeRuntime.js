const { validateEnv } = require("./env");
const connectDatabase = require("./database");
const migrateLegacyEvents = require("../services/eventMigrationService");
const { ensureDefaultSettings } = require("../services/settingsService");
const AttendanceRecord = require("../models/AttendanceRecord");
const EventEntry = require("../models/EventEntry");
const EventSessionAllocation = require("../models/EventSessionAllocation");
const AuditRecord = require("../models/AuditRecord");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const PaymentSubmission = require("../models/PaymentSubmission");
const PaymentVerification = require("../models/PaymentVerification");
const RefundEntitlement = require("../models/RefundEntitlement");
const RefundInstallment = require("../models/RefundInstallment");
const Team = require("../models/Team");
const TeamInvitation = require("../models/TeamInvitation");
const Venue = require("../models/Venue");
const ensureInvoicesForConfirmedEntries = require("../services/invoiceMigrationService");
const auditService = require("../services/auditService");

let initializationPromise;

function initializeRuntime() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      validateEnv();
      await connectDatabase();
      await migrateLegacyEvents();
      await Promise.all([
        AttendanceRecord.init(),
        EventEntry.init(),
        EventSessionAllocation.init(),
        AuditRecord.init(),
        Invoice.init(),
        Team.init(),
        TeamInvitation.init(),
        Notification.init(),
        PaymentSubmission.init(),
        PaymentVerification.init(),
        RefundEntitlement.init(),
        RefundInstallment.init(),
        Venue.init(),
      ]);
      await ensureInvoicesForConfirmedEntries();
      await auditService.ensureAllocationAuditRecords();
      await ensureDefaultSettings();
    })().catch((error) => {
      initializationPromise = undefined;
      throw error;
    });
  }
  return initializationPromise;
}

module.exports = initializeRuntime;
