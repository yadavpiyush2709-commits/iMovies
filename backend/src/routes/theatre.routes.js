
const express = require("express");

const rateLimit = require("express-rate-limit");

const { searchTheatreDirectory } = require("../controllers/theatreDiscovery.controller");
const {
  getVerifiedTheatres,
  getVerifiedTheatreDetails,
} = require("../controllers/publicTheatre.controller");
const { getAvailableShows } = require("../controllers/show.controller");

const router = express.Router();
const theatreDiscoveryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many theatre searches. Please wait a moment and try again.",
  },
});

router.get("/discovery", theatreDiscoveryLimiter, searchTheatreDirectory);
router.get("/partners", getVerifiedTheatres);
router.get("/partners/:theatreId", getVerifiedTheatreDetails);
router.get("/shows", getAvailableShows);

module.exports = router;
