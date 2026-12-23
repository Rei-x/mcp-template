import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import { exportJWK, generateKeyPair, SignJWT } from "jose";

/**
 * Starts the real server in every sign-in mode and checks who gets in. Tests
 * that call the app directly cannot see problems of the HTTP adapter.
 */

type Env = Record<string, string>;
type Case = [name: string, status: number, headers?: Env];

const PORT = 3999;
const URL_BASE = `http://localhost:${PORT}`;

const bearer = (token: string): Env => ({ Authorization: `Bearer ${token}` });

const waitForStart = async (hasExited: () => boolean): Promise<void> => {
  for (let i = 0; i < 100; i += 1) {
    if (hasExited()) {
      throw new Error("The server stopped before it was ready");
    }
    try {
      // eslint-disable-next-line no-await-in-loop -- waits between tries
      const response = await fetch(`${URL_BASE}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    // eslint-disable-next-line no-await-in-loop -- waits between tries
    await sleep(200);
  }
  throw new Error("The server did not start");
};

/** Not `fetch`, because that cannot send another Host. */
const listTools = async (headers: Env) => {
  const request = httpRequest(`${URL_BASE}/mcp`, {
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...headers,
    },
    method: "POST",
  });
  const answered = once(request, "response");
  request.end(JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }));
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the only argument of this event
  const [response] = (await answered) as [IncomingMessage];
  return { body: await text(response), status: response.statusCode };
};

const checkCase = async ([name, expected, headers = {}]: Case) => {
  const { body, status } = await listTools(headers);
  const showsTools = body.includes("inputSchema");
  const isRight = status === expected && showsTools === (expected === 200);
  console.log(
    `${isRight ? "ok  " : "FAIL"} ${name}: expected ${expected}, got ${status}${showsTools ? " with tools" : ""}`
  );
  return isRight;
};

const checkCases = async (cases: Case[]): Promise<boolean> => {
  let isRight = true;
  for (const item of cases) {
    // eslint-disable-next-line no-await-in-loop -- readable output
    isRight = (await checkCase(item)) && isRight;
  }
  return isRight;
};

const checkMode = async (
  [program = "", ...args]: string[],
  env: Env,
  cases: Case[]
): Promise<boolean> => {
  console.log(`\n${program} ${args.join(" ")}, AUTH_MODE=${env.AUTH_MODE}`);
  const server = spawn(program, args, {
    env: { ...process.env, MCP_AUTH_TOKEN: "", ...env, PORT: String(PORT) },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const exited = once(server, "exit");
  try {
    await waitForStart(() => server.exitCode !== null);
    return await checkCases(cases);
  } finally {
    server.kill();
    await exited;
  }
};

/** A stand-in OAuth server that publishes its metadata and one public key. */
const startIssuer = async (publicKey: CryptoKey) => {
  const jwk = { ...(await exportJWK(publicKey)), alg: "RS256", kid: "k" };
  const server = createServer((request, response) => {
    const issuer = `http://${request.headers.host}`;
    const metadata = {
      authorization_endpoint: `${issuer}/authorize`,
      issuer,
      jwks_uri: `${issuer}/keys`,
      response_types_supported: ["code"],
      token_endpoint: `${issuer}/token`,
    };
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify(request.url === "/keys" ? { keys: [jwk] } : metadata)
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a TCP server has a port
  const { port } = server.address() as AddressInfo;
  return { issuer: `http://127.0.0.1:${port}`, server };
};

const signIn = async (
  key: CryptoKey,
  iss: string,
  claims: Record<string, unknown> = {}
): Promise<Env> => {
  const token = new SignJWT({
    aud: `${URL_BASE}/mcp`,
    email: "ala@example.com",
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 300,
    iss,
    sub: "user-1",
    ...claims,
  });
  return bearer(
    await token.setProtectedHeader({ alg: "RS256", kid: "k" }).sign(key)
  );
};

const checkOAuth = async (command: string[], env: Env): Promise<boolean> => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const { issuer, server } = await startIssuer(publicKey);
  const as = async (claims?: Record<string, unknown>): Promise<Env> => {
    const headers = await signIn(privateKey, issuer, claims);
    return headers;
  };
  const settings = {
    ...env,
    AUTH_MODE: "oauth",
    OAUTH_ALLOWED: "Ala@example.com,User@Realm",
    OAUTH_ISSUER: issuer,
    PUBLIC_URL: URL_BASE,
  };
  const isRight = await checkMode(command, settings, [
    ["listed account", 200, await as()],
    ["listed sub", 200, await as({ email: undefined, sub: "User@Realm" })],
    [
      "sub in another case",
      403,
      await as({ email: undefined, sub: "user@realm" }),
    ],
    ["account off the list", 403, await as({ email: "ola@example.com" })],
    ["unverified e-mail", 403, await as({ email_verified: false })],
    ["another issuer", 401, await as({ iss: "https://evil.example" })],
    ["another audience", 401, await as({ aud: "https://other.example/mcp" })],
    ["expired token", 401, await as({ exp: 1 })],
    ["foreign signature", 401, await signIn(other.privateKey, issuer)],
    ["no token", 401],
  ]);
  server.close();
  return isRight;
};

/** `command` starts the server; `env` is what it needs besides sign-in. */
export const checkLive = async (
  command: string[],
  env: Env = {}
): Promise<boolean> => {
  const withToken = { ...env, AUTH_MODE: "token", MCP_AUTH_TOKEN: "right" };
  const results = [
    await checkMode(command, withToken, [
      ["right token", 200, bearer("right")],
      ["wrong token", 401, bearer("wrong")],
      ["no token", 401],
    ]),
    await checkOAuth(command, env),
    await checkMode(command, { ...env, AUTH_MODE: "none" }, [
      ["localhost", 200],
      ["another host", 403, { Host: "public.example" }],
    ]),
  ];
  return results.every(Boolean);
};
