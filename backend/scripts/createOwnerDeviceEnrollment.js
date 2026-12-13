require("dotenv").config();

const crypto = require("node:crypto");
const mongoose = require("mongoose");
const readline = require("readline");
const connectDatabase = require("../src/config/database");
const AdminAuditLog = require("../src/models/AdminAuditLog");
const AdminDevice = require("../src/models/AdminDevice");
const AdminDeviceEnrollment = require("../src/models/AdminDeviceEnrollment");
const User = require("../src/models/User");
const { getOwnerEmail } = require("../src/utils/ownerAdmin.utils");
const { hashAdminProofValue } = require("../src/utils/adminDevice.utils");

const ENROLLMENT_TTL_MS = 15 * 60 * 1000;
const revokeExisting = process.argv.includes("--revoke-existing");
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => {
    rl.question(question, resolve);
  });
}

async function createEnrollmentCode() {
  const ownerEmail = getOwnerEmail();
  if (!/^\S+@\S+\.\S+$/.test(ownerEmail)) {
    throw new Error("Set a valid OWNER_EMAIL in the private backend environment first.");
  }

  await connectDatabase();
  const owner = await User.findOne({
    email: ownerEmail,
    role: "admin",
    isActive: true,
  });
  if (!owner) {
    throw new Error("The active owner admin account must be provisioned first.");
  }

  const activeDevice = await AdminDevice.findOne({
    ownerUserId: owner._id,
    active: true,
  });
  if (activeDevice && !revokeExisting) {
    throw new Error("An owner device already exists. Use the documented recovery procedure to replace it.");
  }

  if (activeDevice) {
    const confirmation = await ask("Type REVOKE to disable the current owner device and issue a replacement code: ");
    if (confirmation !== "REVOKE") {
      throw new Error("Device replacement was not confirmed.");
    }

    activeDevice.active = false;
    await activeDevice.save();
    await AdminAuditLog.create({
      actorId: owner._id,
      actorEmail: ownerEmail,
      credentialId: activeDevice.credentialId,
      method: "CLI",
      route: "/owner/device/revoke-and-reenroll",
      responseStatus: 200,
      completedAt: new Date(),
    });
  }

  await AdminDeviceEnrollment.updateMany(
    { ownerUserId: owner._id, usedAt: null },
    { $set: { usedAt: new Date() } },
  );

  const token = crypto.randomBytes(32).toString("base64url");
  await AdminDeviceEnrollment.create({
    tokenHash: hashAdminProofValue(token),
    ownerUserId: owner._id,
    expiresAt: new Date(Date.now() + ENROLLMENT_TTL_MS),
  });
  await AdminAuditLog.create({
    actorId: owner._id,
    actorEmail: ownerEmail,
    credentialId: activeDevice?.credentialId || "pending-owner-device",
    method: "CLI",
    route: "/owner/device/enrollment-issued",
    responseStatus: 201,
    completedAt: new Date(),
  });

  console.log("\nOwner device enrollment code (valid for 15 minutes; shown once):");
  console.log(token);
}

createEnrollmentCode()
  .catch((error) => {
    console.error("Owner device enrollment failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await mongoose.disconnect();
  });
