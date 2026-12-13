const mongoose = require("mongoose");
const Movie = require("../models/Movie");
const {
  getMovieCollection,
  getMovieDetails,
  getMovieDiscovery,
  searchMovies,
} = require("../services/tmdb.service");

function getPageQuery(req, res) {
  if (req.query.page !== undefined && typeof req.query.page !== "string") {
    res.status(400).json({
      success: false,
      code: "INVALID_TMDB_PAGE",
      message: "Page must be a single positive integer.",
    });
    return null;
  }
  return req.query.page || "1";
}

function sendTmdbError(res, error) {
  return res.status(error.statusCode || 502).json({
    success: false,
    code: error.code || "TMDB_UNAVAILABLE",
    message: error.code && error.statusCode
      ? error.message
      : "TMDB movie data is temporarily unavailable.",
  });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

exports.getMovies = async (req, res, next) => {
  try {
    const { search, genre } = req.query;

    if (
      (search !== undefined && typeof search !== "string") ||
      (genre !== undefined && typeof genre !== "string")
    ) {
      return res.status(400).json({
        success: false,
        message: "Search and genre must each be a single string",
      });
    }

    const normalizedSearch = search?.trim();
    const normalizedGenre = genre?.trim();

    if (normalizedSearch && normalizedSearch.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Search must be 100 characters or fewer",
      });
    }

    if (normalizedGenre && normalizedGenre.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Genre must be 50 characters or fewer",
      });
    }

    const filter = { isActive: true };

    if (normalizedSearch) {
      const searchPattern = new RegExp(escapeRegex(normalizedSearch), "i");
      filter.$or = [
        { title: searchPattern },
        { description: searchPattern },
      ];
    }

    if (normalizedGenre) {
      filter.genres = new RegExp(
        `^${escapeRegex(normalizedGenre)}$`,
        "i",
      );
    }

    const movies = await Movie.find(filter).sort({ title: 1, _id: 1 });

    return res.json({
      success: true,
      count: movies.length,
      movies,
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMovieById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid movie ID",
      });
    }

    const movie = await Movie.findOne({
      _id: id,
      isActive: true,
    });

    if (!movie) {
      return res.status(404).json({
        success: false,
        message: "Movie not found",
      });
    }

    return res.json({
      success: true,
      movie,
    });
  } catch (error) {
    return next(error);
  }
};

exports.getTmdbMovieDiscovery = async (_req, res) => {
  try {
    const catalogue = await getMovieDiscovery();
    return res.json({
      success: true,
      provider: "tmdb",
      ...catalogue,
    });
  } catch (error) {
    return sendTmdbError(res, error);
  }
};

exports.getTmdbMovieCollection = async (req, res) => {
  const page = getPageQuery(req, res);
  if (page === null) return;

  try {
    const collection = await getMovieCollection(
      req.params.category,
      page,
      req.query.region,
      req.query.language,
    );
    return res.json({
      success: true,
      provider: "tmdb",
      collection: req.params.category,
      ...collection,
    });
  } catch (error) {
    return sendTmdbError(res, error);
  }
};

exports.searchTmdbMovies = async (req, res) => {
  const page = getPageQuery(req, res);
  if (page === null) return;
  if (req.query.query !== undefined && typeof req.query.query !== "string") {
    return res.status(400).json({
      success: false,
      code: "INVALID_TMDB_SEARCH",
      message: "Search query must be a single string.",
    });
  }

  try {
    const results = await searchMovies(
      req.query.query || "",
      page,
      req.query.region,
      req.query.language,
    );
    return res.json({
      success: true,
      provider: "tmdb",
      query: req.query.query.trim(),
      ...results,
    });
  } catch (error) {
    return sendTmdbError(res, error);
  }
};

exports.getTmdbMovieDetails = async (req, res) => {
  try {
    const movie = await getMovieDetails(req.params.tmdbId);
    return res.json({
      success: true,
      provider: "tmdb",
      movie,
    });
  } catch (error) {
    return sendTmdbError(res, error);
  }
};
