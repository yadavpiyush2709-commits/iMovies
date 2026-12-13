import { signDeviceRequest } from "./adminDeviceKey";

async function sha256(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readJson(response) {
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The admin service returned an invalid response.");
  }
  if (!response.ok || data?.success !== true) {
    const error = new Error(data?.message || `Admin request failed with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function createAdminRequestProof({
  apiBaseUrl,
  adminSession,
  method,
  targetPath,
  body,
}) {
  if (!adminSession?.token || !adminSession?.credentialId || !adminSession?.requestPrivateKey) {
    throw new Error("The registered owner laptop must be verified before admin access.");
  }

  const bodyHash = await sha256(JSON.stringify(body ?? null));
  const challengeResponse = await fetch(`${apiBaseUrl}/admin/device-proof/challenges`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminSession.token}`,
    },
    body: JSON.stringify({
      credentialId: adminSession.credentialId,
      method,
      targetPath,
      bodyHash,
    }),
  });
  const challenge = await readJson(challengeResponse);
  const canonicalRequest = [
    challenge.nonce,
    method.toUpperCase(),
    targetPath,
    bodyHash,
  ].join("\n");
  const signature = await signDeviceRequest(
    adminSession.requestPrivateKey,
    canonicalRequest,
  );

  return {
    "X-Admin-Device-Credential": adminSession.credentialId,
    "X-Admin-Request-Challenge": challenge.challengeId,
    "X-Admin-Request-Nonce": challenge.nonce,
    "X-Admin-Request-Signature": signature,
  };
}
