import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';

export const OWNER_EMAIL = 'dev.colares@gmail.com';

export type AccessRole = 'owner' | 'viewer';
export type AccessStatus = 'approved' | 'pending' | 'revoked';

export interface AccessProfile {
  uid: string;
  email: string;
  displayName: string;
  role: AccessRole;
  status: AccessStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function normalizedEmail(user: User): string {
  return (user.email || '').trim().toLowerCase();
}

export function isOwnerEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === OWNER_EMAIL;
}

export async function ensureAccessProfile(user: User): Promise<AccessProfile> {
  const email = normalizedEmail(user);
  const owner = isOwnerEmail(email);
  const ref = doc(db, 'users', user.uid);
  const snapshot = await getDoc(ref);

  if (!snapshot.exists()) {
    const profile: AccessProfile = {
      uid: user.uid,
      email,
      displayName: user.displayName || '',
      role: owner ? 'owner' : 'viewer',
      status: owner ? 'approved' : 'pending',
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  }

  const data = snapshot.data();
  const profile: AccessProfile = {
    uid: user.uid,
    email: String(data.email || email),
    displayName: String(data.displayName || user.displayName || ''),
    role: owner ? 'owner' : 'viewer',
    status: owner ? 'approved' : (data.status as AccessStatus) || 'pending',
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };

  // O dono sempre volta a ter acesso total, mesmo se o documento antigo
  // tiver sido criado antes desta proteção.
  if (owner && (data.role !== 'owner' || data.status !== 'approved')) {
    await updateDoc(ref, {
      email,
      displayName: profile.displayName,
      role: 'owner',
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
  }

  return profile;
}

export function subscribeAccessProfile(
  uid: string,
  onUpdate: (profile: AccessProfile | null) => void,
  onError?: (error: Error) => void,
) {
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data();
      onUpdate({
        uid,
        email: String(data.email || ''),
        displayName: String(data.displayName || ''),
        role: data.role === 'owner' ? 'owner' : 'viewer',
        status: (data.status as AccessStatus) || 'pending',
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
    (error) => onError?.(error),
  );
}

export function subscribeAccessProfiles(
  onUpdate: (profiles: AccessProfile[]) => void,
  onError?: (error: Error) => void,
) {
  return onSnapshot(
    collection(db, 'users'),
    (snapshot) => {
      const profiles = snapshot.docs.map((item) => {
        const data = item.data();
        return {
          uid: item.id,
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: data.role === 'owner' ? 'owner' : 'viewer',
          status: (data.status as AccessStatus) || 'pending',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        } satisfies AccessProfile;
      });
      const order: Record<AccessStatus, number> = { pending: 0, approved: 1, revoked: 2 };
      profiles.sort((a, b) => order[a.status] - order[b.status] || a.email.localeCompare(b.email));
      onUpdate(profiles);
    },
    (error) => onError?.(error),
  );
}

export async function updateAccessStatus(uid: string, status: AccessStatus): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    role: 'viewer',
    status,
    updatedAt: serverTimestamp(),
  });
}
