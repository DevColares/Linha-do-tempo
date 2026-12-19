import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { CosmicCanvas } from './components/CosmicCanvas';
import { CosmicTimeline } from './components/CosmicTimeline';
import { ExpenseDetailModal } from './components/ExpenseDetailModal';
import { AddExpenseModal } from './components/AddExpenseModal';
import { StatsOverview } from './components/StatsOverview';
import { AuthScreen } from './components/AuthScreen';
import { AccessPanel } from './components/AccessPanel';
import type { TimelineEvent } from './types';
import { Cloud, CloudOff, Eye, LogOut, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import confetti from 'canvas-confetti';
import { auth } from './lib/firebase';
import {
  ensureAccessProfile,
  subscribeAccessProfile,
  type AccessProfile,
} from './lib/authService';
import {
  addEventToFirestore,
  updateEventInFirestore,
  deleteEventFromFirestore,
  seedInitialDataIfEmpty,
  subscribeToEvents,
} from './lib/eventsService';
import {
  removeReaction,
  setReaction,
  subscribeToReactions,
  type ReactionType,
  type TimelineReaction,
} from './lib/reactionsService';
import {
  addComment,
  deleteComment,
  subscribeToComments,
  type TimelineComment,
} from './lib/commentsService';
import { recordAccess } from './lib/accessLogService';

function clearPrivateCache() {
  localStorage.removeItem('timeline_hybrid_events_v2');
  localStorage.removeItem('has_seeded_firestore_v1');
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AccessProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [reactionsByEvent, setReactionsByEvent] = useState<Record<string, TimelineReaction[]>>({});
  const [commentsByEvent, setCommentsByEvent] = useState<Record<string, TimelineComment[]>>({});
  const [selectedEvent, setSelectedEvent] = useState<TimelineEvent | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TimelineEvent | null>(null);
  const [isAccessPanelOpen, setIsAccessPanelOpen] = useState(false);
  const [pendingAccessCount, setPendingAccessCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  const isOwner = profile?.role === 'owner' && profile.status === 'approved';
  const canView = profile?.status === 'approved';

  useEffect(() => {
    let unsubscribeProfile: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, async (nextUser) => {
      unsubscribeProfile?.();
      unsubscribeProfile = undefined;
      setUser(nextUser);
      setProfile(null);
      setEvents([]);
      setReactionsByEvent({});
      setCommentsByEvent({});
      setSelectedEvent(null);
      setIsAddModalOpen(false);
      setEditingEvent(null);
      setIsAccessPanelOpen(false);
      clearPrivateCache();

      if (!nextUser) {
        setAuthLoading(false);
        setAuthError(null);
        return;
      }

      setAuthLoading(true);
      try {
        const initialProfile = await ensureAccessProfile(nextUser);
        setProfile(initialProfile);
        unsubscribeProfile = subscribeAccessProfile(
          nextUser.uid,
          (nextProfile) => {
            setProfile(nextProfile);
            setAuthLoading(false);
          },
          () => {
            setAuthError('Não foi possível confirmar seu acesso. Confira as regras do Firebase.');
            setAuthLoading(false);
          },
        );
      } catch (error) {
        console.error('Erro ao preparar perfil de acesso:', error);
        setAuthError('Não foi possível preparar seu cadastro de acesso. Confira se o login por e-mail e as regras do Firebase foram ativados.');
        setAuthLoading(false);
      }
    });

    return () => {
      unsubscribeProfile?.();
      unsubscribeAuth();
    };
  }, []);

  useEffect(() => {
    if (!user || !canView) {
      setEvents([]);
      setIsSyncing(false);
      return;
    }

    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    setIsSyncing(true);
    setSyncError(null);

    const setupSync = async () => {
      try {
        if (isOwner) {
          await seedInitialDataIfEmpty();
        }
        if (cancelled) return;
        unsubscribe = subscribeToEvents(
          (cloudEvents) => {
            // Enquanto o horário de criação do servidor está pendente, o
            // snapshot pode vir sem ele: mantém o horário já conhecido
            // para o card não perder a hora nem sair da ordem do dia.
            setEvents((previous) => {
              const knownTimes = new Map(
                previous
                  .filter((event) => event.createdAtMs)
                  .map((event) => [event.id, event.createdAtMs]),
              );
              return cloudEvents.map((event) =>
                event.createdAtMs
                  ? event
                  : { ...event, createdAtMs: knownTimes.get(event.id) },
              );
            });
            setIsSyncing(false);
            setSyncError(null);
          },
          (error) => {
            console.warn('Firestore indisponível ou acesso restrito:', error);
            setEvents([]);
            setIsSyncing(false);
            setSyncError('Sem acesso à nuvem');
          },
        );
      } catch (error) {
        console.warn('Erro ao conectar Firestore:', error);
        if (!cancelled) {
          setEvents([]);
          setIsSyncing(false);
          setSyncError('Sem acesso à nuvem');
        }
      }
    };

    setupSync();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [user, canView, isOwner]);

  useEffect(() => {
    if (!user || !canView) {
      return;
    }
    // Se as regras novas ainda não foram publicadas no Firebase, a leitura
    // das reações falha sem derrubar a linha do tempo.
    return subscribeToReactions(
      (nextReactions) => setReactionsByEvent(nextReactions),
      () => setReactionsByEvent({}),
    );
  }, [user, canView]);

  useEffect(() => {
    if (!user || !canView) {
      return;
    }
    // Idem reações: sem as regras novas publicadas, comentários falham
    // sem derrubar a linha do tempo.
    return subscribeToComments(
      (nextComments) => setCommentsByEvent(nextComments),
      () => setCommentsByEvent({}),
    );
  }, [user, canView]);

  useEffect(() => {
    if (!user || !profile || !canView) {
      return;
    }
    // Registra a entrada no histórico de acessos (uma vez por sessão,
    // sem duplicar em recarregamento). Se as regras novas ainda não
    // foram publicadas, falha sem atrapalhar o uso do site.
    recordAccess(profile).catch((error) => {
      console.warn('Não foi possível registrar o acesso:', error);
    });
  }, [user, profile, canView]);

  const handlePendingCountChange = useCallback((count: number) => {
    setPendingAccessCount(count);
  }, []);

  const handleLogout = async () => {
    clearPrivateCache();
    setEvents([]);
    setReactionsByEvent({});
    setCommentsByEvent({});
    await signOut(auth);
  };

  const handleAddEvent = async (newEventData: Omit<TimelineEvent, 'id'>) => {
    if (!isOwner) return;
    try {
      const docId = await addEventToFirestore(newEventData);
      const newEvent: TimelineEvent = { ...newEventData, id: docId, createdAtMs: Date.now() };
      setEvents((previous) => [newEvent, ...previous.filter((event) => event.id !== docId)]);
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.8 },
        colors: newEventData.eventType === 'moment'
          ? ['#f472b6', '#fb7185', '#c084fc']
          : ['#60a5fa', '#34d399', '#fbbf24'],
      });
    } catch (error) {
      console.error('Falha ao salvar no Firestore:', error);
      alert('Não foi possível salvar o registro na nuvem. Confira a conexão e suas permissões.');
      throw error;
    }
  };

  const handleUpdateEvent = async (id: string, updatedData: Omit<TimelineEvent, 'id'>) => {
    if (!isOwner) return;
    const previousEvent = events.find((event) => event.id === id);
    const updatedEvent: TimelineEvent = {
      ...updatedData,
      id,
      // Editar não muda o horário de criação nem a posição na cronologia.
      createdAtMs: previousEvent?.createdAtMs,
    };
    // Atualização otimista: card e detalhe refletem a edição na hora
    // (ex.: sentimento novo), sem esperar o snapshot voltar da nuvem.
    setEvents((previous) => previous.map((event) => (event.id === id ? updatedEvent : event)));
    try {
      await updateEventInFirestore(id, updatedData);
    } catch (error) {
      console.error('Falha ao atualizar no Firestore:', error);
      if (previousEvent) {
        setEvents((previous) => previous.map((event) => (event.id === id ? previousEvent : event)));
      }
      alert('Não foi possível salvar as alterações na nuvem. Confira a conexão e suas permissões.');
      throw error;
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!isOwner) return;
    const previousEvents = [...events];
    setEvents(events.filter((event) => event.id !== id));
    try {
      await deleteEventFromFirestore(id);
    } catch (error) {
      console.error('Falha ao excluir no Firestore:', error);
      setEvents(previousEvents);
      alert('Não foi possível excluir do banco de dados na nuvem. Verifique a conexão ou permissões do Firebase.');
    }
  };

  const handleToggleReaction = async (eventId: string, type: ReactionType) => {
    if (!profile || !canView) return;
    const mine = (reactionsByEvent[eventId] || []).find(
      (reaction) => reaction.uid === profile.uid,
    );
    try {
      if (mine?.type === type) {
        await removeReaction(eventId, profile.uid);
      } else {
        await setReaction(eventId, profile, type);
      }
    } catch (error) {
      console.error('Falha ao salvar reação:', error);
      alert('Não foi possível salvar sua reação agora. Confira a conexão e tente de novo.');
    }
  };

  const handleAddComment = async (eventId: string, text: string) => {
    if (!profile || !canView) return;
    try {
      await addComment(eventId, profile, text);
    } catch (error) {
      console.error('Falha ao comentar:', error);
      alert('Não foi possível enviar seu comentário agora. Confira a conexão e tente de novo.');
      throw error;
    }
  };

  const handleDeleteComment = async (eventId: string, commentId: string) => {
    if (!profile || !canView) return;
    try {
      await deleteComment(eventId, commentId);
    } catch (error) {
      console.error('Falha ao excluir comentário:', error);
      alert('Não foi possível excluir o comentário agora. Confira a conexão e tente de novo.');
    }
  };

  // O detalhe aberto lê sempre a versão viva do registro na lista, nunca
  // uma cópia congelada do clique: editar sentimento/texto/foto reflete
  // no detalhe e no card ao mesmo tempo.
  const selectedEventLive = selectedEvent
    ? events.find((event) => event.id === selectedEvent.id) ?? selectedEvent
    : null;

  const commentCountsByEvent = Object.fromEntries(
    Object.entries(commentsByEvent).map(([eventId, list]) => [eventId, list.length]),
  );

  if (authLoading) {
    return (
      <div className="relative min-h-screen text-zinc-100 overflow-x-hidden">
        <CosmicCanvas />
        <main className="relative z-20 min-h-screen flex items-center justify-center px-4">
          <div className="rounded-3xl border border-white/10 bg-zinc-950/80 px-6 py-5 text-center backdrop-blur-2xl">
            <Sparkles className="w-6 h-6 mx-auto text-blue-300 animate-pulse" />
            <p className="mt-3 text-sm text-zinc-300">Confirmando seu acesso...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!user || !profile || !canView) {
    return (
      <div className="relative min-h-screen text-zinc-100 overflow-x-hidden">
        <CosmicCanvas />
        {authError && user ? (
          <main className="relative z-20 min-h-screen flex items-center justify-center px-4">
            <section className="w-full max-w-md rounded-3xl border border-red-400/20 bg-zinc-950/85 p-6 text-center backdrop-blur-2xl">
              <ShieldCheck className="w-7 h-7 mx-auto text-red-300" />
              <h1 className="mt-3 text-base font-bold text-white">Acesso não confirmado</h1>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{authError}</p>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-sm font-medium text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> Sair
              </button>
            </section>
          </main>
        ) : (
          <AuthScreen profile={user ? profile : null} onLogout={handleLogout} />
        )}
      </div>
    );
  }

  return (
    <div className="relative min-h-screen text-zinc-100 flex flex-col justify-between overflow-x-hidden selection:bg-blue-500/30">
      <CosmicCanvas />

      <header className="relative z-30 pt-4 sm:pt-6 px-4 sm:px-12 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 max-w-7xl mx-auto w-full">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-500 to-pink-500 flex items-center justify-center shadow-lg shadow-blue-500/20 border border-white/20 shrink-0">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white truncate">
                Aetheris <span className="text-blue-400 font-light">| Pai & Filho</span>
              </h1>
              {isSyncing ? (
                <span className="flex items-center gap-1 text-[9px] sm:text-[10px] text-zinc-400 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded-full">
                  <Cloud className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-blue-400 animate-pulse" /> Sincronizando
                </span>
              ) : syncError ? (
                <span className="flex items-center gap-1 text-[9px] sm:text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded-full">
                  <CloudOff className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> {syncError}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[9px] sm:text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded-full">
                  <Cloud className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> Nuvem Ativa
                </span>
              )}
              {!isOwner && (
                <span className="flex items-center gap-1 text-[9px] sm:text-[10px] text-pink-300 bg-pink-500/10 border border-pink-500/20 px-1.5 py-0.5 rounded-full">
                  <Eye className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> Visualização, reações e comentários
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-zinc-400 tracking-wide font-light truncate">
              Cronologia de memórias e cuidados financeiros
            </p>
            <p className="text-[10px] text-zinc-600 truncate">{profile.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => setIsAccessPanelOpen(true)}
                className="relative flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-medium text-xs sm:text-sm bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" /> Acessos
                {pendingAccessCount > 0 && (
                  <span className="absolute -top-2 -right-2 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-zinc-950 text-[11px] font-bold flex items-center justify-center">
                    {pendingAccessCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="flex items-center justify-center gap-2 px-4 py-2.5 sm:px-5 rounded-xl font-medium text-xs sm:text-sm bg-gradient-to-r from-blue-600 to-pink-600 hover:from-blue-500 hover:to-pink-500 text-white shadow-lg shadow-blue-600/25 border border-white/20 transition-all cursor-pointer transform active:scale-95 touch-manipulation"
              >
                <Plus className="w-4 h-4" /> Novo Registro
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl font-medium text-xs sm:text-sm bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 transition-all cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Sair
          </button>
        </div>
      </header>

      <main className="relative z-20 flex-1 flex flex-col justify-center">
        <CosmicTimeline
          events={events}
          onSelectEvent={(item) => setSelectedEvent(item)}
          reactionsByEvent={reactionsByEvent}
          commentCountsByEvent={commentCountsByEvent}
          currentUid={profile.uid}
          onToggleReaction={handleToggleReaction}
        />
      </main>

      <footer className="relative z-30 pb-8 pt-2">
        <StatsOverview events={events} />
        <div className="text-center mt-6 text-[11px] text-zinc-500 font-mono">
          Desenvolvido com carinho para registro do legado e cuidado com meu filho.
        </div>
      </footer>

      <ExpenseDetailModal
        event={selectedEventLive}
        onClose={() => setSelectedEvent(null)}
        onDelete={isOwner ? handleDeleteEvent : undefined}
        onEdit={isOwner ? (event) => { setSelectedEvent(null); setEditingEvent(event); } : undefined}
        reactions={selectedEventLive ? reactionsByEvent[selectedEventLive.id] || [] : []}
        comments={selectedEventLive ? commentsByEvent[selectedEventLive.id] || [] : []}
        currentUid={profile.uid}
        isOwner={isOwner}
        onToggleReaction={handleToggleReaction}
        onAddComment={handleAddComment}
        onDeleteComment={handleDeleteComment}
      />

      {isOwner && (
        <>
          <AddExpenseModal
            isOpen={isAddModalOpen || editingEvent !== null}
            onClose={() => { setIsAddModalOpen(false); setEditingEvent(null); }}
            onAdd={handleAddEvent}
            editingEvent={editingEvent}
            onUpdate={handleUpdateEvent}
          />
          <AccessPanel
            isOpen={isAccessPanelOpen}
            onClose={() => setIsAccessPanelOpen(false)}
            onPendingCountChange={handlePendingCountChange}
          />
        </>
      )}
    </div>
  );
}

export default App;
