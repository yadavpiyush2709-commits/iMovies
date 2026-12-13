const crypto = require("node:crypto");
const AdminDevice = require("../models/AdminDevice");
const AdminSecurityChallenge = require("../models/AdminSecurityChallenge");
const AdminAuditLog = require("../models/AdminAuditLog");
const { getOwnerEmail, normalizeOwnerEmail } = require("../utils/ownerAdmin.utils");
const { hashAdminProofValue } = require("../utils/adminDevice.utils");

function requireOwnerAdmin(req, res, next) {
  const ownerEmail = getOwnerEmail();
  if (!ownerEmail) {
    return res.status(503).json({
      success: false,
      message: "Owner-only administration is not configured.",
    });
  }

  if (
    req.user?.role !== "admin" ||
    normalizeOwnerEmail(req.user.email) !== ownerEmail ||
    req.user.ownerAdminLogin !== true
  ) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission to access this resource.",
    });
  }

  return next();
}

async function findActiveOwnerDevice(req) {
  const credentialId = req.user?.adminCredentialId;
  if (!credentialId) return null;

  return AdminDevice.findOne({
    ownerUserId: req.user.id,
    credentialId,
    active: true,
    credentialDeviceType: "singleDevice",
    credentialBackedUp: false,
  });
}

async function requireAdminDeviceProof(req, res, next) {
  const credentialId = req.get("X-Admin-Device-Credential");
  const challengeId = req.get("X-Admin-Request-Challenge");
  const nonce = req.get("X-Admin-Request-Nonce");
  const signature = req.get("X-Admin-Request-Signature");

  if (
    !credentialId ||
    credentialId !== req.user?.adminCredentialId ||
    !challengeId ||
    !nonce ||
    !signature ||
    !/^[A-Za-z0-9_-]{20,128}$/.test(challengeId)
  ) {
    return res.status(403).json({
      success: false,
      message: "A registered owner device is required.",
    });
  }

  try {
    const device = await findActiveOwnerDevice(req);
    if (!device) {
      return res.status(403).json({
        success: false,
        message: "A registered owner device is required.",
      });
    }

    const bodyHash = hashAdminProofValue(JSON.stringify(req.body ?? null));
    const challenge = await AdminSecurityChallenge.findOneAndUpdate(
      {
        challengeId,
        purpose: "request",
        ownerUserId: req.user.id,
        credentialId,
        method: req.method,
        targetPath: req.originalUrl,
        bodyHash,
        challengeHash: hashAdminProofValue(nonce),
        expiresAt: { $gt: new Date() },
        usedAt: null,
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );

    if (!challenge) {
      return res.status(403).json({
        success: false,
        message: "The device request proof is invalid or expired.",
      });
    }

    const publicKey = crypto.createPublicKey({
      key: device.requestPublicKey,
      format: "jwk",
    });
    const canonicalRequest = [
      nonce,
      req.method.toUpperCase(),
      req.originalUrl,
      bodyHash,
    ].join("\n");
    const validSignature = crypto.verify(
      "sha256",
      Buffer.from(canonicalRequest),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    );

    if (!validSignature) {
      return res.status(403).json({
        success: false,
        message: "The device request proof is invalid or expired.",
      });
    }

    req.adminDevice = device;
    return next();
  } catch (error) {
    return next(error);
  }
}

function auditAdminAction(req, res, next) {
  AdminAuditLog.create({
    actorId: req.user.id,
    actorEmail: normalizeOwnerEmail(req.user.email),
    credentialId: req.adminDevice.credentialId,
    method: req.method,
    route: `${req.baseUrl}${req.path}`,
  })
    .then((auditRecord) => {
      res.once("finish", () => {
        AdminAuditLog.updateOne(
          { _id: auditRecord._id },
          {
            $set: {
              responseStatus: res.statusCode,
              completedAt: new Date(),
            },
          },
        ).catch((error) => {
          console.error("Could not complete the administration audit record.", error);
        });
      });
      return next();
    })
    .catch((error) => next(error));
}

module.exports = {
  auditAdminAction,
  findActiveOwnerDevice,
  requireAdminDeviceProof,
  requireOwnerAdmin,
};
