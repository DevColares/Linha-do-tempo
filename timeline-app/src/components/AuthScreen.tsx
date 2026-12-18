import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { Eye, Heart, LockKeyhole, LogOut, Mail, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
import { auth } from '../lib/firebase';
import type { AccessProfile } from '../lib/authService';

interface AuthScreenProps {
  profile?: AccessProfile | null;
  onLogout?: () => void;
}

function friendlyError(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Este e-mail já tem cadastro. Use a opção Entrar.';
    case 'auth/invalid-email':
      return 'Confira o e-mail digitado.';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 6 caracteres.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos.';
    case 'auth/operation-not-allowed':
      return 'O cadastro por e-mail ainda não foi ativado no Firebase.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas. Aguarde um pouco e tente novamente.';
    case 'auth/network-request-failed':
      return 'Falha de conexão. Confira a internet e tente novamente.';
    default:
      return 'Não foi possível continuar agora. Tente novamente.';
  }
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ profile, onLogout }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode === 'register') {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(credential.user, { displayName: name.trim() });
        }
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (!email.trim()) {
      setError('Digite seu e-mail para receber o link de recuperação.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMessage('Enviamos um link para redefinir sua senha. Confira seu e-mail.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative z-20 min-h-screen flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-zinc-950/80 p-6 sm:p-8 shadow-2xl backdrop-blur-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-500 to-pink-500 flex items-center justify-center border border-white/20">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">Aetheris <span className="text-blue-400 font-light">| Pai & Filho</span></h1>
            <p className="text-xs text-zinc-400">Memórias e cuidados do Renato</p>
          </div>
        </div>

        {profile ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 p-4">
              <div className="flex items-center gap-2 text-amber-200 font-semibold text-sm">
                <ShieldCheck className="w-4 h-4" />
                {profile.status === 'revoked' ? 'Acesso encerrado' : 'Cadastro aguardando liberação'}
              </div>
              <p className="text-sm leading-relaxed text-zinc-300 mt-2">
                {profile.status === 'revoked'
                  ? 'Este cadastro não está liberado para visualizar a linha do tempo.'
                  : 'Seu cadastro foi criado. O pai do Renato precisa liberar seu acesso antes de você visualizar os registros.'}
              </p>
              <p className="text-xs text-zinc-500 mt-3">{profile.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-3 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1 mb-5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${mode === 'login' ? 'bg-white text-zinc-950' : 'text-zinc-300 hover:bg-white/10'}`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${mode === 'register' ? 'bg-white text-zinc-950' : 'text-zinc-300 hover:bg-white/10'}`}
              >
                Criar cadastro
              </button>
            </div>

            <p className="text-sm leading-relaxed text-zinc-300 mb-5 flex gap-2">
              <Eye className="w-4 h-4 mt-0.5 shrink-0 text-pink-300" />
              {mode === 'register'
                ? 'Crie seu cadastro para solicitar acesso de visualização. A liberação é feita pelo pai do Renato.'
                : 'Entre para visualizar a linha do tempo. Os registros são privados.'}
            </p>

            <form onSubmit={submit} className="space-y-3">
              {mode === 'register' && (
                <label className="block">
                  <span className="text-xs font-medium text-zinc-300">Seu nome</span>
                  <span className="mt-1 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 focus-within:border-blue-400/60">
                    <UserRound className="w-4 h-4 text-zinc-500" />
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="name"
                      className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-zinc-600"
                      placeholder="Nome"
                    />
                  </span>
                </label>
              )}

              <label className="block">
                <span className="text-xs font-medium text-zinc-300">E-mail</span>
                <span className="mt-1 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 focus-within:border-blue-400/60">
                  <Mail className="w-4 h-4 text-zinc-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                    className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-zinc-600"
                    placeholder="voce@email.com"
                  />
                </span>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-zinc-300">Senha</span>
                <span className="mt-1 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 focus-within:border-blue-400/60">
                  <LockKeyhole className="w-4 h-4 text-zinc-500" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-zinc-600"
                    placeholder="Sua senha"
                  />
                </span>
              </label>

              {error && <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-sm text-red-200">{error}</p>}
              {message && <p className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2.5 text-sm text-emerald-200">{message}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-gradient-to-r from-blue-600 to-pink-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition-all hover:from-blue-500 hover:to-pink-500 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Aguarde...' : mode === 'register' ? 'Criar cadastro' : 'Entrar'}
              </button>
            </form>

            {mode === 'login' && (
              <button
                type="button"
                onClick={resetPassword}
                disabled={busy}
                className="mt-4 text-xs text-blue-300 hover:text-blue-200 hover:underline cursor-pointer disabled:opacity-60"
              >
                Esqueci minha senha
              </button>
            )}

            <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11px] text-zinc-500">
              <Heart className="w-3.5 h-3.5 text-pink-400" /> Acesso somente para pessoas liberadas.
            </p>
          </>
        )}
      </section>
    </div>
  );
};
