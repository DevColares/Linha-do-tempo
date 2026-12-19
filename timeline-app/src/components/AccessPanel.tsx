import React, { useEffect, useState } from 'react';
import { Check, Clock3, Eye, History, ShieldCheck, UserRound, X } from 'lucide-react';
import {
  subscribeAccessProfiles,
  updateAccessStatus,
  type AccessProfile,
  type AccessStatus,
} from '../lib/authService';
import {
  subscribeAccessLogs,
  type AccessLogEntry,
} from '../lib/accessLogService';

interface AccessPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onPendingCountChange?: (count: number) => void;
}

const statusLabel: Record<AccessStatus, string> = {
  pending: 'Aguardando liberação',
  approved: 'Somente visualização',
  revoked: 'Acesso encerrado',
};

/** Data e hora no fuso de Manaus, ex.: "19/12/2026 às 12:15". */
function formatAccessTime(createdAtMs: number | null): string {
  if (!createdAtMs) return 'agora há pouco';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date(createdAtMs))
    .replace(', ', ' às ');
}

/** Duração da permanência em pt-BR: "menos de 1 min", "2 min", "1h 15min". */
function formatDuration(durationMs: number): string {
  const totalMinutes = Math.floor(durationMs / 60000);
  if (totalMinutes < 1) return 'menos de 1 min';
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}min` : `${hours}h`;
}

/** Heartbeat recente (até 2 min) indica que a pessoa ainda está na página. */
const ACTIVE_NOW_MS = 2 * 60 * 1000;

function isActiveNow(entry: AccessLogEntry, nowMs: number): boolean {
  return entry.lastSeenAtMs !== null && nowMs - entry.lastSeenAtMs < ACTIVE_NOW_MS;
}

/** Nome exibido no histórico, sem e-mail: dono é "Pai", visualizadora pelo cadastro. */
function historyLabel(profile: AccessProfile): string {
  if (profile.role === 'owner') return 'Pai (você)';
  return profile.displayName.trim() || 'Mãe';
}

const HISTORY_PER_USER_LIMIT = 15;

export const AccessPanel: React.FC<AccessPanelProps> = ({ isOpen, onClose, onPendingCountChange }) => {
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogEntry[]>([]);
  const [logsError, setLogsError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Mantém "ativo agora" e a duração da sessão aberta atualizados.
  useEffect(() => {
    if (!isOpen) return;
    const frameId = window.requestAnimationFrame(() => setNowMs(Date.now()));
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearInterval(intervalId);
    };
  }, [isOpen]);

  useEffect(() => {
    const unsubscribe = subscribeAccessProfiles(
      (items) => {
        setProfiles(items);
        onPendingCountChange?.(items.filter((item) => item.role === 'viewer' && item.status === 'pending').length);
      },
      () => setError('Não foi possível carregar os cadastros. Confira as regras do Firebase.'),
    );
    return unsubscribe;
  }, [onPendingCountChange]);

  useEffect(() => {
    if (!isOpen) return;
    // Só o dono lê o histórico pelas regras do Firestore.
    return subscribeAccessLogs(
      (entries) => {
        setAccessLogs(entries);
        setLogsError(false);
      },
      () => setLogsError(true),
    );
  }, [isOpen]);

  if (!isOpen) return null;

  const changeStatus = async (profile: AccessProfile, status: AccessStatus) => {
    setBusyUid(profile.uid);
    setError(null);
    try {
      await updateAccessStatus(profile.uid, status);
    } catch {
      setError('Não foi possível alterar este acesso agora.');
    } finally {
      setBusyUid(null);
    }
  };

  const viewers = profiles.filter((profile) => profile.role === 'viewer');

  // Histórico agrupado por usuário: visualizadoras primeiro (é quem o
  // dono quer acompanhar), dono por último. Entradas de cadastro já
  // removido aparecem pelo rótulo gravado no próprio registro.
  const logsByUid = new Map<string, AccessLogEntry[]>();
  accessLogs.forEach((entry) => {
    const list = logsByUid.get(entry.uid) || [];
    list.push(entry);
    logsByUid.set(entry.uid, list);
  });
  const knownUids = new Set(profiles.map((profile) => profile.uid));
  const historyGroups = [
    ...viewers.map((profile) => ({
      uid: profile.uid,
      label: historyLabel(profile),
      entries: logsByUid.get(profile.uid) || [],
    })),
    ...profiles
      .filter((profile) => profile.role === 'owner')
      .map((profile) => ({
        uid: profile.uid,
        label: historyLabel(profile),
        entries: logsByUid.get(profile.uid) || [],
      })),
    ...[...logsByUid.entries()]
      .filter(([uid]) => !knownUids.has(uid))
      .map(([uid, entries]) => ({
        uid,
        label: entries[0]?.label || 'Cadastro removido',
        entries,
      })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-6">
      <section className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10 bg-zinc-950/95 p-5 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <ShieldCheck className="w-5 h-5 text-emerald-400" /> Acessos
            </h2>
            <p className="text-sm leading-relaxed text-zinc-400 mt-1">
              Quem se cadastrar só visualiza depois que você liberar. Não pode adicionar, editar nem excluir registros.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Fechar acessos"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && <p className="mt-4 rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-sm text-red-200">{error}</p>}

        <div className="mt-5 space-y-3">
          {viewers.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-relaxed text-zinc-400">
              Nenhum cadastro de visualização ainda. Envie o link do site para a mãe do Renato e peça para ela criar o cadastro. Depois, o nome dela aparece aqui para você liberar.
            </div>
          ) : viewers.map((profile) => (
            <article key={profile.uid} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                  <UserRound className="w-5 h-5 text-zinc-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-white truncate">{profile.displayName || 'Cadastro sem nome'}</h3>
                  <p className="text-xs text-zinc-400 truncate">{profile.email}</p>
                  <p className={`mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    profile.status === 'approved'
                      ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300'
                      : profile.status === 'pending'
                        ? 'border-amber-400/20 bg-amber-400/10 text-amber-300'
                        : 'border-red-400/20 bg-red-400/10 text-red-300'
                  }`}>
                    <Eye className="w-3 h-3" /> {statusLabel[profile.status]}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {profile.status !== 'approved' && (
                  <button
                    type="button"
                    disabled={busyUid === profile.uid}
                    onClick={() => changeStatus(profile, 'approved')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Liberar visualização
                  </button>
                )}
                {profile.status === 'approved' && (
                  <button
                    type="button"
                    disabled={busyUid === profile.uid}
                    onClick={() => changeStatus(profile, 'revoked')}
                    className="rounded-lg bg-red-500/15 border border-red-400/20 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-60 cursor-pointer"
                  >
                    Encerrar acesso
                  </button>
                )}
                {profile.status === 'pending' && (
                  <button
                    type="button"
                    disabled={busyUid === profile.uid}
                    onClick={() => changeStatus(profile, 'revoked')}
                    className="rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10 disabled:opacity-60 cursor-pointer"
                  >
                    Recusar
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>

        <div className="mt-7">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <History className="w-4 h-4 text-blue-300" /> Histórico de acessos
          </h3>
          <p className="text-xs leading-relaxed text-zinc-500 mt-1">
            Cada entrada no site fica registrada aqui, com data e hora de Manaus e quanto tempo a pessoa ficou na página. Passa a contar a partir de agora; acessos anteriores não ficam registrados.
          </p>

          {logsError ? (
            <div className="mt-3 rounded-2xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-200">
              Histórico indisponível agora. Confira se as regras novas do Firebase foram publicadas.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {historyGroups.map((group) => (
                <article key={group.uid} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-white">{group.label}</h4>
                    {group.entries.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-blue-400/20 bg-blue-400/10 px-2 py-0.5 text-[11px] font-medium text-blue-200">
                        <Clock3 className="w-3 h-3" />
                        {isActiveNow(group.entries[0], nowMs)
                          ? 'Ativo agora'
                          : `Último acesso: ${formatAccessTime(group.entries[0].createdAtMs)}`}
                      </span>
                    )}
                  </div>

                  {group.entries.length === 0 ? (
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Nenhum acesso registrado ainda — passa a contar a partir de agora.
                    </p>
                  ) : (
                    <>
                      <ul className="mt-3 space-y-2">
                        {group.entries.slice(0, HISTORY_PER_USER_LIMIT).map((entry) => {
                          const active = isActiveNow(entry, nowMs);
                          const durationMs =
                            entry.createdAtMs !== null && entry.lastSeenAtMs !== null
                              ? Math.max(0, (active ? nowMs : entry.lastSeenAtMs) - entry.createdAtMs)
                              : null;
                          return (
                            <li key={entry.id} className="flex items-start gap-2 text-sm text-zinc-300">
                              <Clock3 className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                              <span>
                                Entrou em {formatAccessTime(entry.createdAtMs)}
                                {entry.lastSeenAtMs !== null && (
                                  <span className="block text-xs text-zinc-500">
                                    {active
                                      ? `Ainda na página · há ${formatDuration(durationMs ?? 0)}`
                                      : `Última atividade em ${formatAccessTime(entry.lastSeenAtMs)} · ficou ${formatDuration(durationMs ?? 0)}`}
                                  </span>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {group.entries.length > HISTORY_PER_USER_LIMIT && (
                        <p className="mt-2 text-xs text-zinc-500">
                          E mais {group.entries.length - HISTORY_PER_USER_LIMIT} acessos anteriores.
                        </p>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
