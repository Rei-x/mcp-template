import { noAuth } from "./none";
import { oauthAuth } from "./oauth";
import { tokenAuth } from "./token";
import { AuthConfigError, withDefault } from "./types";
import type { Auth, AuthEnv } from "./types";

export { AuthConfigError, withDefault };
export type { Auth, AuthEnv };

/** Picks the way of signing in from `AUTH_MODE`. Throws on wrong settings. */
export const authFromEnv = (env: AuthEnv, name: string): Auth => {
  const mode = withDefault(env.AUTH_MODE, "token");
  switch (mode) {
    case "token": {
      return tokenAuth(env);
    }
    case "oauth": {
      return oauthAuth(env, name);
    }
    case "none": {
      return noAuth(env);
    }
    default: {
      throw new AuthConfigError("AUTH_MODE must be token, oauth or none.");
    }
  }
};
