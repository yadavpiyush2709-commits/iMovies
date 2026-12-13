const {
  normalizeSearchFilters,
  searchTheatres,
} = require("../services/theatreDiscovery.service");

exports.searchTheatreDirectory = async (req, res, next) => {
  try {
    const filters = normalizeSearchFilters(req.query);
    const theatres = await searchTheatres(filters);
    return res.json({
      success: true,
      provider: "openstreetmap",
      attribution: "© OpenStreetMap contributors",
      isExhaustive: false,
      verificationStatus: "discovered",
      bookable: false,
      count: theatres.length,
      theatres,
    });
  } catch (error) {
    return next(error);
  }
};
