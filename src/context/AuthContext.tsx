import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  profile: any | null;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, profile: null });

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      try {
        setUser(user);
        if (user) {
          const path = `users/${user.uid}`;
          try {
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
              setProfile(userDoc.data());
            } else {
              const newProfile = {
                uid: user.uid,
                email: user.email || '',
                displayName: user.displayName || 'Candidate',
                photoURL: user.photoURL || '',
                createdAt: new Date().toISOString(),
                totalInterviews: 0,
                averageScore: 0
              };
              await setDoc(doc(db, 'users', user.uid), newProfile);
              setProfile(newProfile);
            }
          } catch (error) {
            try {
              handleFirestoreError(error, OperationType.WRITE, path);
            } catch {
              // Error already logged by handleFirestoreError; fall back to basic auth profile
            }
            setProfile({
              uid: user.uid,
              email: user.email || '',
              displayName: user.displayName || 'Candidate',
              photoURL: user.photoURL || '',
            });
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

  return (
    <AuthContext.Provider value={{ user, loading, profile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
