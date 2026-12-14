const mongoose = require("mongoose");

const cinemaDirectoryBookingSchema = new mongoose.Schema(
  {
    bookingNumber: { type: String, required: true, unique: true, maxlength: 40 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    showtimeKey: { type: String, required: true, maxlength: 500 },
    venue: {
      slug: { type: String, required: true },
      name: { type: String, required: true },
      addressLine: { type: String, required: true },
      area: { type: String, required: true },
      city: { type: String, required: true },
      postalCode: { type: String, required: true },
    },
    movie: { tmdbId: { type: String, required: true }, title: { type: String, required: true } },
    scheduleDate: { type: String, required: true },
    timeOfDay: { type: String, required: true },
    timezone: { type: String, required: true, default: "Asia/Kolkata" },
    language: { type: String, required: true },
    format: { type: String, required: true },
    seats: [{
      code: { type: String, required: true },
      category: { type: String, enum: ["regular", "premium", "recliner"], required: true },
      unitPrice: { type: Number, min: 0, required: true },
    }],
    subtotal: { type: Number, min: 0, required: true },
    convenienceFee: { type: Number, min: 0, required: true },
    tax: { type: Number, min: 0, required: true },
    totalAmount: { type: Number, min: 0, required: true },
    priceLabel: { type: String, default: "Estimated; not an official cinema price." },
    bookingStatus: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" },
    paymentStatus: { type: String, enum: ["not_collected"], default: "not_collected" },
    cancellationReason: { type: String, default: "" },
  },
  { timestamps: true },
);

cinemaDirectoryBookingSchema.index({ user: 1, createdAt: -1 });
cinemaDirectoryBookingSchema.index({ showtimeKey: 1, scheduleDate: 1 });

module.exports = mongoose.model("CinemaDirectoryBooking", cinemaDirectoryBookingSchema);
