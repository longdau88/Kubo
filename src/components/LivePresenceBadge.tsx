import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAuthStore } from '../store/useAuthStore';
import { useKuboStore } from '../store/useKuboStore';
import { kuboApi } from '../core/api/kuboApiClient';

interface ActivePeer {
  user_id: string;
  user_name: string;
  user_email: string;
  scope: string;
  floor_index: number;
  locked_zone: string | null;
}

export const LivePresenceBadge: React.FC = () => {
  const { user, activeCloudBinding } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      activeCloudBinding: s.activeCloudBinding,
    }))
  );
  const { workspaceScope, activeFloorIndex, activeZoneId } = useKuboStore(
    useShallow((s) => ({
      workspaceScope: s.workspaceScope,
      activeFloorIndex: s.activeFloorIndex,
      activeZoneId: s.activeZoneId,
    }))
  );

  const [peers, setPeers] = useState<ActivePeer[]>([]);
  const cloudId = activeCloudBinding?.cloudId;

  useEffect(() => {
    if (!user || !cloudId) {
      setPeers([]);
      return;
    }
    let alive = true;
    const sendBeat = async () => {
      try {
        const res = await kuboApi.heartbeatPresence(cloudId, {
          scope: workspaceScope,
          floorIndex: activeFloorIndex,
          lockedZone: activeZoneId,
        });
        if (alive) {
          setPeers((res.data?.active ?? []).filter((p) => p.user_id !== user.id));
        }
      } catch {
        // silent offline fallback
      }
    };
    void sendBeat();
    const timer = setInterval(() => void sendBeat(), 15000);
    return () => {
      alive = false;
      clearInterval(timer);
      void kuboApi.leavePresence(cloudId).catch(() => {});
    };
  }, [user, cloudId, workspaceScope, activeFloorIndex, activeZoneId]);

  if (!user || !cloudId || peers.length === 0) return null;

  const sameAreaPeers = peers.filter(
    (p) => p.scope === workspaceScope && (workspaceScope === 'site' || p.floor_index === activeFloorIndex)
  );

  return (
    <div
      title={peers
        .map(
          (p) =>
            `${p.user_name} (${p.scope === 'site' ? 'Tổng mặt bằng' : `Tầng ${p.floor_index + 1}`})`
        )
        .join('\n')}
      className={`h-8 px-2 rounded-lg border text-[11px] font-semibold hidden xl:flex items-center gap-1.5 ${
        sameAreaPeers.length > 0
          ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
      }`}
    >
      <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
      <Users className="w-3.5 h-3.5" />
      <span>
        {peers.length} đang xem
        {sameAreaPeers.length > 0 ? ' (Cùng khu)' : ''}
      </span>
    </div>
  );
};
