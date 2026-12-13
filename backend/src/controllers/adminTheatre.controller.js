const mongoose = require("mongoose");

const Movie = require("../models/Movie");
const Booking = require("../models/Booking");
const Screen = require("../models/Screen");
const Seat = require("../models/Seat");
const Show = require("../models/Show");
const ShowSeat = require("../models/ShowSeat");
const Theatre = require("../models/Theatre");
const { getMovieDetails } = require("../services/tmdb.service");
const {
  withScreenScheduleLock,
  assertNoShowConflict,
} = require("../services/screenSchedule.service");

const SCREEN_TYPES = ["standard", "imax", "4dx", "dolby_cinema", "other"];
const SEAT_TYPES = ["regular", "premium", "recliner"];
const SHOW_FORMATS = ["2D", "3D", "IMAX", "4DX", "Other"];
const MAX_SEATS_PER_SCREEN = 2500;

function apiError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function theatreDuplicateFilter(theatre, excludedId) {
  return {
    ...(excludedId ? { _id: { $ne: excludedId } } : {}),
    name: new RegExp(`^${escapeRegex(theatre.name)}$`, "i"),
    "address.street": new RegExp(`^${escapeRegex(theatre.address.street)}$`, "i"),
    "address.city": new RegExp(`^${escapeRegex(theatre.address.city)}$`, "i"),
    "address.postalCode": theatre.address.postalCode,
  };
}

async function assertTheatreIsUnique(theatre, excludedId) {
  if (await Theatre.exists(theatreDuplicateFilter(theatre, excludedId))) {
    throw apiError("A theatre with the same name and address already exists.", 409);
  }
}

function assertObjectId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw apiError(`Invalid ${label} ID.`);
  }
}

function requiredText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw apiError(`${label} is required and must be ${maxLength} characters or fewer.`);
  }
  return value.trim();
}

function optionalText(value, label, maxLength) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length > maxLength) {
    throw apiError(`${label} must be ${maxLength} characters or fewer.`);
  }
  return value.trim();
}

function normalizeImages(images) {
  if (!Array.isArray(images) || images.length > 8) {
    throw apiError("Provide up to eight theatre image URLs.");
  }
  return images.map((image) => {
    if (typeof image !== "string") throw apiError("Theatre image URLs must be text values.");
    let url;
    try {
      url = new URL(image.trim());
    } catch {
      throw apiError("Each theatre image must be a valid HTTP or HTTPS URL.");
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      throw apiError("Each theatre image must be a valid HTTP or HTTPS URL.");
    }
    return url.toString();
  });
}

function normalizeFacilities(facilities) {
  if (!Array.isArray(facilities) || facilities.length > 30) {
    throw apiError("Provide up to thirty theatre facilities.");
  }
  return facilities.map((facility) => requiredText(facility, "Facility", 80));
}

function normalizeLocation(location) {
  if (!location || typeof location !== "object" || Array.isArray(location)) {
    throw apiError("Location must include latitude and longitude.");
  }
  const latitude = location.latitude === "" || location.latitude === null
    ? null
    : Number(location.latitude);
  const longitude = location.longitude === "" || location.longitude === null
    ? null
    : Number(location.longitude);
  if (latitude === null && longitude === null) return { latitude: null, longitude: null };
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw apiError("Provide valid latitude and longitude values together.");
  }
  return { latitude, longitude };
}

function normalizeTheatrePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw apiError("Theatre details must be provided.");
  }
  const { address } = body;
  if (!address || typeof address !== "object" || Array.isArray(address)) {
    throw apiError("A complete theatre address is required.");
  }
  const phone = requiredText(body.contactPhone, "Contact phone", 30);
  if (!/^[+\d() .-]{7,30}$/.test(phone)) {
    throw apiError("Provide a valid theatre contact phone number.");
  }
  const contactEmail = optionalText(body.contactEmail, "Contact email", 254) || "";
  if (contactEmail && !/^\S+@\S+\.\S+$/.test(contactEmail)) {
    throw apiError("Provide a valid theatre contact email address.");
  }
  const postalCode = requiredText(address.postalCode, "PIN code", 6);
  if (!/^\d{6}$/.test(postalCode)) throw apiError("Indian PIN code must contain six digits.");

  return {
    name: requiredText(body.name, "Theatre name", 150),
    description: optionalText(body.description, "Description", 2000) || "",
    address: {
      street: requiredText(address.street, "Street address", 300),
      area: optionalText(address.area, "Area", 100) || "",
      city: requiredText(address.city, "City", 80),
      state: requiredText(address.state, "State", 80),
      postalCode,
      country: "India",
    },
    contactPhone: phone,
    contactEmail: contactEmail.toLowerCase(),
    facilities: normalizeFacilities(body.facilities ?? []),
    images: normalizeImages(body.images ?? []),
    location: normalizeLocation(body.location ?? { latitude: null, longitude: null }),
  };
}

function validateSeatLayout(seats) {
  if (!Array.isArray(seats) || seats.length < 1 || seats.length > MAX_SEATS_PER_SCREEN) {
    throw apiError(`Seat layout must contain between 1 and ${MAX_SEATS_PER_SCREEN} seats.`);
  }

  const seen = new Set();
  const seenSeatCodes = new Set();
  const rows = new Set();
  let seatsPerRow = 0;
  const countsByRow = new Map();
  const normalized = seats.map((seat) => {
    const rowLabel = typeof seat?.rowLabel === "string"
      ? seat.rowLabel.trim().toUpperCase()
      : "";
    const seatNumber = seat?.seatNumber;
    const seatType = seat?.seatType;
    if (!/^[A-Z0-9]{1,5}$/.test(rowLabel)) {
      throw apiError("Each seat must have a valid row label.");
    }
    if (!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > 100) {
      throw apiError("Seat numbers must be whole numbers from 1 to 100.");
    }
    if (!SEAT_TYPES.includes(seatType)) {
      throw apiError("Each seat must use a supported seat category.");
    }
    const identity = `${rowLabel}:${seatNumber}`;
    if (seen.has(identity)) throw apiError(`Seat ${rowLabel}${seatNumber} is duplicated.`);
    const seatCode = `${rowLabel}${seatNumber}`;
    if (seenSeatCodes.has(seatCode)) throw apiError(`Seat code ${seatCode} is duplicated.`);
    seen.add(identity);
    seenSeatCodes.add(seatCode);
    rows.add(rowLabel);
    countsByRow.set(rowLabel, (countsByRow.get(rowLabel) || 0) + 1);
    seatsPerRow = Math.max(seatsPerRow, seatNumber);
    return {
      rowLabel,
      seatNumber,
      seatCode,
      seatType,
      isActive: true,
    };
  });
  if (rows.size > 100) throw apiError("A screen cannot have more than 100 rows.");
  if ([...countsByRow.values()].some((count) => count > 100)) {
    throw apiError("A screen row cannot contain more than 100 seats.");
  }

  return { seats: normalized, totalRows: rows.size, seatsPerRow };
}

function normalizeSchedule(body) {
  const startTime = new Date(body.startTime);
  const endTime = new Date(body.endTime);
  if (
    Number.isNaN(startTime.getTime()) ||
    Number.isNaN(endTime.getTime()) ||
    endTime <= startTime
  ) {
    throw apiError("Provide valid show start and end times.");
  }
  if (startTime <= new Date()) {
    throw apiError("Show must be scheduled for a future time.");
  }

  const seatPricing = body.seatPricing;
  if (!seatPricing || typeof seatPricing !== "object" || Array.isArray(seatPricing)) {
    throw apiError("Ticket prices for each seat category are required.");
  }
  const pricing = {};
  for (const seatType of SEAT_TYPES) {
    const amount = seatPricing[seatType];
    if (
      typeof amount !== "number" ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 100000
    ) {
      throw apiError(`Provide a valid ${seatType} ticket price.`);
    }
    pricing[seatType] = amount;
  }

  const format = body.format;
  if (!SHOW_FORMATS.includes(format)) throw apiError("Choose a supported show format.");
  return {
    startTime,
    endTime,
    seatPricing: pricing,
    format,
    language: requiredText(body.language, "Language", 50),
  };
}

async function getActiveVerifiedTheatreAndScreen(theatreId, screenId) {
  assertObjectId(theatreId, "theatre");
  assertObjectId(screenId, "screen");
  const theatre = await Theatre.findOne({
    _id: theatreId,
    approvalStatus: "approved",
    isActive: true,
  });
  if (!theatre) throw apiError("Verified active theatre not found.", 404);

  const screen = await Screen.findOne({
    _id: screenId,
    theatre: theatre._id,
    isActive: true,
  });
  if (!screen) throw apiError("Active screen not found in this theatre.", 404);
  const seatCount = await Seat.countDocuments({ screen: screen._id, isActive: true });
  if (seatCount === 0) {
    throw apiError("Configure actual seats for this screen before scheduling shows.", 409);
  }
  return { theatre, screen };
}

async function hasActiveShowBookings(showId) {
  const now = new Date();
  const [reservedSeat, activeBooking] = await Promise.all([
    ShowSeat.exists({
      show: showId,
      $or: [
        { status: "booked" },
        { status: "locked", lockExpiresAt: { $gt: now } },
      ],
    }),
    Booking.exists({
      show: showId,
      $or: [
        { bookingStatus: "confirmed" },
        { paymentStatus: "paid" },
        { bookingStatus: "pending", expiresAt: { $gt: now } },
      ],
    }),
  ]);
  return Boolean(reservedSeat || activeBooking);
}

async function getTmdbMovieRecord(tmdbMovieId, userId) {
  if (typeof tmdbMovieId !== "string" || !/^[1-9]\d{0,14}$/.test(tmdbMovieId)) {
    throw apiError("Choose a valid TMDB movie ID.", 400);
  }
  let details;
  try {
    details = await getMovieDetails(tmdbMovieId);
  } catch (error) {
    error.statusCode = error.statusCode || 502;
    throw error;
  }

  const releaseDate = /^\d{4}-\d{2}-\d{2}$/.test(details?.releaseDate || "")
    ? new Date(`${details.releaseDate}T00:00:00.000Z`)
    : null;
  if (
    details?.tmdbId !== tmdbMovieId ||
    !details.title?.trim() ||
    !details.overview?.trim() ||
    !Number.isInteger(details.runtimeMinutes) ||
    details.runtimeMinutes < 1 ||
    !releaseDate ||
    Number.isNaN(releaseDate.getTime())
  ) {
    throw apiError(
      "TMDB does not provide the required title, overview, runtime and release date for this movie.",
      422,
    );
  }

  const movieData = {
    tmdbId: details.tmdbId,
    title: details.title.trim(),
    description: details.overview.trim(),
    poster: details.poster || "",
    backdrop: details.backdrop || "",
    trailerUrl: details.trailers?.find((trailer) => trailer.official)?.url ||
      details.trailers?.[0]?.url ||
      "",
    genres: Array.isArray(details.genres) ? details.genres : [],
    durationMinutes: details.runtimeMinutes,
    releaseDate,
    certification: "Not Rated",
    languages: details.originalLanguage ? [details.originalLanguage] : [],
    cast: Array.isArray(details.cast)
      ? details.cast.map(({ name, character }) => ({ name, character }))
      : [],
    director: details.director || "",
  };

  try {
    return await Movie.findOneAndUpdate(
      { tmdbId: details.tmdbId },
      {
        $set: movieData,
        $setOnInsert: { createdBy: userId },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await Movie.findOne({ tmdbId: details.tmdbId });
    if (!existing) throw error;
    return existing;
  }
}

exports.listTheatres = async (_req, res, next) => {
  try {
    const theatres = await Theatre.find().sort({ "address.city": 1, name: 1 });
    return res.json({ success: true, count: theatres.length, theatres });
  } catch (error) {
    return next(error);
  }
};

exports.createTheatre = async (req, res, next) => {
  try {
    const theatreData = normalizeTheatrePayload(req.body);
    await assertTheatreIsUnique(theatreData);
    const theatre = await Theatre.create({
      ...theatreData,
      owner: req.user.id,
      approvalStatus: "pending",
      isActive: true,
    });
    return res.status(201).json({
      success: true,
      message: "Theatre added as pending verification.",
      theatre,
    });
  } catch (error) {
    return next(error);
  }
};

exports.updateTheatre = async (req, res, next) => {
  try {
    assertObjectId(req.params.theatreId, "theatre");
    const theatre = await Theatre.findById(req.params.theatreId);
    if (!theatre) return res.status(404).json({ success: false, message: "Theatre not found." });

    const data = normalizeTheatrePayload(req.body);
    await assertTheatreIsUnique(data, theatre._id);
    Object.assign(theatre, data);
    await theatre.save();
    return res.json({ success: true, message: "Theatre details updated.", theatre });
  } catch (error) {
    return next(error);
  }
};

exports.setTheatreStatus = async (req, res, next) => {
  try {
    assertObjectId(req.params.theatreId, "theatre");
    const { approvalStatus, isActive } = req.body || {};
    if (approvalStatus !== undefined && !["pending", "approved"].includes(approvalStatus)) {
      return res.status(400).json({
        success: false,
        message: "Theatre verification status must be pending or approved.",
      });
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
      return res.status(400).json({ success: false, message: "isActive must be a boolean." });
    }

    const theatre = await Theatre.findById(req.params.theatreId);
    if (!theatre) return res.status(404).json({ success: false, message: "Theatre not found." });
    if (approvalStatus !== undefined) {
      theatre.approvalStatus = approvalStatus;
      theatre.approvedBy = approvalStatus === "approved" ? req.user.id : null;
      theatre.approvedAt = approvalStatus === "approved" ? new Date() : null;
      theatre.rejectionReason = "";
    }
    if (isActive !== undefined) theatre.isActive = isActive;
    await theatre.save();
    return res.json({ success: true, message: "Theatre status updated.", theatre });
  } catch (error) {
    return next(error);
  }
};

exports.archiveTheatre = async (req, res, next) => {
  try {
    assertObjectId(req.params.theatreId, "theatre");
    const theatre = await Theatre.findByIdAndUpdate(
      req.params.theatreId,
      { $set: { isActive: false } },
      { new: true, runValidators: true },
    );
    if (!theatre) return res.status(404).json({ success: false, message: "Theatre not found." });
    return res.json({
      success: true,
      message: "Theatre archived. Historical shows and bookings were preserved.",
      theatre,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listScreens = async (req, res, next) => {
  try {
    assertObjectId(req.params.theatreId, "theatre");
    const screens = await Screen.find({ theatre: req.params.theatreId })
      .sort({ name: 1 });
    const activeSeatCounts = await Seat.aggregate([
      {
        $match: {
          screen: { $in: screens.map((screen) => screen._id) },
          isActive: true,
        },
      },
      { $group: { _id: "$screen", totalSeats: { $sum: 1 } } },
    ]);
    const seatCountByScreen = new Map(
      activeSeatCounts.map((entry) => [String(entry._id), entry.totalSeats]),
    );
    const screensWithCounts = screens.map((screen) => ({
      ...screen.toObject(),
      totalSeats: seatCountByScreen.get(String(screen._id)) || 0,
    }));
    return res.json({ success: true, count: screens.length, screens: screensWithCounts });
  } catch (error) {
    return next(error);
  }
};

exports.listScreenSeats = async (req, res, next) => {
  try {
    assertObjectId(req.params.screenId, "screen");
    const screen = await Screen.findById(req.params.screenId);
    if (!screen) return res.status(404).json({ success: false, message: "Screen not found." });
    const seats = await Seat.find({ screen: screen._id })
      .sort({ rowLabel: 1, seatNumber: 1 });
    return res.json({ success: true, count: seats.length, seats });
  } catch (error) {
    return next(error);
  }
};

exports.createScreen = async (req, res, next) => {
  try {
    assertObjectId(req.params.theatreId, "theatre");
    const theatre = await Theatre.findById(req.params.theatreId);
    if (!theatre || !theatre.isActive) {
      return res.status(404).json({ success: false, message: "Active theatre not found." });
    }

    const name = requiredText(req.body?.name, "Screen name", 100);
    const screenType = requiredText(req.body?.screenType, "Screen type", 30);
    if (!SCREEN_TYPES.includes(screenType)) throw apiError("Choose a supported screen type.");
    if (await Screen.exists({
      theatre: theatre._id,
      name: new RegExp(`^${escapeRegex(name)}$`, "i"),
    })) {
      throw apiError("A screen with this name already exists in this theatre.", 409);
    }
    const layout = validateSeatLayout(req.body?.seats);
    const screen = await Screen.create({
      theatre: theatre._id,
      name,
      screenType,
      totalRows: layout.totalRows,
      seatsPerRow: layout.seatsPerRow,
    });

    try {
      await Seat.insertMany(layout.seats.map((seat) => ({ ...seat, screen: screen._id })));
    } catch (error) {
      await Seat.deleteMany({ screen: screen._id });
      await Screen.deleteOne({ _id: screen._id });
      throw error;
    }

    return res.status(201).json({
      success: true,
      message: "Screen and configured seats created.",
      screen,
      totalSeats: layout.seats.length,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A screen with this name or a duplicate seat already exists.",
      });
    }
    return next(error);
  }
};

exports.updateScreen = async (req, res, next) => {
  try {
    assertObjectId(req.params.screenId, "screen");
    const updates = {};
    if (req.body?.name !== undefined) updates.name = requiredText(req.body.name, "Screen name", 100);
    if (req.body?.screenType !== undefined) {
      if (!SCREEN_TYPES.includes(req.body.screenType)) throw apiError("Choose a supported screen type.");
      updates.screenType = req.body.screenType;
    }
    if (req.body?.isActive !== undefined) {
      if (typeof req.body.isActive !== "boolean") throw apiError("isActive must be a boolean.");
      updates.isActive = req.body.isActive;
    }
    if (!Object.keys(updates).length) throw apiError("Provide screen details to update.");

    const screen = await withScreenScheduleLock(req.params.screenId, async () => {
      if (updates.isActive === false) {
        const scheduledShow = await Show.exists({
          screen: req.params.screenId,
          status: "scheduled",
          isActive: true,
          startTime: { $gt: new Date() },
        });
        if (scheduledShow) {
          throw apiError("Cancel future shows before deactivating this screen.", 409);
        }
      }
      return Screen.findByIdAndUpdate(
        req.params.screenId,
        { $set: updates },
        { new: true, runValidators: true },
      );
    }, { allowInactive: true });
    if (!screen) return res.status(404).json({ success: false, message: "Screen not found." });
    return res.json({ success: true, message: "Screen updated.", screen });
  } catch (error) {
    return next(error);
  }
};

exports.updateSeatCategory = async (req, res, next) => {
  try {
    assertObjectId(req.params.screenId, "screen");
    assertObjectId(req.params.seatId, "seat");
    const { seatType, isActive } = req.body || {};
    if (seatType !== undefined && !SEAT_TYPES.includes(seatType)) {
      throw apiError("Choose a supported seat category.");
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
      throw apiError("Seat availability must be a boolean.");
    }
    if (seatType === undefined && isActive === undefined) {
      throw apiError("Provide a seat category or availability to update.");
    }

    const screen = await Screen.findById(req.params.screenId);
    if (!screen) return res.status(404).json({ success: false, message: "Screen not found." });
    const update = {};
    if (seatType !== undefined) update.seatType = seatType;
    if (isActive !== undefined) update.isActive = isActive;
    const seat = await withScreenScheduleLock(screen._id, async () => {
      const scheduledShow = await Show.exists({
        screen: screen._id,
        status: "scheduled",
        isActive: true,
        startTime: { $gt: new Date() },
      });
      if (scheduledShow) {
        throw apiError("Cancel future shows before changing seat categories.", 409);
      }
      return Seat.findOneAndUpdate(
        { _id: req.params.seatId, screen: screen._id },
        { $set: update },
        { new: true, runValidators: true },
      );
    }, { allowInactive: true });
    if (!seat) return res.status(404).json({ success: false, message: "Seat not found." });
    return res.json({ success: true, message: "Seat category updated.", seat });
  } catch (error) {
    return next(error);
  }
};

exports.listShows = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.theatreId) {
      assertObjectId(req.query.theatreId, "theatre");
      filter.theatre = req.query.theatreId;
    }
    const shows = await Show.find(filter)
      .populate("movie", "tmdbId title poster durationMinutes certification")
      .populate("theatre", "name address")
      .populate("screen", "name screenType")
      .sort({ startTime: -1 })
      .limit(200);
    return res.json({ success: true, count: shows.length, shows });
  } catch (error) {
    return next(error);
  }
};

exports.createShow = async (req, res, next) => {
  try {
    const tmdbMovieId = requiredText(req.body?.tmdbMovieId, "TMDB movie ID", 15);
    const schedule = normalizeSchedule(req.body || {});
    const { theatre, screen } = await getActiveVerifiedTheatreAndScreen(
      req.body?.theatreId,
      req.body?.screenId,
    );
    const movie = await getTmdbMovieRecord(tmdbMovieId, req.user.id);

    const show = await withScreenScheduleLock(screen._id, async () => {
      await getActiveVerifiedTheatreAndScreen(theatre._id, screen._id);
      await assertNoShowConflict(screen._id, schedule.startTime, schedule.endTime);
      return Show.create({
        movie: movie._id,
        tmdbMovieId: movie.tmdbId,
        theatre: theatre._id,
        screen: screen._id,
        showDate: schedule.startTime,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        language: schedule.language,
        format: schedule.format,
        seatPricing: schedule.seatPricing,
      });
    });
    return res.status(201).json({ success: true, message: "Show scheduled.", show });
  } catch (error) {
    return next(error);
  }
};

exports.updateShow = async (req, res, next) => {
  try {
    assertObjectId(req.params.showId, "show");
    const existingShow = await Show.findOne({
      _id: req.params.showId,
      status: "scheduled",
      isActive: true,
    });
    if (!existingShow) return res.status(404).json({ success: false, message: "Scheduled show not found." });
    if (existingShow.startTime <= new Date()) {
      throw apiError("Past or started shows cannot be edited.", 409);
    }
    const schedule = normalizeSchedule({
      startTime: req.body?.startTime ?? existingShow.startTime,
      endTime: req.body?.endTime ?? existingShow.endTime,
      language: req.body?.language ?? existingShow.language,
      format: req.body?.format ?? existingShow.format,
      seatPricing: req.body?.seatPricing ??
        existingShow.seatPricing?.toObject?.() ??
        existingShow.seatPricing,
    });
    const updated = await withScreenScheduleLock(existingShow.screen, async () => {
      const show = await Show.findOne({
        _id: existingShow._id,
        status: "scheduled",
        isActive: true,
        startTime: { $gt: new Date() },
      });
      if (!show) throw apiError("Scheduled show is no longer available for editing.", 409);
      if (await hasActiveShowBookings(show._id)) {
        throw apiError("This show has active bookings and cannot be rescheduled.", 409);
      }
      await assertNoShowConflict(
        show.screen,
        schedule.startTime,
        schedule.endTime,
        show._id,
      );
      show.startTime = schedule.startTime;
      show.showDate = schedule.startTime;
      show.endTime = schedule.endTime;
      show.language = schedule.language;
      show.format = schedule.format;
      show.seatPricing = schedule.seatPricing;
      await show.save();
      return show;
    }, { allowInactive: true });
    return res.json({ success: true, message: "Show updated.", show: updated });
  } catch (error) {
    return next(error);
  }
};

exports.cancelShow = async (req, res, next) => {
  try {
    assertObjectId(req.params.showId, "show");
    const existingShow = await Show.findOne({
      _id: req.params.showId,
      status: "scheduled",
      isActive: true,
    }).select("_id screen");
    if (!existingShow) {
      return res.status(404).json({ success: false, message: "Scheduled show not found." });
    }

    const show = await withScreenScheduleLock(existingShow.screen, async () => {
      const currentShow = await Show.findOne({
        _id: existingShow._id,
        status: "scheduled",
        isActive: true,
      });
      if (!currentShow) return null;
      const cancelled = await Show.findOneAndUpdate(
        {
          _id: currentShow._id,
          status: "scheduled",
          isActive: true,
        },
        { $set: { status: "cancelled", isActive: false } },
        { new: true },
      );
      if (!cancelled) return null;

      if (await hasActiveShowBookings(cancelled._id)) {
        await Show.updateOne(
          { _id: cancelled._id, status: "cancelled", isActive: false },
          { $set: { status: "scheduled", isActive: true } },
        );
        throw apiError("This show has active bookings and cannot be cancelled.", 409);
      }
      return cancelled;
    }, { allowInactive: true });

    if (!show) {
      return res.status(404).json({ success: false, message: "Scheduled show not found." });
    }
    return res.json({
      success: true,
      message: "Show cancelled. Booking and payment records were preserved.",
      show,
    });
  } catch (error) {
    return next(error);
  }
};

exports.normalizeTheatrePayload = normalizeTheatrePayload;
exports.validateSeatLayout = validateSeatLayout;
