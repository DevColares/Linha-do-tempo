import React, { useState } from 'react';
import {
  REACTION_OPTIONS,
  type ReactionType,
  type TimelineReaction,
} from '../lib/reactionsService';

interface ReactionBarProps {
  reactions: TimelineReaction[];
  currentUid: string;
  /** Reagir, trocar ou remover (tocar de novo na mesma reação remove). */
  onToggle: (type: ReactionType) => Promise<void>;
  /** Versão enxuta para o card da linha do tempo. */
  compact?: boolean;
}

export const ReactionBar: React.FC<ReactionBarProps> = ({
  reactions,
  currentUid,
  onToggle,
  compact = false,
}) => {
  const [busyType, setBusyType] = useState<ReactionType | null>(null);
  const myReaction = reactions.find((reaction) => reaction.uid === currentUid);

  const countFor = (type: ReactionType) =>
    reactions.filter((reaction) => reaction.type === type).length;

  const whoReacted = reactions
    .map((reaction) => {
      const option = REACTION_OPTIONS.find((item) => item.type === reaction.type);
      const name = reaction.reactorLabel || (reaction.role === 'owner' ? 'Pai' : 'Mãe');
      return `${name} ${option?.emoji || ''}`.trim();
    })
    .join(' · ');

  const handleClick = async (event: React.MouseEvent, type: ReactionType) => {
    event.stopPropagation();
    if (busyType) return;
    setBusyType(type);
    try {
      await onToggle(type);
    } finally {
      setBusyType(null);
    }
  };

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <div className="flex items-center gap-1.5" role="group" aria-label="Reações">
        {REACTION_OPTIONS.map((option) => {
          const count = countFor(option.type);
          const isMine = myReaction?.type === option.type;
          return (
            <button
              key={option.type}
              type="button"
              disabled={busyType !== null}
              onClick={(event) => handleClick(event, option.type)}
              aria-pressed={isMine}
              aria-label={
                isMine
                  ? `Remover sua reação ${option.label}`
                  : `Reagir com ${option.label}`
              }
              title={
                isMine
                  ? `${option.label} — toque para remover`
                  : option.label
              }
              className={`flex items-center gap-1 rounded-full border transition-all cursor-pointer touch-manipulation active:scale-90 disabled:opacity-60 ${
                compact ? 'px-2 py-1 text-[13px]' : 'px-3 py-1.5 text-base'
              } ${
                isMine
                  ? 'bg-pink-500/25 border-pink-400/60 shadow-[0_0_12px_rgba(244,114,182,0.35)]'
                  : 'bg-white/[0.04] border-white/10 hover:bg-white/10 hover:border-white/25'
              }`}
            >
              <span aria-hidden="true">{option.emoji}</span>
              {count > 0 && (
                <span
                  className={`font-mono font-semibold ${
                    compact ? 'text-[10px]' : 'text-xs'
                  } ${isMine ? 'text-pink-200' : 'text-zinc-300'}`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!compact && whoReacted && (
        <p className="mt-2 text-[11px] text-zinc-400">{whoReacted}</p>
      )}
      {!compact && !whoReacted && (
        <p className="mt-2 text-[11px] text-zinc-500">
          Ninguém reagiu ainda. Toque em uma reação para deixar a sua.
        </p>
      )}
    </div>
  );
};
