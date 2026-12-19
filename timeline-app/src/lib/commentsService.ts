import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AccessProfile, AccessRole } from './authService';
import { reactorLabelFor } from './reactionsService';

export const COMMENT_MAX_LENGTH = 500;

export interface TimelineComment {
  id: string;
  eventId: string;
  uid: string;
  text: string;
  /** Nome exibido de quem comentou, sem expor e-mail. */
  authorLabel: string;
  role: AccessRole;
  /** Milissegundos desde epoch; null enquanto o servidor confirma. */
  createdAtMs: number | null;
}

/**
 * Escuta os comentários de todos os momentos de uma vez
 * (collection group "comments"), ordenados do mais antigo ao mais novo.
 */
export function subscribeToComments(
  onUpdate: (commentsByEvent: Record<string, TimelineComment[]>) => void,
  onError?: (error: Error) => void,
) {
  return onSnapshot(
    collectionGroup(db, 'comments'),
    (snapshot) => {
      const byEvent: Record<string, TimelineComment[]> = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const eventId = String(data.eventId || '');
        const text = String(data.text || '');
        if (!eventId || !text) return;
        const createdAt = data.createdAt as { toMillis?: () => number } | null;
        const comment: TimelineComment = {
          id: docSnap.id,
          eventId,
          uid: String(data.uid || ''),
          text,
          authorLabel: String(data.authorLabel || ''),
          role: data.role === 'owner' ? 'owner' : 'viewer',
          createdAtMs:
            createdAt && typeof createdAt.toMillis === 'function'
              ? createdAt.toMillis()
              : null,
        };
        (byEvent[eventId] ||= []).push(comment);
      });
      Object.values(byEvent).forEach((list) =>
        list.sort((a, b) => (a.createdAtMs ?? Infinity) - (b.createdAtMs ?? Infinity)),
      );
      onUpdate(byEvent);
    },
    (error) => {
      console.error('Erro ao escutar comentários:', error);
      onError?.(error);
    },
  );
}

/** Publica um comentário do próprio usuário em um momento. */
export async function addComment(
  eventId: string,
  profile: AccessProfile,
  text: string,
): Promise<void> {
  const cleanText = text.trim().slice(0, COMMENT_MAX_LENGTH);
  if (!cleanText) return;
  await addDoc(collection(db, 'timeline_events', eventId, 'comments'), {
    uid: profile.uid,
    eventId,
    text: cleanText,
    authorLabel: reactorLabelFor(profile),
    role: profile.role,
    createdAt: serverTimestamp(),
  });
}

/** Exclui um comentário (autor ou dono; as regras conferem). */
export async function deleteComment(eventId: string, commentId: string): Promise<void> {
  await deleteDoc(doc(db, 'timeline_events', eventId, 'comments', commentId));
}
