const crypto = require("node:crypto");

function hashAdminProofValue(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function createRandomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function isValidRequestPublicKey(publicKey) {
  if (
    !publicKey ||
    publicKey.kty !== "EC" ||
    publicKey.crv !== "P-256" ||
    typeof publicKey.x !== "string" ||
    typeof publicKey.y !== "string" ||
    publicKey.d !== undefined
  ) {
    return false;
  }

  try {
    const key = crypto.createPublicKey({ key: publicKey, format: "jwk" });
    return key.asymmetricKeyType === "ec" &&
      key.asymmetricKeyDetails?.namedCurve === "prime256v1";
  } catch {
    return false;
  }
}

module.exports = {
  createRandomToken,
  hashAdminProofValue,
  isValidRequestPublicKey,
};
