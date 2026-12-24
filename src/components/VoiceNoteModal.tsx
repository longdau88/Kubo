import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, MapPin, Mic, MicOff, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';
import { parseVietnameseFieldVoiceNote } from '../core/field/voiceNoteEngine';

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const VoiceNoteModal: React.FC = () => {
  const {
    voiceModalOpen,
    setVoiceModalOpen,
    workspaceScope,
    addPin,
    updatePin,
    addSitePin,
    updateSitePin,
    updateEnterpriseData,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      voiceModalOpen: s.voiceModalOpen,
      setVoiceModalOpen: s.setVoiceModalOpen,
      workspaceScope: s.workspaceScope,
      addPin: s.addPin,
      updatePin: s.updatePin,
      addSitePin: s.addSitePin,
      updateSitePin: s.updateSitePin,
      updateEnterpriseData: s.updateEnterpriseData,
      showToast: s.showToast,
    }))
  );

  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const parsed = useMemo(
    () => (transcript.trim() ? parseVietnameseFieldVoiceNote(transcript) : null),
    [transcript]
  );

  if (!voiceModalOpen) return null;

  const toggleListening = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      showToast('Trình duyệt không hỗ trợ nhận diện giọng nói Web Speech — hãy gõ nhanh ghi chú bên dưới.');
      return;
    }
    const rec = new Ctor();
    rec.lang = 'vi-VN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let full = '';
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0]?.transcript ?? '';
      }
      setTranscript(full.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
    recognitionRef.current = rec;
    setListening(true);
  };

  const handleCreatePin = () => {
    if (!parsed) return;
    const pos = { x: 1.5, y: 1.5, z: parsed.detectedHeightMeters };
    if (workspaceScope === 'site') {
      const created = addSitePin(pos, parsed.category);
      updateSitePin(created.id, {
        title: parsed.title,
        description: parsed.description,
        severity: parsed.severity,
      });
    } else {
      const created = addPin(pos, parsed.category);
      updatePin(created.id, {
        title: parsed.title,
        description: parsed.description,
        severity: parsed.severity,
      });
    }
    showToast(`Đã tạo Ghim 3D từ giọng nói: "${parsed.title}"`);
    setTranscript('');
    setVoiceModalOpen(false);
  };

  const handleSaveToFieldLog = () => {
    if (!parsed) return;
    const today = new Date().toISOString().slice(0, 10);
    updateEnterpriseData((prev) => ({
      ...prev,
      fieldLogs: [
        {
          id: `flog-voice-${Date.now()}`,
          dateIso: today,
          weekLabel: 'Ghi chú giọng nói',
          crewLocation: parsed.detectedZoneOrPole,
          workCategory: parsed.workCategory,
          poleOrZone: parsed.detectedZoneOrPole,
          caption: parsed.description,
          dataUrl: '',
          createdAt: new Date().toISOString(),
        },
        ...prev.fieldLogs,
      ],
    }));
    showToast('Đã lưu ghi chú giọng nói vào Nhật ký thi công (Enterprise Suite).');
    setTranscript('');
    setVoiceModalOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          if (listening) recognitionRef.current?.stop();
          setVoiceModalOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ghi chú Giọng nói AI Hiện trường"
        className="w-full max-w-lg rounded-2xl border border-surface-border bg-surface-panel text-ink-primary shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between bg-surface-elevated/60">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-rose-400" />
            <h2 className="text-sm font-bold">Ghi chú Giọng nói AI Hiện trường (Voice-to-Pin)</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (listening) recognitionRef.current?.stop();
              setVoiceModalOpen(false);
            }}
            className="w-8 h-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={toggleListening}
              className={`h-14 px-6 rounded-2xl font-bold text-sm flex items-center gap-2.5 cursor-pointer transition-all shadow-lg ${
                listening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'bg-brand-600 hover:bg-brand-500 text-white'
              }`}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              <span>{listening ? 'Đang nghe tiếng Việt... (Bấm để dừng)' : 'Bấm để nói ghi chú hiện trường'}</span>
            </button>
          </div>

          <textarea
            rows={4}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder='VD: "Cột C5 lắp camera thân trụ ngoài trời cao 4.5 mét, bị tán cây che khuất cần cắt tỉa gấp"'
            className="w-full p-3 rounded-xl bg-surface-elevated border border-surface-border text-xs focus:outline-none focus:border-brand-500"
          />

          {parsed && (
            <div className="p-3 rounded-xl bg-surface-elevated/70 border border-surface-border space-y-1.5 text-xs">
              <div className="text-[10.5px] uppercase font-bold text-brand-400">
                Phân tích tự động từ lời nói
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11.5px]">
                <div><strong>Tiêu đề:</strong> {parsed.title}</div>
                <div><strong>Khu vực / Cột:</strong> {parsed.detectedZoneOrPole}</div>
                <div><strong>Phân loại:</strong> {parsed.workCategory}</div>
                <div>
                  <strong>Mức độ:</strong>{' '}
                  <span
                    className={
                      parsed.severity === 'critical'
                        ? 'text-rose-400 font-bold'
                        : parsed.severity === 'warning'
                          ? 'text-amber-400 font-bold'
                          : 'text-emerald-400 font-bold'
                    }
                  >
                    {parsed.severity.toUpperCase()}
                  </span>{' '}
                  · Cao độ {parsed.detectedHeightMeters}m
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={!parsed}
              onClick={handleCreatePin}
              className="h-10 rounded-xl bg-emerald-600 disabled:opacity-40 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-4 h-4" />
              <span>Tạo Ghim 3D (SitePin)</span>
            </button>
            <button
              type="button"
              disabled={!parsed}
              onClick={handleSaveToFieldLog}
              className="h-10 rounded-xl bg-sky-600 disabled:opacity-40 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>Lưu Nhật ký Thi công</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
