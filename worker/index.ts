import { ROOM_CODE } from "../src/shared/protocol.ts";

export { GameRoom } from "./GameRoom.ts";

// Static files are served by Cloudflare before this runs (see "assets" in wrangler.jsonc).
// Only /ws/<ROOM CODE> reaches here, and each code maps to exactly one GameRoom.
export default {
  async fetch(request, env): Promise<Response> {
    const code = /^\/ws\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (!code || !ROOM_CODE.test(code)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    return env.ROOMS.getByName(code).fetch(request);
  },
} satisfies ExportedHandler<Env>;
