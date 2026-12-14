import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { LanguageCode } from '../types/academic';

interface PWAInstallButtonProps {
  language: LanguageCode;
  variant?: 'compact' | 'panel';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language,
  variant = 'compact',
}) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  if (variant === 'compact' && (isInstalled || (!canInstall && !isIOS))) {
    return null;
  }

  async function handleInstallClick() {
    if (canInstall) {
      await promptInstall();
    } else {
      setShowInstructions(true);
    }
  }

  const label = language === 'am' ? 'መተግበሪያ ጫን' : 'Install App';
  const installedLabel = language === 'am' ? 'በመሣሪያዎ ላይ ተጭኗል' : 'Installed as Standalone App';

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          aria-label={label}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{label}</span>
        </button>
      ) : (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {language === 'am' ? 'ከመስመር ውጭ የጥናት መተግበሪያ (PWA)' : 'Offline Study App (PWA)'}
          </div>
          {isInstalled ? (
            <p className="text-xs text-[#0D9488] font-medium">{installedLabel}</p>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          )}
        </div>
      )}

      {showInstructions && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setShowInstructions(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                id="pwa-install-guide-title"
                className="font-display text-base font-bold text-[#0F2D52] dark:text-white"
              >
                {language === 'am' ? 'EduTech Ethiopiaን ይጫኑ' : 'Install EduTech Ethiopia'}
              </h3>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Close install instructions"
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>
                  1. {language === 'am' ? 'ከታች ያለውን Share' : 'Tap the'}{' '}
                  <Share className="inline w-3.5 h-3.5 text-[#0D9488] mx-0.5" aria-hidden="true" />{' '}
                  {language === 'am' ? 'ቁልፍ ይንኩ።' : 'Share button in Safari.'}
                </li>
                <li>
                  2.{' '}
                  {language === 'am'
                    ? '"Add to Home Screen" የሚለውን ይምረጡ።'
                    : 'Scroll down and tap "Add to Home Screen".'}
                </li>
                <li>
                  3.{' '}
                  {language === 'am'
                    ? 'በመቀጠል "Add" የሚለውን ይጫኑ።'
                    : 'Tap "Add" in the upper-right corner.'}
                </li>
              </ol>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'am'
                  ? 'የአሳሽዎን ሜኑ ይክፈቱና "Install EduTech Ethiopia" ወይም "Add to Home screen" የሚለውን ይምረጡ።'
                  : 'Open your browser address bar or menu and choose "Install EduTech Ethiopia" or "Add to Home Screen" for offline study access.'}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
};
