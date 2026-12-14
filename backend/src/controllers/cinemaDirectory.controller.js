const CinemaDirectoryAttraction = require("../models/CinemaDirectoryAttraction");
const CinemaDirectoryMovie = require("../models/CinemaDirectoryMovie");
const CinemaDirectoryShowtime = require("../models/CinemaDirectoryShowtime");
const CinemaDirectoryVenue = require("../models/CinemaDirectoryVenue");
const { getOwnerSuppliedSnapshot } = require("../services/cinemaDirectorySource.service");

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 24;

exports.getOwnerSuppliedSnapshot = (_req, res) => {
  return res.json({ success: true, ...getOwnerSuppliedSnapshot() });
};

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readFilters(query) {
  const filters = {};
  const maxLengths = {
    city: 80,
    area: 120,
    postalCode: 6,
    q: 100,
    venueType: 20,
    date: 10,
    movie: 100,
    language: 50,
    format: 80,
    venue: 100,
  };
  for (const [key, maxLength] of Object.entries(maxLengths)) {
    const value = query[key];
    if (value !== undefined && typeof value !== "string") {
      return { error: `${key} must be a single text value.` };
    }
    const normalized = value?.trim() || "";
    if (normalized.length > maxLength) {
      return { error: `${key} is too long.` };
    }
    if (normalized) filters[key] = normalized;
  }

  if (filters.postalCode && !/^\d{6}$/.test(filters.postalCode)) {
    return { error: "PIN code must contain six digits." };
  }
  if (filters.venueType && !["cinema", "entertainment"].includes(filters.venueType)) {
    return { error: "Venue type must be cinema or entertainment." };
  }
  if (
    filters.date &&
    !/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(filters.date)
  ) {
    return { error: "Date must be a valid YYYY-MM-DD value." };
  }
  if (filters.date) {
    const [year, month, day] = filters.date.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return { error: "Date must be a valid YYYY-MM-DD value." };
    }
  }
  for (const key of ["page", "limit"]) {
    if (query[key] !== undefined && typeof query[key] !== "string") {
      return { error: `${key} must be a single positive integer.` };
    }
    if (query[key] !== undefined && !/^[1-9]\d{0,5}$/.test(query[key])) {
      return { error: `${key} must be a single positive integer.` };
    }
  }
  filters.page = Number(query.page || 1);
  filters.limit = Math.min(Number(query.limit || DEFAULT_LIMIT), MAX_LIMIT);
  return { filters };
}

function venueFilter(filters) {
  const filter = { isActive: true, verificationStatus: "unverified" };
  if (filters.city) filter.city = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
  if (filters.area) {
    const area = new RegExp(escapeRegex(filters.area), "i");
    filter.$or = [{ area }, { addressLine: area }];
  }
  if (filters.postalCode) filter.postalCode = filters.postalCode;
  if (filters.venueType) filter.venueType = filters.venueType;
  if (filters.venue) filter.slug = filters.venue;
  return filter;
}

function showtimeFilter(filters, venueIds) {
  const filter = {
    venue: { $in: venueIds },
    status: "listed",
    verificationStatus: "unverified",
  };
  if (filters.date) filter.scheduleDate = filters.date;
  if (filters.language) filter.language = new RegExp(`^${escapeRegex(filters.language)}$`, "i");
  if (filters.format) filter.format = new RegExp(escapeRegex(filters.format), "i");
  return filter;
}

function scheduleHasFilters(filters) {
  return Boolean(filters.date || filters.language || filters.format || filters.movie);
}

function paginate(items, page, limit) {
  const start = (page - 1) * limit;
  return items.slice(start, start + limit);
}

function posterUrl(posterPath) {
  return posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : "";
}

function serializeVenue(venue) {
  const value = venue.toObject ? venue.toObject() : venue;
  const { sourceDatasetId, ...publicValue } = value;
  return {
    ...publicValue,
    key: value.recordKey,
    verificationStatus: "unverified",
    bookable: false,
  };
}

function serializeMovie(movie, showtimes = null) {
  const movieObject = movie.toObject ? movie.toObject() : movie;
  const { sourceDatasetId, ...publicMovie } = movieObject;
  return {
    ...publicMovie,
    posterUrl: posterUrl(movieObject.posterPath),
    ...(showtimes ? {
      cinemaCount: new Set(showtimes.map((show) => String(show.venue))).size,
      showtimeCount: showtimes.length,
    } : {}),
    verificationStatus: "unverified",
    bookable: false,
  };
}

function serializeAttraction(attraction, showtimes = null) {
  const attractionObject = attraction.toObject ? attraction.toObject() : attraction;
  const { sourceDatasetId, ...publicAttraction } = attractionObject;
  return {
    ...publicAttraction,
    venue: attractionObject.venue && typeof attractionObject.venue === "object"
      ? serializeVenue(attractionObject.venue)
      : attractionObject.venue ? String(attractionObject.venue) : null,
    ...(showtimes ? { showtimeCount: showtimes.length } : {}),
    verificationStatus: "unverified",
    bookable: false,
  };
}

function serializeShowtime(showtime) {
  const value = showtime.toObject ? showtime.toObject() : showtime;
  const { recordKey, sourceDatasetId, ...publicValue } = value;
  return {
    ...publicValue,
    venue: value.venue && typeof value.venue === "object"
      ? serializeVenue(value.venue)
      : String(value.venue),
    movie: value.movie && typeof value.movie === "object"
      ? serializeMovie(value.movie)
      : null,
    attraction: value.attraction && typeof value.attraction === "object"
      ? serializeAttraction(value.attraction)
      : null,
    verificationStatus: "unverified",
    bookable: false,
  };
}

async function findQueryTargets(query) {
  if (!query) return { movieIds: [], attractionIds: [] };
  const pattern = new RegExp(escapeRegex(query), "i");
  const [movies, attractions] = await Promise.all([
    CinemaDirectoryMovie.find({
      isActive: true,
      $or: [{ listingTitle: pattern }, { tmdbTitle: pattern }],
    }).select("_id"),
    CinemaDirectoryAttraction.find({ isActive: true, name: pattern }).select("_id"),
  ]);
  return {
    movieIds: movies.map((movie) => movie._id),
    attractionIds: attractions.map((attraction) => attraction._id),
  };
}

exports.listDirectoryVenues = async (req, res, next) => {
  try {
    const { filters, error } = readFilters(req.query);
    if (error) return res.status(400).json({ success: false, message: error });

    let venues = await CinemaDirectoryVenue.find(venueFilter(filters))
      .sort({ city: 1, area: 1, name: 1 });
    if (!venues.length) {
      return res.json({
        success: true,
        count: 0,
        page: filters.page,
        limit: filters.limit,
        totalPages: 0,
        venues: [],
        verificationStatus: "unverified",
        bookable: false,
      });
    }

    let targetFilter = null;
    if (filters.movie) {
      const moviePattern = new RegExp(`^${escapeRegex(filters.movie)}$`, "i");
      const movie = await CinemaDirectoryMovie.findOne({
        isActive: true,
        $or: [
          { slug: filters.movie.toLowerCase() },
          { tmdbId: filters.movie },
          { listingTitle: moviePattern },
          { tmdbTitle: moviePattern },
        ],
      }).select("_id");
      targetFilter = movie
        ? { targetType: "movie", movie: movie._id }
        : { targetType: "movie", movie: { $in: [] } };
    } else if (filters.q) {
      const targets = await findQueryTargets(filters.q);
      if (targets.movieIds.length || targets.attractionIds.length) {
        targetFilter = {
          $or: [
            ...(targets.movieIds.length ? [{ movie: { $in: targets.movieIds } }] : []),
            ...(targets.attractionIds.length ? [{ attraction: { $in: targets.attractionIds } }] : []),
          ],
        };
      }
    }

    const venueIds = venues.map((venue) => venue._id);
    const showtimeQuery = showtimeFilter(filters, venueIds);
    if (targetFilter) Object.assign(showtimeQuery, targetFilter);
    const hasScheduleFilters = scheduleHasFilters(filters) || Boolean(targetFilter);
    const directMatches = filters.q
      ? new Set(venues.filter((venue) =>
        [venue.name, venue.area, venue.addressLine]
          .some((value) => new RegExp(escapeRegex(filters.q), "i").test(value || "")))
        .map((venue) => String(venue._id)))
      : null;

    let showtimes = await CinemaDirectoryShowtime.find(showtimeQuery)
      .select("venue movie attraction scheduleDate timeOfDay timeMinutes language format screeningTechnology")
      .sort({ scheduleDate: 1, timeMinutes: 1 });

    if (hasScheduleFilters) {
      const matchingIds = new Set(showtimes.map((show) => String(show.venue)));
      venues = venues.filter((venue) => matchingIds.has(String(venue._id)));
    }
    if (directMatches) {
      if (hasScheduleFilters) {
        const scheduleVenueIds = new Set(showtimes.map((show) => String(show.venue)));
        venues = venues.filter((venue) =>
          directMatches.has(String(venue._id)) && scheduleVenueIds.has(String(venue._id)) ||
          scheduleVenueIds.has(String(venue._id)) && Boolean(targetFilter));
      } else {
        const targetMatches = new Set(showtimes.map((show) => String(show.venue)));
        venues = venues.filter((venue) =>
          directMatches.has(String(venue._id)) || targetMatches.has(String(venue._id)));
      }
    }

    const venueIdsAfterFilters = new Set(venues.map((venue) => String(venue._id)));
    showtimes = showtimes.filter((show) => venueIdsAfterFilters.has(String(show.venue)));
    const schedulesByVenue = new Map();
    for (const showtime of showtimes) {
      const key = String(showtime.venue);
      if (!schedulesByVenue.has(key)) schedulesByVenue.set(key, []);
      schedulesByVenue.get(key).push(showtime);
    }
    const result = venues.map((venue) => {
      const schedules = schedulesByVenue.get(String(venue._id)) || [];
      return {
        ...serializeVenue(venue),
        movieCount: new Set(schedules.filter((show) => show.movie).map((show) => String(show.movie))).size,
        attractionCount: new Set(schedules.filter((show) => show.attraction).map((show) => String(show.attraction))).size,
        showtimeCount: schedules.length,
        languages: [...new Set(schedules.map((show) => show.language))].sort(),
        formats: [...new Set(schedules.map((show) => show.format))].sort(),
        verificationStatus: "unverified",
        bookable: false,
      };
    });
    const total = result.length;
    const start = (filters.page - 1) * filters.limit;
    return res.json({
      success: true,
      count: total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
      venues: paginate(result, filters.page, filters.limit),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};
exports.getDirectoryVenue = async (req, res, next) => {
  try {
    const venue = await CinemaDirectoryVenue.findOne({
      slug: req.params.slug,
      isActive: true,
      verificationStatus: "unverified",
    });
    if (!venue) {
      return res.status(404).json({ success: false, message: "Directory venue not found." });
    }

    const showtimes = await CinemaDirectoryShowtime.find({
      venue: venue._id,
      status: "listed",
      verificationStatus: "unverified",
    })
      .populate("movie")
      .populate("attraction")
      .sort({ scheduleDate: 1, timeMinutes: 1 });
    return res.json({
      success: true,
      venue: {
        ...serializeVenue(venue),
      },
      showtimes: showtimes.map(serializeShowtime),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listDirectoryMovies = async (req, res, next) => {
  try {
    const { filters, error } = readFilters(req.query);
    if (error) return res.status(400).json({ success: false, message: error });
    const filter = { isActive: true, verificationStatus: "unverified" };
    if (filters.q) {
      const pattern = new RegExp(escapeRegex(filters.q), "i");
      filter.$or = [{ listingTitle: pattern }, { tmdbTitle: pattern }];
    }
    const [movies, showtimes] = await Promise.all([
      CinemaDirectoryMovie.find(filter).sort({ listingTitle: 1 }),
      CinemaDirectoryShowtime.find({
        status: "listed",
        verificationStatus: "unverified",
        ...(filters.date ? { scheduleDate: filters.date } : {}),
        ...(filters.language
          ? { language: new RegExp(`^${escapeRegex(filters.language)}$`, "i") }
          : {}),
        ...(filters.format ? { format: new RegExp(escapeRegex(filters.format), "i") } : {}),
      }).select("movie venue scheduleDate"),
    ]);
    const byMovie = new Map();
    for (const showtime of showtimes) {
      const key = String(showtime.movie);
      if (!byMovie.has(key)) byMovie.set(key, []);
      byMovie.get(key).push(showtime);
    }
    const results = movies.map((movie) => serializeMovie(
      movie,
      byMovie.get(String(movie._id)) || [],
    ));
    return res.json({
      success: true,
      count: results.length,
      movies: paginate(results, filters.page, filters.limit),
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(results.length / filters.limit),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listDirectoryAttractions = async (_req, res, next) => {
  try {
    const attractions = await CinemaDirectoryAttraction.find({
      isActive: true,
      verificationStatus: "unverified",
    }).populate("venue").sort({ name: 1 });
    const showtimes = await CinemaDirectoryShowtime.find({
      status: "listed",
      verificationStatus: "unverified",
      targetType: "attraction",
    }).select("attraction venue");
    const byAttraction = new Map();
    for (const showtime of showtimes) {
      const key = String(showtime.attraction);
      if (!byAttraction.has(key)) byAttraction.set(key, []);
      byAttraction.get(key).push(showtime);
    }
    return res.json({
      success: true,
      count: attractions.length,
      attractions: attractions.map((attraction) => ({
        ...serializeAttraction(attraction, byAttraction.get(String(attraction._id)) || []),
        venue: attraction.venue ? {
          ...serializeVenue(attraction.venue),
        } : null,
      })),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listDirectoryShowtimes = async (req, res, next) => {
  try {
    const { filters, error } = readFilters(req.query);
    if (error) return res.status(400).json({ success: false, message: error });
    const venues = await CinemaDirectoryVenue.find(venueFilter(filters)).select("_id");
    const query = showtimeFilter(filters, venues.map((venue) => venue._id));
    if (filters.movie) {
      const movie = await CinemaDirectoryMovie.findOne({
        isActive: true,
        $or: [
          { slug: filters.movie.toLowerCase() },
          { tmdbId: filters.movie },
          { listingTitle: new RegExp(`^${escapeRegex(filters.movie)}$`, "i") },
          { tmdbTitle: new RegExp(`^${escapeRegex(filters.movie)}$`, "i") },
        ],
      }).select("_id");
      query.movie = movie?._id || { $in: [] };
      query.targetType = "movie";
    } else if (filters.q) {
      const targets = await findQueryTargets(filters.q);
      if (targets.movieIds.length || targets.attractionIds.length) {
        query.$or = [
          ...(targets.movieIds.length ? [{ movie: { $in: targets.movieIds } }] : []),
          ...(targets.attractionIds.length ? [{ attraction: { $in: targets.attractionIds } }] : []),
        ];
      } else {
        const pattern = new RegExp(escapeRegex(filters.q), "i");
        query.venue = {
          $in: venues
            .filter((venue) => [venue.name, venue.area, venue.addressLine]
              .some((value) => pattern.test(value || "")))
            .map((venue) => venue._id),
        };
      }
    }
    const [total, results] = await Promise.all([
      CinemaDirectoryShowtime.countDocuments(query),
      CinemaDirectoryShowtime.find(query)
        .populate("venue")
        .populate("movie")
        .populate("attraction")
        .sort({ scheduleDate: 1, timeMinutes: 1 })
        .skip((filters.page - 1) * filters.limit)
        .limit(filters.limit),
    ]);
    return res.json({
      success: true,
      count: total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
      showtimes: results.map(serializeShowtime),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMovieDirectoryShowtimes = async (req, res, next) => {
  if (!/^[1-9]\d{0,14}$/.test(req.params.tmdbId)) {
    return res.status(400).json({ success: false, message: "TMDB movie ID is invalid." });
  }
  try {
    const movie = await CinemaDirectoryMovie.findOne({
      tmdbId: req.params.tmdbId,
      isActive: true,
      verificationStatus: "unverified",
    });
    if (!movie) return res.status(404).json({ success: false, message: "Directory movie not found." });
    const { filters, error } = readFilters(req.query);
    if (error) return res.status(400).json({ success: false, message: error });
    const query = {
      movie: movie._id,
      targetType: "movie",
      status: "listed",
      verificationStatus: "unverified",
      ...(filters.date ? { scheduleDate: filters.date } : {}),
      ...(filters.language ? { language: new RegExp(`^${escapeRegex(filters.language)}$`, "i") } : {}),
      ...(filters.format ? { format: new RegExp(escapeRegex(filters.format), "i") } : {}),
    };
    const [total, showtimes] = await Promise.all([
      CinemaDirectoryShowtime.countDocuments(query),
      CinemaDirectoryShowtime.find(query)
        .populate("venue")
        .populate("movie")
        .sort({ scheduleDate: 1, timeMinutes: 1 })
        .skip((filters.page - 1) * filters.limit)
        .limit(filters.limit),
    ]);
    return res.json({
      success: true,
      movie: serializeMovie(movie, showtimes),
      count: total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
      showtimes: showtimes.map(serializeShowtime),
      verificationStatus: "unverified",
      bookable: false,
    });
  } catch (error) {
    return next(error);
  }
};

