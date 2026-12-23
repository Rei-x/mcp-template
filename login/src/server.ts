import { createOwnerLogin } from "./app";
import { createKv } from "./kv";

const required = (name: string) => {
  const value = process.env[name] ?? "";
  if (value === "") {
    console.error(`Set ${name}.`);
    process.exit(1);
  }
  return value;
};

const password = required("OWNER_PASSWORD");
if (password.length < 12) {
  console.error("OWNER_PASSWORD needs at least 12 characters.");
  process.exit(1);
}

const { SERVER_NAME, UI_HUE, UI_LANG } = process.env;
const server = Bun.serve({
  fetch: createOwnerLogin({
    brand: { SERVER_NAME, UI_HUE, UI_LANG },
    kv: createKv(process.env.KV_PATH ?? "/data/login.sqlite"),
    mcpToken: required("MCP_AUTH_TOKEN"),
    mcpUrl: required("MCP_URL"),
    password,
    publicUrl: new URL(required("PUBLIC_URL")).origin,
  }),
  // Tools can take longer than Bun's default 10 seconds.
  idleTimeout: 120,
  port: Number(process.env.PORT ?? 3000),
});
console.log(`Owner login running on port ${server.port}`);
