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

The template has no authentication. Add it before you expose the server.

## Run it yourself

You only need Docker. Nothing else has to be installed or signed up for:

```bash
cp .env.example .env
docker compose up --build
```

`http://localhost:3000/health` answers `ok` when the server is up. All settings
are in `.env.example` and all are optional.

To build your own server, fork or use this repository as a template, then change
the server name and icon in `src/app.ts` and the tools in `src/tools`.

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
  app.ts                       - Hono app + MCP server setup (shared)
  server.ts                    - Node.js entry point
  worker.ts                    - Cloudflare Workers entry point
  env.ts                       - Environment type definitions
  kit/ui/                      - Pages and theme shared by all servers
  tools/
    index.ts                   - Tool registration (echo, calculate)
  test/
    server.test.ts             - Tests in the Workers runtime
    ui.test.ts                 - Tests of the pages
```

## Adding a Tool

Register it in `registerAllTools` in `src/tools/index.ts`:

```typescript
server.registerTool(
  "my-tool",
  {
    description: "Description of what the tool does",
    inputSchema: { input: z.string().describe("Description of input") },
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
| `bun run check`    | Lint and format check                      |
| `bun run fix`      | Auto-fix lint and format                   |

## License

[MIT](LICENSE)
