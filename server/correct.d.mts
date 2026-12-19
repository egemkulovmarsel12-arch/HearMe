import type { IncomingMessage, ServerResponse } from "node:http";

export function correctHandler(req: IncomingMessage, res: ServerResponse): Promise<void>;
