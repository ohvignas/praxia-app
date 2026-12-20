export {
  DEFAULT_CALENDARS,
  HttpOtsClient,
  InMemoryOtsClient,
  type HttpOtsClientOptions,
} from "./opentimestamps-client.js";
export { TimestampPublisher, type PublisherOptions, type PublishResult } from "./publisher.js";
export { verifyProof } from "./verifier.js";
export type {
  AuditAnchorClient,
  AuditChainHead,
  OtsClient,
  OtsProof,
  OtsStore,
  OtsVerifyResult,
  OtsVerifyStatus,
} from "./types.js";
