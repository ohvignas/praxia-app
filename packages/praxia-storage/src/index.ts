// Public API du module @praxia/storage.

export {
  KEY_DERIVATION_PARAMS,
  deriveKey,
  formatKeyForPragma,
  generateSalt,
} from "./key-derivation.js";
export {
  PraxiaEncryptionError,
  createEncryptedDb,
  openEncryptedDb,
  rekey,
  type EncryptedDbOptions,
} from "./encrypted-db.js";
export { migratePlainToEncrypted, type MigrationOptions } from "./migration-helper.js";
