import type { AuthMetadataOptions } from "@modelcontextprotocol/server";

export type Metadata = AuthMetadataOptions["oauthMetadata"];

/** RFC 8414 puts the well-known part before the path, OpenID Connect after. */
const metadataUrls = (issuer: URL): string[] => {
  const path = issuer.pathname.replace(/\/$/u, "");
  return [
    `${issuer.origin}/.well-known/oauth-authorization-server${path}`,
    `${issuer.origin}/.well-known/openid-configuration${path}`,
    `${issuer.origin}${path}/.well-known/openid-configuration`,
  ];
};

/** Reads the metadata of the OAuth server and checks that it names itself. */
export const discover = async (
  issuer: URL,
  configured: string
): Promise<Metadata & { jwks_uri: string }> => {
  for (const url of new Set(metadataUrls(issuer))) {
    // eslint-disable-next-line no-await-in-loop -- in order of preference
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      // eslint-disable-next-line no-await-in-loop -- ends the loop
      const metadata: Metadata & { jwks_uri?: string } = await response.json();
      if (metadata.issuer !== configured) {
        throw new Error("The issuer in the metadata is not OAUTH_ISSUER");
      }
      if (metadata.jwks_uri === undefined) {
        throw new Error("The OAuth server does not publish signing keys");
      }
      return { ...metadata, jwks_uri: metadata.jwks_uri };
    }
  }
  throw new Error("The OAuth server does not publish its metadata");
};
