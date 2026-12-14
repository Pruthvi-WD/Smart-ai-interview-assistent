import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { createServer as createHttpServer } from "http";
import path from "path";
import { z } from "zod";
import { requireAppCheck, requireAuth } from "./server/auth.ts";
import {
  evaluateInterviewAnswer,
  generateFollowUpQuestion,
  generateInterviewQuestions,
  parseResumeDocument,
  transcribeAudioBuffer,
} from "./server/gemini.ts";
import { attachLiveTranscribeServer } from "./server/liveTranscribe.ts";
import {
  signCompletion,
  signEvaluation,
  verifyCompletionSignature,
  verifyEvaluationSignature,
} from "./server/signing.ts";
import {
  consumeDailyAiQuota,
  deleteAllUserData,
  deleteInterviewRecursive,
  exportAllUserData,
} from "./server/firestoreRest.ts";
import {
  completeInterviewRequestSchema,
  evaluateAnswerRequestSchema,
  followUpRequestSchema,
  generateQuestionsRequestSchema,
  parseResumeRequestSchema,
  transcribeAudioRequestSchema,
  verifyReportRequestSchema,
} from "./src/shared/schemas.ts";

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
    const raw = err.message.trim();
    if (raw.startsWith("{")) {
      try {
        const parsed = JSON.parse(raw) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          return parsed.error.message;
        }
      } catch {
        // Fall through to raw message
      }
    }
    return raw;
  }
  return fallback;
}

function isValidDocId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  const isProduction = process.env.NODE_ENV === "production";

  // Inside AI Studio preview containers, nginx listens on PORT/NGINX_PORT (8080) and proxies to DEFAULT_APP_PORT (3000).
  const PORT = process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;

  app.set("trust proxy", 1);

  app.use(
    helmet({
      // Allow Google Sign-In popup windows and AI Studio preview iframe embedding
      frameguard: false,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            // Vite React Refresh preamble in dev mode; production builds avoid inline scripts
            ...(isProduction ? [] : ["'unsafe-inline'"]),
            "'wasm-unsafe-eval'",
            "https://apis.google.com",
            "https://www.google.com",
            "https://www.gstatic.com",
            "https://www.recaptcha.net",
          ],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:", "https://lh3.googleusercontent.com", "https://*.googleusercontent.com"],
          mediaSrc: ["'self'", "blob:", "data:"],
          workerSrc: ["'self'", "blob:"],
          connectSrc: [
            "'self'",
            "ws:",
            "wss:",
            "https://*.googleapis.com",
            "wss://*.googleapis.com",
            "https://*.firebaseio.com",
            "wss://*.firebaseio.com",
            "https://*.firebaseapp.com",
            "https://*.google.com",
            "https://identitytoolkit.googleapis.com",
            "https://securetoken.googleapis.com",
            "https://firestore.googleapis.com",
            "https://firebaseappcheck.googleapis.com",
            "https://www.google.com",
            "https://www.recaptcha.net",
          ],
          frameSrc: [
            "'self'",
            "https://*.firebaseapp.com",
            "https://accounts.google.com",
            "https://www.google.com",
            "https://www.recaptcha.net",
          ],
          frameAncestors: [
            "'self'",
            "https://aistudio.google.com",
            "https://*.google.com",
            "https://*.usercontent.goog",
            "https://*.googleusercontent.com",
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
    })
  );

  // Larger JSON body limits exclusively for resume PDFs and full-audio transcription uploads
  const resumeJsonParser = express.json({ limit: "3.5mb" });
  const transcribeJsonParser = express.json({ limit: "12mb" });
  const defaultJsonParser = express.json({ limit: "50kb" });

  app.use((req, res, next) => {
    if (req.path === "/api/resume/parse") {
      resumeJsonParser(req, res, next);
      return;
    }
    if (req.path === "/api/transcribe") {
      transcribeJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // In-memory per-minute rate limiter (note in README: multi-instance production deployments should back this with Redis)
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

  const transcribeRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.uid || ipKeyGenerator(req.ip || "127.0.0.1"),
    handler: (_req, res) => {
      res.status(429).json({ error: "Too many transcription requests, slow down." });
    },
  });

  async function enforceDailyQuota(
    req: express.Request,
    res: express.Response
  ): Promise<boolean> {
    if (!req.uid) {
      res.status(401).json({ error: "Unauthorized" });
      return false;
    }
    const quota = await consumeDailyAiQuota(req.idToken, req.uid);
    res.setHeader("X-Daily-Quota-Used", String(quota.used));
    res.setHeader("X-Daily-Quota-Limit", String(quota.limit));
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily AI limit reached (${quota.limit} calls/day). Please try again tomorrow.`,
      });
      return false;
    }
    return true;
  }

  // Public health check
  app.get("/api/health", apiRateLimiter, (_req, res) => {
    res.json({ status: "ok" });
  });

  // Generate questions
  app.post("/api/questions", requireAuth, requireAppCheck, apiRateLimiter, async (req, res) => {
    const parsed = generateQuestionsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    if (!(await enforceDailyQuota(req, res))) return;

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

  // Evaluate single answer (returns server-weighted EvaluationV2 + HMAC signature)
  app.post("/api/evaluate", requireAuth, requireAppCheck, apiRateLimiter, async (req, res) => {
    const parsed = evaluateAnswerRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    if (!(await enforceDailyQuota(req, res))) return;

    try {
      const evaluation = await evaluateInterviewAnswer(parsed.data);
      const signature =
        parsed.data.interviewId && parsed.data.questionId && req.uid
          ? signEvaluation({
              uid: req.uid,
              interviewId: parsed.data.interviewId,
              questionId: parsed.data.questionId,
              evaluation,
            })
          : undefined;

      res.json({ evaluation, signature });
    } catch (err) {
      console.error("Error evaluating interview answer:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to evaluate interview answer."),
      });
    }
  });

  // Adaptive follow-up question
  app.post("/api/followup", requireAuth, requireAppCheck, apiRateLimiter, async (req, res) => {
    const parsed = followUpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    if (!(await enforceDailyQuota(req, res))) return;

    try {
      const result = await generateFollowUpQuestion(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error generating follow-up question:", err);
      res.json({ followUp: null });
    }
  });

  // Resume multimodal parsing (does not store file on server)
  app.post("/api/resume/parse", requireAuth, requireAppCheck, apiRateLimiter, async (req, res) => {
    const parsed = parseResumeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    if (!(await enforceDailyQuota(req, res))) return;

    try {
      const summary = await parseResumeDocument(parsed.data);
      res.json(summary);
    } catch (err) {
      console.error("Error parsing resume:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to parse resume."),
      });
    }
  });

  // High-accuracy full-audio transcription via Gemini 3.5 Transcribe
  app.post(
    "/api/transcribe",
    requireAuth,
    requireAppCheck,
    transcribeRateLimiter,
    async (req, res) => {
      const parsed = transcribeAudioRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: formatZodError(parsed.error) });
        return;
      }

      try {
        const result = await transcribeAudioBuffer(parsed.data);
        res.json(result);
      } catch (err) {
        console.error("Error transcribing audio:", err);
        res.status(getErrorStatus(err)).json({
          error: getErrorMessage(err, "Failed to transcribe recorded audio."),
        });
      }
    }
  );

  // Complete interview: verify every evaluation HMAC signature, compute overallScore server-side, sign completion
  app.post(
    "/api/interviews/:id/complete",
    requireAuth,
    requireAppCheck,
    apiRateLimiter,
    (req, res) => {
      const interviewId = req.params.id;
      if (!isValidDocId(interviewId) || !req.uid) {
        res.status(400).json({ error: "Invalid interview ID." });
        return;
      }

      const parsed = completeInterviewRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: formatZodError(parsed.error) });
        return;
      }

      const verifiedQuestionIds: string[] = [];
      const invalidQuestionIds: string[] = [];
      const verifiedScores: number[] = [];

      for (const item of parsed.data.answers) {
        const valid = verifyEvaluationSignature(
          {
            uid: req.uid,
            interviewId,
            questionId: item.questionId,
            evaluation: item.evaluation,
          },
          item.signature
        );
        if (valid) {
          verifiedQuestionIds.push(item.questionId);
          verifiedScores.push(item.evaluation.score);
        } else {
          invalidQuestionIds.push(item.questionId);
        }
      }

      if (invalidQuestionIds.length > 0) {
        res.status(403).json({
          error: "One or more evaluation signatures failed server verification.",
          invalidQuestionIds,
        });
        return;
      }

      const overallScore =
        verifiedScores.length > 0
          ? Math.round(verifiedScores.reduce((acc, s) => acc + s, 0) / verifiedScores.length)
          : 0;

      const completionSignature = signCompletion({
        uid: req.uid,
        interviewId,
        overallScore,
        evaluatedCount: verifiedScores.length,
      });

      res.json({
        overallScore,
        status: "completed",
        completionSignature,
        verifiedQuestionIds,
      });
    }
  );

  // Verify stored HMAC signatures for ReportPage display
  app.post("/api/interviews/:id/verify", requireAuth, apiRateLimiter, (req, res) => {
    const interviewId = req.params.id;
    if (!isValidDocId(interviewId) || !req.uid) {
      res.status(400).json({ error: "Invalid interview ID." });
      return;
    }

    const parsed = verifyReportRequestSchema.safeParse({ ...req.body, interviewId });
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }

    const verifiedAnswerIds: string[] = [];
    const tamperedAnswerIds: string[] = [];

    for (const ans of parsed.data.answers) {
      if (!ans.signature) continue;
      const valid = verifyEvaluationSignature(
        {
          uid: req.uid,
          interviewId,
          questionId: ans.questionId,
          evaluation: ans.evaluation,
        },
        ans.signature
      );
      if (valid) {
        verifiedAnswerIds.push(ans.questionId);
      } else {
        tamperedAnswerIds.push(ans.questionId);
      }
    }

    const overallScoreVerified =
      typeof parsed.data.overallScore === "number" && Boolean(parsed.data.completionSignature)
        ? verifyCompletionSignature(
            {
              uid: req.uid,
              interviewId,
              overallScore: parsed.data.overallScore,
              evaluatedCount: verifiedAnswerIds.length,
            },
            parsed.data.completionSignature
          )
        : false;

    res.json({
      verifiedAnswerIds,
      tamperedAnswerIds,
      overallScoreVerified,
    });
  });

  // Delete single interview + answers subcollection recursively
  app.delete("/api/interviews/:id", requireAuth, apiRateLimiter, async (req, res) => {
    const interviewId = req.params.id;
    if (!isValidDocId(interviewId) || !req.idToken) {
      res.status(400).json({ error: "Invalid interview ID." });
      return;
    }

    try {
      const result = await deleteInterviewRecursive(req.idToken, interviewId);
      res.json({ deleted: true, ...result });
    } catch (err) {
      console.error("Error deleting interview:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to delete interview."),
      });
    }
  });

  // Delete all user data (interviews, answer subcollections, profile)
  app.delete("/api/user/data", requireAuth, apiRateLimiter, async (req, res) => {
    if (!req.uid || !req.idToken) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    try {
      const result = await deleteAllUserData(req.idToken, req.uid);
      res.json({ deleted: true, ...result });
    } catch (err) {
      console.error("Error deleting user data:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to delete user data."),
      });
    }
  });

  // Export all user data as JSON
  app.get("/api/user/export", requireAuth, apiRateLimiter, async (req, res) => {
    if (!req.uid || !req.idToken) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    try {
      const exported = await exportAllUserData(req.idToken, req.uid);
      res.setHeader("Content-Disposition", 'attachment; filename="interview-data-export.json"');
      res.json(exported);
    } catch (err) {
      console.error("Error exporting user data:", err);
      res.status(getErrorStatus(err)).json({
        error: getErrorMessage(err, "Failed to export user data."),
      });
    }
  });

  // JSON 404 handler for unknown /api/* routes before SPA fallback
  app.use("/api", apiRateLimiter, (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  // Vite middleware for development (dynamically imported so production image needs no devDependencies)
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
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

  attachLiveTranscribeServer(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
