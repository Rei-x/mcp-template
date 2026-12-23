import { BRAND, createApp } from "./app";
import type { AppEnv } from "./env";
import { authFromEnv, withDefault } from "./kit/auth";

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch: (
    request: Request,
    env: AppEnv["Bindings"],
    ctx: ExecutionContext
  ): Response | Promise<Response> => {
    app ??= createApp(
      authFromEnv(env, withDefault(env.SERVER_NAME, BRAND.name))
    );
    return app.fetch(request, env, ctx);
  },
};
