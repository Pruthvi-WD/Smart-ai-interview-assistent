import { FIREBASE_API_KEY, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from "./auth.ts";

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIREBASE_PROJECT_ID
)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;

interface FirestoreValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

function decodeFirestoreValue(val: FirestoreValue): unknown {
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return val.doubleValue;
  if ("timestampValue" in val) return val.timestampValue;
  if ("stringValue" in val) return val.stringValue;
  if ("arrayValue" in val) {
    return (val.arrayValue?.values || []).map((item) => decodeFirestoreValue(item));
  }
  if ("mapValue" in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [key, fieldVal] of Object.entries(fields)) {
      out[key] = decodeFirestoreValue(fieldVal);
    }
    return out;
  }
  return null;
}

function decodeDoc(doc: FirestoreDocument): Record<string, unknown> & { id: string } {
  const id = doc.name.split("/").pop() || "";
  const out: Record<string, unknown> & { id: string } = { id };
  if (doc.fields) {
    for (const [key, val] of Object.entries(doc.fields)) {
      out[key] = decodeFirestoreValue(val);
    }
  }
  return out;
}

async function firestoreFetch(
  idToken: string,
  url: string,
  init?: RequestInit
): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(FIREBASE_API_KEY ? { "X-Goog-Api-Key": FIREBASE_API_KEY } : {}),
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
}

async function listSubcollectionDocs(
  idToken: string,
  parentPath: string,
  subcollection: string
): Promise<FirestoreDocument[]> {
  const url = `${FIRESTORE_BASE}/${parentPath}:runQuery`;
  const res = await firestoreFetch(idToken, url, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: subcollection }],
        limit: 500,
      },
    }),
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Firestore list failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  return rows.filter((row) => row.document).map((row) => row.document!);
}

async function deleteDocByFullName(idToken: string, fullName: string): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/${fullName}`;
  const res = await firestoreFetch(idToken, url, { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Firestore delete failed (${res.status}): ${errText.slice(0, 200)}`);
  }
}

export async function deleteInterviewRecursive(
  idToken: string,
  interviewId: string
): Promise<{ deletedAnswers: number }> {
  const safeId = encodeURIComponent(interviewId);
  const answerDocs = await listSubcollectionDocs(idToken, `interviews/${safeId}`, "answers");

  for (const answerDoc of answerDocs) {
    await deleteDocByFullName(idToken, answerDoc.name);
  }

  const res = await firestoreFetch(idToken, `${FIRESTORE_BASE}/interviews/${safeId}`, {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Could not delete interview (${res.status}): ${errText.slice(0, 200)}`);
  }

  return { deletedAnswers: answerDocs.length };
}

async function queryUserInterviews(
  idToken: string,
  uid: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const res = await firestoreFetch(idToken, `${FIRESTORE_BASE}:runQuery`, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "interviews" }],
        where: {
          fieldFilter: {
            field: { fieldPath: "userId" },
            op: "EQUAL",
            value: { stringValue: uid },
          },
        },
        limit: 500,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Could not query user interviews (${res.status}): ${errText.slice(0, 200)}`);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  return rows.filter((row) => row.document).map((row) => decodeDoc(row.document!));
}

export async function deleteAllUserData(
  idToken: string,
  uid: string
): Promise<{ deletedInterviews: number; deletedAnswers: number }> {
  const interviews = await queryUserInterviews(idToken, uid);
  let deletedAnswers = 0;

  for (const interview of interviews) {
    const { deletedAnswers: count } = await deleteInterviewRecursive(idToken, interview.id);
    deletedAnswers += count;
  }

  // Delete user profile doc if it exists
  const userRes = await firestoreFetch(
    idToken,
    `${FIRESTORE_BASE}/users/${encodeURIComponent(uid)}`,
    { method: "DELETE" }
  );
  if (!userRes.ok && userRes.status !== 404) {
    const errText = await userRes.text().catch(() => "");
    throw new Error(`Could not delete user profile (${userRes.status}): ${errText.slice(0, 200)}`);
  }

  return { deletedInterviews: interviews.length, deletedAnswers };
}

export async function exportAllUserData(
  idToken: string,
  uid: string
): Promise<{
  exportedAt: string;
  userId: string;
  profile: Record<string, unknown> | null;
  interviews: Array<Record<string, unknown>>;
}> {
  let profile: Record<string, unknown> | null = null;
  const userRes = await firestoreFetch(
    idToken,
    `${FIRESTORE_BASE}/users/${encodeURIComponent(uid)}`
  );
  if (userRes.ok) {
    const userDoc = (await userRes.json()) as FirestoreDocument;
    profile = decodeDoc(userDoc);
  }

  const interviews = await queryUserInterviews(idToken, uid);
  const fullInterviews: Array<Record<string, unknown>> = [];

  for (const interview of interviews) {
    const answerDocs = await listSubcollectionDocs(
      idToken,
      `interviews/${encodeURIComponent(interview.id)}`,
      "answers"
    );
    fullInterviews.push({
      ...interview,
      answers: answerDocs.map((doc) => decodeDoc(doc)),
    });
  }

  return {
    exportedAt: new Date().toISOString(),
    userId: uid,
    profile,
    interviews: fullInterviews,
  };
}

// =========================================================================
// Daily AI Quota (usage/{uid_YYYYMMDD})
// =========================================================================

const DAILY_AI_QUOTA_LIMIT = Number(process.env.DAILY_AI_QUOTA_LIMIT) || 60;
const memoryDailyUsage = new Map<string, number>();

function getUtcDateKey(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

export async function consumeDailyAiQuota(
  idToken: string | undefined,
  uid: string
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const dateKey = getUtcDateKey();
  const docId = `${uid}_${dateKey}`;
  const memCount = memoryDailyUsage.get(docId) || 0;

  let remoteCount = 0;
  let remoteExists = false;

  if (idToken) {
    try {
      const getRes = await firestoreFetch(
        idToken,
        `${FIRESTORE_BASE}/usage/${encodeURIComponent(docId)}`
      );
      if (getRes.ok) {
        const doc = (await getRes.json()) as FirestoreDocument;
        const decoded = decodeDoc(doc);
        if (typeof decoded.count === "number" && Number.isFinite(decoded.count)) {
          remoteCount = decoded.count;
          remoteExists = true;
        }
      }
    } catch {
      // Fall back to in-memory counter if Firestore REST is temporarily unreachable
    }
  }

  const currentCount = Math.max(memCount, remoteCount);
  if (currentCount >= DAILY_AI_QUOTA_LIMIT) {
    memoryDailyUsage.set(docId, currentCount);
    return { allowed: false, used: currentCount, limit: DAILY_AI_QUOTA_LIMIT };
  }

  const nextCount = currentCount + 1;
  memoryDailyUsage.set(docId, nextCount);

  if (idToken) {
    try {
      const payload = {
        fields: {
          uid: { stringValue: uid },
          date: { stringValue: dateKey },
          count: { integerValue: String(nextCount) },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      };
      const url = remoteExists
        ? `${FIRESTORE_BASE}/usage/${encodeURIComponent(docId)}?updateMask.fieldPaths=count&updateMask.fieldPaths=updatedAt`
        : `${FIRESTORE_BASE}/usage/${encodeURIComponent(docId)}`;

      await firestoreFetch(idToken, url, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } catch {
      // Non-fatal: in-memory counter remains authoritative for this server instance
    }
  }

  return { allowed: true, used: nextCount, limit: DAILY_AI_QUOTA_LIMIT };
}
