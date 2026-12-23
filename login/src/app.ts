import { createHash, timingSafeEqual } from "node:crypto";

import {
  AuthorizationError,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import type {
  AuthRequest,
  OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import type { Context } from "hono";

import { brandFromEnv, createPages, wantsHtml } from "../../src/kit/ui";
import type { createKv } from "./kv";
import { trustedFetch } from "./preload";

export interface Settings {
  /** Public address of this login, without a path. */
  publicUrl: string;
  password: string;
  /** Address of /mcp on the server behind the login, and its token. */
  mcpUrl: string;
  mcpToken: string;
  kv: ReturnType<typeof createKv>;
  brand?: Parameters<typeof brandFromEnv>[0];
}

interface Env {
  Bindings: { OAUTH_KV: Settings["kv"]; OAUTH_PROVIDER: OAuthHelpers };
}

const DAY = 86_400;
const WINDOW = 600_000;
const MAX_FAILURES = 10;

const TEXT = {
  en: {
    denied: "Too many attempts. Try again in 10 minutes.",
    description: (app: string) =>
      `${app} will be able to use every tool of this server.`,
    detail: (host: string) =>
      `The app chose its own name. After you sign in, you go to ${host}. If you did not start this in your AI app, close the page.`,
    invalid:
      "The app sent an incorrect sign-in request. Start again in the app.",
    password: "Owner password",
    submit: "Sign in and allow",
    summary: "Where does this request come from",
    title: (name: string) => `Sign in to ${name}`,
    wrong: "Wrong password.",
  },
  pl: {
    denied: "Za dużo prób. Spróbuj ponownie za 10 minut.",
    description: (app: string) =>
      `${app} będzie mieć dostęp do wszystkich narzędzi tego serwera.`,
    detail: (host: string) =>
      `Nazwę podała sama aplikacja. Po zalogowaniu przejdziesz do ${host}. Jeśli to nie Ty łączysz teraz aplikację AI, zamknij tę stronę.`,
    invalid:
      "Aplikacja wysłała nieprawidłową prośbę o logowanie. Zacznij jeszcze raz w aplikacji.",
    password: "Hasło właściciela",
    submit: "Zaloguj się i zezwól",
    summary: "Skąd jest ta prośba",
    title: (name: string) => `Zaloguj się do ${name}`,
    wrong: "Nieprawidłowe hasło.",
  },
};

const digest = (value: string) => createHash("sha256").update(value).digest();

const createLogin = ({ brand: env, password }: Settings) => {
  const brand = brandFromEnv(env, { name: "MCP Server" });
  const pages = createPages(brand);
  const text = brand.lang === "pl" ? TEXT.pl : TEXT.en;
  const expected = digest(password);
  let failures = { count: 0, until: 0 };
  const app = new Hono<Env>();

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
  });

  const policy = (c: Context<Env>, redirect = "") => {
    // Chrome applies form-action to the redirect after the form as well.
    c.header(
      "Content-Security-Policy",
      `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${redirect}; frame-ancestors 'none'; base-uri 'none'`
    );
  };

  const refuse = (c: Context<Env>) => {
    policy(c);
    return wantsHtml(c.req.raw)
      ? c.html(
          pages.error({ text: text.invalid, title: text.title(brand.name) }),
          400
        )
      : c.text(text.invalid, 400);
  };

  const parse = async (c: Context<Env>) => {
    try {
      const url = new URL(c.req.url);
      const request = await c.env.OAUTH_PROVIDER.parseAuthRequest(
        new Request(url.href)
      );
      const client = await c.env.OAUTH_PROVIDER.lookupClient(request.clientId);
      return client &&
        request.codeChallenge &&
        request.codeChallengeMethod === "S256"
        ? { app: client.clientName ?? client.clientId, request }
        : undefined;
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return;
      }
      throw error;
    }
  };

  const show = (
    c: Context<Env>,
    { app: name, request }: { app: string; request: AuthRequest },
    error?: string
  ) => {
    const redirect = new URL(request.redirectUri);
    policy(c, redirect.origin);
    return pages.login({
      app: name,
      description: text.description(name),
      details: [{ summary: text.summary, text: text.detail(redirect.host) }],
      error,
      form: {
        action: `/authorize${new URL(c.req.url).search}`,
        fields: [
          {
            autocomplete: "current-password",
            label: text.password,
            name: "password",
            type: "password",
          },
        ],
        submit: text.submit,
      },
      title: text.title(brand.name),
    });
  };

  app.get("/authorize", async (c) => {
    const parsed = await parse(c);
    return parsed ? c.html(show(c, parsed)) : refuse(c);
  });

  app.post("/authorize", async (c) => {
    const parsed = await parse(c);
    if (!parsed) {
      return refuse(c);
    }
    if (failures.until < Date.now()) {
      failures = { count: 0, until: Date.now() + WINDOW };
    }
    if (failures.count >= MAX_FAILURES) {
      return c.html(show(c, parsed, text.denied), 429);
    }
    // Counted before the body is read, so parallel guesses do not slip through.
    failures.count += 1;
    const { password: supplied } = await c.req.parseBody();
    if (
      typeof supplied !== "string" ||
      !timingSafeEqual(digest(supplied), expected)
    ) {
      return c.html(show(c, parsed, text.wrong), 400);
    }
    failures.count -= 1;
    const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
      metadata: {},
      props: {},
      request: parsed.request,
      // One app may connect several times; a new sign-in must not end the others.
      revokeExistingGrants: false,
      scope: parsed.request.scope,
      userId: "owner",
    });
    return c.redirect(redirectTo, 303);
  });

  app.get("/health", (c) => c.text("ok"));
  app.notFound((c) => {
    policy(c);
    return wantsHtml(c.req.raw)
      ? c.html(pages.notFound(), 404)
      : c.text("404 Not Found", 404);
  });
  return app;
};

/** Sends a signed-in request on with the server's own token. */
const forward = async (request: Request, { mcpToken, mcpUrl }: Settings) => {
  const headers = new Headers(request.headers);
  for (const name of ["authorization", "cookie", "host"]) {
    headers.delete(name);
  }
  headers.set("Authorization", `Bearer ${mcpToken}`);
  const response = await trustedFetch(mcpUrl, {
    body: request.body,
    headers,
    method: request.method,
    redirect: "manual",
    signal: request.signal,
  });
  if (response.status === 401 || response.status === 403) {
    // The app did sign in. A wrong MCP_AUTH_TOKEN is the owner's to fix.
    return Response.json({ error: "server_token_refused" }, { status: 502 });
  }
  const answer = new Headers(response.headers);
  // fetch has already unpacked the body.
  answer.delete("content-encoding");
  answer.delete("content-length");
  return new Response(response.body, {
    headers: answer,
    status: response.status,
  });
};

export const createOwnerLogin = (settings: Settings) => {
  const { publicUrl } = settings;
  const login = createLogin(settings);
  const provider = new OAuthProvider<Env["Bindings"]>({
    accessTokenTTL: 3600,
    apiHandler: {
      fetch: async (request: Request) => await forward(request, settings),
    },
    apiRoute: "/mcp",
    authorizeEndpoint: "/authorize",
    clientIdMetadataDocumentEnabled: true,
    clientRegistrationEndpoint: "/register",
    defaultHandler: { fetch: (request, env) => login.fetch(request, env) },
    refreshTokenIdleTTL: 90 * DAY,
    refreshTokenTTL: 90 * DAY,
    resourceMetadata: {
      authorization_servers: [publicUrl],
      resource: `${publicUrl}/mcp`,
      resource_name: settings.brand?.SERVER_NAME ?? "MCP Server",
    },
    tokenEndpoint: "/token",
  });
  return async (request: Request) => {
    const { pathname, search } = new URL(request.url);
    const env = { OAUTH_KV: settings.kv } as unknown as Env["Bindings"];
    const ctx = {
      passThroughOnException: () => {},
      props: {},
      waitUntil: (work: Promise<unknown>) => void work.catch(() => {}),
    } as unknown as ExecutionContext;
    // A proxy ends HTTPS, so put back the address that people see.
    return await provider.fetch(
      new Request(`${publicUrl}${pathname}${search}`, request),
      env,
      ctx
    );
  };
};
