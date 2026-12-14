import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";

const MAX_BATCH_OPS = 400;

export async function deleteInterviewWithAnswers(
  interviewId: string
): Promise<{ deletedAnswers: number }> {
  const answersPath = `interviews/${interviewId}/answers`;
  const interviewPath = `interviews/${interviewId}`;
  let deletedAnswers = 0;

  try {
    const answersSnap = await getDocs(collection(db, "interviews", interviewId, "answers"));
    const answerDocs = answersSnap.docs;

    for (let i = 0; i < answerDocs.length; i += MAX_BATCH_OPS) {
      const slice = answerDocs.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const ansDoc of slice) {
        batch.delete(ansDoc.ref);
      }
      await batch.commit();
      deletedAnswers += slice.length;
    }

    await deleteDoc(doc(db, "interviews", interviewId));
    return { deletedAnswers };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, interviewPath);
    } catch {
      // Logged
    }
    throw new Error(
      err instanceof Error ? err.message : `Could not delete ${answersPath} or ${interviewPath}.`,
      { cause: err }
    );
  }
}

export async function deleteAllUserData(
  uid: string
): Promise<{ deletedInterviews: number; deletedAnswers: number }> {
  const q = query(collection(db, "interviews"), where("userId", "==", uid), limit(200));
  const interviewsSnap = await getDocs(q);

  let deletedAnswers = 0;
  for (const interviewDoc of interviewsSnap.docs) {
    const res = await deleteInterviewWithAnswers(interviewDoc.id);
    deletedAnswers += res.deletedAnswers;
  }

  try {
    await deleteDoc(doc(db, "users", uid));
  } catch {
    // Profile may already be absent
  }

  return {
    deletedInterviews: interviewsSnap.docs.length,
    deletedAnswers,
  };
}

export async function exportAllUserData(uid: string): Promise<Record<string, unknown>> {
  const userSnap = await getDoc(doc(db, "users", uid));
  const profile = userSnap.exists() ? { id: userSnap.id, ...userSnap.data() } : null;

  const q = query(collection(db, "interviews"), where("userId", "==", uid), limit(200));
  const interviewsSnap = await getDocs(q);

  const interviews = await Promise.all(
    interviewsSnap.docs.map(async (interviewDoc) => {
      const answersSnap = await getDocs(
        collection(db, "interviews", interviewDoc.id, "answers")
      );
      return {
        id: interviewDoc.id,
        ...interviewDoc.data(),
        answers: answersSnap.docs.map((a) => ({ id: a.id, ...a.data() })),
      };
    })
  );

  return {
    exportedAt: new Date().toISOString(),
    userId: uid,
    profile,
    interviews,
  };
}
