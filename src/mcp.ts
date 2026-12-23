import { McpServer } from "@modelcontextprotocol/server";

import { registerAllTools } from "./tools";

export const getServer = () => {
  const server = new McpServer({
    name: "mcp-server-template",
    version: "1.0.0",
  });
  registerAllTools(server);
  return server;
};
