import { Languages, Lock, LogIn } from 'lucide-react';
import React, { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';

interface LoginViewProps {
  onEmailLogin: (email: string, password: string) => Promise<boolean>;
  onGoogleLogin?: () => Promise<void>;
  onResetPassword?: (email: string) => Promise<boolean>;
  busy: boolean;
  error: string | null;
  infoMessage?: string | null;
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function LoginView({
  onEmailLogin,
  onGoogleLogin,
  onResetPassword,
  busy,
  error,
  infoMessage,
}: LoginViewProps) {
  const { lang, setLang, tr } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (forgotMode && onResetPassword) {
      const sent = await onResetPassword(email);
      if (sent) setForgotMode(false);
      return;
    }
    await onEmailLogin(email, password);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#F4F7FB] dark:bg-[#0B0F17] text-[#0B1B3A] dark:text-slate-100 relative overflow-x-hidden">
      {/* Subtle top corporate hairline */}
      <div className="h-1 w-full bg-[#0B1B3A] dark:bg-sky-500/80" />

      {/* Minimal Top Bar with Language Switcher */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <div className="h-7 w-7 rounded-lg bg-white/95 p-1 flex items-center justify-center shadow-2xs ring-1 ring-slate-200/70 dark:ring-white/10">
            <img
              src="/assets/aistudio/image_adf18c6a.png"
              alt="DQH"
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain"
            />
          </div>
          <span className="hidden sm:inline text-slate-400 dark:text-slate-600">·</span>
          <span className="hidden sm:inline">General Supplier ERP</span>
        </div>

        <div
          role="group"
          aria-label={tr('Pilih bahasa', 'Select language')}
          className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#111827] p-0.5 shadow-2xs"
        >
          <Languages className="h-3.5 w-3.5 text-slate-400 ml-2 mr-1" aria-hidden="true" />
          {(['id', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              className={cn(
                'min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer',
                lang === code
                  ? 'bg-[#0B1B3A] dark:bg-sky-500 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/[0.06]'
              )}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </header>

      {/* Centered Single-Focus Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-10">
        <div className="w-full max-w-[440px]">
          <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111827] shadow-[0_12px_36px_-12px_rgba(11,27,58,0.12)] dark:shadow-2xl overflow-hidden">
            {/* Subtle Gold-to-Navy Accent Bar */}
            <div className="h-[3px] w-full bg-gradient-to-r from-[#0B1B3A] via-[#1B5E99] to-[#D9AA32]" />

            <div className="p-6 sm:p-8 space-y-5">
              {/* Brand Logo */}
              <div className="flex justify-center pt-1">
                <div className="rounded-xl dark:bg-white/95 dark:px-4 dark:py-2">
                  <img
                    src="/assets/aistudio/image_21c89ab0.png"
                    alt="PT Domestiq Hub Indonesia"
                    referrerPolicy="no-referrer"
                    className="h-10 sm:h-11 w-auto max-w-full object-contain"
                  />
                </div>
              </div>

              {/* Heading */}
              <div className="text-center space-y-1">
                <h1 className="text-xl sm:text-[22px] font-bold tracking-tight text-[#0B1B3A] dark:text-white">
                  {forgotMode
                    ? tr('Atur Ulang Kata Sandi', 'Reset Password')
                    : tr('Portal Internal ERP', 'Internal ERP Portal')}
                </h1>
                <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {forgotMode
                    ? tr(
                        'Masukkan email perusahaan terdaftar untuk menerima tautan atur ulang kata sandi.',
                        'Enter your registered corporate email to receive a password reset link.'
                      )
                    : tr(
                        'Masuk dengan akun terdaftar atau undangan tim dari Direktur untuk mengakses sistem operasional & keuangan.',
                        'Sign in with your registered account or Director-issued team invite to access operations & accounting.'
                      )}
                </p>
              </div>

              {/* Error / Info Feedback */}
              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 dark:border-red-500/30 bg-red-50/90 dark:bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 leading-relaxed"
                >
                  {error}
                </div>
              )}

              {infoMessage && (
                <div
                  role="status"
                  className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/90 dark:bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed"
                >
                  {infoMessage}
                </div>
              )}

              {/* Email / Password or Reset Password Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-[#0B1B3A] dark:text-slate-200">
                    {tr('Email Perusahaan', 'Corporate Email')}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="nama@perusahaan.co.id"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] px-3 text-sm text-[#0B1B3A] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#1B5E99]"
                  />
                </div>

                {!forgotMode && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="auth-password" className="block text-xs font-semibold text-[#0B1B3A] dark:text-slate-200">
                        {tr('Kata Sandi', 'Password')}
                      </label>
                      {onResetPassword && (
                        <button
                          type="button"
                          onClick={() => setForgotMode(true)}
                          className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          {tr('Lupa Kata Sandi?', 'Forgot Password?')}
                        </button>
                      )}
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="current-password"
                      placeholder={tr('Minimal 6 karakter', 'Minimum 6 characters')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] px-3 text-sm text-[#0B1B3A] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#1B5E99]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className={cn(
                    'w-full min-h-[46px] px-4 py-2.5 rounded-xl font-semibold text-sm',
                    'bg-[#0B1B3A] dark:bg-sky-500 text-white hover:bg-[#13284F] dark:hover:bg-sky-400 active:bg-[#08142B]',
                    'transition-colors flex items-center justify-center gap-2 cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827]',
                    'disabled:opacity-60 disabled:cursor-not-allowed'
                  )}
                >
                  <LogIn className="h-4 w-4" />
                  <span>
                    {busy
                      ? tr('Memproses...', 'Processing...')
                      : forgotMode
                        ? tr('Kirim Link Reset Kata Sandi', 'Send Password Reset Link')
                        : tr('Masuk ke Sistem ERP', 'Sign In to ERP')}
                  </span>
                </button>

                {forgotMode && (
                  <button
                    type="button"
                    onClick={() => setForgotMode(false)}
                    className="w-full py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white cursor-pointer"
                  >
                    {tr('Kembali ke Halaman Login', 'Back to Sign In')}
                  </button>
                )}
              </form>

              {!forgotMode && onGoogleLogin && (
                <>
                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-slate-200 dark:border-white/[0.08]" />
                    <span className="mx-3 shrink text-[11px] font-medium text-slate-400 dark:text-slate-500 uppercase">
                      {tr('atau', 'or')}
                    </span>
                    <div className="flex-grow border-t border-slate-200 dark:border-white/[0.08]" />
                  </div>

                  <button
                    type="button"
                    onClick={onGoogleLogin}
                    disabled={busy}
                    className={cn(
                      'w-full min-h-[42px] px-4 py-2 rounded-xl font-semibold text-xs',
                      'border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-[#0B1B3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.05]',
                      'transition-colors flex items-center justify-center gap-2.5 cursor-pointer',
                      'disabled:opacity-60 disabled:cursor-not-allowed'
                    )}
                  >
                    <GoogleMark />
                    <span>{tr('Lanjutkan dengan Google (OAuth)', 'Continue with Google (OAuth)')}</span>
                  </button>
                </>
              )}

              {/* Calm Single-Line Access Note */}
              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.08] flex items-start gap-2 text-[11.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                <Lock className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {tr(
                    'Otentikasi & isolasi data multi-tenant diamankan melalui Supabase Auth + Row Level Security (RBAC 8-Role).',
                    'Authentication & multi-tenant data isolation secured via Supabase Auth + Row Level Security (8-Role RBAC).'
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="pb-5 px-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
        © {new Date().getFullYear()} PT Domestiq Hub Indonesia · Internal Procurement, Inventory &amp; Accounting
      </footer>
    </div>
  );
}
