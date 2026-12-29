import React, { useEffect, useState } from 'react';
import { Save, DownloadCloud, Loader2 } from 'lucide-react';
import type { ProfileSettings } from '../types';
import { SectionHeader, AvatarFrame } from '../components/ui/Controls';

export function ProfileView({
  profile,
  phoneMasked,
  syncing,
  onSave,
  onSyncTelegram,
}: {
  profile: ProfileSettings;
  phoneMasked: string;
  syncing: boolean;
  onSave: (next: ProfileSettings) => void;
  onSyncTelegram: () => void;
}) {
  const [draft, setDraft] = useState<ProfileSettings>(profile);

  const profileSignature = [
    profile.firstName,
    profile.lastName,
    profile.username,
    profile.bio,
    profile.currentAvatarUrl,
    profile.lastChangedAt,
  ].join('::');

  useEffect(() => {
    setDraft(profile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileSignature]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
  };

  return (
    <form onSubmit={handleSubmit} className="view-enter space-y-6">
      <SectionHeader
        title="Profil"
        description="Telegram hisobingizdagi ism, familiya, username va bio ma’lumotlarini boshqaring."
        actions={
          <>
            <button
              type="button"
              onClick={onSyncTelegram}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60 whitespace-nowrap"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <DownloadCloud className="h-4 w-4" />
              )}
              <span>Telegramdan yuklash</span>
            </button>
            <button
              type="submit"
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              <span>Saqlash</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="mb-4 font-display text-lg font-semibold text-slate-50">
              Shaxsiy ma’lumotlar
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Ism
                </span>
                <input
                  type="text"
                  value={draft.firstName}
                  onChange={(e) =>
                    setDraft({ ...draft, firstName: e.target.value })
                  }
                  placeholder="Masalan: Agent"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Familiya
                </span>
                <input
                  type="text"
                  value={draft.lastName}
                  onChange={(e) =>
                    setDraft({ ...draft, lastName: e.target.value })
                  }
                  placeholder="Ixtiyoriy"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Username
                </span>
                <input
                  type="text"
                  value={draft.username}
                  onChange={(e) =>
                    setDraft({ ...draft, username: e.target.value })
                  }
                  placeholder="@username"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Telefon raqami
                </span>
                <input
                  type="text"
                  readOnly
                  value={phoneMasked || 'Ulanmagan'}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-400 opacity-90"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Bio (qisqa ma’lumot)
                </span>
                <textarea
                  rows={3}
                  value={draft.bio}
                  onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                  className="glass-input w-full resize-none rounded-xl px-3.5 py-2.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4">
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="mb-4 font-display text-lg font-semibold text-slate-50">
              Telegram ko‘rinishi
            </h2>
            <div className="rounded-xl bg-[#070b15]/80 p-5 text-center">
              <div className="mx-auto mb-4 h-24 w-24 overflow-hidden rounded-full ring-2 ring-cyan-400/40 shadow-[0_0_28px_-6px_rgba(34,211,238,0.5)]">
                <AvatarFrame
                  src={draft.currentAvatarUrl}
                  alt={`${draft.firstName} ${draft.lastName}`}
                  className="h-full w-full"
                />
              </div>
              <p className="font-display text-xl font-bold text-slate-50">
                {`${draft.firstName || 'Telegram'} ${draft.lastName}`.trim()}
              </p>
              {draft.username ? (
                <p className="mt-1 font-mono text-xs text-cyan-300">{draft.username}</p>
              ) : null}
              {phoneMasked ? (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  {phoneMasked}
                </p>
              ) : null}
              {draft.bio ? (
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  {draft.bio}
                </p>
              ) : null}
              {profile.lastChangedAt && profile.lastChangedAt !== '—' ? (
                <p className="mt-4 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
                  Oxirgi yangilanish: {profile.lastChangedAt}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
