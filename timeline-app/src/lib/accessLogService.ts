import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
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
  /**
   * Última atividade registrada da sessão (heartbeat/saída).
   * null em registros antigos, de antes do tempo de permanência.
   */
  lastSeenAtMs: number | null;
}

/**
 * Janela mínima entre registros do mesmo usuário na mesma sessão do
 * navegador: recarregar a página não duplica, mas voltar horas depois
 * (ou em outro dia) gera um novo registro de entrada.
 */
const MIN_INTERVAL_MS = 30 * 60 * 1000;

/** Heartbeat de permanência: atualiza lastSeenAt enquanto a aba está visível. */
const HEARTBEAT_MS = 45 * 1000;

/**
 * Se a aba ficou escondida/suspensa por mais que isto e a pessoa volta,
 * conta como uma entrada nova em vez de inflar a duração da sessão antiga.
 */
const RESUME_GAP_MS = 3 * 60 * 1000;

const SESSION_KEY_PREFIX = 'aetheris_access_session_';

interface StoredSession {
  docId: string;
  startedAt: number;
}

function readStoredSession(uid: string): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY_PREFIX + uid);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.docId !== 'string' || !parsed.docId) return null;
    if (typeof parsed.startedAt !== 'number' || !parsed.startedAt) return null;
    return { docId: parsed.docId, startedAt: parsed.startedAt };
  } catch {
    return null;
  }
}

function storeSession(uid: string, session: StoredSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY_PREFIX + uid, JSON.stringify(session));
  } catch {
    // Sem sessionStorage, o registro acontece uma vez por carregamento.
  }
}

interface ActiveSession {
  profile: AccessProfile;
  docId: string | null;
  /** Criação/reaproveitamento do documento da sessão em andamento. */
  ready: Promise<string | null>;
  lastHeartbeatAt: number;
  intervalId: number | null;
  refCount: number;
  onVisibilityChange: () => void;
  onPageHide: () => void;
}

/** Sessões ativas neste carregamento (evita duplicar em re-render/StrictMode). */
const activeSessions = new Map<string, ActiveSession>();

async function createSessionDoc(profile: AccessProfile): Promise<string> {
  const ref = await addDoc(collection(db, 'access_logs'), {
    uid: profile.uid,
    label: reactorLabelFor(profile),
    role: profile.role,
    createdAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  });
  storeSession(profile.uid, { docId: ref.id, startedAt: Date.now() });
  return ref.id;
}

function touchSession(session: ActiveSession): void {
  session.lastHeartbeatAt = Date.now();
  void session.ready.then((docId) => {
    if (!docId) return;
    return updateDoc(doc(db, 'access_logs', docId), {
      lastSeenAt: serverTimestamp(),
    });
  }).catch((error: { code?: string }) => {
    // Documento apagado pelo dono: começa uma sessão nova.
    if (error?.code === 'not-found' && session.docId) {
      startNewSessionDoc(session);
    }
    // Demais falhas em silêncio: sem as regras novas publicadas, o
    // site segue normal.
  });
}

function startNewSessionDoc(session: ActiveSession): void {
  session.docId = null;
  session.lastHeartbeatAt = Date.now();
  session.ready = createSessionDoc(session.profile)
    .then((docId) => {
      session.docId = docId;
      return docId;
    })
    .catch((error) => {
      console.warn('Não foi possível registrar o acesso:', error);
      return null;
    });
}

/**
 * Registra a entrada do usuário aprovado não-dono (ex.: a mãe) ao
 * abrir o site já logado ou logo após o login, e acompanha o tempo de
 * permanência: heartbeat a cada 45s com a aba visível atualiza
 * lastSeenAt do mesmo documento, e esconder/fechar a aba tenta gravar
 * a última atividade. Recarregar reaproveita a sessão da aba (sem
 * duplicar a entrada). Retorna a função de limpeza do efeito.
 * Falha em silêncio para quem usa: se as regras novas ainda não foram
 * publicadas no Firebase, a linha do tempo continua funcionando.
 */
export function startAccessSession(profile: AccessProfile): () => void {
  // A entrada do dono/admin não é registrada (pedido dele em 20/12/2026):
  // sem documento novo, sem heartbeat, sem atualizar registro antigo.
  if (profile.role === 'owner') return () => undefined;
  if (profile.status !== 'approved') return () => undefined;

  const existing = activeSessions.get(profile.uid);
  if (existing) {
    existing.refCount += 1;
    return () => stopAccessSession(profile.uid);
  }

  const session: ActiveSession = {
    profile,
    docId: null,
    ready: Promise.resolve(null),
    lastHeartbeatAt: Date.now(),
    intervalId: null,
    refCount: 1,
    onVisibilityChange: () => undefined,
    onPageHide: () => undefined,
  };

  const stored = readStoredSession(profile.uid);
  if (stored && Date.now() - stored.startedAt < MIN_INTERVAL_MS) {
    // Recarregamento na mesma aba: reaproveita o documento da sessão e
    // só atualiza a última atividade, sem nova entrada no histórico.
    session.docId = stored.docId;
    session.ready = Promise.resolve(stored.docId);
    touchSession(session);
  } else {
    startNewSessionDoc(session);
  }

  session.onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      touchSession(session);
      return;
    }
    if (Date.now() - session.lastHeartbeatAt > RESUME_GAP_MS) {
      // Voltou depois de um bom tempo com a aba escondida: entrada nova,
      // para a duração da sessão anterior não contar o tempo fora.
      startNewSessionDoc(session);
    } else {
      touchSession(session);
    }
  };
  session.onPageHide = () => {
    touchSession(session);
  };

  session.intervalId = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - session.lastHeartbeatAt > RESUME_GAP_MS) {
      // Aba suspensa pelo sistema e retomada sem evento de visibilidade.
      startNewSessionDoc(session);
      return;
    }
    touchSession(session);
  }, HEARTBEAT_MS);

  document.addEventListener('visibilitychange', session.onVisibilityChange);
  window.addEventListener('pagehide', session.onPageHide);
  activeSessions.set(profile.uid, session);

  return () => stopAccessSession(profile.uid);
}

function stopAccessSession(uid: string): void {
  const session = activeSessions.get(uid);
  if (!session) return;
  session.refCount -= 1;
  if (session.refCount > 0) return;
  if (session.intervalId !== null) window.clearInterval(session.intervalId);
  document.removeEventListener('visibilitychange', session.onVisibilityChange);
  window.removeEventListener('pagehide', session.onPageHide);
  activeSessions.delete(uid);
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
        // Registros antigos do dono/admin ficam guardados, mas fora da
        // exibição: o histórico é só dos demais usuários aprovados.
        if (data.role === 'owner') return;
        const createdAt = data.createdAt as { toMillis?: () => number } | null;
        const lastSeenAt = data.lastSeenAt as { toMillis?: () => number } | null;
        entries.push({
          id: docSnap.id,
          uid,
          label: String(data.label || ''),
          role: data.role === 'owner' ? 'owner' : 'viewer',
          createdAtMs:
            createdAt && typeof createdAt.toMillis === 'function'
              ? createdAt.toMillis()
              : null,
          lastSeenAtMs:
            lastSeenAt && typeof lastSeenAt.toMillis === 'function'
              ? lastSeenAt.toMillis()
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
