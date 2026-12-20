const mongoose = require("mongoose");
const Event = require("../models/Event");
const Venue = require("../models/Venue");
const ApiError = require("../utils/ApiError");

const writableFields = ["code", "name", "seatCount"];

function assertId(value) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, "Venue ID is invalid");
  }
}

function validateInput(input, { allowEmpty = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }

  const unexpected = Object.keys(input).find(
    (field) => !writableFields.includes(field),
  );
  if (unexpected) {
    throw new ApiError(400, `Unsupported venue field: ${unexpected}`);
  }
  if (!allowEmpty && Object.keys(input).length === 0) {
    throw new ApiError(400, "Provide venue code, name, or seat count");
  }

  const values = {};
  if (Object.prototype.hasOwnProperty.call(input, "code")) {
    if (
      typeof input.code !== "string" ||
      input.code.trim().length < 2 ||
      input.code.trim().length > 32 ||
      !/^[A-Za-z0-9-]+$/.test(input.code.trim())
    ) {
      throw new ApiError(
        400,
        "Venue code must be 2-32 characters using letters, numbers, or hyphens",
      );
    }
    values.code = input.code.trim().toUpperCase();
  }
  if (Object.prototype.hasOwnProperty.call(input, "name")) {
    if (
      typeof input.name !== "string" ||
      input.name.trim().length < 2 ||
      input.name.trim().length > 120
    ) {
      throw new ApiError(400, "Venue name must be between 2 and 120 characters");
    }
    values.name = input.name.trim();
  }
  if (Object.prototype.hasOwnProperty.call(input, "seatCount")) {
    if (!Number.isInteger(input.seatCount) || input.seatCount < 1) {
      throw new ApiError(400, "Venue seat count must be a positive whole number");
    }
    values.seatCount = input.seatCount;
  }
  return values;
}

async function createVenue(input) {
  const values = validateInput(input);
  try {
    return await Venue.create(values);
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "A venue with this code already exists");
    }
    throw error;
  }
}

async function listVenues(user) {
  const filter = user.role === "admin" ? {} : { status: "active" };
  return Venue.find(filter).sort({ code: 1 });
}

async function getVenue(id, user) {
  assertId(id);
  const venue = await Venue.findById(id);
  if (!venue) throw new ApiError(404, "Venue was not found");
  if (user.role !== "admin" && venue.status !== "active") {
    throw new ApiError(404, "Venue was not found");
  }
  return venue;
}

async function updateVenue(id, input) {
  assertId(id);
  const values = validateInput(input);

  try {
    return await mongoose.connection.transaction(async (session) => {
      const current = await Venue.findById(id)
        .select("+allocationLockVersion")
        .session(session);
      if (!current) throw new ApiError(404, "Venue was not found");

      const nextSeatCount = values.seatCount ?? current.seatCount;
      if (nextSeatCount < current.seatCount) {
        const allocatedEvents = await Event.find({
          venueRef: current._id,
          programState: "scheduled",
          status: { $ne: "cancelled" },
        })
          .select("eventCode title format capacity")
          .session(session);
        const blockingEvents = allocatedEvents
          .map((event) => ({
            eventCode: event.eventCode,
            requiredSeats:
              event.format === "Competition" ? event.capacity * 4 : event.capacity,
          }))
          .filter(({ requiredSeats }) => requiredSeats > nextSeatCount);

        if (blockingEvents.length) {
          const requirements = blockingEvents
            .map(({ eventCode, requiredSeats }) => `${eventCode} requires ${requiredSeats}`)
            .join(", ");
          throw new ApiError(
            409,
            `Seat count cannot be reduced to ${nextSeatCount}; allocated event capacity would be invalid (${requirements})`,
          );
        }
      }

      const updated = await Venue.findOneAndUpdate(
        {
          _id: current._id,
          allocationLockVersion: current.allocationLockVersion || 0,
        },
        {
          $set: values,
          $inc: { allocationLockVersion: 1 },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );
      if (!updated) {
        throw new ApiError(409, "Venue changed concurrently; reload and retry");
      }
      return updated;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "A venue with this code already exists");
    }
    throw error;
  }
}

module.exports = {
  createVenue,
  getVenue,
  listVenues,
  updateVenue,
};
