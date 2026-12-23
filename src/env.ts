import type { AuthEnv } from "./kit/auth";

export interface AppEnv {
  Bindings: AuthEnv & {
    /** Name shown on the pages people see in the browser. */
    SERVER_NAME?: string;
    /** Hue of the theme, 0-360. */
    UI_HUE?: string;
    /** Language of the built-in pages: "en" or "pl". */
    UI_LANG?: string;
  };
}
