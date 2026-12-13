const { OAuth2Client } = require("google-auth-library");
const {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} = require("@simplewebauthn/server");
const AdminAuditLog = require("../models/AdminAuditLog");
const AdminDevice = require("../models/AdminDevice");
const AdminDeviceEnrollment = require("../models/AdminDeviceEnrollment");
const AdminSecurityChallenge = require("../models/AdminSecurityChallenge");
const User = require("../models/User");
const { generateAdminAuthToken } = require("../utils/auth.utils");
const {
  createRandomToken,
  hashAdminProofValue,
  isValidRequestPublicKey,
} = require("../utils/adminDevice.utils");
const {
  getOwnerEmail,
  getWebAuthnConfig,
  normalizeOwnerEmail,
} = require("../utils/ownerAdmin.utils");

const googleClient = new OAuth2Client();
const GOOGLE_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ENROLLMENT_TTL_MS = 15 * 60 * 1000;
const CHALLENGE_ID_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;

function ownerIsConfigured() {
  return Boolean(getOwnerEmail() && process.env.GOOGLE_CLIENT_ID);
}

function userResponse(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function newChallengeId() {
  return createRandomToken(24);
}

function isValidWebAuthnResponse(credential) {
  return Boolean(
    credential &&
    typeof credential === "object" &&
    credential.type === "public-key" &&
    typeof credential.id === "string" &&
    credential.response &&
    typeof credential.response === "object" &&
    typeof credential.response.clientDataJSON === "string",
  );
}

async function findValidEnrollment(ownerUserId, enrollmentToken) {
  if (typeof enrollmentToken !== "string" || enrollmentToken.length < 32) {
    return null;
  }

  return AdminDeviceEnrollment.findOne({
    tokenHash: hashAdminProofValue(enrollmentToken),
    ownerUserId,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
}

exports.createGoogleLoginChallenge = async (_req, res, next) => {
  try {
    if (!ownerIsConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Owner Google sign-in is not configured.",
      });
    }

    const challengeId = newChallengeId();
    const nonce = createRandomToken();
    await AdminSecurityChallenge.create({
      challengeId,
      challengeHash: hashAdminProofValue(nonce),
      purpose: "google",
      expiresAt: new Date(Date.now() + GOOGLE_CHALLENGE_TTL_MS),
    });

    return res.json({ success: true, challengeId, nonce });
  } catch (error) {
    return next(error);
  }
};

exports.loginOwnerWithGoogle = async (req, res, next) => {
  try {
    const ownerEmail = getOwnerEmail();
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const { credential, challengeId } = req.body || {};

    if (!ownerEmail || !clientId) {
      return res.status(503).json({
        success: false,
        message: "Owner Google sign-in is not configured.",
      });
    }
    if (
      typeof credential !== "string" ||
      typeof challengeId !== "string" ||
      !/^[A-Za-z0-9_-]{20,128}$/.test(challengeId)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid Google sign-in response is required.",
      });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    const payload = ticket.getPayload();
    if (
      !payload ||
      payload.email_verified !== true ||
      normalizeOwnerEmail(payload.email) !== ownerEmail ||
      typeof payload.nonce !== "string"
    ) {
      return res.status(403).json({
        success: false,
        message: "This Google account is not authorized for administration.",
      });
    }

    const consumedChallenge = await AdminSecurityChallenge.findOneAndUpdate(
      {
        challengeId,
        challengeHash: hashAdminProofValue(payload.nonce),
        purpose: "google",
        expiresAt: { $gt: new Date() },
        usedAt: null,
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );
    if (!consumedChallenge) {
      return res.status(401).json({
        success: false,
        message: "The Google sign-in challenge is invalid or expired.",
      });
    }

    const user = await User.findOne({ email: ownerEmail });
    if (
      !user ||
      user.role !== "admin" ||
      user.isActive !== true ||
      user.registrationStatus === "pending"
    ) {
      return res.status(403).json({
        success: false,
        message: "The owner account is not provisioned for administration.",
      });
    }

    await AdminAuditLog.create({
      actorId: user._id,
      actorEmail: ownerEmail,
      credentialId: "google-owner-login",
      method: "POST",
      route: "/api/auth/owner/google",
      responseStatus: 200,
      completedAt: new Date(),
    });

    return res.json({
      success: true,
      token: generateAdminAuthToken(user),
      user: userResponse(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.getOwnerDeviceStatus = async (req, res, next) => {
  try {
    const device = await AdminDevice.findOne({
      ownerUserId: req.user.id,
      active: true,
      credentialDeviceType: "singleDevice",
      credentialBackedUp: false,
    }).select("_id");

    return res.json({ success: true, enrolled: Boolean(device) });
  } catch (error) {
    return next(error);
  }
};

exports.createDeviceRegistrationOptions = async (req, res, next) => {
  try {
    const { enrollmentToken } = req.body || {};
    const enrollment = await findValidEnrollment(req.user.id, enrollmentToken);
    if (!enrollment) {
      return res.status(403).json({
        success: false,
        message: "A valid owner-issued enrollment code is required.",
      });
    }

    const activeDevice = await AdminDevice.findOne({
      ownerUserId: req.user.id,
      active: true,
    });
    if (activeDevice) {
      return res.status(409).json({
        success: false,
        message: "An owner device is already enrolled. Revoke it through the recovery procedure first.",
      });
    }

    const { origin, rpID, rpName } = getWebAuthnConfig();
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: Buffer.from(String(req.user.id)),
      userName: normalizeOwnerEmail(req.user.email),
      userDisplayName: req.user.name,
      attestationType: "none",
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "required",
        userVerification: "required",
      },
      preferredAuthenticatorType: "localDevice",
      timeout: 60_000,
    });

    const challengeId = newChallengeId();
    await AdminSecurityChallenge.create({
      challengeId,
      challengeHash: hashAdminProofValue(options.challenge),
      purpose: "registration",
      ownerUserId: req.user.id,
      expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS),
    });

    return res.json({ success: true, challengeId, options });
  } catch (error) {
    return next(error);
  }
};

exports.verifyDeviceRegistration = async (req, res, next) => {
  try {
    const {
      enrollmentToken,
      challengeId,
      credential,
      requestPublicKey,
    } = req.body || {};
    const enrollment = await findValidEnrollment(req.user.id, enrollmentToken);
    if (!enrollment || !isValidRequestPublicKey(requestPublicKey)) {
      return res.status(403).json({
        success: false,
        message: "The owner device enrollment could not be verified.",
      });
    }
    if (!CHALLENGE_ID_PATTERN.test(challengeId || "") || !isValidWebAuthnResponse(credential)) {
      return res.status(400).json({
        success: false,
        message: "A valid device registration response is required.",
      });
    }

    const challenge = await AdminSecurityChallenge.findOneAndUpdate(
      {
        challengeId,
        purpose: "registration",
        ownerUserId: req.user.id,
        expiresAt: { $gt: new Date() },
        usedAt: null,
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );
    if (!challenge) {
      return res.status(401).json({
        success: false,
        message: "The device registration challenge is invalid or expired.",
      });
    }

    const { origin, rpID } = getWebAuthnConfig();
    const verification = await verifyRegistrationResponse({
      response: credential,
      expectedChallenge: (providedChallenge) =>
        hashAdminProofValue(providedChallenge) === challenge.challengeHash,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    const registrationInfo = verification.registrationInfo;
    if (
      !verification.verified ||
      !registrationInfo ||
      !registrationInfo.userVerified ||
      registrationInfo.credentialDeviceType !== "singleDevice" ||
      registrationInfo.credentialBackedUp
    ) {
      return res.status(403).json({
        success: false,
        message: "Use a non-synchronizing Windows Hello credential on this device.",
      });
    }

    const consumedEnrollment = await AdminDeviceEnrollment.findOneAndUpdate(
      {
        _id: enrollment._id,
        ownerUserId: req.user.id,
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );
    if (!consumedEnrollment) {
      return res.status(403).json({
        success: false,
        message: "The owner-issued enrollment code is invalid or already used.",
      });
    }

    const credentialInfo = registrationInfo.credential;
    const device = await AdminDevice.create({
      ownerUserId: req.user.id,
      credentialId: credentialInfo.id,
      credentialPublicKey: Buffer.from(credentialInfo.publicKey).toString("base64url"),
      counter: credentialInfo.counter,
      transports: credentialInfo.transports || [],
      credentialDeviceType: registrationInfo.credentialDeviceType,
      credentialBackedUp: registrationInfo.credentialBackedUp,
      requestPublicKey,
      active: true,
      lastUsedAt: new Date(),
    });

    await AdminAuditLog.create({
      actorId: req.user.id,
      actorEmail: normalizeOwnerEmail(req.user.email),
      credentialId: device.credentialId,
      method: "POST",
      route: "/api/auth/owner/device/registration/verify",
      responseStatus: 201,
      completedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      token: generateAdminAuthToken(req.user, device.credentialId),
      credentialId: device.credentialId,
    });
  } catch (error) {
    return next(error);
  }
};

exports.createDeviceAuthenticationOptions = async (req, res, next) => {
  try {
    const device = await AdminDevice.findOne({
      ownerUserId: req.user.id,
      active: true,
      credentialDeviceType: "singleDevice",
      credentialBackedUp: false,
    });
    if (!device) {
      return res.status(404).json({
        success: false,
        message: "No owner laptop is enrolled. Use the owner recovery procedure.",
      });
    }

    const { rpID } = getWebAuthnConfig();
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: [{
        id: device.credentialId,
        transports: device.transports,
      }],
      userVerification: "required",
      timeout: 60_000,
    });
    const challengeId = newChallengeId();
    await AdminSecurityChallenge.create({
      challengeId,
      challengeHash: hashAdminProofValue(options.challenge),
      purpose: "authentication",
      ownerUserId: req.user.id,
      credentialId: device.credentialId,
      expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS),
    });

    return res.json({ success: true, challengeId, options });
  } catch (error) {
    return next(error);
  }
};

exports.verifyDeviceAuthentication = async (req, res, next) => {
  try {
    const { challengeId, credential } = req.body || {};
    if (!CHALLENGE_ID_PATTERN.test(challengeId || "") || !isValidWebAuthnResponse(credential)) {
      return res.status(400).json({
        success: false,
        message: "A valid device authentication response is required.",
      });
    }

    const challenge = await AdminSecurityChallenge.findOneAndUpdate(
      {
        challengeId,
        purpose: "authentication",
        ownerUserId: req.user.id,
        expiresAt: { $gt: new Date() },
        usedAt: null,
      },
      { $set: { usedAt: new Date() } },
      { new: true },
    );
    if (!challenge) {
      return res.status(401).json({
        success: false,
        message: "The device authentication challenge is invalid or expired.",
      });
    }

    const device = await AdminDevice.findOne({
      ownerUserId: req.user.id,
      credentialId: challenge.credentialId,
      active: true,
    });
    if (
      !device ||
      device.credentialDeviceType !== "singleDevice" ||
      device.credentialBackedUp
    ) {
      return res.status(403).json({
        success: false,
        message: "The registered owner laptop is not available.",
      });
    }

    const { origin, rpID } = getWebAuthnConfig();
    const verification = await verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: (providedChallenge) =>
        hashAdminProofValue(providedChallenge) === challenge.challengeHash,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: device.credentialId,
        publicKey: Buffer.from(device.credentialPublicKey, "base64url"),
        counter: device.counter,
        transports: device.transports,
      },
      requireUserVerification: true,
      advancedFIDOConfig: { userVerification: "required" },
    });

    const authenticationInfo = verification.authenticationInfo;
    if (
      !verification.verified ||
      !authenticationInfo.userVerified ||
      authenticationInfo.credentialDeviceType !== "singleDevice" ||
      authenticationInfo.credentialBackedUp
    ) {
      return res.status(403).json({
        success: false,
        message: "Windows Hello verification failed for the registered device.",
      });
    }

    await AdminDevice.updateOne(
      { _id: device._id, active: true },
      {
        $set: {
          counter: authenticationInfo.newCounter,
          lastUsedAt: new Date(),
        },
      },
    );
    await AdminAuditLog.create({
      actorId: req.user.id,
      actorEmail: normalizeOwnerEmail(req.user.email),
      credentialId: device.credentialId,
      method: "POST",
      route: "/api/auth/owner/device/authentication/verify",
      responseStatus: 200,
      completedAt: new Date(),
    });

    return res.json({
      success: true,
      token: generateAdminAuthToken(req.user, device.credentialId),
      credentialId: device.credentialId,
    });
  } catch (error) {
    return next(error);
  }
};
