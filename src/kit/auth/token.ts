import { createHash, timingSafeEqual } from "node:crypto";

import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";

import { checkBearer } from "./bearer";
import { AuthConfigError } from "./types";
import type { Auth, AuthEnv } from "./types";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** One fixed token, for a single user or a gateway in front of the server. */
export const tokenAuth = (env: AuthEnv): Auth => {
  const secret = env.MCP_AUTH_TOKEN ?? "";
  if (secret === "") {
    throw new AuthConfigError(
      "Set MCP_AUTH_TOKEN, or choose another AUTH_MODE."
    );
  }
  const expected = digest(secret);
  const verifier = {
    // eslint-disable-next-line require-await -- the interface is async
    verifyAccessToken: async (token: string) => {
      if (!timingSafeEqual(digest(token), expected)) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Wrong token");
      }
      return {
        clientId: "static-token",
        // The SDK refuses tokens without an expiration.
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        scopes: [],
        token,
      };
    },
  };
  return {
    // eslint-disable-next-line promise-function-async -- already a promise
    check: (request) => checkBearer(request, { verifier }),
  };
};
