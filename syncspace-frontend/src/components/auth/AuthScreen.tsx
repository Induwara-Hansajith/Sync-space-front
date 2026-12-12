import React, { useState } from 'react';
import axios from 'axios';
import { User } from '../../types';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, Mail, User as UserIcon } from 'lucide-react';
import { authApi } from '../../services/api';

interface AuthScreenProps {
  onLogin: (user: User) => void;
}

type AuthStep = 'credentials' | 'registration-code' | 'login-code';

const errorMessage = (error: unknown) => {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || 'The request could not be completed. Please try again.';
  }
  return 'The request could not be completed. Please try again.';
};

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLogin }) => {
  const [isRegister, setIsRegister] = useState(false);
  const [step, setStep] = useState<AuthStep>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleCredentialsSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isRegister) {
        const result = await authApi.register(email, password, displayName);
        setNotice(result.message);
        setStep('registration-code');
      } else {
        const result = await authApi.login(email, password);
        setNotice(result.message);
        setStep('login-code');
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  const handleCodeSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (step === 'registration-code') {
        const result = await authApi.verifyRegistration(email, code);
        setNotice(result.message);
        setStep('credentials');
        setIsRegister(false);
        setPassword('');
        setCode('');
      } else {
        onLogin(await authApi.verifyLogin(email, code));
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    setError('');
    setLoading(true);
    try {
      const result = step === 'registration-code'
        ? await authApi.register(email, password, displayName)
        : await authApi.login(email, password);
      setNotice(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  const returnToCredentials = () => {
    setStep('credentials');
    setCode('');
    setError('');
    setNotice('');
  };

  return (
    <div className="min-h-screen w-full bg-discordBlack flex items-center justify-center p-4 selection:bg-discordBlurple selection:text-white relative overflow-hidden">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] bg-discordBlurple/10 rounded-full blur-[160px]" />
        <div className="absolute -top-32 -left-32 w-80 h-80 bg-[#a34054]/15 rounded-full blur-3xl" />
        <div className="absolute -bottom-32 -right-32 w-80 h-80 bg-[#ed9e59]/10 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md bg-discordDark rounded-xl shadow-2xl border border-white/10 p-8 text-discordText">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl overflow-hidden mb-3 shadow-2xl shadow-black border border-white/10 bg-discordDark p-0.5">
            <img src="/logo.jpg" alt="Sync-Space Logo" className="w-full h-full object-cover rounded-[14px]" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Welcome to Sync-Space</h1>
          <p className="text-sm text-discordMuted mt-1">
            {step === 'credentials'
              ? 'Your account and workspace are secured on the SyncSpace server.'
              : `Enter the six-digit code sent to ${email}.`}
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded border border-discordRed/30 bg-discordRed/10 px-3 py-2 text-sm text-discordText">
            {error}
          </div>
        )}
        {notice && !error && (
          <div role="status" className="mb-4 rounded border border-discordBlurple/40 bg-discordBlurple/10 px-3 py-2 text-sm text-discordText">
            {notice}
          </div>
        )}

        {step === 'credentials' ? (
          <>
            <div className="flex rounded-md bg-discordDark p-1 mb-5 border border-discordHairline">
              <button
                type="button"
                onClick={() => { setIsRegister(false); setError(''); setNotice(''); }}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-all ${!isRegister ? 'bg-discordMid text-white shadow-sm' : 'text-discordMuted hover:text-discordText'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setIsRegister(true); setError(''); setNotice(''); }}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-all ${isRegister ? 'bg-discordMid text-white shadow-sm' : 'text-discordMuted hover:text-discordText'}`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-discordMuted mb-1.5">
                  Email Address <span className="text-discordRed">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-discordMuted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    maxLength={320}
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-discordDark border border-discordHairline focus:border-discordBlurple focus:ring-1 focus:ring-discordBlurple rounded px-9 py-2 text-sm text-discordText placeholder-discordMuted/60 outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-discordMuted mb-1.5">
                  Password <span className="text-discordRed">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-discordMuted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={isRegister ? 12 : undefined}
                    maxLength={128}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={isRegister ? 'At least 12 characters' : 'Your password'}
                    className="w-full bg-discordDark border border-discordHairline focus:border-discordBlurple focus:ring-1 focus:ring-discordBlurple rounded pl-9 pr-10 py-2 text-sm text-discordText placeholder-discordMuted/60 outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-discordMuted hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {isRegister && <p className="text-[11px] text-discordMuted mt-1">Use at least 12 characters.</p>}
              </div>

              {isRegister && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-discordMuted mb-1.5">
                    Display Name <span className="text-discordRed">*</span>
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-discordMuted absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={80}
                      autoComplete="name"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      placeholder="How should we call you?"
                      className="w-full bg-discordDark border border-discordHairline focus:border-discordBlurple focus:ring-1 focus:ring-discordBlurple rounded px-9 py-2 text-sm text-discordText placeholder-discordMuted/60 outline-none transition"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 bg-discordBlurple hover:bg-discordBlurple/90 disabled:opacity-60 text-white font-medium py-2.5 px-4 rounded transition flex items-center justify-center gap-2 shadow-md shadow-discordBlurple/25"
              >
                <span>{loading ? 'Please wait...' : isRegister ? 'Send Verification Code' : 'Continue to Email Verification'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleCodeSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-discordMuted mb-1.5">
                Email Verification Code
              </label>
              <input
                type="text"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full bg-discordDark border border-discordHairline focus:border-discordBlurple focus:ring-1 focus:ring-discordBlurple rounded px-3 py-3 text-center text-xl tracking-[0.5em] font-mono text-discordText placeholder-discordMuted/60 outline-none transition"
              />
            </div>
            <button
              type="submit"
              disabled={loading || code.length !== 6}
              className="w-full bg-discordBlurple hover:bg-discordBlurple/90 disabled:opacity-60 text-white font-medium py-2.5 px-4 rounded transition flex items-center justify-center gap-2 shadow-md shadow-discordBlurple/25"
            >
              <span>{loading ? 'Verifying...' : step === 'registration-code' ? 'Verify Email' : 'Verify & Sign In'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleResendCode}
              disabled={loading}
              className="w-full py-1 text-sm text-discordBlurple hover:text-white disabled:opacity-60"
            >
              Resend code
            </button>
            <button
              type="button"
              onClick={returnToCredentials}
              className="w-full py-2 text-sm text-discordMuted hover:text-white flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" /> Change email or return
            </button>
            <p className="text-center text-[11px] text-discordMuted">
              The code expires in 10 minutes. A new code can be requested once every 60 seconds.
            </p>
          </form>
        )}
      </div>
    </div>
  );
};
