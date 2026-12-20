export { openCabinetDbFromEnv, openCabinetDbWritableFromEnv } from "./db.js";
export { listAffairePieces, type AffairePieceMeta } from "./pieces.js";
export { normalizeEmail, parseFromAddress } from "./normalize-email.js";
export {
  searchClients,
  getClient,
  findClientsByEmail,
  type CabinetClient,
  type ClientAffaireSummary,
} from "./clients.js";
export {
  searchAffaires,
  getAffaire,
  listAffairesByClientId,
  type AffaireSummary,
  type AffaireDetail,
} from "./affaires.js";
export {
  searchEmails,
  listEmailsByClient,
  listEmailsByAffaire,
  readEmailThread,
  listEmailAttachments,
  EMAIL_BODY_TRUNCATE,
  type EmailThreadSummary,
  type EmailMessage,
  type EmailAttachmentMeta,
} from "./emails.js";
export { resolveAutoLinkClientId } from "./auto-link.js";
