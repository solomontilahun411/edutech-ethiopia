import React, { useState } from 'react';
import { Bell, Menu, X } from 'lucide-react';
import type { LanguageCode } from '../types/academic';
import { getCopy } from '../lib/i18n';
import { EduTechLogoMark } from './EduTechLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface TopNavProps {
  language: LanguageCode;
  isAuthenticated: boolean;
  activeScreen: 'landing' | 'workspace' | 'architecture';
  unreadNotificationsCount?: number;
  onNavigateLanding: (sectionId?: string) => void;
  onOpenWorkspace: () => void;
  onOpenNotifications?: () => void;
  onOpenArchitecture: () => void;
  onPrimaryAuthAction: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  language,
  isAuthenticated,
  activeScreen,
  unreadNotificationsCount = 0,
  onNavigateLanding,
  onOpenWorkspace,
  onOpenNotifications,
  onOpenArchitecture,
  onPrimaryAuthAction,
}) => {
  const t = getCopy(language);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="print:hidden sticky top-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand mark & wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setMobileMenuOpen(false);
            onNavigateLanding();
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0F2D52] dark:text-white whitespace-nowrap shrink-0"
        >
          <EduTechLogoMark className="w-7 h-7 shrink-0" />
          <span>{t.brand}</span>
        </a>

        {/* Zone 2: 5 concise single-line text links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <a
            href="#universities"
            onClick={(e) => {
              e.preventDefault();
              onNavigateLanding('universities');
            }}
            className="hover:text-[#0F2D52] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {t.navUniversities}
          </a>
          <a
            href="#courses"
            onClick={(e) => {
              e.preventDefault();
              onNavigateLanding('courses');
            }}
            className="hover:text-[#0F2D52] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {t.navCourses}
          </a>
          <a
            href="#agents"
            onClick={(e) => {
              e.preventDefault();
              onNavigateLanding('agents');
            }}
            className="hover:text-[#0F2D52] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 py-1"
          >
            {t.navAgents}
          </a>
          <button
            type="button"
            onClick={onOpenWorkspace}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer ${
              activeScreen === 'workspace'
                ? 'text-[#0D9488] font-semibold'
                : 'hover:text-[#0F2D52] dark:hover:text-white'
            }`}
          >
            {t.navWorkspace}
          </button>
          <button
            type="button"
            onClick={onOpenArchitecture}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer ${
              activeScreen === 'architecture'
                ? 'text-[#0D9488] font-semibold'
                : 'hover:text-[#0F2D52] dark:hover:text-white'
            }`}
          >
            {t.navDocs}
          </button>
        </nav>

        {/* Zone 3: Install App + Notifications + Primary CTA (+ mobile drawer toggle below md) */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton language={language} variant="compact" />
          {onOpenNotifications && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenNotifications();
              }}
              aria-label={`${t.portalNotifications} (${unreadNotificationsCount} unread)`}
              className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-[#0D9488] text-white text-[10px] font-mono-tabular font-bold flex items-center justify-center">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onPrimaryAuthAction();
            }}
            className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAuthenticated ? t.enterWorkspace : t.signIn}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-3 flex flex-col gap-1 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigateLanding('universities');
            }}
            className="text-left px-3 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
          >
            {t.navUniversities}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigateLanding('courses');
            }}
            className="text-left px-3 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
          >
            {t.navCourses}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigateLanding('agents');
            }}
            className="text-left px-3 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
          >
            {t.navAgents}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenWorkspace();
            }}
            className={`text-left px-3 py-2 rounded-lg cursor-pointer ${
              activeScreen === 'workspace'
                ? 'bg-[#0F2D52] text-white'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
            }`}
          >
            {t.navWorkspace}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenArchitecture();
            }}
            className={`text-left px-3 py-2 rounded-lg cursor-pointer ${
              activeScreen === 'architecture'
                ? 'bg-[#0F2D52] text-white'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
            }`}
          >
            {t.navDocs}
          </button>
        </nav>
      )}
    </header>
  );
};
