require("dotenv").config();

const crypto = require("node:crypto");
const mongoose = require("mongoose");
const readline = require("readline");
const connectDatabase = require("../src/config/database");
const User = require("../src/models/User");
const { getOwnerEmail } = require("../src/utils/ownerAdmin.utils");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => {
    rl.question(question, resolve);
  });
}

async function createOwnerAdmin() {
  const ownerEmail = getOwnerEmail();
  if (!/^\S+@\S+\.\S+$/.test(ownerEmail)) {
    throw new Error("Set a valid OWNER_EMAIL in the private backend environment first.");
  }

  await connectDatabase();

  const otherAdmin = await User.findOne({
    role: "admin",
    email: { $ne: ownerEmail },
  }).select("_id");
  if (otherAdmin) {
    throw new Error("Another admin-role account exists. Review it and revoke its role before continuing.");
  }

  const existingUser = await User.findOne({ email: ownerEmail });
  if (existingUser) {
    if (
      !existingUser.isActive ||
      existingUser.registrationStatus === "pending" ||
      existingUser.emailVerified === false
    ) {
      throw new Error("The OWNER_EMAIL account must be active and have a verified email before promotion.");
    }

    if (existingUser.role !== "admin") {
      existingUser.role = "admin";
      await existingUser.save();
    }

    console.log("The configured owner account is provisioned for administration.");
    return;
  }

  const name = (await ask("Owner display name: ")).trim();
  if (name.length < 2 || name.length > 100) {
    throw new Error("Enter a display name between 2 and 100 characters.");
  }

  await User.create({
    name,
    email: ownerEmail,
    password: crypto.randomBytes(64).toString("base64url"),
    role: "admin",
    emailVerified: true,
    registrationStatus: "active",
    isActive: true,
  });

  console.log("The configured owner account is provisioned for Google sign-in.");
}

createOwnerAdmin()
  .catch((error) => {
    console.error("Owner admin provisioning failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await mongoose.disconnect();
  });
