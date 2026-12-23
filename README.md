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

## Project Structure

```
src/
  app.ts                       - Hono app + MCP server setup (shared)
  server.ts                    - Node.js entry point
  worker.ts                    - Cloudflare Workers entry point
  env.ts                       - Environment type definitions
  tools/
    index.ts                   - Tool registration (echo, calculate)
  test/
    server.test.ts             - Tests in the Workers runtime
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
| `bun run test`     | Run tests                                  |
| `bun run check`    | Lint and format check                      |
| `bun run fix`      | Auto-fix lint and format                   |

## License

[MIT](LICENSE)
