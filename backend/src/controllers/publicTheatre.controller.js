const mongoose = require("mongoose");
const Theatre = require("../models/Theatre");
const Screen = require("../models/Screen");
const Seat = require("../models/Seat");
const Show = require("../models/Show");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readLocationFilters(query) {
  const filters = {};
  for (const key of ["city", "area", "postalCode"]) {
    const value = query[key];
    if (value !== undefined && typeof value !== "string") {
      return { error: `${key} must be a single text value.` };
    }
    const normalized = value?.trim() || "";
    if (normalized.length > (key === "postalCode" ? 6 : 80)) {
      return { error: `${key} is too long.` };
    }
    if (normalized) filters[key] = normalized;
  }
  if (filters.postalCode && !/^\d{6}$/.test(filters.postalCode)) {
    return { error: "PIN code must contain six digits." };
  }
  return { filters };
}

function makeTheatreFilter(filters) {
  const result = { approvalStatus: "approved", isActive: true };
  if (filters.city) {
    result["address.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
  }
  if (filters.area) {
    const areaPattern = new RegExp(escapeRegex(filters.area), "i");
    result.$or = [
      { "address.area": areaPattern },
      { "address.street": areaPattern },
    ];
  }
  if (filters.postalCode) result["address.postalCode"] = filters.postalCode;
  return result;
}

exports.getVerifiedTheatres = async (req, res, next) => {
  try {
    const { filters, error } = readLocationFilters(req.query);
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const theatres = await Theatre.find(makeTheatreFilter(filters))
      .select("name description address location contactPhone contactEmail images facilities")
      .sort({ "address.city": 1, name: 1 });
    const theatreIds = theatres.map((theatre) => theatre._id);
    const activeScreens = await Screen.find({
      theatre: { $in: theatreIds },
      isActive: true,
    }).select("_id theatre");
    const activeScreenIds = activeScreens.map((screen) => screen._id);
    const screensWithSeats = await Seat.distinct("screen", {
      screen: { $in: activeScreenIds },
      isActive: true,
    });
    const screensWithSeatsSet = new Set(screensWithSeats.map(String));
    const screenPairsWithSeats = new Set(
      activeScreens
        .filter((screen) => screensWithSeatsSet.has(String(screen._id)))
        .map((screen) => `${String(screen.theatre)}:${String(screen._id)}`),
    );
    const shows = await Show.find({
      theatre: { $in: theatreIds },
      screen: { $in: screensWithSeats },
      status: "scheduled",
      isActive: true,
      startTime: { $gt: new Date() },
    }).select("theatre screen");
    const bookableTheatreIds = new Set(
      shows
        .filter((show) => screenPairsWithSeats.has(
          `${String(show.theatre)}:${String(show.screen)}`,
        ))
        .map((show) => String(show.theatre)),
    );
    return res.json({
      success: true,
      provider: "mongodb",
      verificationStatus: "verified_partner",
      count: theatres.length,
      theatres: theatres.map((theatre) => ({
        ...theatre.toObject(),
        verificationStatus: "verified_partner",
        bookable: bookableTheatreIds.has(String(theatre._id)),
      })),
    });
  } catch (error) {
    return next(error);
  }
};

exports.getVerifiedTheatreDetails = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.theatreId)) {
      return res.status(400).json({ success: false, message: "Invalid theatre ID." });
    }

    const theatre = await Theatre.findOne({
      _id: req.params.theatreId,
      approvalStatus: "approved",
      isActive: true,
    }).select("name description address location contactPhone contactEmail images facilities");

    if (!theatre) {
      return res.status(404).json({ success: false, message: "Verified theatre not found." });
    }

    const screens = await Screen.find({
      theatre: theatre._id,
      isActive: true,
    }).select("name screenType totalRows seatsPerRow");
    const screenIds = screens.map((screen) => screen._id);
    const activeSeatCounts = await Seat.aggregate([
      {
        $match: {
          screen: { $in: screenIds },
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
    const screensWithSeats = await Seat.distinct("screen", {
      screen: { $in: screenIds },
      isActive: true,
    });
    const shows = await Show.find({
      theatre: theatre._id,
      screen: { $in: screensWithSeats },
      status: "scheduled",
      isActive: true,
      startTime: { $gt: new Date() },
    })
      .populate("movie", "tmdbId title poster durationMinutes certification")
      .populate("screen", "name screenType")
      .sort({ startTime: 1 });

    return res.json({
      success: true,
      verificationStatus: "verified_partner",
      theatre: {
        ...theatre.toObject(),
        verificationStatus: "verified_partner",
        bookable: shows.length > 0,
      },
      screens: screensWithCounts,
      shows,
    });
  } catch (error) {
    return next(error);
  }
};
