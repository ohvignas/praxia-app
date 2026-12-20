import { timingSafeEqual } from "node:crypto";

import type { PraxiaAuth, PraxiaIdentity } from "../api/v1/praxia/context.js";
import { DEFAULT_CABINET_ID } from "../persistence/schema.js";

const DESKTOP_IDENTITY: PraxiaIdentity = {
  userId: 42,
  cabinetId: DEFAULT_CABINET_ID,
  isAdmin: true,
};

export function createDesktopTokenAuth(token: string | undefined): PraxiaAuth | null {
  if (!token || token.length < 32) return null;
  const expected = Buffer.from(token);

  return {
    // eslint-disable-next-line @typescript-eslint/require-await
    verifyBearer: async (candidate) => {
      if (!candidate) return null;
      const actual = Buffer.from(candidate);
      if (actual.length !== expected.length) return null;
      return timingSafeEqual(actual, expected) ? DESKTOP_IDENTITY : null;
    },
  };
}
