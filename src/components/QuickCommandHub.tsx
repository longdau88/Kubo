import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Briefcase,
  Cable,
  Camera,
  ClipboardList,
  FileCheck2,
  FileText,
  GitCompare,
  Globe2,
  Map as MapIcon,
  MessageSquare,
  Mic,
  Network,
  Package,
  QrCode,
  Radio,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';

interface QuickCommandHubProps {
  open: boolean;
  onClose: () => void;
  onOpenPortal: () => void;
}

interface HubItem {
  id: string;
  group: 'Thiết kế & Khảo sát' | 'Phân tích Kỹ thuật 3D' | 'Quản trị & Hồ sơ';
  title: string;
  desc: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  run: () => void;
}

export const QuickCommandHub: React.FC<QuickCommandHubProps> = ({
  open,
  onClose,
  onOpenPortal,
}) => {
  const {
    setCopilotOpen,
    setEngineeringModalOpen,
    setEnterpriseModalOpen,
    setCompanyOpsModalOpen,
    setElectricalModalOpen,
    setMaterialTakeoffModalOpen,
    setVoiceModalOpen,
    setScanModalOpen,
    setFloorplanImportModalOpen,
    setImportModelModalOpen,
    enterSiteMasterplan,
  } = useKuboStore(
    useShallow((s) => ({
      setCopilotOpen: s.setCopilotOpen,
      setEngineeringModalOpen: s.setEngineeringModalOpen,
      setEnterpriseModalOpen: s.setEnterpriseModalOpen,
      setCompanyOpsModalOpen: s.setCompanyOpsModalOpen,
      setElectricalModalOpen: s.setElectricalModalOpen,
      setMaterialTakeoffModalOpen: s.setMaterialTakeoffModalOpen,
      setVoiceModalOpen: s.setVoiceModalOpen,
      setScanModalOpen: s.setScanModalOpen,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      setImportModelModalOpen: s.setImportModelModalOpen,
      enterSiteMasterplan: s.enterSiteMasterplan,
    }))
  );

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const items = useMemo<HubItem[]>(
    () => [
      {
        id: 'copilot',
        group: 'Thiết kế & Khảo sát',
        title: 'Kubo AI Copilot',
        desc: 'Kiểm toán nghiệm thu, Auto-Route máng cáp A* & lệnh tiếng Việt',
        keywords: 'ai copilot audit kiem toan auto route mang cap tro ly',
        icon: Bot,
        accent: 'bg-violet-500/15 text-violet-400',
        run: () => setCopilotOpen(true),
      },
      {
        id: 'voice',
        group: 'Thiết kế & Khảo sát',
        title: 'Ghi chú Giọng nói (Voice-to-Pin)',
        desc: 'Đọc ghi chú hiện trường tiếng Việt → tự tạo điểm ghim 3D & nhật ký',
        keywords: 'giong noi voice mic ghi chu pin',
        icon: Mic,
        accent: 'bg-rose-500/15 text-rose-400',
        run: () => setVoiceModalOpen(true),
      },
      {
        id: 'floorplan',
        group: 'Thiết kế & Khảo sát',
        title: 'Import Mặt bằng (PDF / Ảnh / DWG / DXF)',
        desc: 'Tự động nhận diện tường, phòng từ bản vẽ có sẵn',
        keywords: 'import pdf dwg dxf mat bang anh nen',
        icon: MapIcon,
        accent: 'bg-emerald-500/15 text-emerald-400',
        run: () => setFloorplanImportModalOpen(true),
      },
      {
        id: 'scan',
        group: 'Thiết kế & Khảo sát',
        title: 'Quét Camera 3D / LiDAR RoomPlan',
        desc: 'Quét trực tiếp bằng camera hoặc nhập file JSON RoomPlan',
        keywords: 'scan lidar camera ar roomplan quet 3d',
        icon: ScanLine,
        accent: 'bg-teal-500/15 text-teal-400',
        run: () => setScanModalOpen(true),
      },
      {
        id: 'import3d',
        group: 'Thiết kế & Khảo sát',
        title: 'Import Mô hình 3D / Dựng từ Ảnh AI',
        desc: 'Nạp file .GLB/.OBJ/.DXF hoặc dùng AI dựng 3D từ ảnh sản phẩm',
        keywords: 'glb obj stl fbx 3d model datasheet ai',
        icon: Upload,
        accent: 'bg-indigo-500/15 text-indigo-400',
        run: () => setImportModelModalOpen(true),
      },
      {
        id: 'site',
        group: 'Thiết kế & Khảo sát',
        title: 'Tổng mặt bằng Toàn khu (Site Masterplan)',
        desc: 'Quy hoạch nhiều nhà kho, tuyến cáp quang, camera & cảm biến ELV',
        keywords: 'site masterplan tong mat bang khu kho elv',
        icon: Globe2,
        accent: 'bg-sky-500/15 text-sky-400',
        run: () => enterSiteMasterplan(),
      },
      {
        id: 'fov',
        group: 'Phân tích Kỹ thuật 3D',
        title: 'Phân tích Camera CCTV & Điểm mù 3D',
        desc: 'Tính vùng nhìn thấy, điểm mù, chuẩn IEC PPM & xem góc ống kính POV',
        keywords: 'camera cctv fov diem mu pov blind spot',
        icon: Camera,
        accent: 'bg-emerald-500/15 text-emerald-400',
        run: () => setEngineeringModalOpen(true, 'fov'),
      },
      {
        id: 'clash',
        group: 'Phân tích Kỹ thuật 3D',
        title: 'Kiểm tra Xung đột 3D (Clash Detection)',
        desc: 'Phát hiện máng cáp va chạm dầm/cột/cửa/trần & tự động nâng hạ né',
        keywords: 'clash xung dot va cham 3d mang cap dam cot',
        icon: ShieldAlert,
        accent: 'bg-rose-500/15 text-rose-400',
        run: () => setEngineeringModalOpen(true, 'clash'),
      },
      {
        id: 'topology',
        group: 'Phân tích Kỹ thuật 3D',
        title: 'Sơ đồ nguyên lý (SLD) & Quỹ PoE / Quang',
        desc: 'Tự sinh sơ đồ tủ điện, sơ đồ mạng, tính suy hao dB & cảnh báo UTP > 90m',
        keywords: 'sld topology so do nguyen ly poe quang utp',
        icon: Network,
        accent: 'bg-sky-500/15 text-sky-400',
        run: () => setEngineeringModalOpen(true, 'topology'),
      },
      {
        id: 'electrical',
        group: 'Phân tích Kỹ thuật 3D',
        title: 'Tủ điện phân phối (TĐ.PP) & UPS 1+1',
        desc: 'Cân pha 3 pha, tải UPS song song, bảng cáp & nghiệm thu B1–B14',
        keywords: 'tu dien ups tdpp can pha nguon',
        icon: Zap,
        accent: 'bg-amber-500/15 text-amber-400',
        run: () => setElectricalModalOpen(true),
      },
      {
        id: 'diff',
        group: 'Phân tích Kỹ thuật 3D',
        title: 'So sánh Phiên bản & Phát sinh (BOQ Delta)',
        desc: 'Đối chiếu Hiện trạng ↔ Thiết kế ↔ Hoàn công & xuất bảng phát sinh',
        keywords: 'diff so sanh phat sinh variation order boq delta',
        icon: GitCompare,
        accent: 'bg-amber-500/15 text-amber-400',
        run: () => setEngineeringModalOpen(true, 'diff'),
      },
      {
        id: 'enterprise',
        group: 'Quản trị & Hồ sơ',
        title: 'Quản trị Triển khai (Enterprise Suite)',
        desc: 'Thiết bị/IP, Tủ Rack 42U, Cáp quang & ODF, CO/CQ, Gantt, Kho dụng cụ',
        keywords: 'enterprise rack 42u odf ip vlan cocq gantt dung cu ban giao',
        icon: Briefcase,
        accent: 'bg-brand-500/15 text-brand-400',
        run: () => setEnterpriseModalOpen(true),
      },
      {
        id: 'company-dossiers',
        group: 'Quản trị & Hồ sơ',
        title: 'Hồ sơ Pháp lý, Nghiệm thu & Bàn giao (40+ mẫu)',
        desc: 'Xuất Word/PDF 34 biên bản NT, Bộ 8 hồ sơ bàn giao, HDVH DigiCam/Barie, Cam kết & Giấy giới thiệu',
        keywords: 'ho so phap ly nghiem thu ban giao bien ban hdvh digicam barie cam ket giay gioi thieu x265 bchh word doc',
        icon: FileCheck2,
        accent: 'bg-emerald-500/15 text-emerald-400',
        run: () => setCompanyOpsModalOpen(true, 'dossiers'),
      },
      {
        id: 'anat-bid',
        group: 'Quản trị & Hồ sơ',
        title: 'Giám định ANAT BTL86 & Hồ sơ Thầu (TC_13)',
        desc: 'Phiếu KT giám định, DS Serial, Giải trình BTL86, Bảng đáp ứng thông số TC_13-2 & Bảo hành',
        keywords: 'anat btl86 giam dinh phieu kiem tra serial giai trinh tc13 dau thau bao hanh bptc',
        icon: ShieldCheck,
        accent: 'bg-teal-500/15 text-teal-400',
        run: () => setCompanyOpsModalOpen(true, 'anat_bid'),
      },
      {
        id: 'camera-lan',
        group: 'Quản trị & Hồ sơ',
        title: 'Camera LAN, SADP CSV, Map JSON & MyToolCamera',
        desc: 'Nạp/Xuất SADP CSV, Map_Localticon JSON (2D/3D), Quy hoạch IP/OSD/RTSP & Cầu nối MyToolCamera',
        keywords: 'camera lan sadp csv mytoolcamera map localticon json ip osd rtsp onvif',
        icon: Radio,
        accent: 'bg-sky-500/15 text-sky-400',
        run: () => setCompanyOpsModalOpen(true, 'camera_lan'),
      },
      {
        id: 'fiber-trench',
        group: 'Quản trị & Hồ sơ',
        title: 'Hàn nối Cáp quang (TIA-598) & Tuyến cáp HDPE',
        desc: 'Ma trận 12 màu sợi quang (HanCap), đo suy hao OTDR & bảng chi tiết đào rãnh, ống HDPE, hố ga',
        keywords: 'han cap quang tia 598 otdr tuyen cap hdpe ho ga cot k899',
        icon: Cable,
        accent: 'bg-amber-500/15 text-amber-400',
        run: () => setCompanyOpsModalOpen(true, 'fiber_trench'),
      },
      {
        id: 'field-reports',
        group: 'Quản trị & Hồ sơ',
        title: 'Chấm công, Báo cáo Tuần có ảnh & Biển số xe ANPR',
        desc: 'Chấm công công trường (.xlsx), Báo cáo Ngày/Tuần nhúng ảnh (.doc) & Vé tháng biển số xe',
        keywords: 'cham cong bao cao tuan ngay anh hien truong bien so xe ve thang anpr spm',
        icon: ClipboardList,
        accent: 'bg-violet-500/15 text-violet-400',
        run: () => setCompanyOpsModalOpen(true, 'field_reports'),
      },
      {
        id: 'bom',
        group: 'Quản trị & Hồ sơ',
        title: 'Bảng Khối lượng Vật tư (BOM)',
        desc: 'Tính định mức, hao hụt vật tư & xuất Excel / CSV / In',
        keywords: 'bom vat tu boq excel du toan',
        icon: Package,
        accent: 'bg-emerald-500/15 text-emerald-400',
        run: () => setMaterialTakeoffModalOpen(true),
      },
      {
        id: 'qr',
        group: 'Quản trị & Hồ sơ',
        title: 'In Tem QR & Quét Nghiệm thu Hiện trường',
        desc: 'In tem nhãn thiết bị/ODF hàng loạt và quét QR cập nhật Serial/MAC',
        keywords: 'qr tem nhan quet barcode nghiem thu serial mac',
        icon: QrCode,
        accent: 'bg-sky-500/15 text-sky-400',
        run: () => setEngineeringModalOpen(true, 'qr'),
      },
      {
        id: 'dossier',
        group: 'Quản trị & Hồ sơ',
        title: 'Xuất Hồ sơ PDF, OpenBIM .IFC, .GLB & .USDZ',
        desc: 'Tạo hồ sơ báo giá PDF có thương hiệu, mặt cắt đứng & file 3D/BIM',
        keywords: 'pdf ho so ifc glb usdz dxf xuat export',
        icon: FileText,
        accent: 'bg-violet-500/15 text-violet-400',
        run: () => setEngineeringModalOpen(true, 'dossier'),
      },
      {
        id: 'portal',
        group: 'Quản trị & Hồ sơ',
        title: 'Cổng Chủ đầu tư & Phê duyệt E-Sign',
        desc: 'Trình chiếu góc nhìn 3D, nhận bình luận & xác nhận phê duyệt phương án',
        keywords: 'portal chu dau tu binh luan phe duyet esign share',
        icon: MessageSquare,
        accent: 'bg-emerald-500/15 text-emerald-400',
        run: () => onOpenPortal(),
      },
    ],
    [
      enterSiteMasterplan,
      onOpenPortal,
      setCopilotOpen,
      setElectricalModalOpen,
      setEngineeringModalOpen,
      setEnterpriseModalOpen,
      setCompanyOpsModalOpen,
      setFloorplanImportModalOpen,
      setImportModelModalOpen,
      setMaterialTakeoffModalOpen,
      setScanModalOpen,
      setVoiceModalOpen,
    ]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.desc.toLowerCase().includes(q) ||
        i.keywords.includes(q)
    );
  }, [items, query]);

  const groups: Array<HubItem['group']> = [
    'Thiết kế & Khảo sát',
    'Phân tích Kỹ thuật 3D',
    'Quản trị & Hồ sơ',
  ];

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-[8vh] p-3 kubo-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trung tâm Công cụ Kubo"
        className="w-full max-w-2xl max-h-[80dvh] rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float flex flex-col overflow-hidden kubo-pop-in"
      >
        {/* Search Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center gap-3">
          <Search className="w-4.5 h-4.5 text-ink-muted shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filtered.length > 0) {
                filtered[0].run();
                onClose();
              }
            }}
            placeholder="Tìm nhanh tính năng... (VD: camera, xung đột, pdf, qr, tủ điện, ai)"
            className="flex-1 bg-transparent text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-surface-elevated border border-surface-border text-[10px] font-mono text-ink-muted">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Categorized Clean Cards */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-muted">
              Không tìm thấy công cụ phù hợp với "{query}".
            </div>
          ) : (
            groups.map((grp) => {
              const groupItems = filtered.filter((x) => x.group === grp);
              if (groupItems.length === 0) return null;
              return (
                <div key={grp} className="space-y-2">
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    {grp}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {groupItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            item.run();
                            onClose();
                          }}
                          className="p-3 rounded-xl border border-surface-border bg-surface-elevated/45 hover:bg-surface-elevated hover:border-brand-500/45 text-left flex items-start gap-3 transition-all duration-150 active:scale-[0.99] cursor-pointer group"
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.accent}`}
                          >
                            <Icon className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-ink-primary group-hover:text-brand-400 transition-colors">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-ink-muted leading-snug mt-0.5 line-clamp-2">
                              {item.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
