import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { error, handler } from "@/lib/api";
import { createMcpServer } from "@/lib/mcp";

export const dynamic = "force-dynamic";

/**
 * POST /api/mcp → MCP server (streamable HTTP) for Claude and other assistants.
 * Stateless: each request stands alone, so it works on any server instance. Any key
 * can connect; tools that change something still need a key that can edit.
 */
export const POST = handler(async (req) => {
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await createMcpServer(req).connect(transport);
  return transport.handleRequest(req);
}, "read");

/** No server-initiated messages, so there's no stream to open. */
export const GET = handler(async () => error("Use POST", 405), "read");
