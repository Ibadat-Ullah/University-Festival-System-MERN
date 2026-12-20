const mongoose = require("mongoose");
const AuditRecord = require("../models/AuditRecord");
const EventSessionAllocation = require("../models/EventSessionAllocation");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");

const auditActions = AuditRecord.schema.path("action").enumValues;

function idOf(value) {
  return String(value?._id ?? value);
}

function assertAdmin(user) {
  if (!user || user.role !== "admin") {
    throw new ApiError(403, "Only administrators can access audit history");
  }
}

function allocationSnapshot(allocation) {
  if (!allocation) return null;
  return {
    version: allocation.version,
    venue: {
      id: idOf(allocation.venue),
      code: allocation.venueCode,
      name: allocation.venueName,
      seatCount: allocation.venueSeatCountSnapshot,
    },
    eventFormat: allocation.eventFormat,
    eventCapacity: allocation.eventCapacitySnapshot,
    programDay: allocation.programDay,
    sessionStartsAt: allocation.sessionStartsAt,
    sessionEndsAt: allocation.sessionEndsAt,
    timezone: allocation.timezone,
  };
}

async function ensureAllocationAuditRecords() {
  const allocations = await EventSessionAllocation.find({})
    .sort({ event: 1, version: 1 })
    .lean();
  if (!allocations.length) return { created: 0 };

  const allocationIds = allocations.map(({ _id }) => _id);
  const existing = await AuditRecord.find({
    relatedModel: "EventSessionAllocation",
    relatedRecord: { $in: allocationIds },
  })
    .select("relatedRecord")
    .lean();
  const existingIds = new Set(existing.map(({ relatedRecord }) => idOf(relatedRecord)));
  const byVersion = new Map(
    allocations.map((allocation) => [
      `${idOf(allocation.event)}:${allocation.version}`,
      allocation,
    ]),
  );
  let created = 0;

  for (const allocation of allocations) {
    if (existingIds.has(idOf(allocation._id))) continue;
    const previous =
      allocation.version > 1
        ? byVersion.get(`${idOf(allocation.event)}:${allocation.version - 1}`)
        : null;
    if (allocation.version > 1 && !previous) {
      throw new ApiError(
        409,
        `Allocation history for event ${allocation.eventCode} is missing version ${allocation.version - 1}`,
      );
    }
    const document = {
      event: allocation.event,
      eventCode: allocation.eventCode,
      action: allocation.version === 1 ? "allocation_created" : "allocation_moved",
      actorType: "user",
      actor: allocation.changedBy,
      festivalAt: allocation.festivalAt,
      relatedModel: "EventSessionAllocation",
      relatedRecord: allocation._id,
      before: allocationSnapshot(previous),
      after: allocationSnapshot(allocation),
      idempotencyKey: `event-allocation:${idOf(allocation.event)}:${allocation.version}`,
    };
    try {
      await AuditRecord.create(document);
      created += 1;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const duplicate = await AuditRecord.exists({
        idempotencyKey: document.idempotencyKey,
      });
      if (!duplicate) throw error;
    }
  }
  return { created };
}

function pagination(query) {
  const rawPage = query.page ?? "1";
  const rawLimit = query.limit ?? "50";
  if (!/^\d+$/.test(String(rawPage)) || !/^\d+$/.test(String(rawLimit))) {
    throw new ApiError(400, "Page and limit must be positive whole numbers");
  }
  const page = Number(rawPage);
  const requestedLimit = Number(rawLimit);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(requestedLimit) ||
    requestedLimit < 1
  ) {
    throw new ApiError(400, "Page and limit must be positive whole numbers");
  }
  const limit = Math.min(requestedLimit, 100);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) throw new ApiError(400, "Page is too large");
  return { page, limit, skip };
}

async function listAuditRecords(query = {}, user) {
  assertAdmin(user);
  let eventId;
  if (query.eventId !== undefined && query.eventId !== "") {
    if (typeof query.eventId !== "string" || !mongoose.isValidObjectId(query.eventId)) {
      throw new ApiError(400, "Event ID is invalid");
    }
    eventId = query.eventId;
  }
  let action;
  if (query.action !== undefined && query.action !== "") {
    if (typeof query.action !== "string" || !auditActions.includes(query.action)) {
      throw new ApiError(400, "Audit action filter is invalid");
    }
    action = query.action;
  }
  const pageInfo = pagination(query);
  const filter = {
    ...(eventId ? { event: eventId } : {}),
    ...(action ? { action } : {}),
  };
  const [records, total] = await Promise.all([
    AuditRecord.find(filter)
      .sort({ festivalAt: -1, _id: -1 })
      .skip(pageInfo.skip)
      .limit(pageInfo.limit),
    AuditRecord.countDocuments(filter),
  ]);
  const actorIds = [
    ...new Set(
      records
        .filter(({ actorType, actor }) => actorType === "user" && actor)
        .map(({ actor }) => idOf(actor)),
    ),
  ];
  const actors = actorIds.length
    ? await User.find({ _id: { $in: actorIds } }).select("_id name email")
    : [];
  const actorsById = new Map(actors.map((actor) => [idOf(actor), actor]));

  return {
    records: records.map((record) => {
      const actor =
        record.actorType === "system"
          ? { type: "system", name: "System" }
          : {
              type: "user",
              id: record.actor ? idOf(record.actor) : null,
              name: actorsById.get(idOf(record.actor))?.name || "Former user",
              email: actorsById.get(idOf(record.actor))?.email || null,
            };
      return {
        id: idOf(record),
        event: record.event
          ? { id: idOf(record.event), eventCode: record.eventCode }
          : null,
        action: record.action,
        actor,
        festivalAt: record.festivalAt,
        relatedModel: record.relatedModel,
        relatedRecord: idOf(record.relatedRecord),
        before: record.before,
        after: record.after,
      };
    }),
    actions: auditActions,
    filters: { eventId: eventId || null, action: action || null },
    pagination: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit),
    },
  };
}

module.exports = {
  ensureAllocationAuditRecords,
  listAuditRecords,
};
