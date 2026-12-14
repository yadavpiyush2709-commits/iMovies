
const express = require("express");

const authMiddleware = require("../middlewares/auth.middleware");
const authorize = require("../middlewares/role.middleware");

const {
  getPendingTheatres,
  approveTheatre,
  rejectTheatre,
  createMovie,
} = require("../controllers/admin.controller");
const {
  listTheatres,
  createTheatre,
  updateTheatre,
  setTheatreStatus,
  archiveTheatre,
  listScreens,
  listScreenSeats,
  createScreen,
  updateScreen,
  updateSeatCategory,
  listShows,
  createShow,
  updateShow,
  cancelShow,
} = require("../controllers/adminTheatre.controller");
const {
  cancelDirectoryShowtime,
  createDirectoryShowtime,
  createDirectoryVenue,
  listDirectoryShowtimes,
  listDirectoryVenues,
  setDirectoryVenueStatus,
  updateDirectoryShowtime,
  updateDirectoryVenue,
} = require("../controllers/adminCinemaDirectory.controller");
const {
  deleteDirectoryPricing,
  cancelAdminPrototypeBooking,
  listDirectoryPricing,
  listAdminPrototypeBookings,
  upsertDirectoryPricing,
  deleteDirectoryLayout,
  getDirectoryLayout,
  upsertDirectoryLayout,
} = require("../controllers/cinemaDirectoryBooking.controller");
const router = express.Router();

router.use(authMiddleware, authorize("admin"));

router.get("/access-check", (req, res) => {
  res.json({
    success: true,
    message: "Admin access verified",
    user: req.user,
  });
});

// View pending theatre applications
router.get("/theatres/pending", getPendingTheatres);

router.get("/theatres", listTheatres);

router.post("/theatres", createTheatre);

router.patch("/theatres/:theatreId", updateTheatre);

router.patch("/theatres/:theatreId/status", setTheatreStatus);

router.delete("/theatres/:theatreId", archiveTheatre);

router.get("/theatres/:theatreId/screens", listScreens);

router.post("/theatres/:theatreId/screens", createScreen);

router.patch("/screens/:screenId", updateScreen);

router.get("/screens/:screenId/seats", listScreenSeats);

router.patch("/screens/:screenId/seats/:seatId", updateSeatCategory);

router.get("/shows", listShows);

router.post("/shows", createShow);

router.patch("/shows/:showId", updateShow);

router.delete("/shows/:showId", cancelShow);

router.get("/cinema-directory/venues", listDirectoryVenues);
router.post("/cinema-directory/venues", createDirectoryVenue);
router.patch("/cinema-directory/venues/:venueId", updateDirectoryVenue);
router.patch("/cinema-directory/venues/:venueId/status", setDirectoryVenueStatus);
router.get("/cinema-directory/showtimes", listDirectoryShowtimes);
router.post("/cinema-directory/showtimes", createDirectoryShowtime);
router.patch("/cinema-directory/showtimes/:showtimeId", updateDirectoryShowtime);
router.delete("/cinema-directory/showtimes/:showtimeId", cancelDirectoryShowtime);
router.get("/cinema-directory/pricing", listDirectoryPricing);
router.put("/cinema-directory/pricing", upsertDirectoryPricing);
router.delete("/cinema-directory/pricing/:scopeKey", deleteDirectoryPricing);
router.get("/cinema-directory/layout", getDirectoryLayout);
router.put("/cinema-directory/layout", upsertDirectoryLayout);
router.delete("/cinema-directory/layout/:venueSlug", deleteDirectoryLayout);
router.get("/cinema-directory/prototype-bookings", listAdminPrototypeBookings);
router.patch(
  "/cinema-directory/prototype-bookings/:bookingNumber/cancel",
  cancelAdminPrototypeBooking,
);

// Approve theatre application
router.patch("/theatres/:id/approve", approveTheatre);

// Reject theatre application
router.patch("/theatres/:id/reject", rejectTheatre);
// Create a new movie
router.post("/movies", createMovie);
module.exports = router;
