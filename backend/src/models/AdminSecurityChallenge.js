const mongoose = require("mongoose");

const adminSecurityChallengeSchema = new mongoose.Schema(
  {
    challengeId: {
      type: String,
      required: true,
      unique: true,
    },
    challengeHash: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ["google", "registration", "authentication", "request"],
      required: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    credentialId: {
      type: String,
      default: null,
    },
    method: {
      type: String,
      default: null,
    },
    targetPath: {
      type: String,
      default: null,
    },
    bodyHash: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      expires: 0,
    },
    usedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("AdminSecurityChallenge", adminSecurityChallengeSchema);
