import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { getServer } from "./mcp";

// Nothing here may write to stdout: it carries the protocol.
serveStdio(getServer);
