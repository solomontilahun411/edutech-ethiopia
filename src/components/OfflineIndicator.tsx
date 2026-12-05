import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { LanguageCode } from '../types/academic';

interface OfflineIndicatorProps {
  language: LanguageCode;
  cachedPackCount?: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  language,
  cachedPackCount = 0,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
      className="bg-[#0F2D52] text-white border-b border-[#0D9488]/40 px-4 py-2 text-xs flex flex-wrap items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#2dd4bf] shrink-0" aria-hidden="true" />
      <span className="font-medium">
        {language === 'am'
          ? 'ከመስመር ውጭ ነዎት — የተቀመጡ የጥናት ጥቅሎችዎን ያለ ኢንተርኔት መጠቀም ይችላሉ።'
          : 'You are offline — saved Offline Study Packs and practice quizzes remain available.'}
      </span>
      {cachedPackCount > 0 && (
        <span className="font-mono-tabular text-[#2dd4bf] font-semibold">
          ({cachedPackCount} {language === 'am' ? 'ጥቅሎች ዝግጁ' : 'packs cached'})
        </span>
      )}
    </div>
  );
};
