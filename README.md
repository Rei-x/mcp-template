# MCP Server Template

An MCP (Model Context Protocol) server template built with the official
[TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) and
[Hono](https://hono.dev). It runs on Node.js or Cloudflare Workers.

## Quick Start

```bash
bun install
bun run dev:node
```

The MCP endpoint is `http://localhost:3000/mcp` (or `/`). To change the port,
copy `.env.example` to `.env` and set `PORT`. `bun run dev` starts the
Cloudflare Workers version at `http://localhost:8787/mcp`.

The server starts only with a sign-in method set; see [Signing in](#signing-in).

## Run it yourself

You only need Docker. Nothing else has to be installed or signed up for:

```bash
cp .env.example .env   # then set MCP_AUTH_TOKEN
docker compose up --build
```

`http://localhost:3000/health` answers `ok` when the server is up. Connect a
client to `http://localhost:3000/mcp`, for example:

```bash
claude mcp add my-server --transport http http://localhost:3000/mcp \
  --header "Authorization: Bearer $MCP_AUTH_TOKEN"
```

To use the tools on this computer only, skip HTTP: `bun src/stdio.ts` speaks MCP
over stdin and stdout and needs no sign-in.

To build your own server, fork or use this repository as a template, then change
the server name and icon in `src/app.ts` and the tools in `src/tools`.

## Signing in

The server does not store users or sessions. `AUTH_MODE` picks who may enter:

| Mode    | For                                                     | Settings                                        |
| ------- | ------------------------------------------------------- | ----------------------------------------------- |
| `token` | yourself, or a gateway that adds the token              | `MCP_AUTH_TOKEN`                                |
| `oauth` | accounts from an OAuth or OpenID Connect server you run | `OAUTH_ISSUER`, `PUBLIC_URL`, `OAUTH_ALLOWED`   |
| `none`  | localhost, or your own proxy that signs people in       | `ALLOWED_HOSTS` when the proxy has another name |

`oauth` follows the MCP authorization specification (2026-07-28): the server
publishes protected resource metadata (RFC 9728) and accepts only JWT access
tokens that were signed by the issuer for this server and have not expired. To
allow people by e-mail, the token must contain `email` and `email_verified`;
otherwise list their `sub`. Client registration (CIMD, DCR) is up to the OAuth
server.

### Password sign-in without another service

Apps such as Claude and ChatGPT expect OAuth. If you have no OAuth server, the
optional `login` container adds it for one person, the owner:

```bash
# in .env: AUTH_MODE=token, MCP_AUTH_TOKEN, PUBLIC_URL and OWNER_PASSWORD
docker compose --profile login up --build
```

Point your HTTPS proxy at port 3001 and add `PUBLIC_URL/mcp` in the app. It shows
a page with the password, then passes requests to the server with
`MCP_AUTH_TOKEN`. Whoever signs in can use every tool. Apps identify themselves
with a client ID metadata document or register on their own. Ten wrong passwords
in 10 minutes stop new sign-ins for the rest of that time; existing connections
keep working. Changing the password does not end existing connections; to do that,
stop the container and remove its volume with `docker compose down --volumes`.

The server itself does not depend on this container. To remove it, delete the
`login` folder and its service in `docker-compose.yml`.

### Your own way

Write an object with the shape of `Auth` in `src/kit/auth/types.ts`:

```typescript
const auth: Auth = {
  check: async (request) => {
    const caller = await findUser(request);
    return caller
      ? { caller, ok: true }
      : { ok: false, refusal: new Response("Unauthorized", { status: 401 }) };
  },
};
```

and pass it to `createApp(auth)` in `src/server.ts`.

## Pages and theme

`src/kit/ui` holds the pages people see in the browser: login, consent, error,
success and "not found". They are plain HTML and CSS in the style of
[shadcn/ui](https://ui.shadcn.com), rendered on the server with `hono/jsx`. They
load nothing from outside and work without client JavaScript, except for the
consent form.

```typescript
const pages = createPages({ icon: "mail", name: "My server" });
app.get("/done", (c) =>
  c.html(pages.success({ text: "You can close this tab.", title: "Connected" }))
);
```

`SERVER_NAME`, `UI_LANG` and `UI_HUE` change the name, language and color. For
deeper changes edit `src/kit/ui` and run `bun run build:ui`, which rebuilds the
stylesheet with Tailwind CSS.

Other servers keep a copy of `src/kit`. To get later changes as pull requests,
copy `docs/sync-kit.yml` to `.github/workflows/` in your server. To stop, delete it.

## Project Structure

```
src/
  app.ts                       - Hono app with the /mcp route (shared)
  server.ts                    - Node.js entry point
  worker.ts                    - Cloudflare Workers entry point
  env.ts                       - Environment type definitions
  mcp.ts                       - MCP server with the tools
  stdio.ts                     - Entry point over stdin and stdout
  kit/auth/                    - Ways of signing in
  kit/ui/                      - Pages and theme shared by all servers
  tools/
    index.ts                   - Tool registration (echo, calculate)
  test/
    server.test.ts             - Tests in the Workers runtime
    auth.test.ts               - Tests of signing in
    ui.test.ts                 - Tests of the pages
```

## Adding a Tool

Every tool needs `readOnlyHint` and `destructiveHint`: clients and gateways use
them to tell reading from writing. A test fails when one is missing.

Register it in `registerAllTools` in `src/tools/index.ts`:

```typescript
server.registerTool(
  "my-tool",
  {
    annotations: { destructiveHint: false, readOnlyHint: true },
    description: "Description of what the tool does",
    inputSchema: z.object({
      input: z.string().describe("Description of input"),
    }),
    title: "My Tool",
  },
  async (args) => ({
    content: [{ text: args.input, type: "text" as const }],
  })
);
```

## Scripts

| Command            | Description                                |
| ------------------ | ------------------------------------------ |
| `bun run dev`      | Start the Workers dev server (wrangler)    |
| `bun run dev:node` | Start the Node.js dev server in watch mode |
| `bun run start`    | Start the Node.js server                   |
| `bun run deploy`   | Deploy to Cloudflare Workers               |
| `bun run build:ui` | Rebuild the stylesheet of the pages        |
| `bun run test`     | Run tests                                  |
| `bun run smoke`    | Start the server and check who gets in     |
| `bun run check`    | Lint and format check                      |
| `bun run fix`      | Auto-fix lint and format                   |

## License

[MIT](LICENSE)
