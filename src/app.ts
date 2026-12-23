import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Context } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";

import type { AppEnv } from "./env";
import type { Auth } from "./kit/auth";
import { brandFromEnv, createPages, wantsHtml } from "./kit/ui";
import { getServer } from "./mcp";

export const BRAND = { name: "MCP Server" };

const CORS = cors({
  allowHeaders: [
    "Authorization",
    "Content-Type",
    "mcp-method",
    "mcp-name",
    "mcp-protocol-version",
  ],
  allowMethods: ["GET", "POST", "OPTIONS"],
  exposeHeaders: ["WWW-Authenticate"],
  origin: (origin) => origin,
});

const mcp = createMcpHandler(getServer);

export const createApp = (auth: Auth) => {
  const app = new Hono<AppEnv>();

  app.get("/health", (c) => c.text("ok"));

  app.use("/*", CORS);

  const notFound = (c: Context<AppEnv>): Response =>
    wantsHtml(c.req.raw)
      ? c.html(createPages(brandFromEnv(c.env, BRAND)).notFound(), 404)
      : c.text("404 Not Found", 404);

  const mcpRoute = async (c: Context<AppEnv>): Promise<Response> => {
    const result = await auth.check(c.req.raw);
    return result.ok
      ? mcp.fetch(c.req.raw, { authInfo: result.caller })
      : result.refusal;
  };

  app.all("/mcp", mcpRoute);
  app.all("/", (c): Response | Promise<Response> =>
    wantsHtml(c.req.raw) ? notFound(c) : mcpRoute(c)
  );
  app.notFound(async (c) => (await auth.routes?.(c.req.raw)) ?? notFound(c));

  // eslint-disable-next-line promise/prefer-await-to-callbacks -- Hono API
  app.onError((error, c) => {
    console.error(error instanceof Error ? error.message : "Unknown error");
    return c.json({ error: "server_error" }, 500);
  });

  return app;
};
