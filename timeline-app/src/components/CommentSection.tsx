import React, { useState } from 'react';
import { MessageCircle, Send, Trash2 } from 'lucide-react';
import { COMMENT_MAX_LENGTH, type TimelineComment } from '../lib/commentsService';

interface CommentSectionProps {
  comments: TimelineComment[];
  currentUid: string;
  /** Dono pode excluir qualquer comentário; autor exclui o próprio. */
  isOwner: boolean;
  onAdd: (text: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
}

function formatWhen(createdAtMs: number | null): string {
  if (createdAtMs === null) return 'agora';
  const date = new Date(createdAtMs);
  const day = date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${day} às ${time}`;
}

export const CommentSection: React.FC<CommentSectionProps> = ({
  comments,
  currentUid,
  isOwner,
  onAdd,
  onDelete,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await onAdd(text);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (comment: TimelineComment) => {
    if (deletingId) return;
    if (!confirm('Excluir este comentário?')) return;
    setDeletingId(comment.id);
    try {
      await onDelete(comment.id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <h4 className="text-[10px] sm:text-xs uppercase tracking-wider text-zinc-400 font-mono mb-2 flex items-center gap-1.5">
        <MessageCircle className="w-3.5 h-3.5" />
        Comentários ({comments.length})
      </h4>

      {comments.length === 0 ? (
        <p className="text-[11px] text-zinc-500 mb-3">
          Nenhum comentário ainda. Escreva o primeiro.
        </p>
      ) : (
        <ul className="space-y-2 mb-3">
          {comments.map((comment) => {
            const name =
              comment.authorLabel || (comment.role === 'owner' ? 'Pai' : 'Mãe');
            const canDelete = isOwner || comment.uid === currentUid;
            return (
              <li
                key={comment.id}
                className="p-3 rounded-xl bg-white/[0.03] border border-white/5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-zinc-400">
                    <strong className="text-zinc-200">{name}</strong>
                    {' · '}
                    {formatWhen(comment.createdAtMs)}
                  </p>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={deletingId !== null}
                      onClick={() => handleDelete(comment)}
                      aria-label="Excluir comentário"
                      title="Excluir comentário"
                      className="p-1 rounded-lg text-zinc-500 hover:text-red-300 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs sm:text-sm leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
                  {comment.text}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex items-end gap-2">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              handleSend();
            }
          }}
          rows={2}
          maxLength={COMMENT_MAX_LENGTH}
          placeholder="Escreva um comentário..."
          aria-label="Escreva um comentário"
          className="flex-1 resize-none rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-pink-400/50"
        />
        <button
          type="button"
          disabled={sending || !draft.trim()}
          onClick={handleSend}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium bg-pink-600 hover:bg-pink-500 active:bg-pink-700 text-white shadow-lg shadow-pink-600/25 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send className="w-3.5 h-3.5" /> Enviar
        </button>
      </div>
      <p className="mt-1.5 text-right text-[10px] text-zinc-600 font-mono">
        {draft.length}/{COMMENT_MAX_LENGTH}
      </p>
    </div>
  );
};
