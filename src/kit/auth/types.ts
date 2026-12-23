import type { AuthInfo } from "@modelcontextprotocol/server";

/**
 * Either the caller or the refusal to send back. A tagged result, because
 * `instanceof Response` can be wrong: adapters may replace the global class.
 */
export type AuthResult =
  | { caller: AuthInfo; ok: true }
  | { ok: false; refusal: Response };

/**
 * Everything the server needs to know about signing in. To use your own way,
 * return an object with this shape from `src/auth.ts`.
 */
export interface Auth {
  check: (request: Request) => Promise<AuthResult>;
  /** Answers addresses that belong to signing in, such as OAuth metadata. */
  routes?: (request: Request) => Promise<Response | undefined>;
}

export interface AuthEnv {
  /** "token" (default), "oauth" or "none". */
  AUTH_MODE?: string;
  /** token: the secret clients send as `Authorization: Bearer <secret>`. */
  MCP_AUTH_TOKEN?: string;
  /** oauth: address of the OAuth or OpenID Connect server. */
  OAUTH_ISSUER?: string;
  /** oauth: who may enter, e-mails or `sub` values separated by commas. */
  OAUTH_ALLOWED?: string;
  /** oauth: expected `aud` of the tokens. Defaults to the address of /mcp. */
  OAUTH_AUDIENCE?: string;
  /** oauth: scopes clients should ask for, separated by spaces. */
  OAUTH_SCOPES?: string;
  /** oauth: public address of this server, without a path. */
  PUBLIC_URL?: string;
  /** none: hostnames to answer besides localhost, separated by commas. */
  ALLOWED_HOSTS?: string;
}

/** Wrong or missing settings. The message is safe to log. */
export class AuthConfigError extends Error {
  override name = "AuthConfigError";
}

/** Treats an empty setting, as left by `${NAME:-}` in Compose, like none. */
export const withDefault = (value: string | undefined, fallback: string) =>
  value === undefined || value === "" ? fallback : value;
