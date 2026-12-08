'use client';

import React, { useState } from 'react';
import { Lock, Mail, AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { getSupabaseConfig } from '@/lib/supabase/client';

export function LoginView({
  onSignInWithPassword,
  onSignInWithMagicLink,
}: {
  onSignInWithPassword: (email: string, password: string) => Promise<void>;
  onSignInWithMagicLink: (email: string) => Promise<void>;
}) {
  const { allowedOwnerEmail } = getSupabaseConfig();
  const [mode, setMode] = useState<'password' | 'magic'>('password');
  const [email, setEmail] = useState(allowedOwnerEmail || '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMagicLinkSent(false);

    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }

    if (mode === 'password' && !password) {
      setError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'password') {
        await onSignInWithPassword(email.trim(), password);
      } else {
        await onSignInWithMagicLink(email.trim());
        setMagicLinkSent(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-lg border border-[#DADCE0] bg-white p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#1A73E8] text-white text-base font-semibold">
            H
          </div>
          <div>
            <h1 className="text-xl font-normal text-[#202124]">
              Sign in to Highlist
            </h1>
            <p className="text-xs text-[#5F6368]">
              Personal 52-Week High Stock Tracker · Cloud Sync
            </p>
          </div>
        </div>

        <div className="inline-flex w-full rounded-md border border-[#DADCE0] bg-[#F8F9FA] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode('password');
              setError(null);
              setMagicLinkSent(false);
            }}
            className={`flex-1 rounded py-1.5 font-medium transition-colors cursor-pointer ${
              mode === 'password'
                ? 'bg-white text-[#1A73E8] shadow-xs'
                : 'text-[#5F6368] hover:text-[#202124]'
            }`}
          >
            Email & Password
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('magic');
              setError(null);
              setMagicLinkSent(false);
            }}
            className={`flex-1 rounded py-1.5 font-medium transition-colors cursor-pointer ${
              mode === 'magic'
                ? 'bg-white text-[#1A73E8] shadow-xs'
                : 'text-[#5F6368] hover:text-[#202124]'
            }`}
          >
            Magic Link
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-medium text-[#5F6368] mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F6368]" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@example.com"
                className="w-full rounded-md border border-[#DADCE0] bg-white pl-9 pr-3 py-2 text-sm text-[#202124] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
              />
            </div>
          </div>

          {mode === 'password' && (
            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-[#5F6368] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F6368]" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-md border border-[#DADCE0] bg-white pl-9 pr-3 py-2 text-sm text-[#202124] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-3 py-2.5 text-xs text-[#D93025] flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {magicLinkSent && (
            <div className="rounded-md border border-[#188038]/30 bg-[#E6F4EA] px-3 py-2.5 text-xs text-[#188038] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Magic sign-in link sent to <strong>{email}</strong>. Open the
                email on this device to sign in.
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-[#1A73E8] hover:bg-[#1557B0] disabled:bg-[#DADCE0] disabled:text-[#5F6368] px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
          >
            {submitting
              ? 'Signing in…'
              : mode === 'password'
                ? 'Sign In'
                : 'Send Magic Link'}
          </button>
        </form>

        <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3 text-xs text-[#5F6368] flex items-start gap-2">
          <Lock className="h-4 w-4 text-[#5F6368] shrink-0 mt-0.5" />
          <span>
            Private single-user workspace protected by Supabase Authentication and
            PostgreSQL Row Level Security. Public registration is disabled.
          </span>
        </div>
      </div>
    </div>
  );
}
