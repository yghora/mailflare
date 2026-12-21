import { DurableObject } from "cloudflare:workers";
import { withDatabase } from "@/db/with-database";
import { getLiveSessionIds, getUserMailRevision } from "./revision";
import type { NewMessageNotification, AgentDraftNotification, RevisionPing, RevisionNotification } from "./types";

const MAX_SOCKETS_PER_USER = 10;
const MIN_REVISION_PING_INTERVAL_MS = 5_000;

type SocketAttachment = {
	userId: string;
	sessionId: string;
	lastRevisionCheckAt?: number;
	lastRevision?: string;
};

export class RealtimeHub extends DurableObject<CloudflareEnv> {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === "/connect") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket upgrade", { status: 426 });
			}

			const userId = request.headers.get("X-Mailflare-Realtime-User");
			const sessionId = request.headers.get("X-Mailflare-Realtime-Session");
			if (!userId || !sessionId) return new Response("Unauthorized", { status: 401 });

			// Cap active WebSockets per user; evict oldest excess connections cleanly so new tabs always connect.
			const existing = this.ctx.getWebSockets();
			if (existing.length >= MAX_SOCKETS_PER_USER) {
				const excess = existing.length - MAX_SOCKETS_PER_USER + 1;
				for (const oldSocket of existing.slice(0, excess)) {
					try {
						oldSocket.close(1008, "Too many active connections");
					} catch {
						// Socket may already be closing.
					}
				}
			}

			const pair = new WebSocketPair();
			const client = pair[0];
			const server = pair[1];
			this.ctx.acceptWebSocket(server);
			server.serializeAttachment({ userId, sessionId } satisfies SocketAttachment);

			return new Response(null, { status: 101, webSocket: client });
		}

		if (url.pathname === "/notify" && request.method === "POST") {
			const payload = (await request.json()) as NewMessageNotification | AgentDraftNotification;
			const message = JSON.stringify(payload);

			for (const socket of await this.liveSockets(this.ctx.getWebSockets())) {
				try {
					socket.send(message);
				} catch {
					socket.close(1011, "Delivery failed");
				}
			}

			return new Response(null, { status: 204 });
		}

		return new Response("Not found", { status: 404 });
	}

	async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (message === "ping") {
			socket.send("pong");
			return;
		}
		if (typeof message !== "string") return;
		let ping: RevisionPing;
		try {
			ping = JSON.parse(message) as RevisionPing;
		} catch {
			return;
		}
		if (ping.type !== "ping") return;
		const attachment = socket.deserializeAttachment() as SocketAttachment | null;
		if (!attachment?.userId || !attachment.sessionId) return;

		// Throttle D1 revision re-queries triggered by client pings to at most once every 5s per socket.
		// Server-initiated `/notify` pushes for new emails are never throttled.
		const now = Date.now();
		if (attachment.lastRevisionCheckAt && now - attachment.lastRevisionCheckAt < MIN_REVISION_PING_INTERVAL_MS) {
			if (attachment.lastRevision !== undefined) {
				const cached: RevisionNotification = {
					type: "revision",
					revision: attachment.lastRevision,
					changed: ping.revision !== null && ping.revision !== attachment.lastRevision,
				};
				socket.send(JSON.stringify(cached));
			}
			return;
		}

		try {
			if ((await this.liveSockets([socket])).length === 0) return;
			const revision = await getUserMailRevision(withDatabase(this.env), attachment.userId);
			socket.serializeAttachment({
				...attachment,
				lastRevisionCheckAt: now,
				lastRevision: revision,
			} satisfies SocketAttachment);
			const notification: RevisionNotification = { type: "revision", revision, changed: ping.revision !== null && ping.revision !== revision };
			socket.send(JSON.stringify(notification));
		} catch {
			socket.close(1011, "Revision lookup failed");
		}
	}

	/** Closes sockets whose session ended or whose account was disabled or deleted, and returns the others. */
	private async liveSockets(sockets: WebSocket[]): Promise<WebSocket[]> {
		if (sockets.length === 0) return [];
		const attached = sockets.map((socket) => ({ socket, attachment: socket.deserializeAttachment() as SocketAttachment | null }));
		// One hub serves one user.
		const userId = attached.find((entry) => entry.attachment?.userId)?.attachment?.userId;
		const live = userId ? await getLiveSessionIds(withDatabase(this.env), userId) : new Set<string>();
		return attached.filter(({ socket, attachment }) => {
			if (attachment?.sessionId && live.has(attachment.sessionId)) return true;
			socket.close(1008, "Session ended");
			return false;
		}).map((entry) => entry.socket);
	}
}
