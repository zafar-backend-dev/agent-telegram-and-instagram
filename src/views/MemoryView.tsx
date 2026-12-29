import React, { useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import {
  Search,
  Trash2,
  Download,
  MessageSquare,
  Sparkles,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import type { ConversationRecord, ReactionMemoryRecord } from '../types';
import { SectionHeader } from '../components/ui/Controls';

export function MemoryView({
  conversations,
  reactionMemory,
  refreshing = false,
  onRefresh,
  onDeleteConversation,
  onClearConversations,
  onClearReactionMemory,
  onExport,
}: {
  conversations: ConversationRecord[];
  reactionMemory: ReactionMemoryRecord[];
  refreshing?: boolean;
  onRefresh?: () => void;
  onDeleteConversation: (id: string) => void;
  onClearConversations?: () => void;
  onClearReactionMemory: () => void;
  onExport: () => void;
}) {
  const params = useParams<{ tab?: string; id?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: 'conversations' | 'reactions' =
    params.tab === 'reaksiyalar' ? 'reactions' : 'conversations';
  const search = searchParams.get('q') || '';
  const [typeFilter, setTypeFilter] = useState<'all' | 'private' | 'group' | 'channel'>('all');

  const filteredConversations = conversations.filter((c) => {
    if (typeFilter !== 'all' && c.chatType !== typeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.chatTitle.toLowerCase().includes(q) ||
      c.summary.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q)
    );
  });

  const filteredReactions = reactionMemory.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.chatTitle.toLowerCase().includes(q) ||
      r.senderName.toLowerCase().includes(q) ||
      r.triggerMessage.toLowerCase().includes(q)
    );
  });

  const activeConv =
    filteredConversations.find((c) => c.id === params.id) ??
    filteredConversations[0] ??
    null;

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Xotira"
        description="Saqlangan suhbat tarixi va userbot bajargan reaksiya xotirasini ko‘rish hamda boshqarish."
        actions={
          <>
            {onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60 whitespace-nowrap"
              >
                {refreshing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>Yangilash</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>JSON eksport</span>
            </button>
            {tab === 'conversations' &&
            conversations.length > 0 &&
            onClearConversations ? (
              <button
                type="button"
                onClick={onClearConversations}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-4 py-2.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" />
                <span>Tarixni tozalash</span>
              </button>
            ) : null}
            {tab === 'reactions' && reactionMemory.length > 0 ? (
              <button
                type="button"
                onClick={onClearReactionMemory}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-4 py-2.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" />
                <span>Tarixni tozalash</span>
              </button>
            ) : null}
          </>
        }
      />

      {/* Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
          <NavLink
            to="/xotira/suhbatlar"
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              tab === 'conversations'
                ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Suhbat tarixi</span>
          </NavLink>
          <NavLink
            to="/xotira/reaksiyalar"
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              tab === 'reactions'
                ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>Reaksiya xotirasi</span>
          </NavLink>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              const val = e.target.value;
              if (val) {
                setSearchParams({ q: val }, { replace: true });
              } else {
                setSearchParams({}, { replace: true });
              }
            }}
            placeholder={
              tab === 'conversations'
                ? 'Suhbat yoki matn bo‘yicha qidirish...'
                : 'Chat yoki trigger bo‘yicha qidirish...'
            }
            className="glass-input w-full rounded-xl py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>
      </div>

      {tab === 'conversations' ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Conversation list */}
          <div className="glass-panel rounded-2xl p-4 xl:col-span-5">
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'all', label: 'Barchasi' },
                  { key: 'private', label: 'Shaxsiy' },
                  { key: 'group', label: 'Guruh' },
                  { key: 'channel', label: 'Kanal' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTypeFilter(item.key)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    typeFilter === item.key
                      ? 'bg-cyan-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                      : 'bg-slate-900/60 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {filteredConversations.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                Suhbat tarixi topilmadi.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {filteredConversations.map((conv) => {
                  const selected = activeConv?.id === conv.id;
                  const typeLabel =
                    conv.chatType === 'group'
                      ? 'Guruh'
                      : conv.chatType === 'channel'
                      ? 'Kanal'
                      : 'Shaxsiy';
                  return (
                    <NavLink
                      key={conv.id}
                      to={`/xotira/suhbatlar/${encodeURIComponent(conv.id)}`}
                      className={`block w-full rounded-xl p-3.5 text-left transition-colors ${
                        selected
                          ? 'bg-cyan-500/12 ring-1 ring-cyan-400/30'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-medium text-slate-100">
                          {conv.chatTitle}
                        </p>
                        <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                          {conv.lastActive}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {typeLabel} · {conv.username} · {conv.messageCount} ta xabar
                      </p>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-400">
                        {conv.summary}
                      </p>
                    </NavLink>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active conversation thread */}
          <div className="glass-panel flex min-h-[420px] flex-col rounded-2xl p-6 xl:col-span-7">
            {activeConv ? (
              <>
                <div className="mb-5 flex items-start justify-between gap-4 border-b border-slate-800/70 pb-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-bold text-slate-50">
                      {activeConv.chatTitle}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {activeConv.chatType === 'group'
                        ? 'Guruh'
                        : activeConv.chatType === 'channel'
                        ? 'Kanal'
                        : 'Shaxsiy'}{' '}
                      · {activeConv.username} · Oxirgi faollik: {activeConv.lastActive}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(activeConv.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/12"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>O‘chirish</span>
                  </button>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto pr-1">
                  {activeConv.messages.map((msg) => {
                    const isBot = msg.role === 'assistant';
                    const senderLabel = isBot
                      ? msg.senderName || 'Agent'
                      : msg.senderName || activeConv.chatTitle;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isBot ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                            isBot
                              ? 'bg-gradient-to-br from-cyan-500/18 to-purple-500/18 text-slate-100 ring-1 ring-cyan-400/25'
                              : 'bg-slate-900/85 text-slate-200 ring-1 ring-slate-800'
                          }`}
                        >
                          {!isBot &&
                          (activeConv.chatType === 'group' ||
                            activeConv.chatType === 'channel') &&
                          msg.senderName ? (
                            <p className="mb-1 text-[11px] font-semibold text-purple-300">
                              {msg.senderName}
                            </p>
                          ) : null}
                          {msg.mediaTag ? (
                            <p className="mb-1 text-[11px] font-medium text-cyan-300">
                              {msg.mediaTag}
                            </p>
                          ) : null}
                          <p>{msg.text}</p>
                        </div>
                        <span className="mt-1 px-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          {senderLabel} · {msg.time}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
                Ko‘rish uchun chap ro‘yxatdan suhbatni tanlang.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-6">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                  <th className="pb-3 pr-4">Chat va yuboruvchi</th>
                  <th className="pb-3 pr-4">Trigger xabar</th>
                  <th className="pb-3 pr-4">Reaksiya / Javob</th>
                  <th className="pb-3 pr-4 text-right">Kutish</th>
                  <th className="pb-3 text-right">Vaqt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredReactions.map((rec) => (
                  <tr
                    key={rec.id}
                    className="transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="py-3.5 pr-4">
                      <p className="font-medium text-slate-100">
                        {rec.chatTitle}
                      </p>
                      <p className="text-xs text-slate-500">{rec.senderName}</p>
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-300">
                      “{rec.triggerMessage}”
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-300">
                      <span className="mr-2 text-base align-middle">
                        {rec.reactionApplied}
                      </span>
                      {rec.replySent ? (
                        <span className="text-slate-400">{rec.replySent}</span>
                      ) : (
                        <span className="text-slate-500">Faqat emoji</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-xs text-cyan-300 tabular-nums">
                      {rec.delayUsedSec.toFixed(1)}s
                    </td>
                    <td className="py-3.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {rec.timestamp}
                    </td>
                  </tr>
                ))}
                {filteredReactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-12 text-center text-sm text-slate-500"
                    >
                      Reaksiya xotirasi bo‘sh.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
