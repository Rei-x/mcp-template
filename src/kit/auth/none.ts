import {
  localhostAllowedHostnames,
  validateHostHeader,
} from "@modelcontextprotocol/server";

import type { Auth, AuthEnv } from "./types";

/**
 * No sign-in: for this computer, or behind a proxy that signs people in.
 * Other hostnames are refused, so a server exposed by mistake stays closed.
 */
export const noAuth = (env: AuthEnv): Auth => {
  const hosts = [
    ...localhostAllowedHostnames(),
    ...(env.ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim()),
  ].filter((host) => host !== "");
  return {
    // eslint-disable-next-line require-await -- the interface is async
    check: async (request) =>
      validateHostHeader(new URL(request.url).host, hosts).ok
        ? {
            caller: { clientId: "anonymous", scopes: [], token: "" },
            ok: true,
          }
        : {
            ok: false,
            refusal: Response.json(
              { error: "host_not_allowed" },
              { status: 403 }
            ),
          },
  };
};
