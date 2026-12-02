import React from 'react';
import { CloudOff } from 'lucide-react';

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendingSyncCount: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline,
  pendingSyncCount,
}) => {
  if (isOnline && pendingSyncCount === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm">
      <CloudOff className="w-4 h-4 shrink-0" />
      <span>
        {!isOnline
          ? `Offline Mode — Sales & stock saved locally${pendingSyncCount > 0 ? ` (${pendingSyncCount} queued)` : ''}`
          : `Syncing ${pendingSyncCount} queued updates to cloud`}
      </span>
    </div>
  );
};
