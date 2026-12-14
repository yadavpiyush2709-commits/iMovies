const crypto = require("crypto");
const mongoose = require("mongoose");
const CinemaDirectoryAttraction = require("../models/CinemaDirectoryAttraction");
const CinemaDirectoryMovie = require("../models/CinemaDirectoryMovie");
const CinemaDirectoryShowtime = require("../models/CinemaDirectoryShowtime");
const CinemaDirectoryVenue = require("../models/CinemaDirectoryVenue");

const ADMIN_SOURCE_ID = "admin-entered-v1";
const ADMIN_SOURCE_LABEL = "Admin-entered; verification pending.";

function apiError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function forwardMutationError(next, error, duplicateMessage) {
  if (error?.code === 11000) {
    return next(apiError(duplicateMessage, 409));
  }
  return next(error);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw apiError("Request body must be an object.");
  }
}

function assertKeys(body, allowedKeys) {
  const unknown = Object.keys(body).filter((key) => !allowedKeys.includes(key));
  if (unknown.length) throw apiError(`Unsupported field: ${unknown[0]}.`);
}

function requiredText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw apiError(`${label} is required and must be ${maxLength} characters or fewer.`);
  }
  return value.trim();
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function cleanVenueFields(body, { partial = false } = {}) {
  const allowed = [
    "slug", "name", "venueType", "area", "addressLine", "city", "state",
    "postalCode", "images", "location",
  ];
  assertKeys(body, allowed);
  const output = {};
  const textFields = {
    name: 180,
    area: 120,
    addressLine: 400,
    city: 80,
    state: 80,
  };
  for (const [field, maxLength] of Object.entries(textFields)) {
    if (body[field] === undefined && partial) continue;
    output[field] = requiredText(body[field], field, maxLength);
  }
  if (body.slug !== undefined || !partial) {
    output.slug = requiredText(body.slug, "slug", 120).toLowerCase();
    if (!/^[a-z0-9-]+$/.test(output.slug)) throw apiError("Venue slug may use lowercase letters, digits and hyphens only.");
  }
  if (body.venueType !== undefined || !partial) {
    if (!["cinema", "entertainment"].includes(body.venueType)) {
      throw apiError("Venue type must be cinema or entertainment.");
    }
    output.venueType = body.venueType;
  }
  if (body.postalCode !== undefined || !partial) {
    if (typeof body.postalCode !== "string" || !/^\d{6}$/.test(body.postalCode)) {
      throw apiError("PIN code must contain six digits.");
    }
    output.postalCode = body.postalCode;
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.length > 8) {
      throw apiError("Provide up to eight image URLs.");
    }
    output.images = body.images.map((image) => {
      if (typeof image !== "string" || image.length > 2048) throw apiError("Image URL is invalid.");
      let url;
      try {
        url = new URL(image);
      } catch {
        throw apiError("Image URL is invalid.");
      }
      if (!["http:", "https:"].includes(url.protocol)) throw apiError("Image URL must use HTTP or HTTPS.");
      return url.toString();
    });
  }
  if (body.location !== undefined) {
    if (!body.location || typeof body.location !== "object" || Array.isArray(body.location)) {
      throw apiError("Location must include latitude and longitude.");
    }
    assertKeys(body.location, ["latitude", "longitude"]);
    const { latitude, longitude } = body.location;
    const latitudeMissing = latitude === null || latitude === undefined || latitude === "";
    const longitudeMissing = longitude === null || longitude === undefined || longitude === "";
    if (latitudeMissing && longitudeMissing) {
      output.location = { latitude: null, longitude: null };
    } else {
      if (latitudeMissing || longitudeMissing) {
        throw apiError("Provide both latitude and longitude, or leave both blank.");
      }
      const lat = Number(latitude);
      const lon = Number(longitude);
      if (
        !Number.isFinite(lat) || !Number.isFinite(lon) ||
        lat < -90 || lat > 90 || lon < -180 || lon > 180
      ) {
        throw apiError("Latitude and longitude are invalid.");
      }
      output.location = { latitude: lat, longitude: lon };
    }
  }
  return output;
}

function venueDuplicateFilter(fields, excludedId) {
  return {
    ...(excludedId ? { _id: { $ne: excludedId } } : {}),
    name: new RegExp(`^${escapeRegex(fields.name)}$`, "i"),
    city: new RegExp(`^${escapeRegex(fields.city)}$`, "i"),
    addressLine: new RegExp(`^${escapeRegex(fields.addressLine)}$`, "i"),
    postalCode: fields.postalCode,
  };
}

function validId(value, label) {
  if (!mongoose.isValidObjectId(value)) throw apiError(`${label} ID is invalid.`);
  return value;
}

function cleanShowtimeFields(body, { partial = false } = {}) {
  const allowed = [
    "venueId", "targetType", "targetId", "scheduleDate", "timeOfDay",
    "language", "format", "displayFormat", "screeningTechnology",
  ];
  assertKeys(body, allowed);
  const output = {};
  if (!partial || body.venueId !== undefined) output.venueId = validId(body.venueId, "Venue");
  if (!partial || body.targetType !== undefined) {
    if (!["movie", "attraction"].includes(body.targetType)) {
      throw apiError("Showtime target type must be movie or attraction.");
    }
    output.targetType = body.targetType;
  }
  if (!partial || body.targetId !== undefined) output.targetId = validId(body.targetId, "Target");
  if (!partial || body.scheduleDate !== undefined) {
    if (!validDate(body.scheduleDate)) throw apiError("Schedule date must be a valid YYYY-MM-DD date.");
    output.scheduleDate = body.scheduleDate;
  }
  if (!partial || body.timeOfDay !== undefined) {
    if (typeof body.timeOfDay !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(body.timeOfDay)) {
      throw apiError("Showtime must use 24-hour HH:mm.");
    }
    output.timeOfDay = body.timeOfDay;
    const [hour, minute] = body.timeOfDay.split(":").map(Number);
    output.timeMinutes = hour * 60 + minute;
    output.suppliedTimeText = body.timeOfDay;
  }
  for (const [field, maxLength] of [["language", 50], ["format", 50], ["displayFormat", 120]]) {
    if (!partial || body[field] !== undefined) {
      output[field] = requiredText(body[field], field, maxLength);
    }
  }
  if (partial && body.format !== undefined && body.displayFormat === undefined) {
    output.displayFormat = output.format;
  }
  if (body.screeningTechnology !== undefined) {
    if (!Array.isArray(body.screeningTechnology) || body.screeningTechnology.length > 10) {
      throw apiError("Provide up to ten screening technology labels.");
    }
    output.screeningTechnology = body.screeningTechnology.map((item) =>
      requiredText(item, "Screening technology", 80));
  } else if (!partial) {
    output.screeningTechnology = [];
  }
  return output;
}

function showtimeRecordKey(showtime, targetId) {
  const identity = [
    showtime.venue,
    showtime.targetType,
    targetId,
    showtime.scheduleDate,
    showtime.timeOfDay,
    showtime.language.toLowerCase(),
    showtime.format.toLowerCase(),
    [...(showtime.screeningTechnology || [])].map((item) => item.toLowerCase()).sort().join("|"),
  ].join(":");
  return `admin:${crypto.createHash("sha256").update(identity).digest("hex")}`;
}

exports.listDirectoryVenues = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.includeInactive !== "true") filter.isActive = true;
    const venues = await CinemaDirectoryVenue.find(filter).sort({ city: 1, area: 1, name: 1 });
    return res.json({ success: true, count: venues.length, venues });
  } catch (error) {
    return next(error);
  }
};

exports.createDirectoryVenue = async (req, res, next) => {
  try {
    requireObject(req.body);
    const fields = cleanVenueFields(req.body);
    const duplicate = await CinemaDirectoryVenue.exists({
      $or: [
        { slug: fields.slug },
        venueDuplicateFilter(fields),
      ],
    });
    if (duplicate) throw apiError("A directory venue with this slug already exists.", 409);
    const venue = await CinemaDirectoryVenue.create({
      ...fields,
      country: "India",
      verificationStatus: "unverified",
      sourceDatasetId: ADMIN_SOURCE_ID,
      sourceLabel: ADMIN_SOURCE_LABEL,
      isActive: true,
    });
    return res.status(201).json({
      success: true,
      venue,
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return forwardMutationError(next, error, "A directory venue with the same identity already exists.");
  }
};

exports.updateDirectoryVenue = async (req, res, next) => {
  try {
    requireObject(req.body);
    if (!Object.keys(req.body).length) throw apiError("Provide at least one venue field to update.");
    assertKeys(req.body, [
      "name", "area", "addressLine", "city", "state", "postalCode", "images", "location",
    ]);
    const fields = cleanVenueFields(req.body, { partial: true });
    const venueId = validId(req.params.venueId, "Venue");
    const current = await CinemaDirectoryVenue.findOne({ _id: venueId, isActive: true });
    if (!current) throw apiError("Directory venue not found.", 404);
    const resultingVenue = { ...current.toObject(), ...fields };
    if (await CinemaDirectoryVenue.exists(venueDuplicateFilter(resultingVenue, venueId))) {
      throw apiError("A directory venue with the same name and address already exists.", 409);
    }
    const venue = await CinemaDirectoryVenue.findOneAndUpdate(
      { _id: venueId, isActive: true },
      { $set: fields },
      { new: true, runValidators: true },
    );
    if (!venue) throw apiError("Directory venue not found.", 404);
    return res.json({ success: true, venue, verificationStatus: "unverified", bookable: false });
  } catch (error) {
    return forwardMutationError(next, error, "A directory venue with the same identity already exists.");
  }
};

exports.setDirectoryVenueStatus = async (req, res, next) => {
  try {
    requireObject(req.body);
    assertKeys(req.body, ["isActive"]);
    if (typeof req.body.isActive !== "boolean") throw apiError("isActive must be a boolean.");
    const venue = await CinemaDirectoryVenue.findByIdAndUpdate(
      validId(req.params.venueId, "Venue"),
      { $set: { isActive: req.body.isActive } },
      { new: true, runValidators: true },
    );
    if (!venue) throw apiError("Directory venue not found.", 404);
    return res.json({ success: true, venue });
  } catch (error) {
    return next(error);
  }
};

exports.listDirectoryShowtimes = async (req, res, next) => {
  try {
    const filter = req.query.includeCancelled === "true"
      ? {}
      : { status: "listed" };
    if (req.query.venueId) filter.venue = validId(req.query.venueId, "Venue");
    const showtimes = await CinemaDirectoryShowtime.find(filter)
      .populate("venue")
      .populate("movie")
      .populate("attraction")
      .sort({ scheduleDate: 1, timeMinutes: 1 });
    return res.json({ success: true, count: showtimes.length, showtimes });
  } catch (error) {
    return next(error);
  }
};

exports.createDirectoryShowtime = async (req, res, next) => {
  try {
    requireObject(req.body);
    const fields = cleanShowtimeFields(req.body);
    const venue = await CinemaDirectoryVenue.findOne({
      _id: fields.venueId,
      isActive: true,
      verificationStatus: "unverified",
    });
    if (!venue) throw apiError("Active unverified directory venue not found.", 404);
    const Target = fields.targetType === "movie"
      ? CinemaDirectoryMovie
      : CinemaDirectoryAttraction;
    const target = await Target.findOne({
      _id: fields.targetId,
      isActive: true,
      verificationStatus: "unverified",
    });
    if (!target) throw apiError("Active unverified directory showtime target not found.", 404);

    const candidate = {
      ...fields,
      venue: venue._id,
      targetType: fields.targetType,
      movie: fields.targetType === "movie" ? target._id : null,
      attraction: fields.targetType === "attraction" ? target._id : null,
      timezone: "Asia/Kolkata",
      verificationStatus: "unverified",
      sourceDatasetId: ADMIN_SOURCE_ID,
      status: "listed",
    };
    candidate.recordKey = showtimeRecordKey(candidate, target._id);
    if (await CinemaDirectoryShowtime.exists({ recordKey: candidate.recordKey })) {
      throw apiError("This directory showtime already exists.", 409);
    }
    const showtime = await CinemaDirectoryShowtime.create(candidate);
    await showtime.populate(["venue", "movie", "attraction"]);
    return res.status(201).json({
      success: true,
      showtime,
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return forwardMutationError(next, error, "A directory schedule entry already exists.");
  }
};

exports.updateDirectoryShowtime = async (req, res, next) => {
  try {
    requireObject(req.body);
    if (!Object.keys(req.body).length) throw apiError("Provide at least one schedule field to update.");
    assertKeys(req.body, [
      "scheduleDate", "timeOfDay", "language", "format", "displayFormat",
      "screeningTechnology",
    ]);
    const fields = cleanShowtimeFields(req.body, { partial: true });
    const showtime = await CinemaDirectoryShowtime.findById(
      validId(req.params.showtimeId, "Showtime"),
    );
    if (!showtime) throw apiError("Directory showtime not found.", 404);
    const targetId = showtime.targetType === "movie" ? showtime.movie : showtime.attraction;
    Object.assign(showtime, fields);
    showtime.recordKey = showtimeRecordKey(showtime, targetId);
    const duplicate = await CinemaDirectoryShowtime.exists({
      _id: { $ne: showtime._id },
      recordKey: showtime.recordKey,
    });
    if (duplicate) throw apiError("The updated directory showtime duplicates an existing record.", 409);
    await showtime.save();
    await showtime.populate(["venue", "movie", "attraction"]);
    return res.json({
      success: true,
      showtime,
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return forwardMutationError(next, error, "A directory schedule entry already exists.");
  }
};

exports.cancelDirectoryShowtime = async (req, res, next) => {
  try {
    const showtime = await CinemaDirectoryShowtime.findByIdAndUpdate(
      validId(req.params.showtimeId, "Showtime"),
      { $set: { status: "cancelled" } },
      { new: true },
    );
    if (!showtime) throw apiError("Directory showtime not found.", 404);
    return res.json({ success: true, showtime, bookable: false });
  } catch (error) {
    return next(error);
  }
};
