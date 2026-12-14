const crypto = require("crypto");
const mongoose = require("mongoose");
const CinemaDirectoryBooking = require("../models/CinemaDirectoryBooking");
const CinemaDirectoryLayoutRule = require("../models/CinemaDirectoryLayoutRule");
const CinemaDirectoryPriceRule = require("../models/CinemaDirectoryPriceRule");
const CinemaDirectorySeatHold = require("../models/CinemaDirectorySeatHold");
const CinemaDirectoryShowtime = require("../models/CinemaDirectoryShowtime");
const {
  getOwnerSuppliedShowtime,
  getOwnerSuppliedSnapshot,
} = require("../services/cinemaDirectorySource.service");

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const SEAT_TYPES = ["regular", "premium", "recliner"];
const BASE_PRICES = { regular: 180, premium: 280, recliner: 420 };
const FORMAT_MULTIPLIERS = {
  "2D": 1,
  "3D": 1.25,
  "IMAX": 1.65,
  "IMAX 2D": 1.6,
  "4DX": 1.8,
  "4DX 3D": 1.9,
  "7D": 1.5,
};
const DEFAULT_FEES = { convenienceFeeFlat: 18, convenienceFeeRate: 0, taxRate: 0 };

function apiError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function getShowtime(key) {
  if (typeof key !== "string" || key.length > 500) {
    throw apiError("This cinema schedule is not available for application booking.", 404);
  }
  const storedShowtime = await CinemaDirectoryShowtime.findOne({
    recordKey: key,
    targetType: "movie",
  }).populate("venue").populate("movie").lean();
  const sourceShowtime = storedShowtime ? null : getOwnerSuppliedShowtime(key);
  const showtime = storedShowtime || sourceShowtime;
  if (storedShowtime &&
    (storedShowtime.status !== "listed" || storedShowtime.verificationStatus !== "unverified")) {
    throw apiError("This cinema schedule is not available for application booking.", 404);
  }
  if (!showtime || showtime.targetType !== "movie" || showtime.venue.venueType !== "cinema") {
    throw apiError("This cinema schedule is not available for application booking.", 404);
  }
  const startsAt = new Date(`${showtime.scheduleDate}T${showtime.timeOfDay}:00+05:30`);
  if (!Number.isFinite(startsAt.getTime()) || startsAt <= new Date()) {
    throw apiError("This schedule has already started or is no longer available.", 410);
  }
  return showtime;
}

async function buildSeats(venueSlug) {
  const layout = await CinemaDirectoryLayoutRule.findOne({ venueSlug }).lean();
  const rows = layout ? Array.from({ length: layout.rows }, (_value, index) =>
    String.fromCharCode(65 + index)) : ROWS;
  const seatsPerRow = layout?.seatsPerRow || 12;
  const regularRows = layout?.regularRows || 3;
  const premiumRows = layout?.premiumRows || 3;
  return rows.flatMap((row, rowIndex) =>
    Array.from({ length: seatsPerRow }, (_value, index) => ({
      code: `${row}${index + 1}`,
      row,
      number: index + 1,
      category: rowIndex < regularRows ? "regular" : rowIndex < regularRows + premiumRows ? "premium" : "recliner",
    })));
}

function formatMultiplier(format) {
  return FORMAT_MULTIPLIERS[format.toUpperCase()] || 1.1;
}

function ruleSpecificity(rule) {
  return ["venueSlug", "movieTmdbId", "scheduleDate", "format"]
    .reduce((score, key) => score + (rule[key] !== "*" ? 1 : 0), 0);
}

async function getPricing(showtime) {
  const rules = await CinemaDirectoryPriceRule.find({
    venueSlug: { $in: [showtime.venue.slug, "*"] },
    movieTmdbId: { $in: [showtime.movie.tmdbId, "*"] },
    scheduleDate: { $in: [showtime.scheduleDate, "*"] },
    format: { $in: [showtime.format.toUpperCase(), "*"] },
  }).lean();
  rules.sort((left, right) => ruleSpecificity(right) - ruleSpecificity(left));
  const timeMultiplier = showtime.timeMinutes >= 18 * 60 ? 1.1 : 1;
  const categories = {};
  for (const seatCategory of SEAT_TYPES) {
    const rule = rules.find((item) => item.seatCategory === seatCategory);
    const basePrice = Math.round(
      BASE_PRICES[seatCategory] *
      formatMultiplier(showtime.format) *
      timeMultiplier,
    );
    categories[seatCategory] = {
      unitPrice: rule?.price ?? basePrice,
      isEstimated: true,
    };
  }
  const feeRule = rules[0];
  return {
    categories,
    convenienceFeeFlat: feeRule?.convenienceFeeFlat ?? DEFAULT_FEES.convenienceFeeFlat,
    convenienceFeeRate: feeRule?.convenienceFeeRate ?? DEFAULT_FEES.convenienceFeeRate,
    taxRate: feeRule?.taxRate ?? DEFAULT_FEES.taxRate,
    feeLabel: "Estimated convenience fee",
    priceLabel: "Estimated pricing; not an official cinema price.",
  };
}

function calculateAmount(seats, pricing) {
  const subtotal = seats.reduce((sum, seat) => sum + pricing.categories[seat.category].unitPrice, 0);
  const convenienceFee = Math.round(
    (pricing.convenienceFeeFlat + subtotal * pricing.convenienceFeeRate) * 100,
  ) / 100;
  const tax = Math.round((subtotal + convenienceFee) * pricing.taxRate * 100) / 100;
  return {
    subtotal,
    convenienceFee,
    tax,
    totalAmount: Math.round((subtotal + convenienceFee + tax) * 100) / 100,
  };
}

async function clearExpiredLocks(showtimeKey) {
  await CinemaDirectorySeatHold.deleteMany({
    showtimeKey,
    status: "locked",
    expiresAt: { $lte: new Date() },
  });
}

exports.getPrototypeSeats = async (req, res, next) => {
  try {
    const showtime = await getShowtime(req.params.showtimeKey);
    await clearExpiredLocks(showtime.recordKey);
    const seats = await buildSeats(showtime.venue.slug);
    const holds = await CinemaDirectorySeatHold.find({
      showtimeKey: showtime.recordKey,
      seatCode: { $in: seats.map((seat) => seat.code) },
    }).lean();
    const holdBySeat = new Map(holds.map((hold) => [hold.seatCode, hold]));
    const pricing = await getPricing(showtime);
    return res.json({
      success: true,
      showtime: {
        key: showtime.recordKey,
        movie: { tmdbId: showtime.movie.tmdbId, title: showtime.movie.listingTitle },
        venue: {
          slug: showtime.venue.slug,
          name: showtime.venue.name,
          addressLine: showtime.venue.addressLine,
          area: showtime.venue.area,
          city: showtime.venue.city,
          postalCode: showtime.venue.postalCode,
        },
        scheduleDate: showtime.scheduleDate,
        timeOfDay: showtime.timeOfDay,
        timezone: "Asia/Kolkata",
        language: showtime.language,
        format: showtime.displayFormat,
      },
      pricing,
      seats: seats.map((seat) => ({
        ...seat,
        status: holdBySeat.has(seat.code)
          ? holdBySeat.get(seat.code).status === "confirmed" ? "occupied" : "held"
          : "available",
      })),
      bookingNotice: "Application booking only. Not a cinema-issued ticket or real-world entry confirmation.",
    });
  } catch (error) {
    return next(error);
  }
};

exports.lockPrototypeSeats = async (req, res, next) => {
  const lockId = crypto.randomUUID();
  try {
    const showtime = await getShowtime(req.params.showtimeKey);
    const seatCodes = req.body?.seatCodes;
    if (
      !Array.isArray(seatCodes) ||
      seatCodes.length < 1 ||
      seatCodes.length > 8 ||
      new Set(seatCodes).size !== seatCodes.length
    ) {
      throw apiError("Select between one and eight unique seats.");
    }
    const layout = await buildSeats(showtime.venue.slug);
    const seats = seatCodes.map((code) => layout.find((seat) => seat.code === code));
    if (seats.some((seat) => !seat)) throw apiError("One or more selected seats are invalid.");
    await clearExpiredLocks(showtime.recordKey);
    const pricing = await getPricing(showtime);
    const amounts = calculateAmount(seats, pricing);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
    const acquired = [];

    for (const seat of seats) {
      const filter = {
        showtimeKey: showtime.recordKey,
        seatCode: seat.code,
        status: "locked",
        expiresAt: { $lte: now },
      };
      let hold = await CinemaDirectorySeatHold.findOneAndUpdate(
        filter,
        { $set: { status: "locked", seatCategory: seat.category, user: req.user.id, lockId, expiresAt, bookingNumber: null } },
        { new: true },
      );
      if (!hold) {
        try {
          hold = await CinemaDirectorySeatHold.create({
            showtimeKey: showtime.recordKey,
            seatCode: seat.code,
            seatCategory: seat.category,
            status: "locked",
            user: req.user.id,
            lockId,
            expiresAt,
          });
        } catch (error) {
          if (error.code === 11000) throw apiError(`${seat.code} is no longer available.`, 409);
          throw error;
        }
      }
      acquired.push(seat.code);
    }
    return res.status(201).json({
      success: true,
      lockId,
      seatCodes: acquired,
      expiresAt,
      pricing,
      ...amounts,
    });
  } catch (error) {
    if (error.statusCode === 409 || error.code === 11000) {
      await CinemaDirectorySeatHold.deleteMany({ showtimeKey: req.params.showtimeKey, lockId });
      return res.status(409).json({ success: false, message: error.message });
    }
    await CinemaDirectorySeatHold.deleteMany({ showtimeKey: req.params.showtimeKey, lockId });
    return next(error);
  }
};

exports.confirmPrototypeBooking = async (req, res, next) => {
  let session;
  let booking;
  try {
    session = await mongoose.startSession();
    const { showtimeKey, lockId, seatCodes } = req.body || {};
    if (
      typeof showtimeKey !== "string" ||
      typeof lockId !== "string" ||
      !Array.isArray(seatCodes) ||
      seatCodes.length < 1 ||
      seatCodes.length > 8 ||
      new Set(seatCodes).size !== seatCodes.length
    ) {
      throw apiError("Booking details or seat hold are invalid.");
    }
    const showtime = await getShowtime(showtimeKey);
    const layout = await buildSeats(showtime.venue.slug);
    const seats = seatCodes.map((code) => layout.find((seat) => seat.code === code));
    if (seats.some((seat) => !seat)) throw apiError("One or more selected seats are invalid.");
    const pricing = await getPricing(showtime);
    const amounts = calculateAmount(seats, pricing);
    const bookingNumber = `TF-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await session.withTransaction(async () => {
      const holds = await CinemaDirectorySeatHold.find({
        showtimeKey,
        lockId,
        user: req.user.id,
        seatCode: { $in: seatCodes },
        status: "locked",
        expiresAt: { $gt: new Date() },
      }).session(session);
      if (holds.length !== seatCodes.length) throw apiError("Your seat hold expired. Select seats again.", 409);

      const [created] = await CinemaDirectoryBooking.create([{
        bookingNumber,
        user: req.user.id,
        showtimeKey,
        venue: {
          slug: showtime.venue.slug,
          name: showtime.venue.name,
          addressLine: showtime.venue.addressLine,
          area: showtime.venue.area,
          city: showtime.venue.city,
          postalCode: showtime.venue.postalCode,
        },
        movie: { tmdbId: showtime.movie.tmdbId, title: showtime.movie.listingTitle },
        scheduleDate: showtime.scheduleDate,
        timeOfDay: showtime.timeOfDay,
        timezone: "Asia/Kolkata",
        language: showtime.language,
        format: showtime.displayFormat,
        seats: seats.map((seat) => ({
          code: seat.code,
          category: seat.category,
          unitPrice: pricing.categories[seat.category].unitPrice,
        })),
        ...amounts,
        priceLabel: pricing.priceLabel,
        paymentStatus: "not_collected",
      }], { session });
      const updated = await CinemaDirectorySeatHold.updateMany(
        {
          showtimeKey,
          lockId,
          user: req.user.id,
          seatCode: { $in: seatCodes },
          status: "locked",
          expiresAt: { $gt: new Date() },
        },
        { $set: { status: "confirmed", expiresAt: null, bookingNumber } },
        { session },
      );
      if (updated.modifiedCount !== seatCodes.length) {
        throw apiError("Seat availability changed. Please select seats again.", 409);
      }
      booking = created;
    });

    return res.status(201).json({ success: true, booking: booking.toObject() });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};

exports.releasePrototypeSeats = async (req, res, next) => {
  try {
    const showtime = await getShowtime(req.params.showtimeKey);
    if (typeof req.params.lockId !== "string" || req.params.lockId.length > 80) {
      throw apiError("Seat hold reference is invalid.");
    }
    const result = await CinemaDirectorySeatHold.deleteMany({
      showtimeKey: showtime.recordKey,
      lockId: req.params.lockId,
      user: req.user.id,
      status: "locked",
    });
    return res.json({ success: true, released: result.deletedCount });
  } catch (error) {
    return next(error);
  }
};

exports.listPrototypeBookings = async (req, res, next) => {
  try {
    const bookings = await CinemaDirectoryBooking.find({ user: req.user.id })
      .sort({ createdAt: -1 }).lean();
    return res.json({ success: true, bookings });
  } catch (error) {
    return next(error);
  }
};

exports.getPrototypeBooking = async (req, res, next) => {
  try {
    const booking = await CinemaDirectoryBooking.findOne({
      bookingNumber: req.params.bookingNumber,
      user: req.user.id,
    }).lean();
    if (!booking) throw apiError("Booking was not found.", 404);
    return res.json({ success: true, booking });
  } catch (error) {
    return next(error);
  }
};

exports.cancelPrototypeBooking = async (req, res, next) => {
  let session;
  try {
    session = await mongoose.startSession();
    let booking;
    await session.withTransaction(async () => {
      booking = await CinemaDirectoryBooking.findOneAndUpdate(
        {
          bookingNumber: req.params.bookingNumber,
          user: req.user.id,
          bookingStatus: "confirmed",
        },
        { $set: { bookingStatus: "cancelled", cancellationReason: "Cancelled by account holder." } },
        { new: true, session },
      );
      if (!booking) throw apiError("Confirmed booking was not found.", 404);
      await CinemaDirectorySeatHold.updateMany(
        {
          bookingNumber: booking.bookingNumber,
          showtimeKey: booking.showtimeKey,
          seatCode: { $in: booking.seats.map((seat) => seat.code) },
          status: "confirmed",
        },
        { $set: { status: "locked", expiresAt: new Date(0), bookingNumber: null } },
        { session },
      );
    });
    return res.json({ success: true, booking });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};

exports.listDirectoryPricing = async (_req, res, next) => {
  try {
    const rules = await CinemaDirectoryPriceRule.find().sort({
      venueSlug: 1, movieTmdbId: 1, scheduleDate: 1, format: 1, seatCategory: 1,
    }).lean();
    return res.json({ success: true, rules });
  } catch (error) {
    return next(error);
  }
};

exports.upsertDirectoryPricing = async (req, res, next) => {
  try {
    const body = req.body;
    const allowed = [
      "venueSlug", "movieTmdbId", "scheduleDate", "format", "seatCategory",
      "price", "convenienceFeeFlat", "convenienceFeeRate", "taxRate",
    ];
    if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !allowed.includes(key))) {
      throw apiError("Pricing rule fields are invalid.");
    }
    const rule = {
      venueSlug: body.venueSlug || "*",
      movieTmdbId: body.movieTmdbId || "*",
      scheduleDate: body.scheduleDate || "*",
      format: body.format ? String(body.format).toUpperCase() : "*",
      seatCategory: body.seatCategory,
      price: Number(body.price),
      convenienceFeeFlat: body.convenienceFeeFlat === undefined ? 18 : Number(body.convenienceFeeFlat),
      convenienceFeeRate: body.convenienceFeeRate === undefined ? 0 : Number(body.convenienceFeeRate),
      taxRate: body.taxRate === undefined ? 0 : Number(body.taxRate),
      updatedBy: req.user.id,
    };
    const snapshot = getOwnerSuppliedSnapshot();
    if (!SEAT_TYPES.includes(rule.seatCategory) ||
      ![rule.price, rule.convenienceFeeFlat, rule.convenienceFeeRate, rule.taxRate].every(Number.isFinite) ||
      rule.price < 1 || rule.price > 100000 || rule.convenienceFeeFlat < 0 ||
      rule.convenienceFeeRate < 0 || rule.convenienceFeeRate > 1 ||
      rule.taxRate < 0 || rule.taxRate > 1 ||
      rule.scheduleDate !== "*" && !/^\d{4}-\d{2}-\d{2}$/.test(rule.scheduleDate) ||
      rule.venueSlug !== "*" && !snapshot.venues.some((venue) => venue.slug === rule.venueSlug) ||
      rule.movieTmdbId !== "*" && !snapshot.movies.some((movie) => movie.tmdbId === rule.movieTmdbId) ||
      rule.format !== "*" && !/^[A-Z0-9 ]{2,20}$/.test(rule.format)) {
      throw apiError("Pricing rule values are invalid.");
    }
    rule.scopeKey = [
      rule.venueSlug,
      rule.movieTmdbId,
      rule.scheduleDate,
      rule.format,
      rule.seatCategory,
    ].join(":");
    const saved = await CinemaDirectoryPriceRule.findOneAndUpdate(
      { scopeKey: rule.scopeKey },
      { $set: rule },
      { upsert: true, new: true, runValidators: true },
    );
    return res.json({ success: true, rule: saved });
  } catch (error) {
    return next(error);
  }
};

exports.deleteDirectoryPricing = async (req, res, next) => {
  try {
    if (!req.params.scopeKey || req.params.scopeKey.length > 500) throw apiError("Pricing rule key is invalid.");
    const result = await CinemaDirectoryPriceRule.deleteOne({ scopeKey: req.params.scopeKey });
    if (!result.deletedCount) throw apiError("Pricing rule was not found.", 404);
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
};

exports.getDirectoryLayout = async (req, res, next) => {
  try {
    const venueSlug = req.query.venueSlug;
    if (typeof venueSlug !== "string" ||
      !getOwnerSuppliedSnapshot().venues.some((venue) =>
        venue.slug === venueSlug && venue.venueType === "cinema")) {
      throw apiError("A valid cinema venue slug is required.");
    }
    const layout = await CinemaDirectoryLayoutRule.findOne({ venueSlug }).lean();
    return res.json({
      success: true,
      layout: layout || {
        venueSlug,
        rows: 8,
        seatsPerRow: 12,
        regularRows: 3,
        premiumRows: 3,
        estimated: true,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.upsertDirectoryLayout = async (req, res, next) => {
  try {
    const allowed = ["venueSlug", "rows", "seatsPerRow", "regularRows", "premiumRows"];
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) ||
      Object.keys(req.body).some((key) => !allowed.includes(key))) {
      throw apiError("Seat layout fields are invalid.");
    }
    const snapshot = getOwnerSuppliedSnapshot();
    if (typeof req.body.venueSlug !== "string" ||
      !snapshot.venues.some((venue) => venue.slug === req.body.venueSlug && venue.venueType === "cinema")) {
      throw apiError("Select a cinema from the directory.");
    }
    const layout = {
      venueSlug: req.body.venueSlug,
      rows: Number(req.body.rows),
      seatsPerRow: Number(req.body.seatsPerRow),
      regularRows: Number(req.body.regularRows),
      premiumRows: Number(req.body.premiumRows),
      updatedBy: req.user.id,
    };
    if (![layout.rows, layout.seatsPerRow, layout.regularRows, layout.premiumRows].every(Number.isInteger) ||
      layout.rows < 4 || layout.rows > 20 || layout.seatsPerRow < 4 || layout.seatsPerRow > 24 ||
      layout.regularRows < 1 || layout.premiumRows < 1 ||
      layout.regularRows + layout.premiumRows >= layout.rows) {
      throw apiError("Layout must have 4–20 rows, 4–24 seats per row, and rows for all three seat categories.");
    }
    const saved = await CinemaDirectoryLayoutRule.findOneAndUpdate(
      { venueSlug: layout.venueSlug },
      { $set: layout },
      { upsert: true, new: true, runValidators: true },
    );
    return res.json({ success: true, layout: saved });
  } catch (error) {
    return next(error);
  }
};

exports.deleteDirectoryLayout = async (req, res, next) => {
  try {
    const result = await CinemaDirectoryLayoutRule.deleteOne({ venueSlug: req.params.venueSlug });
    if (!result.deletedCount) throw apiError("Custom layout was not found.", 404);
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
};

exports.listAdminPrototypeBookings = async (req, res, next) => {
  try {
    const page = Number(req.query.page || 1);
    const limit = Math.min(Number(req.query.limit || 30), 100);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) {
      throw apiError("Booking page and limit must be positive integers.");
    }
    const [count, bookings] = await Promise.all([
      CinemaDirectoryBooking.countDocuments(),
      CinemaDirectoryBooking.find()
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    return res.json({
      success: true,
      count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
      bookings,
    });
  } catch (error) {
    return next(error);
  }
};

exports.cancelAdminPrototypeBooking = async (req, res, next) => {
  let session;
  try {
    session = await mongoose.startSession();
    let booking;
    await session.withTransaction(async () => {
      booking = await CinemaDirectoryBooking.findOneAndUpdate(
        { bookingNumber: req.params.bookingNumber, bookingStatus: "confirmed" },
        { $set: { bookingStatus: "cancelled", cancellationReason: "Cancelled by administrator." } },
        { new: true, session },
      );
      if (!booking) throw apiError("Confirmed application booking was not found.", 404);
      await CinemaDirectorySeatHold.updateMany(
        {
          bookingNumber: booking.bookingNumber,
          showtimeKey: booking.showtimeKey,
          status: "confirmed",
        },
        { $set: { status: "locked", expiresAt: new Date(0), bookingNumber: null } },
        { session },
      );
    });
    return res.json({ success: true, booking });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};

exports.calculateAmount = calculateAmount;
