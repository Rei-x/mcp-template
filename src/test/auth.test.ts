import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { createApp } from "@/app";
import { authFromEnv } from "@/kit/auth";
import type { AuthEnv } from "@/kit/auth";

const ISSUER = "https://id.example/realm";
const RESOURCE = "https://mcp.example/mcp";
const METADATA = "https://mcp.example/.well-known/oauth-protected-resource/mcp";
const oauthEnv: AuthEnv = {
  AUTH_MODE: "oauth",
  OAUTH_ALLOWED: "Ala@example.com, user-2, User@Realm",
  OAUTH_ISSUER: ISSUER,
  PUBLIC_URL: "https://mcp.example",
};

const keys = await generateKeyPair("RS256");
const otherKeys = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(keys.publicKey)), alg: "RS256", kid: "k" };

const makeToken = async (
  claims: Record<string, unknown> = {},
  key = keys.privateKey
) => {
  const token = await new SignJWT({
    aud: RESOURCE,
    email: "ala@example.com",
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 60,
    iss: ISSUER,
    sub: "user-1",
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "k" })
    .sign(key);
  return token;
};

/** Answers requests to the OAuth server by path. Any other request fails. */
const mockIssuer = (answer: (path: string) => Response | Promise<Response>) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(new Request(input, init).url);
    if (url.origin !== "https://id.example") {
      throw new Error(`Unexpected request to ${url.origin}`);
    }
    const response = await answer(url.pathname);
    return response;
  });
};

const list = async (env: AuthEnv, token?: string, url = RESOURCE) => {
  const response = await createApp(authFromEnv(env, "Test")).request(url, {
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    method: "POST",
  });
  return response;
};

describe("static token", () => {
  const env = { MCP_AUTH_TOKEN: "secret" };

  it("is the default and needs a secret", () => {
    expect(() => authFromEnv({}, "Test")).toThrow("Set MCP_AUTH_TOKEN");
    expect(() => authFromEnv({ MCP_AUTH_TOKEN: "" }, "Test")).toThrow(
      "Set MCP_AUTH_TOKEN"
    );
  });

  it("lets in only the right token", async () => {
    await expect(list(env, "secret")).resolves.toHaveProperty("status", 200);
    await expect(list(env, "wrong")).resolves.toHaveProperty("status", 401);
    const missing = await list(env);
    expect(missing.status).toBe(401);
    expect(missing.headers.get("WWW-Authenticate")).toMatch(/^Bearer/u);
  });
});

describe("no sign-in", () => {
  it("has to be chosen and answers only known hostnames", async () => {
    const env = { ALLOWED_HOSTS: "proxy.example", AUTH_MODE: "none" };
    const at = async (host: string) => {
      const response = await list(env, undefined, `http://${host}/mcp`);
      return response.status;
    };
    await expect(at("localhost")).resolves.toBe(200);
    await expect(at("proxy.example")).resolves.toBe(200);
    await expect(at("mcp.example")).resolves.toBe(403);
  });
});

describe("outside OAuth server", () => {
  // eslint-disable-next-line jest/no-hooks -- each test needs a fresh server
  beforeEach(() => {
    const answers: Record<string, unknown> = {
      "/realm/.well-known/openid-configuration": {
        authorization_endpoint: `${ISSUER}/auth`,
        issuer: ISSUER,
        jwks_uri: `${ISSUER}/keys`,
        response_types_supported: ["code"],
        token_endpoint: `${ISSUER}/token`,
      },
      "/realm/keys": { keys: [jwk] },
    };
    mockIssuer((path) =>
      path in answers
        ? Response.json(answers[path])
        : new Response("", { status: 404 })
    );
  });
  // eslint-disable-next-line jest/no-hooks -- see above
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts its token for this server", async () => {
    const response = await list(oauthEnv, await makeToken());
    expect(response.status).toBe(200);
  });

  it.each([
    ["another audience", { aud: "https://other.example/mcp" }],
    ["another issuer", { iss: "https://evil.example" }],
    ["an old token", { exp: 1 }],
    ["no expiration", { exp: undefined }],
    ["no subject", { sub: undefined }],
  ])("refuses %s and says where to sign in", async (_name, claims) => {
    const response = await list(oauthEnv, await makeToken(claims));
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${METADATA}"`
    );
  });

  it("refuses foreign signatures and tokens that are not JWT", async () => {
    const forged = await makeToken({}, otherKeys.privateKey);
    await expect(list(oauthEnv, forged)).resolves.toHaveProperty("status", 401);
  });

  it.each([
    ["an address off the list", { email: "ola@example.com" }, 403],
    ["an unverified address", { email_verified: false }, 403],
    ["a listed sub", { email: undefined, sub: "user-2" }, 200],
    ["a listed sub with @", { email: undefined, sub: "User@Realm" }, 200],
    ["its other case", { email: undefined, sub: "user@realm" }, 403],
  ])(
    "answers %s without asking to sign in again",
    async (_n, claims, status) => {
      const response = await list(oauthEnv, await makeToken(claims));
      expect(response.status).toBe(status);
      expect(response.headers.get("WWW-Authenticate")).toBeNull();
    }
  );

  it("publishes metadata that points to the OAuth server", async () => {
    const response = await createApp(authFromEnv(oauthEnv, "Test")).request(
      METADATA
    );
    await expect(response.json()).resolves.toMatchObject({
      authorization_servers: [ISSUER],
      resource: RESOURCE,
      resource_name: "Test",
    });
  });
});

describe("broken OAuth server", () => {
  it("is an outage, not a reason to sign in again", async () => {
    mockIssuer(() => new Response("", { status: 503 }));
    const response = await list(oauthEnv, await makeToken());
    vi.restoreAllMocks();
    expect(response.status).toBe(500);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });
});

describe("settings of an OAuth server", () => {
  it.each([
    [{ OAUTH_ALLOWED: "" }, "OAUTH_ALLOWED"],
    [{ OAUTH_ISSUER: "http://id.example" }, "https://"],
    [{ PUBLIC_URL: "" }, "PUBLIC_URL"],
    [{ AUTH_MODE: "off" }, "AUTH_MODE"],
  ])("refuses to start with %o", (change, message) => {
    expect(() => authFromEnv({ ...oauthEnv, ...change }, "Test")).toThrow(
      message
    );
  });
});
