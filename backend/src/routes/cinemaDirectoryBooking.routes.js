const express = require("express");
const authMiddleware = require("../middlewares/auth.middleware");
const authorize = require("../middlewares/role.middleware");
const {
  cancelPrototypeBooking,
  confirmPrototypeBooking,
  getPrototypeBooking,
  getPrototypeSeats,
  listPrototypeBookings,
  lockPrototypeSeats,
  releasePrototypeSeats,
} = require("../controllers/cinemaDirectoryBooking.controller");

const router = express.Router();
router.get("/prototype/showtimes/:showtimeKey/seats", getPrototypeSeats);
router.post(
  "/prototype/showtimes/:showtimeKey/lock",
  authMiddleware,
  authorize("customer"),
  lockPrototypeSeats,
);
router.delete(
  "/prototype/showtimes/:showtimeKey/lock/:lockId",
  authMiddleware,
  authorize("customer"),
  releasePrototypeSeats,
);
router.post(
  "/prototype/bookings",
  authMiddleware,
  authorize("customer"),
  confirmPrototypeBooking,
);
router.get(
  "/prototype/bookings/mine",
  authMiddleware,
  authorize("customer"),
  listPrototypeBookings,
);
router.get(
  "/prototype/bookings/:bookingNumber",
  authMiddleware,
  authorize("customer"),
  getPrototypeBooking,
);
router.delete(
  "/prototype/bookings/:bookingNumber",
  authMiddleware,
  authorize("customer"),
  cancelPrototypeBooking,
);

module.exports = router;
