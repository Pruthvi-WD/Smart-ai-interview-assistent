import fs from "fs";
import path from "path";
import type { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      uid?: string;
      idToken?: string;
    }
  }
}

interface FirebaseAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, "utf-8")) as FirebaseAppletConfig;

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId || "";
export const FIREBASE_API_KEY = firebaseConfig.apiKey || "";
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || "(default)";

if (!FIREBASE_PROJECT_ID) {
  throw new Error("Missing projectId in firebase-applet-config.json");
}

// Extract project number from Firebase web appId ("1:<projectNumber>:web:<hash>") for App Check audience verification
const FIREBASE_PROJECT_NUMBER = firebaseConfig.appId?.split(":")[1] || "";

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  )
);

const APP_CHECK_JWKS = createRemoteJWKSet(
  new URL("https://firebaseappcheck.googleapis.com/v1/jwks")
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

export async function verifyAppCheckToken(token: string): Promise<boolean> {
  if (!token || !FIREBASE_PROJECT_NUMBER) return false;
  try {
    await jwtVerify(token, APP_CHECK_JWKS, {
      issuer: `https://firebaseappcheck.googleapis.com/${FIREBASE_PROJECT_NUMBER}`,
      audience: `projects/${FIREBASE_PROJECT_NUMBER}`,
    });
    return true;
  } catch {
    return false;
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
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
    req.idToken = token;
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
}

export async function requireAppCheck(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const enforce = process.env.REQUIRE_APP_CHECK === "true";
  const headerToken = req.headers["x-firebase-appcheck"];
  const token = typeof headerToken === "string" ? headerToken.trim() : "";

  if (!token) {
    if (enforce) {
      res.status(401).json({ error: "Missing App Check token." });
      return;
    }
    next();
    return;
  }

  const valid = await verifyAppCheckToken(token);
  if (!valid) {
    res.status(401).json({ error: "Invalid App Check token." });
    return;
  }

  next();
}
