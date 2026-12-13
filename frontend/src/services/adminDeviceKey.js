const DATABASE_NAME = "tesseract-admin-device";
const STORE_NAME = "request-keys";

function openKeyDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("This browser could not open secure device storage."));
  });
}

async function savePrivateKey(credentialId, privateKey) {
  const database = await openKeyDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(privateKey, credentialId);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(new Error("This browser could not save the device key."));
      transaction.onabort = () => reject(new Error("Saving the device key was cancelled."));
    });
  } finally {
    database.close();
  }
}

export async function createDeviceRequestKey(credentialId) {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
    throw new Error("This browser does not support secure device-bound administration.");
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  if (keyPair.privateKey.extractable) {
    throw new Error("The browser could not create a non-exportable device key.");
  }

  await savePrivateKey(credentialId, keyPair.privateKey);
  return { publicKey, privateKey: keyPair.privateKey };
}

export async function loadDeviceRequestKey(credentialId) {
  const database = await openKeyDatabase();
  try {
    const privateKey = await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(credentialId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(new Error("This browser could not read the registered device key."));
    });

    if (
      !privateKey ||
      privateKey.type !== "private" ||
      privateKey.extractable ||
      privateKey.algorithm.name !== "ECDSA"
    ) {
      throw new Error("The registered laptop's private device key is unavailable. Use the owner recovery procedure.");
    }

    return privateKey;
  } finally {
    database.close();
  }
}

export async function signDeviceRequest(privateKey, canonicalRequest) {
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new TextEncoder().encode(canonicalRequest),
  );

  return toBase64Url(new Uint8Array(signature));
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
