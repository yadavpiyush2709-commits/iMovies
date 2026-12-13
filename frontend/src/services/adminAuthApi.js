import {
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import {
  createDeviceRequestKey,
  loadDeviceRequestKey,
} from "./adminDeviceKey";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

async function request(path, { method = "GET", token, body } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Unable to connect to the owner authentication service.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The owner authentication service returned an invalid response.");
  }
  if (!response.ok || data?.success !== true) {
    const error = new Error(data?.message || `Owner authentication failed with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export function getGoogleLoginChallenge() {
  return request("/auth/owner/google/challenge");
}

export function loginOwnerWithGoogle(credential, challengeId) {
  return request("/auth/owner/google", {
    method: "POST",
    body: { credential, challengeId },
  });
}

export function getOwnerDeviceStatus(token) {
  return request("/auth/owner/device/status", { token });
}

export async function registerOwnerDevice(token, enrollmentToken) {
  const registration = await request("/auth/owner/device/registration/options", {
    method: "POST",
    token,
    body: { enrollmentToken },
  });
  const credential = await startRegistration({
    optionsJSON: registration.options,
  });
  const requestKey = await createDeviceRequestKey(credential.id);

  try {
    const result = await request("/auth/owner/device/registration/verify", {
      method: "POST",
      token,
      body: {
        enrollmentToken,
        challengeId: registration.challengeId,
        credential,
        requestPublicKey: requestKey.publicKey,
      },
    });
    return {
      token: result.token,
      credentialId: result.credentialId,
      requestPrivateKey: requestKey.privateKey,
    };
  } catch (error) {
    throw error;
  }
}

export async function authenticateOwnerDevice(token) {
  const authentication = await request("/auth/owner/device/authentication/options", {
    method: "POST",
    token,
    body: {},
  });
  const credential = await startAuthentication({
    optionsJSON: authentication.options,
  });
  const result = await request("/auth/owner/device/authentication/verify", {
    method: "POST",
    token,
    body: {
      challengeId: authentication.challengeId,
      credential,
    },
  });
  const requestPrivateKey = await loadDeviceRequestKey(result.credentialId);

  return {
    token: result.token,
    credentialId: result.credentialId,
    requestPrivateKey,
  };
}

export function loadGoogleIdentityServices() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (window.__tesseractGoogleScriptPromise) {
    return window.__tesseractGoogleScriptPromise;
  }

  window.__tesseractGoogleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google sign-in could not be loaded."));
    document.head.appendChild(script);
  });

  return window.__tesseractGoogleScriptPromise;
}
