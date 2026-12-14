const mongoose = require("mongoose");

const cinemaDirectoryLayoutRuleSchema = new mongoose.Schema(
  {
    venueSlug: { type: String, required: true, unique: true, maxlength: 120 },
    rows: { type: Number, min: 4, max: 20, required: true },
    seatsPerRow: { type: Number, min: 4, max: 24, required: true },
    regularRows: { type: Number, min: 1, required: true },
    premiumRows: { type: Number, min: 1, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

cinemaDirectoryLayoutRuleSchema.pre("validate", function validateRows(next) {
  if (this.regularRows + this.premiumRows >= this.rows) {
    this.invalidate("premiumRows", "At least one rear-seat row must remain for the recliner category.");
  }
  next();
});

module.exports = mongoose.model("CinemaDirectoryLayoutRule", cinemaDirectoryLayoutRuleSchema);
