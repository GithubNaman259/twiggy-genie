/**
 * @module api/mcp/httpHandler
 * @requirement M3
 * @why  Express handler for stateless Streamable HTTP MCP transport at /mcp.
 *       Instantiates a fresh McpServer + Transport per POST bound to req.auth,
 *       cleans up on response close, and returns 405 on GET/DELETE per spec.
 */

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage } from "node:http";
import type { Response } from "express";
import type { AuthedRequest } from "../http/middleware.js";
import { logger } from "../logger.js";
import { createTwiggyMcpServer, type McpDomainServices } from "./server.js";

export function createMcpPostHandler(services: McpDomainServices) {
  return async (req: AuthedRequest, res: Response): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: bearer token required." },
        id: null,
      });
      return;
    }

    const server = createTwiggyMcpServer(auth, services);
    // Omitting sessionIdGenerator activates stateless mode (exactOptionalPropertyTypes safe).
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      // Cast needed because AuthedRequest.auth is our AuthenticatedContext, distinct from SDK's OAuth AuthInfo.
      await transport.handleRequest(req as unknown as IncomingMessage, res, req.body);
    } catch (err) {
      logger.error("mcp_request_error", {
        requestId: req.requestId,
        userId: auth.userId,
        message: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error." },
          id: null,
        });
      }
    }
  };
}

export function mcpMethodNotAllowedHandler(_req: AuthedRequest, res: Response): void {
  res.setHeader("allow", "POST");
  res.status(405).json({
    jsonrpc: "2.0",
    error: {
      code: -32000,
      message: "Method not allowed. This stateless MCP server accepts POST /mcp only.",
    },
    id: null,
  });
}
