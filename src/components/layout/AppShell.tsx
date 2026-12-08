'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Archive,
  Bell,
  BookmarkCheck,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  LayoutDashboard,
  Menu,
  Settings,
  X,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate } from '@/lib/date/ist';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  highlight?: boolean;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const {
    isLoading,
    dbError,
    isDemoMode,
    exitDemoMode,
    reminderStatus,
    activeWatchlistCycles,
    trackingCycles,
    archivedCycles,
    toasts,
    dismissToast,
  } = useHighlist();

  const navItems: NavItem[] = [
    { href: '/', label: 'Overview', icon: LayoutDashboard },
    { href: '/import', label: 'Daily Import', icon: ClipboardPaste },
    {
      href: '/tracking',
      label: 'Tracking',
      icon: Activity,
      badge: trackingCycles.length,
    },
    {
      href: '/watchlist',
      label: 'Active Watchlist',
      icon: BookmarkCheck,
      badge: activeWatchlistCycles.length,
      highlight: true,
    },
    {
      href: '/archive',
      label: 'Read Archive',
      icon: Archive,
      badge: archivedCycles.length,
      highlight: true,
    },
    { href: '/settings', label: 'History / Settings', icon: Settings },
  ];

  const isRouteActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname.startsWith(href);
  };

  const SidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#DADCE0]">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between px-4 border-b border-[#E8EAED]">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#1A73E8] text-white text-sm font-semibold">
            H
          </div>
          <div className="leading-tight">
            <span className="block text-[15px] font-medium tracking-tight text-[#202124]">
              Highlist
            </span>
            <span className="block text-[11px] text-[#5F6368]">
              52-Week High Tracker
            </span>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-md p-1.5 text-[#5F6368] hover:bg-[#F1F3F4]"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const active = isRouteActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center justify-between rounded-r-full mr-2 px-3.5 py-2 text-sm transition-colors ${
                active
                  ? 'bg-[#E8F0FE] text-[#1A73E8] font-medium'
                  : 'text-[#202124] hover:bg-[#F1F3F4]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[#1A73E8]' : 'text-[#5F6368]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && (
                <span
                  className={`ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                    active
                      ? 'bg-[#1A73E8] text-white'
                      : 'bg-[#F1F3F4] text-[#5F6368]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Local-first status footer */}
      <div className="border-t border-[#E8EAED] px-4 py-3 text-xs text-[#5F6368] space-y-1">
        <div className="flex items-center justify-between">
          <span>Storage</span>
          <span className="font-medium text-[#202124]">
            {isDemoMode ? 'Demo DB' : 'Local IndexedDB'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>IST Date</span>
          <span className="tabular-nums">
            {formatDisplayDate(reminderStatus.todayIST)}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-[#202124]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-50 w-64 max-w-[80vw] h-full">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[#DADCE0] bg-white px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-[#5F6368] hover:bg-[#F1F3F4]"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#5F6368]">
              <Clock className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                {formatDisplayDate(reminderStatus.todayIST)} ·{' '}
                {reminderStatus.currentTimeIST} IST
              </span>
            </div>

            {isDemoMode && (
              <div className="flex items-center gap-2 rounded-full bg-[#FEF7E0] border border-[#F9AB00]/40 px-2.5 py-0.5 text-xs font-medium text-[#E37400]">
                <span>Demo Mode (Isolated)</span>
                <button
                  type="button"
                  onClick={() => void exitDemoMode()}
                  className="underline hover:text-[#202124] cursor-pointer"
                >
                  Exit
                </button>
              </div>
            )}
          </div>

          {/* 1-click quick destinations + reminder pill */}
          <div className="flex items-center gap-2">
            <Link
              href="/watchlist"
              className={`hidden md:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                pathname === '/watchlist'
                  ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1A73E8]'
                  : 'border-[#DADCE0] bg-white text-[#202124] hover:bg-[#F8F9FA]'
              }`}
            >
              <BookmarkCheck className="h-3.5 w-3.5 text-[#188038]" />
              <span>Watchlist ({activeWatchlistCycles.length})</span>
            </Link>

            <Link
              href="/archive"
              className={`hidden md:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                pathname === '/archive'
                  ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1A73E8]'
                  : 'border-[#DADCE0] bg-white text-[#202124] hover:bg-[#F8F9FA]'
              }`}
            >
              <Archive className="h-3.5 w-3.5 text-[#5F6368]" />
              <span>Archive ({archivedCycles.length})</span>
            </Link>

            <Link
              href="/settings#reminder"
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                reminderStatus.hasImportedToday
                  ? 'bg-[#E6F4EA] text-[#188038]'
                  : reminderStatus.shouldRemindNow
                    ? 'bg-[#FEF7E0] text-[#E37400]'
                    : 'bg-[#F1F3F4] text-[#5F6368]'
              }`}
              title="Daily Reminder Status"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {reminderStatus.hasImportedToday
                  ? 'Imported today'
                  : reminderStatus.nextReminderLabel}
              </span>
            </Link>

            {!reminderStatus.hasImportedToday && pathname !== '/import' && (
              <Link
                href="/import"
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>Import Today</span>
              </Link>
            )}
          </div>
        </header>

        {/* In-App Daily Reminder Banner when today's import is missing past reminder time */}
        {!isLoading && reminderStatus.shouldRemindNow && pathname !== '/import' && (
          <div className="border-b border-[#F9AB00]/30 bg-[#FEF7E0] px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm text-[#202124]">
              <Bell className="h-4 w-4 text-[#E37400] shrink-0" />
              <span>
                <strong>Daily reminder:</strong> Today&apos;s Chartink snapshot (
                {formatDisplayDate(reminderStatus.todayIST)}) has not been
                imported yet.
              </span>
            </div>
            <Link
              href="/import"
              className="rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-3 py-1 text-xs font-medium text-white transition-colors"
            >
              Paste Today&apos;s Stocks
            </Link>
          </div>
        )}

        {/* Database error alert */}
        {dbError && (
          <div className="border-b border-[#D93025]/30 bg-[#FCE8E6] px-4 lg:px-6 py-3 text-sm text-[#D93025] flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>IndexedDB Error: {dbError}</span>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">
          {isLoading ? (
            <div className="rounded-lg border border-[#DADCE0] bg-white p-8 text-center text-sm text-[#5F6368]">
              Loading local Highlist database…
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Restrained Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => {
            const toneStyles = {
              info: 'border-[#DADCE0] bg-[#202124] text-white',
              success: 'border-[#188038]/30 bg-[#188038] text-white',
              warning: 'border-[#E37400]/30 bg-[#E37400] text-white',
              error: 'border-[#D93025]/30 bg-[#D93025] text-white',
            }[toast.tone];

            const Icon =
              toast.tone === 'success'
                ? CheckCircle2
                : toast.tone === 'error' || toast.tone === 'warning'
                  ? AlertTriangle
                  : Info;

            return (
              <div
                key={toast.id}
                className={`flex items-center justify-between gap-3 rounded-md border px-4 py-2.5 text-sm shadow-md ${toneStyles}`}
              >
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{toast.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="opacity-80 hover:opacity-100 cursor-pointer"
                  aria-label="Dismiss message"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
