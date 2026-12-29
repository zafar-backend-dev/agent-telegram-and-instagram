import React, { useState } from 'react';
import { BarChart3, Search, Shield, TrendingUp } from 'lucide-react';
import type { AgentPersonaId } from '../../types';
import {
  ACTIVITY_LABELS,
  type AgentActivityState,
  type AgentWorkspaceProfile,
  UNIVERSE_AGENTS,
} from './agents';

interface AgentCardStripProps {
  selectedAgentId: AgentPersonaId | null;
  agentStates: Record<AgentPersonaId, AgentActivityState>;
  collaborators: AgentPersonaId[];
  messageCounts: Record<AgentPersonaId, number>;
  onSelect: (id: AgentPersonaId) => void;
}

function RoleGlyph({ id, color }: { id: AgentPersonaId; color: string }) {
  const cls = 'h-4 w-4';
  if (id === 'commander') return <BarChart3 className={cls} style={{ color }} />;
  if (id === 'analyst') return <TrendingUp className={cls} style={{ color }} />;
  if (id === 'scout') return <Search className={cls} style={{ color }} />;
  return <Shield className={cls} style={{ color }} />;
}

function CardPortrait({ agent }: { agent: AgentWorkspaceProfile }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative h-14 w-16 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-slate-900 sm:h-[62px] sm:w-[74px]">
      {failed ? (
        <div
          className="flex h-full w-full items-center justify-center text-sm font-bold"
          style={{ background: agent.iconBg, color: agent.iconText }}
        >
          {agent.initials}
        </div>
      ) : (
        <img
          src={agent.avatar}
          alt={agent.fullName}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          style={{ objectPosition: agent.focalPoint }}
        />
      )}
    </div>
  );
}

export const AgentCardStrip: React.FC<AgentCardStripProps> = ({
  selectedAgentId,
  agentStates,
  collaborators,
  messageCounts,
  onSelect,
}) => {
  const isHub = selectedAgentId === null;

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
      {UNIVERSE_AGENTS.map((agent) => {
        const isSelected = selectedAgentId === agent.id;
        const isCollab = !isSelected && collaborators.includes(agent.id);
        const state = agentStates[agent.id];
        const statusInfo = ACTIVITY_LABELS[state];
        const count = messageCounts[agent.id];

        const dotColor =
          state === 'offline'
            ? '#64748b'
            : state === 'thinking'
              ? '#c084fc'
              : state === 'working'
                ? '#fbbf24'
                : state === 'listening'
                  ? '#38bdf8'
                  : state === 'speaking'
                    ? '#22d3ee'
                    : '#34d399';

        return (
          <button
            key={agent.id}
            type="button"
            onClick={() => onSelect(agent.id)}
            className="group relative flex items-center gap-3 overflow-hidden rounded-2xl p-2 text-left transition-all duration-200 hover:-translate-y-0.5 sm:p-2.5"
            style={{
              background: isSelected
                ? agent.cardActiveBg
                : 'linear-gradient(155deg, rgba(10, 18, 44, 0.72) 0%, rgba(8, 12, 30, 0.72) 100%)',
              border: `1.5px solid ${
                isSelected || isCollab ? agent.accentHex : agent.cardBorder
              }`,
              boxShadow: isSelected
                ? `0 0 28px -4px ${agent.accentHex}88, inset 0 0 20px -10px ${agent.accentHex}66`
                : `0 0 18px -10px ${agent.accentHex}55, 0 12px 26px -18px rgba(0, 0, 0, 0.92)`,
            }}
          >
            <CardPortrait agent={agent} />

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-display text-[13.5px] font-bold tracking-tight text-white">
                    {agent.codeName}
                  </p>
                  <p className="truncate text-[11px] text-slate-300">
                    {agent.fullName}
                  </p>
                </div>

                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15"
                  style={{ background: agent.iconBg }}
                >
                  <RoleGlyph id={agent.id} color={agent.iconText} />
                </span>
              </div>

              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                <span className={`inline-flex items-center gap-1.5 font-medium ${statusInfo.tone}`}>
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: dotColor }}
                  />
                  <span className="truncate">
                    {isCollab ? 'Hamkorlikda' : statusInfo.label}
                  </span>
                </span>
                {count > 0 ? (
                  <span className="shrink-0 font-mono text-[10px] text-slate-300/80 tabular-nums">
                    {count}
                  </span>
                ) : null}
              </div>

              {isHub ? (
                <p className="mt-0.5 truncate text-[10px] text-slate-400">
                  {agent.shortStatus}...
                </p>
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );
};
