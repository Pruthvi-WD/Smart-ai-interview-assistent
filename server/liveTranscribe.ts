import type { Server as HttpServer } from "http";
import { Modality, type LiveServerMessage, type Session } from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";
import { verifyIdToken } from "./auth.ts";
import { getLiveAiClient } from "./gemini.ts";

interface ClientAuthMessage {
  type: "auth";
  token: string;
  lang?: string;
}

interface ClientAudioMessage {
  type: "audio";
  data: string;
}

interface ClientFlushMessage {
  type: "flush";
}

type ClientWsMessage = ClientAuthMessage | ClientAudioMessage | ClientFlushMessage;

const MAX_PENDING_CHUNKS = 80; // ~5–6s of 64ms audio chunks while handshake completes
const MAX_CHUNK_BASE64_LEN = 200_000;
const AUTH_TIMEOUT_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 20_000;

function normalizeLanguageCode(raw?: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim();
  if (/^[a-z]{2,3}(-[A-Z0-9]{2,4})?$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send races on closing sockets
    }
  }
}

export function attachLiveTranscribeServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 512 * 1024,
  });

  httpServer.on("upgrade", (req, socket, head) => {
    const pathname = (req.url || "").split("?")[0];
    if (pathname !== "/api/transcribe/live") {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (clientWs) => {
    let authenticated = false;
    let authStarted = false;
    let closed = false;
    let liveSession: Session | null = null;
    const pendingAudioChunks: string[] = [];

    const authTimer = setTimeout(() => {
      if (!authenticated && !closed) {
        safeSend(clientWs, {
          type: "error",
          code: "auth-timeout",
          message: "Live voice authentication timed out.",
        });
        clientWs.close(4001, "Auth timeout");
      }
    }, AUTH_TIMEOUT_MS);

    const heartbeat = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.ping();
        } catch {
          // Ignore
        }
      }
    }, HEARTBEAT_INTERVAL_MS);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearTimeout(authTimer);
      clearInterval(heartbeat);
      pendingAudioChunks.length = 0;
      if (liveSession) {
        const sessionToClose = liveSession;
        liveSession = null;
        try {
          sessionToClose.close();
        } catch {
          // Ignore close errors
        }
      }
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);

    const sendPcmToGemini = (session: Session, base64Pcm: string) => {
      try {
        session.sendRealtimeInput({
          audio: {
            data: base64Pcm,
            mimeType: "audio/pcm;rate=16000",
          },
        });
      } catch (err) {
        console.error("Error streaming audio chunk to Gemini Live:", err);
      }
    };

    clientWs.on("message", async (rawData) => {
      if (closed) return;

      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.type === "auth") {
        if (authStarted) return;
        authStarted = true;
        clearTimeout(authTimer);

        try {
          await verifyIdToken(msg.token);
        } catch {
          safeSend(clientWs, {
            type: "error",
            code: "unauthorized",
            message: "Please sign in to use live voice transcription.",
          });
          clientWs.close(4001, "Unauthorized");
          cleanup();
          return;
        }

        authenticated = true;
        if (closed) return;

        const langCode = normalizeLanguageCode(msg.lang);

        try {
          const liveAi = getLiveAiClient();
          const session = await liveAi.live.connect({
            model: "gemini-3.5-transcribe-live",
            config: {
              responseModalities: [Modality.TEXT],
              inputAudioTranscription: {
                languageCodes: langCode ? [langCode] : [],
              },
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const content = message.serverContent;
                if (content?.interimInputTranscription?.text) {
                  safeSend(clientWs, {
                    type: "interim",
                    text: content.interimInputTranscription.text,
                  });
                }
                if (content?.inputTranscription?.text) {
                  safeSend(clientWs, {
                    type: "final",
                    text: content.inputTranscription.text,
                  });
                }
              },
              onerror: (err: unknown) => {
                console.error("Gemini Live transcribe error:", err);
                safeSend(clientWs, {
                  type: "error",
                  code: "live-error",
                  message: "Live transcription stream interrupted.",
                });
              },
              onclose: () => {
                if (!closed) {
                  safeSend(clientWs, { type: "closed" });
                  clientWs.close(1000, "Upstream closed");
                  cleanup();
                }
              },
            },
          });

          if (closed) {
            try {
              session.close();
            } catch {
              // Ignore
            }
            return;
          }

          liveSession = session;
          safeSend(clientWs, { type: "ready" });

          // Immediately drain any audio captured during the handshake so zero opening syllables drop
          while (pendingAudioChunks.length > 0 && liveSession && !closed) {
            const chunk = pendingAudioChunks.shift();
            if (chunk) {
              sendPcmToGemini(liveSession, chunk);
            }
          }
        } catch (err) {
          console.error("Failed to open Gemini Live transcription session:", err);
          safeSend(clientWs, {
            type: "error",
            code: "connect-failed",
            message:
              err instanceof Error
                ? err.message
                : "Could not initialize live voice transcription.",
          });
          clientWs.close(1011, "Live connect failed");
          cleanup();
        }
        return;
      }

      if (msg.type === "audio") {
        if (!authStarted || typeof msg.data !== "string" || msg.data.length === 0) return;
        if (msg.data.length > MAX_CHUNK_BASE64_LEN) return;

        if (liveSession) {
          sendPcmToGemini(liveSession, msg.data);
        } else if (pendingAudioChunks.length < MAX_PENDING_CHUNKS) {
          pendingAudioChunks.push(msg.data);
        }
        return;
      }

      if (msg.type === "flush") {
        if (liveSession) {
          try {
            liveSession.sendRealtimeInput({ audioStreamEnd: true });
          } catch {
            // Ignore flush errors on closing stream
          }
        }
      }
    });
  });
}
