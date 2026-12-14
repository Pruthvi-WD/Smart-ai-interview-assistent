import fs from "fs";
import path from "path";
import type { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

declare global {
  namespace Express {
    interface Request {
      uid?: string;
    }
  }
}

const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, "utf-8")) as {
  projectId?: string;
};

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
if (!FIREBASE_PROJECT_ID) {
  throw new Error("Missing projectId in firebase-applet-config.json");
}

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
}

export async function verifyIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!token || typeof token !== "string") {
    throw new Error("Missing token");
  }

  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });

  if (typeof payload.sub !== "string" || payload.sub.trim().length === 0) {
    throw new Error("Invalid token subject");
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const verified = await verifyIdToken(token);
    req.uid = verified.uid;
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
}
