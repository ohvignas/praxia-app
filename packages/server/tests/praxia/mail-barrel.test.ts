import { describe, it, expect } from "vitest";
import {
  handleConnectImap, handleListAccounts, handleDisconnectAccount, handleSyncAccount,
  handleListFolders, handleListThreads, handleGetThread, handleSendMail, handleMarkThreadSeen,
} from "../../src/api/v1/praxia/index.js";

describe("praxia barrel reexports mail handlers", () => {
  it("expose les 9 handlers mail", () => {
    for (const fn of [handleConnectImap, handleListAccounts, handleDisconnectAccount, handleSyncAccount, handleListFolders, handleListThreads, handleGetThread, handleSendMail, handleMarkThreadSeen]) {
      expect(typeof fn).toBe("function");
    }
  });
});
