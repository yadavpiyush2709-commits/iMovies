
const express = require("express");
const rateLimit = require("express-rate-limit");

const authMiddleware = require("../middlewares/auth.middleware");
const authorize = require("../middlewares/role.middleware");
const {
  auditAdminAction,
  requireAdminDeviceProof,
  requireOwnerAdmin,
} = require("../middlewares/ownerAdmin.middleware");
const { createRequestChallenge } = require("../controllers/adminDeviceProof.controller");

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

const adminDeviceChallengeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(authMiddleware, authorize("admin"), requireOwnerAdmin);
router.post(
  "/device-proof/challenges",
  adminDeviceChallengeLimiter,
  createRequestChallenge,
);
router.use(requireAdminDeviceProof, auditAdminAction);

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

// Approve theatre application
router.patch("/theatres/:id/approve", approveTheatre);

// Reject theatre application
router.patch("/theatres/:id/reject", rejectTheatre);
// Create a new movie
router.post("/movies", createMovie);
module.exports = router;
