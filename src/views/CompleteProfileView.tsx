import React, { useCallback, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, Calendar, Loader2, LogOut, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { completeUserProfile } from '../services/authApi';
import { AuthLayout, SuccessCheckAnimation } from '../components/auth/AuthLayout';
import { FloatingInput } from '../components/auth/FloatingInput';
import { UsernameField, type UsernameCheckState } from '../components/auth/UsernameField';

export function CompleteProfileView() {
  const navigate = useNavigate();
  const { authenticated, loading, user, profileCompleted, refreshProfile, signOut } = useAuth();

  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameCheckState>('idle');
  const [birthDate, setBirthDate] = useState(user?.birthDate || '');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [savedSuccess, setSavedSuccess] = useState(false);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const handleUsernameStatus = useCallback((status: UsernameCheckState) => {
    setUsernameStatus(status);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (!authenticated) {
    return <Navigate to="/login" replace />;
  }

  if (profileCompleted && !savedSuccess) {
    return <Navigate to="/agent-chat" replace />;
  }

  const isValid =
    firstName.trim().length >= 2 &&
    lastName.trim().length >= 2 &&
    usernameStatus === 'available' &&
    Boolean(birthDate) &&
    birthDate <= todayStr;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});
    if (!isValid) return;

    setBusy(true);
    const res = await completeUserProfile({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      username: username.trim(),
      birthDate,
    });
    setBusy(false);

    if (!res.ok) {
      if (res.field) setFieldErrors({ [res.field]: res.message || 'Xatolik' });
      setErrorMsg(res.message || 'Ma’lumotlarni saqlab bo‘lmadi.');
      return;
    }

    setSavedSuccess(true);
    await refreshProfile();
    window.setTimeout(() => {
      navigate('/agent-chat', { replace: true });
    }, 900);
  };

  if (savedSuccess) {
    return (
      <AuthLayout title="Profil tayyor!" subtitle="Barcha ma’lumotlar saqlandi" showTabs={false}>
        <SuccessCheckAnimation label="Profilingiz muvaffaqiyatli saqlandi" />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Profilni yakunlang"
      subtitle="Davom etish uchun quyidagi qo‘shimcha ma’lumotlarni kiriting"
      showTabs={false}
    >
      {errorMsg ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FloatingInput
            id="cp-firstName"
            label="Ism"
            value={firstName}
            onChange={setFirstName}
            icon={<User className="h-4 w-4" />}
            error={fieldErrors.firstName}
            disabled={busy}
          />
          <FloatingInput
            id="cp-lastName"
            label="Familiya"
            value={lastName}
            onChange={setLastName}
            icon={<User className="h-4 w-4" />}
            error={fieldErrors.lastName}
            disabled={busy}
          />
        </div>

        <UsernameField
          id="cp-username"
          value={username}
          onChange={setUsername}
          onStatusChange={handleUsernameStatus}
          excludeUserId={user?.id}
          serverError={fieldErrors.username}
          disabled={busy}
        />

        <FloatingInput
          id="cp-birthDate"
          label="Tug‘ilgan sana"
          type="date"
          max={todayStr}
          value={birthDate}
          onChange={setBirthDate}
          icon={<Calendar className="h-4 w-4" />}
          error={fieldErrors.birthDate}
          disabled={busy}
        />

        <button
          type="submit"
          disabled={busy || !isValid}
          className="btn-neon flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          <span>Davom etish</span>
        </button>

        <button
          type="button"
          onClick={() => void signOut()}
          className="flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium text-slate-400 transition hover:text-rose-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Boshqa hisob bilan chiqish</span>
        </button>
      </form>
    </AuthLayout>
  );
}
