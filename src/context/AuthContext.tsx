import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged } from "firebase/auth";
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import type { ResumeSummary, UserProfile } from "@/shared/schemas";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  profile: UserProfile | null;
  updateProfilePreferences: (patch: {
    goalScore?: number;
    savedResumeSummary?: ResumeSummary | null;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  profile: null,
  updateProfilePreferences: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        setUser(currentUser);
        if (currentUser) {
          const path = `users/${currentUser.uid}`;
          const fallbackProfile: UserProfile = {
            uid: currentUser.uid,
            email: currentUser.email || "",
            displayName: currentUser.displayName || "Candidate",
            photoURL: currentUser.photoURL || "",
            createdAt: new Date().toISOString(),
          };
          let op: OperationType = OperationType.GET;

          try {
            const userRef = doc(db, "users", currentUser.uid);
            let userDoc;
            try {
              userDoc = await getDoc(userRef);
            } catch (firstErr) {
              const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
              if (msg.includes("client is offline") || msg.includes("unavailable")) {
                await new Promise((resolve) => setTimeout(resolve, 1200));
                userDoc = await getDoc(userRef);
              } else {
                throw firstErr;
              }
            }

            if (userDoc.exists()) {
              const raw = userDoc.data() as Partial<UserProfile>;
              setProfile({
                uid: raw.uid || currentUser.uid,
                email: raw.email || currentUser.email || "",
                displayName: raw.displayName || currentUser.displayName || "Candidate",
                photoURL: raw.photoURL || currentUser.photoURL || "",
                createdAt: raw.createdAt || new Date().toISOString(),
                ...(typeof raw.goalScore === "number" ? { goalScore: raw.goalScore } : {}),
                ...(raw.savedResumeSummary ? { savedResumeSummary: raw.savedResumeSummary } : {}),
              });
            } else {
              op = OperationType.CREATE;
              await setDoc(userRef, fallbackProfile);
              setProfile(fallbackProfile);
            }
          } catch (error) {
            try {
              handleFirestoreError(error, op, path);
            } catch {
              // Error already logged by handleFirestoreError; fall back to basic auth profile
            }
            setProfile(fallbackProfile);
          }
        } else {
          setProfile(null);
        }
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  const updateProfilePreferences = useCallback(
    async (patch: { goalScore?: number; savedResumeSummary?: ResumeSummary | null }) => {
      if (!user) return;
      const updatePayload: Record<string, unknown> = {};
      if (typeof patch.goalScore === "number") {
        updatePayload.goalScore = Math.max(50, Math.min(100, Math.round(patch.goalScore)));
      }
      if (patch.savedResumeSummary !== undefined) {
        updatePayload.savedResumeSummary = patch.savedResumeSummary;
      }
      if (Object.keys(updatePayload).length === 0) return;

      await updateDoc(doc(db, "users", user.uid), updatePayload);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              ...(typeof updatePayload.goalScore === "number"
                ? { goalScore: updatePayload.goalScore }
                : {}),
              ...(patch.savedResumeSummary !== undefined
                ? { savedResumeSummary: patch.savedResumeSummary || undefined }
                : {}),
            }
          : prev
      );
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, profile, updateProfilePreferences }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
