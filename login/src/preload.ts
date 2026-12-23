import { isIP } from "node:net";

import { plugin } from "bun";

// The OAuth library imports this module only for a feature we do not use.
plugin({
  name: "cloudflare-workers",
  setup: (build) => {
    build.module("cloudflare:workers", () => ({
      exports: { WorkerEntrypoint: Object },
      loader: "object",
    }));
  },
});

const PRIVATE_V4 =
  /^(?:0|10|127|2[2-5]\d|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./u;
const PRIVATE_V6 = /^(?:::|64:ff9b:|f[cdf]|fe[89a-f])/u;

const isPublic = (address: string) =>
  isIP(address) === 4
    ? !PRIVATE_V4.test(address)
    : !PRIVATE_V6.test(address.toLowerCase());

const originalFetch = globalThis.fetch;

/**
 * Client ID metadata documents live at addresses chosen by strangers. This
 * keeps them from pointing the server at your own network, and tells the
 * library that the rule it asks for is in force.
 */
const publicFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const addresses = await Bun.dns.lookup(
    url.hostname.replaceAll(/[[\]]/gu, "")
  );
  if (
    addresses.length === 0 ||
    addresses.some(({ address }) => !isPublic(address))
  ) {
    throw new Error("Refused to fetch from a private address");
  }
  return await originalFetch(input, { ...init, redirect: "error" });
};
globalThis.fetch = Object.assign(publicFetch, {
  preconnect: originalFetch.preconnect,
});
Object.assign(globalThis, {
  Cloudflare: { compatibilityFlags: { global_fetch_strictly_public: true } },
});

/** For the one address the owner sets: the MCP server behind this login. */
export const trustedFetch = originalFetch;
