import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Megaphone, X } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';

export const SystemBroadcastBanner: React.FC = () => {
  const orgSettings = useAuthStore((s) => s.orgSettings);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);

  if (
    !orgSettings ||
    !orgSettings.broadcastActive ||
    !orgSettings.broadcastMessage.trim() ||
    dismissedAt === orgSettings.updatedAt
  ) {
    return null;
  }

  const level = orgSettings.broadcastLevel;
  const styles =
    level === 'warning'
      ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
      : level === 'success'
        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
        : 'bg-brand-600/15 border-brand-500/35 text-brand-300';

  const Icon =
    level === 'warning' ? AlertTriangle : level === 'success' ? CheckCircle2 : Info;

  return (
    <div
      className={`shrink-0 border-b px-3 lg:px-4 py-1.5 flex items-center justify-between gap-3 text-xs ${styles}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Megaphone className="w-3.5 h-3.5 shrink-0" />
        <Icon className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
        <span className="font-medium truncate">{orgSettings.broadcastMessage}</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissedAt(orgSettings.updatedAt)}
        title="Ẩn thông báo này"
        className="p-1 rounded-md hover:bg-black/15 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
