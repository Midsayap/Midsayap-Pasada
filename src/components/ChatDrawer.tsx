import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { authFetch } from '../lib/firebase.ts';
import type { ChatMessage } from '../shared/types.ts';

interface ChatDrawerProps {
  bookingId: number;
  bookingCode: string;
  currentUserId: number;
  socket: Socket | null;
  onClose: () => void;
}

export function ChatDrawer({ bookingId, bookingCode, currentUserId, socket, onClose }: ChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    authFetch(`/api/bookings/${bookingId}/chat`)
      .then((r) => r.json())
      .then((d) => {
        if (active && Array.isArray(d.messages)) setMessages(d.messages);
      })
      .catch(() => {});

    socket?.emit('booking:join', bookingId);
    const handler = (msg: ChatMessage) => {
      if (msg.bookingId !== bookingId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };
    socket?.on('chat:message', handler);
    return () => {
      active = false;
      socket?.off('chat:message', handler);
    };
  }, [bookingId, socket]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      const data = await res.json();
      if (res.ok && data.message) {
        setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
        setDraft('');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-neutral-200 shadow-2xl flex flex-col max-h-[82vh] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200">
          <div>
            <h3 className="font-display text-base font-bold text-neutral-950">Trip Chat</h3>
            <p className="font-mono text-xs text-neutral-500">{bookingCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="w-10 h-10 rounded-full hover:bg-neutral-100 flex items-center justify-center text-neutral-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[260px] bg-neutral-50">
          {messages.length === 0 ? (
            <p className="text-center text-xs text-neutral-500 py-10">
              Send a quick message about your pickup landmark or delivery note.
            </p>
          ) : (
            messages.map((m) => {
              const mine = m.senderUserId === currentUserId;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <span className="text-[11px] text-neutral-500 mb-1 px-1">
                    {m.senderName} · {m.senderRole}
                  </span>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                      mine
                        ? 'bg-neutral-950 text-white'
                        : 'bg-white border border-neutral-200 text-neutral-950'
                    }`}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSend} className="p-3 border-t border-neutral-200 bg-white flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a message..."
            className="flex-1 min-h-[44px] px-4 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="min-h-[44px] px-4 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-neutral-950 font-semibold text-sm inline-flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
