import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { pickLocalized } from '../lib/i18n';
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
        {pickLocalized(language, {
          en: 'You are offline — saved Offline Study Packs and practice quizzes remain available.',
          am: 'ከመስመር ውጭ ነዎት — የተቀመጡ የጥናት ጥቅሎችዎን ያለ ኢንተርኔት መጠቀም ይችላሉ።',
          om: 'Toora ala jirta — kuusaawwan qorannoo fi qormaata shaakalaa olkaa’aman ni argamu.',
          ti: 'ብዘይ ኢንተርኔት ኢኻ ዘለኻ — ዝተቐመጡ ጥርናፈታት መጽናዕትን ፈተናታትን ድሉዋት እዮም።',
        })}
      </span>
      {cachedPackCount > 0 && (
        <span className="font-mono-tabular text-[#2dd4bf] font-semibold">
          ({cachedPackCount}{' '}
          {pickLocalized(language, {
            en: 'packs cached',
            am: 'ጥቅሎች ዝግጁ',
            om: 'kuusaa qophaa’an',
            ti: 'ጥርናፈታት ድሉዋት',
          })}
          )
        </span>
      )}
    </div>
  );
};
