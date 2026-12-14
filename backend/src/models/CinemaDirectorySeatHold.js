const mongoose = require("mongoose");

const cinemaDirectorySeatHoldSchema = new mongoose.Schema(
  {
    showtimeKey: { type: String, required: true, maxlength: 500 },
    seatCode: { type: String, required: true, maxlength: 8 },
    seatCategory: { type: String, enum: ["regular", "premium", "recliner"], required: true },
    status: { type: String, enum: ["locked", "confirmed"], required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    lockId: { type: String, required: true, maxlength: 80 },
    expiresAt: { type: Date, default: null },
    bookingNumber: { type: String, default: null, maxlength: 40 },
  },
  { timestamps: true },
);

cinemaDirectorySeatHoldSchema.index({ showtimeKey: 1, seatCode: 1 }, { unique: true });
cinemaDirectorySeatHoldSchema.index({ status: 1, expiresAt: 1 });
cinemaDirectorySeatHoldSchema.index({ user: 1, lockId: 1 });

module.exports = mongoose.model("CinemaDirectorySeatHold", cinemaDirectorySeatHoldSchema);
