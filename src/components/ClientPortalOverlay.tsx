import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  MessageSquare,
  Send,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';
import { kuboApi } from '../core/api/kuboApiClient';

interface ClientPortalOverlayProps {
  open: boolean;
  onClose: () => void;
  shareToken?: string | null;
}

export const ClientPortalOverlay: React.FC<ClientPortalOverlayProps> = ({
  open,
  onClose,
  shareToken,
}) => {
  const {
    project,
    workspaceScope,
    activeFloorIndex,
    requestCameraFocus,
    addClientComment,
    toggleClientCommentStatus,
    setClientApproval,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      workspaceScope: s.workspaceScope,
      activeFloorIndex: s.activeFloorIndex,
      requestCameraFocus: s.requestCameraFocus,
      addClientComment: s.addClientComment,
      toggleClientCommentStatus: s.toggleClientCommentStatus,
      setClientApproval: s.setClientApproval,
      showToast: s.showToast,
    }))
  );

  const [authorName, setAuthorName] = useState(project.clientName || 'Đại diện Chủ đầu tư');
  const [authorRole, setAuthorRole] = useState<'client' | 'supervisor' | 'contractor'>('client');
  const [commentText, setCommentText] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [remoteComments, setRemoteComments] = useState<typeof project.portalComments>(undefined);
  const [remoteApproval, setRemoteApproval] = useState<typeof project.clientApproval>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !shareToken) return;
    void kuboApi
      .getPublicPortalState(shareToken)
      .then((res) => {
        setRemoteComments(res.data?.comments ?? []);
        setRemoteApproval(res.data?.latestApproval ?? undefined);
      })
      .catch(() => {
        // fallback to local project state
      });
  }, [open, shareToken]);

  if (!open) return null;

  const comments = shareToken ? remoteComments ?? [] : project.portalComments ?? [];
  const approval = shareToken ? remoteApproval : project.clientApproval;
  const bookmarks = project.cameraBookmarks ?? [];

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setBusy(true);
    try {
      if (shareToken) {
        await kuboApi.addPublicPortalComment(shareToken, {
          authorName: authorName.trim() || 'Chủ đầu tư',
          authorRole,
          scope: workspaceScope,
          floorIndex: activeFloorIndex,
          text: commentText.trim(),
        });
        const refreshed = await kuboApi.getPublicPortalState(shareToken);
        setRemoteComments(refreshed.data?.comments ?? []);
      } else {
        addClientComment({
          authorName: authorName.trim() || 'Chủ đầu tư',
          authorRole,
          scope: workspaceScope,
          floorIndex: activeFloorIndex,
          text: commentText.trim(),
        });
      }
      setCommentText('');
      showToast('Đã gửi bình luận trên mô hình 3D.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi bình luận.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApproval = async (status: 'approved' | 'changes_requested') => {
    setBusy(true);
    try {
      if (shareToken) {
        await kuboApi.submitPublicPortalApproval(shareToken, {
          status,
          reviewerName: authorName.trim() || 'Chủ đầu tư',
          reviewerOrg: project.clientName,
          note: approvalNote.trim(),
        });
        const refreshed = await kuboApi.getPublicPortalState(shareToken);
        setRemoteApproval(refreshed.data?.latestApproval ?? undefined);
        showToast(
          status === 'approved'
            ? 'Đã gửi xác nhận Phê duyệt phương án lên hệ thống!'
            : 'Đã gửi yêu cầu chỉnh sửa tới đơn vị thi công.'
        );
      } else {
        setClientApproval({
          status,
          reviewerName: authorName.trim() || 'Chủ đầu tư',
          reviewerOrg: project.clientName,
          note: approvalNote.trim(),
        });
      }
      setApprovalNote('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi xác nhận phê duyệt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-y-0 left-0 z-50 w-full max-w-sm bg-surface-panel border-r border-surface-border shadow-2xl flex flex-col text-ink-primary">
      <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between bg-emerald-600/15">
        <div>
          <h2 className="text-sm font-bold flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-emerald-400" />
            <span>Cổng Chủ đầu tư &amp; Duyệt 3D</span>
          </h2>
          <p className="text-[10.5px] text-ink-muted truncate">
            {shareToken ? 'Chế độ Share Link (Trực tuyến)' : 'Chế độ Thuyết trình & Bình luận Dự án'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Saved Camera Tour Bookmarks */}
        {bookmarks.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1">
              <Bookmark className="w-3.5 h-3.5" />
              <span>Tour Góc nhìn 3D ({bookmarks.length})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {bookmarks.map((bm) => (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() =>
                    requestCameraFocus({
                      scope: bm.scope,
                      position: bm.position,
                      target: bm.target,
                      fov: bm.fov,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-brand-600 hover:text-white border border-surface-border text-xs font-semibold cursor-pointer transition-colors"
                >
                  {bm.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Approval / E-Sign Status */}
        <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/60 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Xác nhận Phương án (E-Sign)</span>
            {approval && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  approval.status === 'approved'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-amber-500/20 text-amber-400'
                }`}
              >
                {approval.status === 'approved' ? 'Đã phê duyệt' : 'Yêu cầu chỉnh sửa'}
              </span>
            )}
          </div>
          {approval && (
            <div className="text-[11px] text-ink-secondary bg-surface-panel p-2 rounded-lg border border-surface-border">
              <div>
                <strong>{approval.reviewerName}</strong> ·{' '}
                {new Date(approval.decidedAt).toLocaleString('vi-VN')}
              </div>
              {approval.note && <div className="mt-0.5 italic">"{approval.note}"</div>}
            </div>
          )}
          <input
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            placeholder="Họ tên người duyệt / bình luận"
            className="w-full h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border text-xs"
          />
          <input
            value={approvalNote}
            onChange={(e) => setApprovalNote(e.target.value)}
            placeholder="Ghi chú phê duyệt / yêu cầu chỉnh sửa..."
            className="w-full h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSubmitApproval('approved')}
              className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <ThumbsUp className="w-3.5 h-3.5" />
              <span>Phê duyệt</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSubmitApproval('changes_requested')}
              className="h-8 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <ThumbsDown className="w-3.5 h-3.5" />
              <span>Yêu cầu sửa</span>
            </button>
          </div>
        </div>

        {/* Comments List */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Bình luận trực tiếp ({comments.length})
          </div>
          {comments.length === 0 ? (
            <div className="text-xs text-ink-muted p-3 rounded-xl border border-dashed border-surface-border text-center">
              Chưa có bình luận nào.
            </div>
          ) : (
            comments.map((c) => (
              <div
                key={c.id}
                className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                  c.status === 'resolved'
                    ? 'bg-surface-elevated/30 border-surface-border opacity-65'
                    : 'bg-surface-elevated border-surface-border'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-brand-400">{c.authorName}</span>
                  {!shareToken && (
                    <button
                      type="button"
                      onClick={() => toggleClientCommentStatus(c.id)}
                      className="text-[10.5px] text-emerald-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{c.status === 'resolved' ? 'Đã xử lý' : 'Đánh dấu xong'}</span>
                    </button>
                  )}
                </div>
                <p className="text-ink-primary">{c.text}</p>
                <div className="text-[10px] text-ink-muted">
                  {c.scope === 'site' ? 'Tổng mặt bằng' : `Tầng ${c.floorIndex + 1}`} ·{' '}
                  {new Date(c.createdAt).toLocaleString('vi-VN')}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Add Comment Form */}
      <form onSubmit={(e) => void handleSubmitComment(e)} className="p-3 border-t border-surface-border space-y-2">
        <div className="flex gap-1.5">
          <select
            value={authorRole}
            onChange={(e) => setAuthorRole(e.target.value as 'client' | 'supervisor' | 'contractor')}
            className="h-8 px-2 rounded-lg bg-surface-elevated border border-surface-border text-[11px]"
          >
            <option value="client">Chủ đầu tư</option>
            <option value="supervisor">Tư vấn GS</option>
            <option value="contractor">Nhà thầu</option>
          </select>
          <input
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Nhập góp ý cho vị trí đang xem..."
            className="flex-1 h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white flex items-center justify-center cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
};
