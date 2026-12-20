// Public API du module @praxia/auth.

export {
  ENTROPY_BITS,
  generateMnemonic,
  isValidMnemonic,
  mnemonicToMasterKey,
  mnemonicToSeed,
} from "./bip39.js";
export {
  deleteSecret,
  getBinarySecret,
  getSecret,
  listAccounts,
  setBinarySecret,
  setSecret,
} from "./keychain.js";
export { backupFromMnemonic, backupMasterKey, restoreMasterKey } from "./recovery.js";
export {
  RECOVERY_FORMAT_VERSION,
  backupToCloud,
  decodeBlobFromCloud,
  encodeBlobForCloud,
  restoreFromCloud,
  validateOptIn,
  type RecoveryBlobClient,
  type RecoveryOptInChoice,
} from "./recovery-sync.js";
export { IdleLock, UnlockThrottle } from "./idle-lock.js";
export {
  ElectronAuthOsProviderStub,
  InMemoryAuthOsProvider,
} from "./os-auth.js";
export type {
  AuthOsProvider,
  IdleLockOptions,
  LockState,
  RecoveryBlob,
  UnlockThrottleOptions,
} from "./types.js";
