const mongoose = require("mongoose");

const cinemaDirectoryPriceRuleSchema = new mongoose.Schema(
  {
    scopeKey: { type: String, required: true, unique: true, maxlength: 500 },
    venueSlug: { type: String, required: true, default: "*" },
    movieTmdbId: { type: String, required: true, default: "*" },
    scheduleDate: { type: String, required: true, default: "*" },
    format: { type: String, required: true, default: "*" },
    seatCategory: { type: String, enum: ["regular", "premium", "recliner"], required: true },
    price: { type: Number, min: 1, max: 100000, required: true },
    convenienceFeeFlat: { type: Number, min: 0, max: 10000, default: 18 },
    convenienceFeeRate: { type: Number, min: 0, max: 1, default: 0 },
    taxRate: { type: Number, min: 0, max: 1, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

cinemaDirectoryPriceRuleSchema.index({ venueSlug: 1, movieTmdbId: 1, scheduleDate: 1, format: 1 });

module.exports = mongoose.model("CinemaDirectoryPriceRule", cinemaDirectoryPriceRuleSchema);
