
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
const router = express.Router();

// Verify admin access
router.get(
  "/access-check",
  authMiddleware,
  authorize("admin"),
  (req, res) => {
    res.json({
      success: true,
      message: "Admin access verified",
      user: req.user,
    });
  }
);

// View pending theatre applications
router.get(
  "/theatres/pending",
  authMiddleware,
  authorize("admin"),
  getPendingTheatres
);

router.get(
  "/theatres",
  authMiddleware,
  authorize("admin"),
  listTheatres
);

router.post(
  "/theatres",
  authMiddleware,
  authorize("admin"),
  createTheatre
);

router.patch(
  "/theatres/:theatreId",
  authMiddleware,
  authorize("admin"),
  updateTheatre
);

router.patch(
  "/theatres/:theatreId/status",
  authMiddleware,
  authorize("admin"),
  setTheatreStatus
);

router.delete(
  "/theatres/:theatreId",
  authMiddleware,
  authorize("admin"),
  archiveTheatre
);

router.get(
  "/theatres/:theatreId/screens",
  authMiddleware,
  authorize("admin"),
  listScreens
);

router.post(
  "/theatres/:theatreId/screens",
  authMiddleware,
  authorize("admin"),
  createScreen
);

router.patch(
  "/screens/:screenId",
  authMiddleware,
  authorize("admin"),
  updateScreen
);

router.get(
  "/screens/:screenId/seats",
  authMiddleware,
  authorize("admin"),
  listScreenSeats
);

router.patch(
  "/screens/:screenId/seats/:seatId",
  authMiddleware,
  authorize("admin"),
  updateSeatCategory
);

router.get(
  "/shows",
  authMiddleware,
  authorize("admin"),
  listShows
);

router.post(
  "/shows",
  authMiddleware,
  authorize("admin"),
  createShow
);

router.patch(
  "/shows/:showId",
  authMiddleware,
  authorize("admin"),
  updateShow
);

router.delete(
  "/shows/:showId",
  authMiddleware,
  authorize("admin"),
  cancelShow
);

// Approve theatre application
router.patch(
  "/theatres/:id/approve",
  authMiddleware,
  authorize("admin"),
  approveTheatre
);

// Reject theatre application
router.patch(
  "/theatres/:id/reject",
  authMiddleware,
  authorize("admin"),
  rejectTheatre
);
// Create a new movie
router.post(
  "/movies",
  authMiddleware,
  authorize("admin"),
  createMovie
);
module.exports = router;
