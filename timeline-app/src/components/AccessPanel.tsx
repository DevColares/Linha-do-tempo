import React, { useEffect, useState } from 'react';
import { Check, Eye, ShieldCheck, UserRound, X } from 'lucide-react';
import {
  subscribeAccessProfiles,
  updateAccessStatus,
  type AccessProfile,
  type AccessStatus,
} from '../lib/authService';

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

export const AccessPanel: React.FC<AccessPanelProps> = ({ isOpen, onClose, onPendingCountChange }) => {
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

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
      </section>
    </div>
  );
};
