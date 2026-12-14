const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getDirectoryVenue,
  getOwnerSuppliedSnapshot,
  getMovieDirectoryShowtimes,
  listDirectoryAttractions,
  listDirectoryMovies,
  listDirectoryShowtimes,
  listDirectoryVenues,
} = require("../controllers/cinemaDirectory.controller");

const router = express.Router();
const directoryReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many cinema directory requests. Please try again shortly.",
  },
});

router.use(directoryReadLimiter);
router.get("/source", getOwnerSuppliedSnapshot);
router.get("/venues", listDirectoryVenues);
router.get("/venues/:slug", getDirectoryVenue);
router.get("/movies", listDirectoryMovies);
router.get("/movies/:tmdbId/showtimes", getMovieDirectoryShowtimes);
router.get("/attractions", listDirectoryAttractions);
router.get("/showtimes", listDirectoryShowtimes);

module.exports = router;
