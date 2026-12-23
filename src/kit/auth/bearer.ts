import {
  bearerAuthChallengeResponse,
  verifyBearerToken,
} from "@modelcontextprotocol/server";
import type { VerifyBearerTokenOptions } from "@modelcontextprotocol/server";

import type { AuthResult } from "./types";

/** Checks the Authorization header, or builds the refusal the MCP spec asks for. */
export const checkBearer = async (
  request: Request,
  options: VerifyBearerTokenOptions
): Promise<AuthResult> => {
  try {
    const caller = await verifyBearerToken(
      request.headers.get("Authorization"),
      options
    );
    return { caller, ok: true };
  } catch (error) {
    return { ok: false, refusal: bearerAuthChallengeResponse(error, options) };
  }
};
