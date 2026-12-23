import {
  getOAuthProtectedResourceMetadataUrl,
  OAuthError,
  OAuthErrorCode,
  oauthMetadataResponse,
} from "@modelcontextprotocol/server";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { JWTPayload, JWTVerifyGetKey } from "jose";

import { checkBearer } from "./bearer";
import { discover } from "./discovery";
import type { Metadata } from "./discovery";
import { AuthConfigError, withDefault } from "./types";
import type { Auth, AuthEnv } from "./types";

/** Signatures only: with HMAC a public key could be used to forge a token. */
const ALGORITHMS = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
  "Ed25519",
];

const list = (value: string | undefined, separator: RegExp) =>
  (value ?? "").split(separator).filter((item) => item !== "");

const address = (env: AuthEnv, name: "OAUTH_ISSUER" | "PUBLIC_URL"): URL => {
  let url: URL;
  try {
    url = new URL(env[name] ?? "");
  } catch {
    throw new AuthConfigError(`Set ${name} to a full address.`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) {
    throw new AuthConfigError(`${name} must start with https://.`);
  }
  return url;
};

/** True for a bad token, false when the keys could not be fetched. */
const isBadToken = (error: unknown): boolean =>
  error instanceof errors.JWTClaimValidationFailed ||
  error instanceof errors.JWTExpired ||
  error instanceof errors.JWTInvalid ||
  error instanceof errors.JWSInvalid ||
  error instanceof errors.JWSSignatureVerificationFailed ||
  error instanceof errors.JOSEAlgNotAllowed ||
  error instanceof errors.JOSENotSupported ||
  error instanceof errors.JWKSNoMatchingKey;

interface Allowed {
  /** In lower case, because the case of an e-mail does not matter. */
  emails: Set<string>;
  everyone: boolean;
  /** Exactly as written, because the case of a `sub` matters. */
  subs: Set<string>;
}

interface Settings {
  allowed: Allowed;
  audience: string;
  issuer: URL;
  /** Exactly as written in OAUTH_ISSUER, because issuers compare as text. */
  issuerName: string;
  resource: URL;
  scopes: string[];
}

const readSettings = (env: AuthEnv): Settings => {
  const resource = new URL("/mcp", address(env, "PUBLIC_URL"));
  const allowed = list(env.OAUTH_ALLOWED, /[\s,]+/u);
  if (allowed.length === 0) {
    throw new AuthConfigError(
      "Set OAUTH_ALLOWED to the e-mails or sub values that may sign in, or * for everyone your OAuth server lets in."
    );
  }
  return {
    allowed: {
      emails: new Set(allowed.map((item) => item.toLowerCase())),
      everyone: allowed.includes("*"),
      subs: new Set(allowed),
    },
    audience: withDefault(env.OAUTH_AUDIENCE, resource.href),
    issuer: address(env, "OAUTH_ISSUER"),
    issuerName: env.OAUTH_ISSUER ?? "",
    resource,
    scopes: list(env.OAUTH_SCOPES, /\s+/u),
  };
};

/** Fetches the metadata once. After a failure the next request tries again. */
const connect = ({ issuer, issuerName }: Settings) => {
  let found: Promise<{ keys: JWTVerifyGetKey; metadata: Metadata }> | undefined;
  const load = async () => {
    try {
      const metadata = await discover(issuer, issuerName);
      return {
        keys: createRemoteJWKSet(new URL(metadata.jwks_uri)),
        metadata,
      };
    } catch (error) {
      found = undefined;
      throw error;
    }
  };
  return async () => {
    found ??= load();
    const result = await found;
    return result;
  };
};

const verify = async (
  token: string,
  keys: JWTVerifyGetKey,
  { audience, issuerName }: Settings
): Promise<JWTPayload> => {
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ALGORITHMS,
      audience,
      issuer: issuerName,
      requiredClaims: ["exp", "sub"],
    });
    return payload;
  } catch (error) {
    throw isBadToken(error)
      ? new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token")
      : error;
  }
};

const isAllowed = (
  claims: JWTPayload | undefined,
  { emails, everyone, subs }: Allowed
): boolean =>
  everyone ||
  (claims?.sub !== undefined && subs.has(claims.sub)) ||
  (typeof claims?.email === "string" &&
    claims.email_verified === true &&
    emails.has(claims.email.toLowerCase()));

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Tokens (JWT) from an OAuth or OpenID Connect server you already have. */
export const oauthAuth = (env: AuthEnv, resourceName: string): Auth => {
  const settings = readSettings(env);
  const { allowed, resource, scopes } = settings;
  const server = connect(settings);
  const options = {
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
    verifier: {
      verifyAccessToken: async (token: string) => {
        const { keys } = await server();
        const claims = await verify(token, keys, settings);
        return {
          clientId: withDefault(text(claims.client_id), text(claims.azp)),
          expiresAt: claims.exp,
          extra: {
            email: claims.email,
            email_verified: claims.email_verified,
            sub: claims.sub,
          },
          resource,
          scopes: list(text(claims.scope), /\s+/u),
          token,
        };
      },
    },
  };

  return {
    check: async (request) => {
      const result = await checkBearer(request, options);
      if (!result.ok || isAllowed(result.caller.extra, allowed)) {
        return result;
      }
      // Not a challenge: signing in again as the same person would not help.
      return {
        ok: false,
        refusal: Response.json(
          {
            error: "access_denied",
            error_description: "This account may not use this server",
          },
          { status: 403 }
        ),
      };
    },
    routes: async (request) => {
      if (!new URL(request.url).pathname.startsWith("/.well-known/oauth-")) {
        return;
      }
      const { metadata } = await server();
      return oauthMetadataResponse(request, {
        oauthMetadata: metadata,
        resourceName,
        resourceServerUrl: resource,
        ...(scopes.length > 0 ? { scopesSupported: scopes } : {}),
      });
    },
  };
};
