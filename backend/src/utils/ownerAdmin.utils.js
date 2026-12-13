function normalizeOwnerEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function getOwnerEmail() {
  return normalizeOwnerEmail(process.env.OWNER_EMAIL);
}

function getWebAuthnConfig() {
  const frontendUrl = process.env.CLIENT_URL || "http://localhost:5173";
  const origin = new URL(frontendUrl).origin;

  return {
    origin,
    rpID: new URL(origin).hostname,
    rpName: "Tesseract Films",
  };
}

module.exports = {
  getOwnerEmail,
  getWebAuthnConfig,
  normalizeOwnerEmail,
};
