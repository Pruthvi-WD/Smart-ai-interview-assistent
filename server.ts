import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { createServer as createViteServer } from "vite";
import { createServer as createHttpServer } from "http";
import { Server } from "socket.io";
import path from "path";
import { z } from "zod";
import { requireAuth, verifyIdToken } from "./server/auth.ts";
import { evaluateInterviewAnswer, generateInterviewQuestions } from "./server/gemini.ts";
import { FILLER_WORD_REGEX, INTERVIEW_TRACK_NAMES } from "./src/shared/tracks.ts";

const generateQuestionsBodySchema = z.object({
  jobTitle: z.string().trim().min(1, "Job title is required.").max(100, "Job title must be 100 characters or fewer."),
  jobDescription: z
    .string()
    .max(3000, "Job description must be 3000 characters or fewer.")
    .optional()
    .default(""),
  subject: z.enum(INTERVIEW_TRACK_NAMES, {
    error: "Subject must be one of the 7 supported interview tracks.",
  }),
  difficulty: z.enum(["easy", "medium", "hard"], {
    error: "Difficulty must be easy, medium, or hard.",
  }),
});

const evaluateAnswerBodySchema = z.object({
  question: z.string().trim().min(1, "Question is required.").max(1000, "Question must be 1000 characters or fewer."),
  answer: z.string().trim().min(1, "Answer is required.").max(5000, "Answer must be 5000 characters or fewer."),
  jobTitle: z.string().trim().min(1, "Job title is required.").max(100, "Job title must be 100 characters or fewer."),
  subject: z.enum(INTERVIEW_TRACK_NAMES, {
    error: "Subject must be one of the 7 supported interview tracks.",
  }),
  difficulty: z.enum(["easy", "medium", "hard"], {
    error: "Difficulty must be easy, medium, or hard.",
  }),
});

function formatZodError(error: z.ZodError): string {
  const firstIssue = error.issues[0];
  if (!firstIssue) return "Invalid request payload.";
  const pathPrefix = firstIssue.path.length > 0 ? `${firstIssue.path.join(".")}: ` : "";
  return `${pathPrefix}${firstIssue.message}`;
}

function getErrorStatus(err: unknown): number {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status <= 599) {
    return status;
  }
  return 500;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

function isValidInterviewId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 64;
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: false,
    },
  });

  // Inside AI Studio preview containers, nginx listens on PORT/NGINX_PORT (8080) and proxies to DEFAULT_APP_PORT (3000).
  // Outside nginx containers, respect Number(process.env.PORT) || 3000.
  const PORT = process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;

  app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(express.json({ limit: "50kb" }));

  const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.uid || ipKeyGenerator(req.ip || "127.0.0.1"),
    handler: (_req, res) => {
      res.status(429).json({ error: "Too many requests, slow down." });
    },
  });

  // Public health check
  app.get("/api/health", apiRateLimiter, (_req, res) => {
    res.json({ status: "ok" });
  });

  // Authenticated & validated AI endpoints
  app.post("/api/questions", requireAuth, apiRateLimiter, async (req, res) => {
    const parsed = generateQuestionsBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }

    try {
      const questions = await generateInterviewQuestions(parsed.data);
      res.json(questions);
    } catch (err) {
      console.error("Error generating interview questions:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to generate interview questions."),
      });
    }
  });

  app.post("/api/evaluate", requireAuth, apiRateLimiter, async (req, res) => {
    const parsed = evaluateAnswerBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }

    try {
      const evaluation = await evaluateInterviewAnswer(parsed.data);
      res.json(evaluation);
    } catch (err) {
      console.error("Error evaluating interview answer:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to evaluate interview answer."),
      });
    }
  });

  // Rate limit any other /api/* request
  app.use("/api", apiRateLimiter);

  // Authenticated Socket.IO middleware
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token.trim()) {
      next(new Error("unauthorized"));
      return;
    }
    try {
      const verified = await verifyIdToken(token);
      socket.data.uid = verified.uid;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    let lastSpeechEventAt = 0;
    let lastFeedbackEmittedAt = 0;

    socket.on("join-interview", (interviewId: unknown) => {
      if (!isValidInterviewId(interviewId) || !socket.data.uid) {
        return;
      }
      const room = `${socket.data.uid}:${interviewId.trim()}`;
      socket.join(room);
    });

    socket.on("speech-data", (data: unknown) => {
      if (!data || typeof data !== "object" || !socket.data.uid) {
        return;
      }
      const payload = data as { interviewId?: unknown; text?: unknown };
      if (typeof payload.text !== "string" || !isValidInterviewId(payload.interviewId)) {
        return;
      }

      const now = Date.now();
      // Throttle speech analysis to at most 1 event per second per socket
      if (now - lastSpeechEventAt < 1000) {
        return;
      }
      lastSpeechEventAt = now;

      const recentChunk = payload.text.slice(-300);
      const matches = recentChunk.match(FILLER_WORD_REGEX);
      if (!matches || matches.length < 2) {
        return;
      }

      // Emit feedback at most once every 8 seconds per socket
      if (now - lastFeedbackEmittedAt < 8000) {
        return;
      }
      lastFeedbackEmittedAt = now;

      const uniqueFillers = Array.from(new Set(matches.map((word) => word.toLowerCase())));
      const room = `${socket.data.uid}:${payload.interviewId.trim()}`;
      io.to(room).emit("realtime-feedback", {
        type: "filler-word",
        message: `Try to pause instead of using: ${uniqueFillers.join(", ")}`,
        timestamp: now,
      });
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("Unhandled server error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
