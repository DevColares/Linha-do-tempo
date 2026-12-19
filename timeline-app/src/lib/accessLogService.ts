import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AccessProfile, AccessRole } from './authService';
import { reactorLabelFor } from './reactionsService';

export interface AccessLogEntry {
  id: string;
  uid: string;
  /** Nome exibido de quem entrou, sem expor e-mail. */
  label: string;
  role: AccessRole;
  /** Milissegundos desde epoch; null enquanto o servidor confirma. */
  createdAtMs: number | null;
}

/**
 * Janela mínima entre registros do mesmo usuário na mesma sessão do
 * navegador: recarregar a página não duplica, mas voltar horas depois
 * (ou em outro dia) gera um novo registro de entrada.
 */
const MIN_INTERVAL_MS = 30 * 60 * 1000;

const SESSION_KEY_PREFIX = 'aetheris_access_logged_at_';

/** UIDs já tentados neste carregamento da página (evita repetir em re-render). */
const attemptedThisLoad = new Set<string>();

function lastLoggedAt(uid: string): number {
  try {
    return Number(sessionStorage.getItem(SESSION_KEY_PREFIX + uid)) || 0;
  } catch {
    return 0;
  }
}

function rememberLoggedAt(uid: string): void {
  try {
    sessionStorage.setItem(SESSION_KEY_PREFIX + uid, String(Date.now()));
  } catch {
    // Sem sessionStorage, o registro acontece uma vez por carregamento.
  }
}

/**
 * Registra a entrada do usuário aprovado (dono ou visualizadora) ao
 * abrir o site já logado ou logo após o login. Falha em silêncio para
 * quem usa: se as regras novas ainda não foram publicadas no Firebase,
 * a linha do tempo continua funcionando normalmente.
 */
export async function recordAccess(profile: AccessProfile): Promise<void> {
  if (profile.status !== 'approved') return;
  if (attemptedThisLoad.has(profile.uid)) return;
  if (Date.now() - lastLoggedAt(profile.uid) < MIN_INTERVAL_MS) return;
  attemptedThisLoad.add(profile.uid);

  await addDoc(collection(db, 'access_logs'), {
    uid: profile.uid,
    label: reactorLabelFor(profile),
    role: profile.role,
    createdAt: serverTimestamp(),
  });
  // Só marca a sessão depois de salvar: se falhar, um próximo
  // carregamento tenta de novo.
  rememberLoggedAt(profile.uid);
}

/**
 * Escuta o histórico de acessos (só o dono consegue ler pelas regras),
 * mais recentes primeiro.
 */
export function subscribeAccessLogs(
  onUpdate: (entries: AccessLogEntry[]) => void,
  onError?: (error: Error) => void,
) {
  const logsQuery = query(
    collection(db, 'access_logs'),
    orderBy('createdAt', 'desc'),
    limit(300),
  );
  return onSnapshot(
    logsQuery,
    (snapshot) => {
      const entries: AccessLogEntry[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const uid = String(data.uid || '');
        if (!uid) return;
        const createdAt = data.createdAt as { toMillis?: () => number } | null;
        entries.push({
          id: docSnap.id,
          uid,
          label: String(data.label || ''),
          role: data.role === 'owner' ? 'owner' : 'viewer',
          createdAtMs:
            createdAt && typeof createdAt.toMillis === 'function'
              ? createdAt.toMillis()
              : null,
        });
      });
      entries.sort((a, b) => (b.createdAtMs ?? Infinity) - (a.createdAtMs ?? Infinity));
      onUpdate(entries);
    },
    (error) => {
      console.error('Erro ao escutar histórico de acessos:', error);
      onError?.(error);
    },
  );
}
