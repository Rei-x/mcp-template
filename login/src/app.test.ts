import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";

import { createOwnerLogin } from "./app";
import { createKv } from "./kv";

const ORIGIN = "https://mcp.example";
const BACK = "http://localhost:9/callback";
const PASSWORD = "correct horse battery";
const verifier = "v".repeat(43);
const seen: { authorization: string | null; cookie: string | null }[] = [];
let answer = 200;
const backend = Bun.serve({
  fetch: (request) => {
    seen.push({
      authorization: request.headers.get("authorization"),
      cookie: request.headers.get("cookie"),
    });
    return Response.json({ from: "backend" }, { status: answer });
  },
  port: 0,
});
afterAll(async () => {
  await backend.stop(true);
});

let login: ReturnType<typeof createOwnerLogin>;
beforeEach(() => {
  seen.length = 0;
  answer = 200;
  login = createOwnerLogin({
    brand: { SERVER_NAME: "Test" },
    kv: createKv(":memory:"),
    mcpToken: "server-token",
    mcpUrl: `http://localhost:${backend.port}/mcp`,
    password: PASSWORD,
    publicUrl: ORIGIN,
  });
});

const send = async (path: string, init: RequestInit = {}) =>
  await login(new Request(`${ORIGIN}${path}`, init));
const post = async (path: string, fields: Record<string, string>) =>
  await send(path, {
    body: new URLSearchParams(fields),
    headers: { Accept: "text/html" },
    method: "POST",
  });
const register = async (name = "App") => {
  const response = await send("/register", {
    body: JSON.stringify({
      client_name: name,
      grant_types: ["authorization_code", "refresh_token"],
      redirect_uris: [BACK],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  expect(response.status).toBe(201);
  const { client_id: id } = (await response.json()) as { client_id: string };
  return id;
};
const authorize = (id: string, change: Record<string, string> = {}) =>
  `/authorize?${new URLSearchParams({
    client_id: id,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    redirect_uri: BACK,
    resource: `${ORIGIN}/mcp`,
    response_type: "code",
    state: "a&b",
    ...change,
  })}`;
const signIn = async () => {
  const id = await register();
  const response = await post(authorize(id), { password: PASSWORD });
  expect(response.status).toBe(303);
  const target = new URL(response.headers.get("location") ?? "");
  expect(target.searchParams.get("state")).toBe("a&b");
  const token = await post("/token", {
    client_id: id,
    code: target.searchParams.get("code") ?? "",
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: BACK,
    resource: `${ORIGIN}/mcp`,
  });
  expect(token.status).toBe(200);
  const tokens = (await token.json()) as {
    access_token: string;
    refresh_token: string;
  };
  return { id, ...tokens };
};
const call = async (token?: string) =>
  await send("/mcp", {
    body: "{}",
    headers: {
      Cookie: "private=1",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    method: "POST",
  });

describe("owner login", () => {
  it("lets a signed-in app through with the server's token only", async () => {
    const { access_token: token } = await signIn();
    const response = await call(token);
    expect(await response.json()).toEqual({ from: "backend" });
    expect(seen).toEqual([
      { authorization: "Bearer server-token", cookie: null },
    ]);
  });

  it("tells strangers where to sign in and never calls the server", async () => {
    for (const token of [undefined, "made-up", "server-token"]) {
      const response = await call(token);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain(
        "resource_metadata="
      );
    }
    expect(seen).toEqual([]);
  });

  it("keeps a connection with the refresh token", async () => {
    const { id, refresh_token: refresh } = await signIn();
    const response = await post("/token", {
      client_id: id,
      grant_type: "refresh_token",
      refresh_token: refresh,
    });
    const { access_token: token } = (await response.json()) as {
      access_token: string;
    };
    expect((await call(token)).status).toBe(200);
  });

  it("does not send people to sign in when the server refuses its token", async () => {
    const { access_token: token } = await signIn();
    answer = 401;
    const response = await call(token);
    expect(response.status).toBe(502);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("escapes the app name and shows where the person will go", async () => {
    const id = await register("<script>alert(1)</script>");
    const response = await send(authorize(id), {
      headers: { Accept: "text/html" },
    });
    const page = await response.text();
    expect(page).not.toContain("<script>");
    expect(page).toContain("localhost:9");
    expect(response.headers.get("content-security-policy")).toContain(
      "form-action 'self' http://localhost:9; frame-ancestors 'none'"
    );
  });

  it("refuses unknown apps, other return addresses and missing PKCE", async () => {
    const id = await register();
    for (const path of [
      authorize("unknown"),
      authorize(id, { redirect_uri: "https://evil.example/" }),
      authorize(id, { code_challenge: "" }),
      authorize(id, { code_challenge_method: "plain" }),
    ]) {
      const response = await post(path, { password: PASSWORD });
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("stops guessing after ten wrong passwords", async () => {
    const id = await register();
    const statuses = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const response = await post(authorize(id), { password: "guess" });
        return response.status;
      })
    );
    expect(statuses.filter((status) => status === 400)).toHaveLength(10);
    const right = await post(authorize(id), { password: PASSWORD });
    expect(right.status).toBe(429);
  });
});

describe("client metadata documents", () => {
  it.each([
    "http://localhost/app.json",
    "https://127.0.0.1/app.json",
    "https://[::1]/app.json",
    "https://[::ffff:10.0.0.1]/app.json",
  ])("never fetches %s", async (address) => {
    await expect(fetch(address)).rejects.toThrow("private address");
  });
});
