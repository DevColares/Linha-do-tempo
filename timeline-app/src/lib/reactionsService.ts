import {
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AccessProfile, AccessRole } from './authService';

export type ReactionType = 'heart' | 'love' | 'laugh' | 'wow';

export interface ReactionOption {
  type: ReactionType;
  emoji: string;
  label: string;
}

export const REACTION_OPTIONS: ReactionOption[] = [
  { type: 'heart', emoji: '❤️', label: 'Coração' },
  { type: 'love', emoji: '😍', label: 'Amei' },
  { type: 'laugh', emoji: '😂', label: 'Risada' },
  { type: 'wow', emoji: '😮', label: 'Surpresa' },
];

export interface TimelineReaction {
  /** UID de quem reagiu (também é o id do documento). */
  id: string;
  eventId: string;
  uid: string;
  type: ReactionType;
  /** Nome exibido de quem reagiu, sem expor e-mail. */
  reactorLabel: string;
  role: AccessRole;
}

const VALID_TYPES = new Set<string>(REACTION_OPTIONS.map((option) => option.type));

/**
 * Rótulo público de quem reage: o dono aparece como "Pai" e a pessoa
 * visualizadora pelo nome do cadastro (ou "Mãe" se não informou nome).
 * As regras do Firestore conferem esse mesmo rótulo, para ninguém
 * reagir se passando por outra pessoa.
 */
export function reactorLabelFor(profile: AccessProfile): string {
  if (profile.role === 'owner') return 'Pai';
  const name = profile.displayName.trim();
  return name && name.length <= 60 ? name : 'Mãe';
}

function reactionRef(eventId: string, uid: string) {
  return doc(db, 'timeline_events', eventId, 'reactions', uid);
}

/**
 * Escuta as reações de todos os momentos de uma vez
 * (collection group "reactions").
 */
export function subscribeToReactions(
  onUpdate: (reactionsByEvent: Record<string, TimelineReaction[]>) => void,
  onError?: (error: Error) => void,
) {
  return onSnapshot(
    collectionGroup(db, 'reactions'),
    (snapshot) => {
      const byEvent: Record<string, TimelineReaction[]> = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const eventId = String(data.eventId || '');
        const type = String(data.type || '');
        if (!eventId || !VALID_TYPES.has(type)) return;
        const reaction: TimelineReaction = {
          id: docSnap.id,
          eventId,
          uid: String(data.uid || docSnap.id),
          type: type as ReactionType,
          reactorLabel: String(data.reactorLabel || ''),
          role: data.role === 'owner' ? 'owner' : 'viewer',
        };
        (byEvent[eventId] ||= []).push(reaction);
      });
      onUpdate(byEvent);
    },
    (error) => {
      console.error('Erro ao escutar reações:', error);
      onError?.(error);
    },
  );
}

/** Cria ou troca a reação do próprio usuário em um momento. */
export async function setReaction(
  eventId: string,
  profile: AccessProfile,
  type: ReactionType,
): Promise<void> {
  const ref = reactionRef(eventId, profile.uid);
  const reactorLabel = reactorLabelFor(profile);
  const existing = await getDoc(ref);

  if (existing.exists()) {
    await updateDoc(ref, {
      type,
      reactorLabel,
      role: profile.role,
      updatedAt: serverTimestamp(),
    });
    return;
  }

  await setDoc(ref, {
    uid: profile.uid,
    eventId,
    type,
    reactorLabel,
    role: profile.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** Remove a reação do próprio usuário de um momento. */
export async function removeReaction(eventId: string, uid: string): Promise<void> {
  await deleteDoc(reactionRef(eventId, uid));
}
