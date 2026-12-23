import { serve } from "@hono/node-server";

import { BRAND, createApp } from "./app";
import { AuthConfigError, authFromEnv, withDefault } from "./kit/auth";

const start = () => {
  const { env } = process;
  const app = createApp(
    authFromEnv(env, withDefault(env.SERVER_NAME, BRAND.name))
  );
  const port = Number(env.PORT) || 3000;
  serve({
    fetch: (request): Response | Promise<Response> => app.fetch(request, env),
    // Keep the real Request and Response classes.
    overrideGlobalObjects: false,
    port,
  });
  console.log(`MCP server running on port ${port}`);
};

try {
  start();
} catch (error) {
  if (!(error instanceof AuthConfigError)) {
    throw error;
  }
  console.error(error.message);
  process.exit(1);
}
