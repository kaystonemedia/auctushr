const { safeStorage } = require('electron');

// Settings that hold login tokens. They are encrypted with the operating system's
// protection for this Windows user (Electron safeStorage) before they are written to
// the settings file, instead of being stored as plain JSON.
const SECRET_KEYS = new Set(['authToken', 'authRefreshToken', 'webAppAuthData', 'authUser', 'userData']);
const MARKER = '__encrypted';

function canEncrypt() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch (_) {
    return false;
  }
}

function encrypt(value) {
  return { [MARKER]: safeStorage.encryptString(JSON.stringify(value)).toString('base64') };
}

function isEncrypted(value) {
  return Boolean(value && typeof value === 'object' && typeof value[MARKER] === 'string');
}

// Wraps an electron-store instance. Only get/set/delete are used by the app.
function createSecureStore(store) {
  return {
    get(key, defaultValue) {
      const raw = store.get(key, defaultValue);
      if (!SECRET_KEYS.has(key) || raw === undefined || raw === null) return raw;
      if (isEncrypted(raw)) {
        // Before the app is ready Windows cannot decrypt yet; keep the saved value
        if (!canEncrypt()) return defaultValue;
        try {
          return JSON.parse(safeStorage.decryptString(Buffer.from(raw[MARKER], 'base64')));
        } catch (error) {
          // Encrypted under another Windows user or a reset key: treat as signed out
          console.warn(`Could not decrypt saved ${key}; it will be cleared`);
          store.delete(key);
          return defaultValue;
        }
      }
      // Saved by an older version in plain text: encrypt it now
      if (canEncrypt()) store.set(key, encrypt(raw));
      return raw;
    },
    set(key, value) {
      if (SECRET_KEYS.has(key) && value !== undefined && value !== null && canEncrypt()) {
        return store.set(key, encrypt(value));
      }
      return store.set(key, value);
    },
    delete(key) {
      return store.delete(key);
    },
  };
}

module.exports = { createSecureStore, SECRET_KEYS };
