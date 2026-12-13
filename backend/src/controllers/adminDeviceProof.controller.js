const AdminSecurityChallenge = require("../models/AdminSecurityChallenge");
const { createRandomToken, hashAdminProofValue } = require("../utils/adminDevice.utils");
const { findActiveOwnerDevice } = require("../middlewares/ownerAdmin.middleware");

const CHALLENGE_TTL_MS = 30 * 1000;
const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

exports.createRequestChallenge = async (req, res, next) => {
  try {
    const {
      credentialId,
      method,
      targetPath,
      bodyHash,
    } = req.body || {};
    const device = await findActiveOwnerDevice(req);

    if (
      !device ||
      credentialId !== device.credentialId ||
      typeof method !== "string" ||
      !allowedMethods.has(method.toUpperCase()) ||
      typeof targetPath !== "string" ||
      !targetPath.startsWith("/api/admin/") ||
      targetPath === "/api/admin/device-proof/challenges" ||
      targetPath.includes("\\") ||
      targetPath.includes("#") ||
      targetPath.length > 2048 ||
      typeof bodyHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(bodyHash)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid owner-device proof request.",
      });
    }

    const challengeId = createRandomToken();
    const nonce = createRandomToken();
    await AdminSecurityChallenge.create({
      challengeId,
      challengeHash: hashAdminProofValue(nonce),
      purpose: "request",
      ownerUserId: req.user.id,
      credentialId: device.credentialId,
      method: method.toUpperCase(),
      targetPath,
      bodyHash,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    });

    return res.json({
      success: true,
      challengeId,
      nonce,
    });
  } catch (error) {
    return next(error);
  }
};
