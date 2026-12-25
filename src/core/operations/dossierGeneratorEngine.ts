import * as XLSX from '@e965/xlsx';
import type {
  AcceptanceDocPhase,
  AcceptanceDocumentRecord,
  EnterpriseOperationsData,
  InspectionEquipmentRecord,
  KuboProject,
  SitePersonnelRecord,
  WeeklyReportRecord,
} from '../schema/kuboSchema';
import { collectProjectAssets } from '../enterprise/enterpriseEngine';
import { calculateFloorsBOQ } from '../boq/boqEngine';
import { calculateSiteBOQ } from '../site/siteInfraCatalog';

export const ACCEPTANCE_PHASE_LABELS: Record<AcceptanceDocPhase, string> = {
  khoi_cong: 'I. Pháp lý & Khởi công',
  vat_lieu: 'II. Thí nghiệm & Vật liệu đầu vào',
  nghiem_thu_cv: 'III. Nghiệm thu công việc & Thiết bị',
  chay_thu_ban_giao: 'IV. Chạy thử, Bàn giao & Khối lượng',
  nhat_ky_hoan_cong: 'V. Nhật ký, Hoàn công & Tổng thể',
  dao_tao_hdvh: 'VI. Đào tạo, Lý lịch & Hướng dẫn vận hành',
  nhan_su_an_ninh: 'VII. Nhân sự & An ninh vào đơn vị',
};

export const ACCEPTANCE_STATUS_LABELS: Record<AcceptanceDocumentRecord['status'], string> = {
  pending: 'Chưa lập',
  drafted: 'Đã dự thảo',
  signed: 'Đã ký đủ',
  handed_over: 'Đã bàn giao',
};

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDateVn(dateStr?: string): string {
  if (!dateStr) {
    const now = new Date();
    return `ngày ${String(now.getDate()).padStart(2, '0')} tháng ${String(now.getMonth() + 1).padStart(2, '0')} năm ${now.getFullYear()}`;
  }
  const iso = dateStr.trim();
  const mIso = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (mIso) {
    return `ngày ${mIso[3]} tháng ${mIso[2]} năm ${mIso[1]}`;
  }
  const mVn = iso.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (mVn) {
    return `ngày ${mVn[1].padStart(2, '0')} tháng ${mVn[2].padStart(2, '0')} năm ${mVn[3]}`;
  }
  return iso;
}

function fmtVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

export function createDefaultAcceptanceDocs(
  enterprise: EnterpriseOperationsData
): AcceptanceDocumentRecord[] {
  const unit = enterprise.siteUnitCode || 'ĐV-01';
  const baseDate = enterprise.contractStartDate || new Date().toISOString().slice(0, 10);
  const inv = enterprise.investorName || 'Đại diện Chủ đầu tư / Ban QLDA';
  const des = enterprise.designOrgName || 'Đại diện Tư vấn thiết kế';
  const sup = enterprise.supervisorOrgName || 'Trưởng đoàn Tư vấn giám sát';
  const con = enterprise.contractorName || 'Đại diện Nhà thầu thi công';

  const defs: Array<{
    code: string;
    phase: AcceptanceDocPhase;
    title: string;
    copies: number;
    templateKey: string;
    signers: [boolean, boolean, boolean, boolean];
    note?: string;
  }> = [
    { code: '01', phase: 'khoi_cong', title: `Biên bản kiểm tra điều kiện khởi công (${unit})`, copies: 6, templateKey: 'bb_khoi_cong', signers: [true, false, true, true] },
    { code: '02', phase: 'khoi_cong', title: `Thông báo khởi công công trình (${unit})`, copies: 3, templateKey: 'tb_khoi_cong', signers: [true, false, false, true], note: 'Gửi chỉ huy đơn vị & chính quyền địa phương' },
    { code: '03', phase: 'khoi_cong', title: `Biên bản bàn giao mặt bằng thi công (${unit})`, copies: 6, templateKey: 'bb_ban_giao_mat_bang', signers: [true, true, true, true] },
    { code: '04', phase: 'khoi_cong', title: `Biên bản kiểm tra năng lực nhà thầu (${unit})`, copies: 6, templateKey: 'bb_nang_luc_nha_thau', signers: [false, false, true, true] },
    { code: '05', phase: 'khoi_cong', title: `Biên bản xử lý kỹ thuật hiện trường (${unit})`, copies: 6, templateKey: 'bb_xu_ly_ky_thuat', signers: [true, true, true, true] },
    { code: '06', phase: 'vat_lieu', title: `Tờ trình phê duyệt phòng thí nghiệm đợt 1`, copies: 4, templateKey: 'tt_phong_thi_nghiem', signers: [true, false, true, true] },
    { code: '07', phase: 'vat_lieu', title: `Biên bản kiểm tra phòng thí nghiệm đợt 1`, copies: 6, templateKey: 'bb_kt_phong_thi_nghiem', signers: [false, false, true, true] },
    { code: '10', phase: 'vat_lieu', title: `Biên bản lấy mẫu vật liệu thí nghiệm đầu vào`, copies: 6, templateKey: 'bb_lay_mau_vat_lieu', signers: [false, false, true, true] },
    { code: '11', phase: 'vat_lieu', title: `Biên bản nghiệm thu vật liệu đầu vào (Cáp quang, ống HDPE, tủ, phụ kiện)`, copies: 6, templateKey: 'bb_nt_vat_lieu', signers: [true, false, true, true] },
    { code: '14', phase: 'nghiem_thu_cv', title: `NTCV 01 — Đào rãnh, đặt ống HDPE, xây hố ga, móng cột camera`, copies: 6, templateKey: 'bb_ntcv', signers: [false, false, true, true] },
    { code: '15', phase: 'nghiem_thu_cv', title: `NTCV 02 — Kéo rải cáp quang, cáp nguồn, máng cáp & lắp đặt cột`, copies: 6, templateKey: 'bb_ntcv', signers: [false, false, true, true] },
    { code: '16', phase: 'nghiem_thu_cv', title: `NTCV 03 — Lắp đặt tủ điện TĐ.PP, UPS 1+1, sàn nâng & hệ thống tiếp địa`, copies: 6, templateKey: 'bb_ntcv', signers: [false, false, true, true] },
    { code: '17', phase: 'nghiem_thu_cv', title: `NTCV 04 — Hàn nối cáp quang ODF, đấu nối tủ Rack 42U & đo OTDR`, copies: 6, templateKey: 'bb_ntcv', signers: [false, false, true, true] },
    { code: '18', phase: 'nghiem_thu_cv', title: `Biên bản nghiệm thu thiết bị chính & phần mềm (${unit})`, copies: 6, templateKey: 'bb_nt_thiet_bi_chinh', signers: [true, false, true, true] },
    { code: '19', phase: 'nghiem_thu_cv', title: `NTCV 05 — Cấu hình IP/VLAN, Camera AI, Cảm biến môi trường & Barie ANPR`, copies: 6, templateKey: 'bb_ntcv', signers: [false, false, true, true] },
    { code: '20', phase: 'chay_thu_ban_giao', title: `Biên bản nghiệm thu lắp đặt tĩnh hệ thống (${unit})`, copies: 6, templateKey: 'bb_lap_dat_tinh', signers: [true, false, true, true] },
    { code: '21', phase: 'chay_thu_ban_giao', title: `Biên bản nghiệm thu chạy thử có tải liên động 72h (${unit})`, copies: 6, templateKey: 'bb_chay_thu_co_tai', signers: [true, false, true, true] },
    { code: '22', phase: 'chay_thu_ban_giao', title: `Biên bản nghiệm thu huấn luyện, đào tạo vận hành (${unit})`, copies: 6, templateKey: 'bb_huan_luyen_dao_tao', signers: [true, false, true, true] },
    { code: '23', phase: 'chay_thu_ban_giao', title: `Biên bản nghiệm thu, bàn giao đưa công trình vào sử dụng (${unit})`, copies: 6, templateKey: 'bb_ban_giao_su_dung', signers: [true, true, true, true] },
    { code: '24', phase: 'chay_thu_ban_giao', title: `Biên bản nghiệm thu khối lượng hoàn thành & Phụ lục khối lượng`, copies: 6, templateKey: 'bb_khoi_luong_hoan_thanh', signers: [true, false, true, true] },
    { code: '27', phase: 'nhat_ky_hoan_cong', title: `Nhật ký An toàn lao động & Vệ sinh công trường (${unit})`, copies: 2, templateKey: 'nhat_ky_atld', signers: [false, false, true, true] },
    { code: '28', phase: 'nhat_ky_hoan_cong', title: `Nhật ký thi công xây dựng công trình tổng hợp (${unit})`, copies: 2, templateKey: 'nhat_ky_thi_cong', signers: [false, false, true, true] },
    { code: '31', phase: 'nhat_ky_hoan_cong', title: `Tờ ký xác nhận Bản vẽ hoàn công & Biện pháp tổ chức thi công`, copies: 4, templateKey: 'to_ky_hoan_cong', signers: [true, true, true, true] },
    { code: '33', phase: 'nhat_ky_hoan_cong', title: `Biên bản nghiệm thu tổng thể hợp đồng (${unit})`, copies: 6, templateKey: 'bb_nt_tong_the', signers: [true, true, true, true] },
    { code: '34', phase: 'nhat_ky_hoan_cong', title: `Báo cáo hoàn thành thi công công trình (${unit})`, copies: 4, templateKey: 'bc_hoan_thanh_thi_cong', signers: [true, false, true, true] },
    // Bộ 8 hồ sơ bàn giao & Hướng dẫn vận hành chuẩn X265 / K894 / K899
    { code: '35', phase: 'dao_tao_hdvh', title: `Hướng dẫn vận hành DIGICAM — Vai trò Chỉ huy (${unit})`, copies: 2, templateKey: 'hdvh_digicam_chihuy', signers: [false, false, false, true] },
    { code: '36', phase: 'dao_tao_hdvh', title: `Hướng dẫn vận hành DIGICAM — Đội Vệ binh trực ca (${unit})`, copies: 2, templateKey: 'hdvh_digicam_vebinh', signers: [false, false, false, true] },
    { code: '37', phase: 'dao_tao_hdvh', title: `Hướng dẫn vận hành Kiểm soát xe ra vào (ANPR/SPM) — Quản lý`, copies: 2, templateKey: 'hdvh_xe_quanly', signers: [false, false, false, true] },
    { code: '38', phase: 'dao_tao_hdvh', title: `Hướng dẫn vận hành Trực bốt gác & Xử lý Barie khi mất điện`, copies: 2, templateKey: 'hdvh_xe_botgac_barie', signers: [false, false, false, true] },
    { code: '39', phase: 'dao_tao_hdvh', title: `Hướng dẫn vận hành iVMS / HikCentral — Chủ nhiệm (${unit})`, copies: 2, templateKey: 'hdvh_ivms', signers: [false, false, false, true] },
    { code: '40', phase: 'dao_tao_hdvh', title: `Biên bản bàn giao thiết bị, tài liệu & tài khoản đăng nhập`, copies: 4, templateKey: 'bb_ban_giao_thiet_bi_tk', signers: [true, false, false, true] },
    { code: '41', phase: 'dao_tao_hdvh', title: `Biên bản hướng dẫn vận hành & Danh sách ký (Chỉ huy / Vệ binh)`, copies: 4, templateKey: 'bb_huong_dan_ds_ky', signers: [true, false, false, true] },
    { code: '42', phase: 'dao_tao_hdvh', title: `Biên bản bàn giao chìa khóa tủ Rack, tủ điện & phòng máy`, copies: 4, templateKey: 'bb_ban_giao_chia_khoa', signers: [true, false, false, true] },
    { code: '43', phase: 'dao_tao_hdvh', title: `Lý lịch thiết bị hệ thống Camera & Hạ tầng ELV (${unit})`, copies: 2, templateKey: 'ly_lich_thiet_bi', signers: [true, false, false, true] },
    { code: '44', phase: 'dao_tao_hdvh', title: `Bộ câu hỏi, Phiếu test thực hành & Kế hoạch đánh giá năng lực`, copies: 2, templateKey: 'bo_test_thuc_hanh', signers: [true, false, false, true] },
    // Hồ sơ Nhân sự & An ninh vào đơn vị (BCHH / Lữ 86 / K61)
    { code: 'NS-01', phase: 'nhan_su_an_ninh', title: `Giấy giới thiệu cán bộ, kỹ thuật viên vào đơn vị làm việc`, copies: 2, templateKey: 'giay_gioi_thieu', signers: [false, false, false, true] },
    { code: 'NS-02', phase: 'nhan_su_an_ninh', title: `Công văn cam kết quản lý lao động, an ninh & ATLĐ tại đơn vị`, copies: 2, templateKey: 'cong_van_cam_ket', signers: [false, false, false, true] },
    { code: 'NS-03', phase: 'nhan_su_an_ninh', title: `Bản cam kết cá nhân bảo mật & ATLĐ (Từng nhân sự kèm CCCD)`, copies: 1, templateKey: 'ban_cam_ket_ca_nhan', signers: [false, false, false, true] },
    { code: 'NS-04', phase: 'nhan_su_an_ninh', title: `Giấy xin xác nhận nhân thân kỹ thuật viên thi công`, copies: 1, templateKey: 'giay_xac_nhan_nhan_than', signers: [false, false, false, true] },
    { code: 'NS-05', phase: 'nhan_su_an_ninh', title: `Danh sách nhân sự & phương tiện triển khai vào đơn vị (${unit})`, copies: 2, templateKey: 'danh_sach_trien_khai', signers: [false, false, false, true] },
  ];

  return defs.map((d) => ({
    id: `doc-${d.code.toLowerCase()}`,
    code: d.code,
    phase: d.phase,
    title: d.title,
    docNumber: `${d.code}/${unit}/${new Date().getFullYear()}`,
    signDate: baseDate,
    signTime: '08h30 – 11h00',
    copiesCount: d.copies,
    investorSigner: d.signers[0] ? inv : '',
    designSigner: d.signers[1] ? des : '',
    supervisorSigner: d.signers[2] ? sup : '',
    contractorSigner: d.signers[3] ? con : '',
    status: 'pending',
    templateKey: d.templateKey,
    note: d.note,
  }));
}

function wrapAdminDocumentHtml(params: {
  companyName: string;
  docNumber?: string;
  locationAndDate: string;
  title: string;
  subtitle?: string;
  bodyHtml: string;
  landscape?: boolean;
  signatures?: Array<{ title: string; subtitle?: string; name?: string }>;
}): string {
  const sigs = params.signatures ?? [
    { title: 'ĐẠI DIỆN ĐƠN VỊ SỬ DỤNG / CHỦ ĐẦU TƯ', subtitle: '(Ký, ghi rõ họ tên và đóng dấu)' },
    { title: 'ĐẠI DIỆN NHÀ THẦU THI CÔNG', subtitle: '(Ký, ghi rõ họ tên và đóng dấu)' },
  ];
  const sigCols = sigs
    .map(
      (s) => `
      <td style="width:${Math.floor(100 / sigs.length)}%;text-align:center;vertical-align:top;padding:8px 6px;border:none;">
        <div style="font-weight:700;font-size:11pt;text-transform:uppercase;">${esc(s.title)}</div>
        <div style="font-style:italic;font-size:10pt;margin-top:2px;">${esc(s.subtitle ?? '(Ký, ghi rõ họ tên)')}</div>
        <div style="height:68px;"></div>
        <div style="font-weight:700;font-size:11pt;">${esc(s.name ?? '')}</div>
      </td>`
    )
    .join('');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40" lang="vi">
<head>
<meta charset="utf-8" />
<title>${esc(params.title)}</title>
<style>
  @page {
    size: ${params.landscape ? 'A4 landscape' : 'A4 portrait'};
    margin: 18mm 16mm 18mm 22mm;
  }
  body {
    font-family: "Times New Roman", Times, serif;
    font-size: 12pt;
    line-height: 1.42;
    color: #111827;
    margin: 0;
    padding: 18px 24px;
    background: #ffffff;
  }
  table.letterhead { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  table.letterhead td { border: none; vertical-align: top; text-align: center; padding: 2px 6px; }
  .org-name { font-weight: 700; font-size: 11pt; text-transform: uppercase; }
  .motto-top { font-weight: 700; font-size: 11pt; text-transform: uppercase; }
  .motto-sub { font-weight: 700; font-size: 11.5pt; }
  .sep-line { width: 130px; border-top: 1px solid #111; margin: 4px auto; }
  .date-line { text-align: right; font-style: italic; font-size: 11.5pt; margin: 6px 0 12px 0; }
  h1.doc-title { text-align: center; font-size: 14.5pt; font-weight: 700; text-transform: uppercase; margin: 8px 0 4px 0; }
  .doc-subtitle { text-align: center; font-style: italic; font-size: 11.5pt; margin-bottom: 12px; color: #374151; }
  h2 { font-size: 12.5pt; font-weight: 700; margin: 12px 0 6px 0; }
  p { margin: 4px 0; text-align: justify; }
  ul, ol { margin: 4px 0 8px 20px; }
  li { margin: 2px 0; }
  table.grid { width: 100%; border-collapse: collapse; margin: 8px 0 12px 0; font-size: 10.5pt; }
  table.grid th, table.grid td { border: 1px solid #374151; padding: 5px 6px; vertical-align: top; }
  table.grid th { background: #f1f5f9; font-weight: 700; text-align: center; }
  .center { text-align: center; }
  .right { text-align: right; }
  .bold { font-weight: 700; }
  .muted { color: #4b5563; font-size: 10pt; }
  .box-note { border: 1px dashed #64748b; padding: 8px 10px; background: #f8fafc; margin: 8px 0; font-size: 10.5pt; }
  .page-break { page-break-before: always; }
  .cccd-box { border: 1px dashed #64748b; height: 110px; display: flex; align-items: center; justify-content: center; color: #64748b; font-style: italic; font-size: 10pt; }
  @media print {
    body { padding: 0; }
    .no-print { display: none !important; }
  }
</style>
</head>
<body>
  <table class="letterhead">
    <tr>
      <td style="width:46%;">
        <div class="org-name">${esc(params.companyName)}</div>
        <div class="sep-line"></div>
        ${params.docNumber ? `<div style="font-size:10.5pt;margin-top:3px;">Số: ${esc(params.docNumber)}</div>` : ''}
      </td>
      <td style="width:54%;">
        <div class="motto-top">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div class="motto-sub">Độc lập – Tự do – Hạnh phúc</div>
        <div class="sep-line"></div>
      </td>
    </tr>
  </table>
  <div class="date-line">${esc(params.locationAndDate)}</div>
  <h1 class="doc-title">${esc(params.title)}</h1>
  ${params.subtitle ? `<div class="doc-subtitle">${esc(params.subtitle)}</div>` : ''}
  ${params.bodyHtml}
  <table style="width:100%;border-collapse:collapse;margin-top:18px;page-break-inside:avoid;">
    <tr>${sigCols}</tr>
  </table>
</body>
</html>`;
}

function buildProjectMetaBlock(project: KuboProject, enterprise: EnterpriseOperationsData): string {
  return `
  <p><b>Dự án / Chương trình:</b> ${esc(enterprise.programName || project.name)}</p>
  <p><b>Gói thầu:</b> ${esc(enterprise.packageName || `Triển khai hệ thống tại ${enterprise.siteUnitCode}`)}</p>
  <p><b>Hợp đồng số:</b> ${esc(enterprise.contractCode)} — <b>Đơn vị sử dụng:</b> ${esc(enterprise.siteUnitCode)} (${esc(project.clientName || enterprise.investorName || 'Chủ đầu tư')})</p>
  <p><b>Địa điểm thực hiện:</b> ${esc(project.address || enterprise.siteUnitCode)}</p>`;
}

export function buildCompanyDossierHtml(
  doc: AcceptanceDocumentRecord,
  project: KuboProject,
  enterprise: EnterpriseOperationsData,
  options?: { selectedPerson?: SitePersonnelRecord }
): string {
  const company = enterprise.contractorName || 'CÔNG TY CỔ PHẦN ĐẦU TƯ CÔNG NGHỆ VÀ THƯƠNG MẠI TOÀN CẦU';
  const assets = collectProjectAssets(project);
  const personnel = enterprise.personnel ?? [];
  const keys = enterprise.keyHandovers ?? [];
  const creds = enterprise.systemCredentials ?? [];
  const licenses = enterprise.licenses ?? [];
  const siteBoq = project.site ? calculateSiteBOQ(project.site) : null;
  const floorBoq = calculateFloorsBOQ(project.floors, project.materials);
  const locDate = `${project.address ? project.address.split(',').slice(-1)[0].trim() : 'Việt Nam'}, ${fmtDateVn(doc.signDate)}`;

  const sigs: Array<{ title: string; subtitle?: string; name?: string }> = [];
  if (doc.investorSigner) sigs.push({ title: 'CHỦ ĐẦU TƯ / ĐƠN VỊ SỬ DỤNG', name: doc.investorSigner });
  if (doc.designSigner) sigs.push({ title: 'TƯ VẤN THIẾT KẾ', name: doc.designSigner });
  if (doc.supervisorSigner) sigs.push({ title: 'TƯ VẤN GIÁM SÁT', name: doc.supervisorSigner });
  if (doc.contractorSigner || sigs.length === 0) {
    sigs.push({ title: 'NHÀ THẦU THI CÔNG', name: doc.contractorSigner || company });
  }

  const key = doc.templateKey;

  // 1. Bàn giao chìa khóa (Mẫu 42)
  if (key === 'bb_ban_giao_chia_khoa') {
    const rows = (keys.length ? keys : [
      { id: 'k1', cabinetCode: 'RACK-42U', location: 'Phòng máy chủ', keyCount: 2, handedOverTo: '[BỔ SUNG]', status: 'pending' as const },
      { id: 'k2', cabinetCode: 'TĐ.PP', location: 'Phòng nguồn / UPS', keyCount: 2, handedOverTo: '[BỔ SUNG]', status: 'pending' as const },
    ])
      .map(
        (k, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="bold">${esc(k.cabinetCode)}</td>
          <td>${esc(k.location)}</td>
          <td class="center">${k.keyCount}</td>
          <td>${esc(k.handedOverTo || '[BỔ SUNG]')}</td>
          <td class="center">${k.status === 'handed_over' ? 'Đã bàn giao' : 'Bàn giao mới'}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: 'BIÊN BẢN BÀN GIAO CHÌA KHÓA TỦ THIẾT BỊ & PHÒNG MÁY',
      subtitle: `Mã hồ sơ ${doc.code} — Đơn vị ${enterprise.siteUnitCode}`,
      signatures: sigs,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Căn cứ bàn giao</h2>
        <p>- Căn cứ Hợp đồng số ${esc(enterprise.contractCode)} và tình hình hoàn thành lắp đặt thực tế tại đơn vị ${esc(enterprise.siteUnitCode)}.</p>
        <h2>2. Danh mục chìa khóa bàn giao</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Mã tủ / Phòng</th><th>Vị trí lắp đặt</th><th>Số lượng chìa</th><th>Người tiếp nhận</th><th>Tình trạng</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p>Hai bên đã kiểm tra đóng/mở thực tế toàn bộ ổ khóa, hoạt động bình thường. Bên nhận chịu trách nhiệm quản lý, bảo quản và bàn giao giữa các ca trực theo quy định của đơn vị.</p>
      `,
    });
  }

  // 2. Bàn giao thiết bị, tài liệu & tài khoản (Mẫu 40)
  if (key === 'bb_ban_giao_thiet_bi_tk' || key === 'bb_nt_thiet_bi_chinh') {
    const assetRows = (assets.length ? assets : [])
      .map(
        (a, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(a.code)}</td>
          <td>${esc(a.name)}</td>
          <td>${esc(a.deployment.model || a.deviceTypeLabel)}</td>
          <td>${esc(a.deployment.serialNumber || '[BỔ SUNG]')}</td>
          <td>${esc(a.deployment.ipAddress || '—')}</td>
          <td>${esc(a.locationLabel)}</td>
        </tr>`
      )
      .join('');

    const credRows = creds
      .map(
        (c, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="bold">${esc(c.systemName)}</td>
          <td>${esc(c.ipOrUrl)}</td>
          <td>${esc(c.username)}</td>
          <td>${esc(c.roleNote || 'Quản trị / Vận hành')}</td>
          <td><i>[Bàn giao phong bì niêm phong]</i></td>
        </tr>`
      )
      .join('');

    const licRows = licenses
      .map(
        (l, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(l.productName)}</td>
          <td>${esc(l.sku)}</td>
          <td class="center">${l.channelCount}</td>
          <td>${esc(l.unitLocation)}</td>
        </tr>`
      )
      .join('');

    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: key === 'bb_nt_thiet_bi_chinh'
        ? 'BIÊN BẢN NGHIỆM THU THIẾT BỊ CHÍNH & PHẦN MỀM'
        : 'BIÊN BẢN BÀN GIAO THIẾT BỊ, TÀI LIỆU & TÀI KHOẢN HỆ THỐNG',
      subtitle: `Mã hồ sơ ${doc.code} — ${enterprise.siteUnitCode}`,
      signatures: sigs,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Danh mục thiết bị bàn giao (${assets.length} thiết bị)</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Mã TB</th><th>Tên thiết bị</th><th>Model / Loại</th><th>Số Serial</th><th>Địa chỉ IP</th><th>Vị trí lắp đặt</th></tr></thead>
          <tbody>${assetRows || '<tr><td colspan="7" class="center muted">Chưa có thiết bị trên bản vẽ — vui lòng đồng bộ từ 2D/3D</td></tr>'}</tbody>
        </table>
        <h2>2. Bản quyền phần mềm (${licenses.length} mục)</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Tên phần mềm</th><th>Mã SKU</th><th>Số kênh</th><th>Đơn vị kích hoạt</th></tr></thead>
          <tbody>${licRows || '<tr><td colspan="5" class="center muted">Không có license phần mềm bổ sung</td></tr>'}</tbody>
        </table>
        <h2>3. Tài khoản đăng nhập & khuyến nghị bảo mật</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Hệ thống</th><th>Địa chỉ truy cập</th><th>Tên đăng nhập</th><th>Vai trò</th><th>Mật khẩu</th></tr></thead>
          <tbody>${credRows || '<tr><td colspan="6" class="center muted">Tài khoản được bàn giao riêng theo phụ lục bảo mật</td></tr>'}</tbody>
        </table>
        <div class="box-note"><b>Lưu ý bảo mật:</b> Sau khi tiếp nhận, đơn vị sử dụng cần đổi mật khẩu quản trị lần đầu và lưu giữ theo chế độ tài liệu mật của đơn vị.</div>
      `,
    });
  }

  // 3. Lý lịch thiết bị hệ thống Camera & ELV (Mẫu 42/43)
  if (key === 'ly_lich_thiet_bi') {
    const rows = assets
      .map(
        (a, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="bold">${esc(a.code)}</td>
          <td>${esc(a.name)}</td>
          <td>${esc(a.deployment.manufacturer || '—')} / ${esc(a.deployment.model || a.deviceTypeLabel)}</td>
          <td>${esc(a.deployment.serialNumber || '—')}</td>
          <td>${esc(a.deployment.macAddress || '—')}</td>
          <td>${esc(a.deployment.ipAddress || '—')}</td>
          <td>${esc(a.locationLabel)}</td>
          <td class="center">${esc(a.deployment.installedAt || doc.signDate)}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: `LÝ LỊCH THIẾT BỊ HỆ THỐNG CAMERA & HẠ TẦNG ELV — ${enterprise.siteUnitCode}`,
      subtitle: 'Hồ sơ quản lý tài sản kỹ thuật bàn giao cho đơn vị sử dụng',
      landscape: true,
      signatures: sigs,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Mã TB</th><th>Tên thiết bị</th><th>Hãng / Model</th><th>Serial</th><th>MAC</th><th>IP</th><th>Vị trí / Cột</th><th>Ngày lắp</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="9" class="center muted">Chưa có dữ liệu thiết bị</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  // 4. Hướng dẫn vận hành theo vai trò (35-39)
  if (key.startsWith('hdvh_')) {
    const manualMap: Record<string, { role: string; steps: string[] }> = {
      hdvh_digicam_chihuy: {
        role: 'CHỈ HUY ĐƠN VỊ — PHẦN MỀM GIÁM SÁT DIGICAM',
        steps: [
          'Đăng nhập phần mềm DigiCam bằng tài khoản Chỉ huy trên máy trạm điều hành (mạng LAN nội bộ).',
          'Mở tab Bản đồ số (Map) để giám sát trạng thái trực tuyến toàn bộ các cột Camera và kho vật tư.',
          'Xem trực tiếp đa khung hình (4/9/16/36 kênh), phóng to toàn màn hình khi có cảnh báo đột nhập.',
          'Tra cứu & trích xuất video xem lại (Playback) theo khung giờ, cột camera hoặc sự kiện AI (vượt rào, xâm nhập vùng cấm).',
          'Kiểm tra nhật ký cảnh báo ca trực của Đội Vệ binh và xuất báo cáo tổng hợp định kỳ.',
        ],
      },
      hdvh_digicam_vebinh: {
        role: 'ĐỘI VỆ BINH TRỰC CA — PHẦN MỀM DIGICAM',
        steps: [
          'Giao nhận ca trực: kiểm tra đủ hình ảnh tất cả kênh camera trên màn hình ghép Video Wall / màn hình trực.',
          'Bật chế độ hiển thị cảnh báo âm thanh và cửa sổ pop-up khi có cảnh báo hàng rào/cửa kho.',
          'Thao tác điều khiển Camera PTZ quay quét, zoom quang học kiểm tra mục tiêu nghi vấn; bấm nút Home để trả về vị trí mặc định.',
          'Ghi nhận sự kiện bất thường vào Sổ trực điện tử và báo cáo ngay Trực ban tác chiến / Chỉ huy đơn vị.',
          'Tuyệt đối không tự ý thay đổi địa chỉ IP, cấu hình ghi hình NVR hoặc rút cáp mạng tủ trung tâm.',
        ],
      },
      hdvh_xe_quanly: {
        role: 'CÁN BỘ QUẢN LÝ — HỆ THỐNG KIỂM SOÁT XE RA VÀO (ANPR / SPM)',
        steps: [
          'Đăng nhập phân hệ Quản trị Kiểm soát xe ra vào (SPM / HikCentral ANPR).',
          'Quản lý danh sách biển số xe nội bộ, vé tháng, xe công vụ: thêm mới, gia hạn, khóa/thu hồi thẻ từ.',
          'Thiết lập danh sách cảnh báo (Whitelist / Blacklist) và phân quyền làn xe ô tô / xe máy.',
          'Tra cứu lịch sử xe vào/ra theo biển số, ảnh chụp toàn cảnh, ảnh nhận diện biển số và xuất báo cáo Excel.',
          'Sao lưu định kỳ cơ sở dữ liệu biển số và kiểm tra dung lượng ổ cứng lưu trữ ảnh.',
        ],
      },
      hdvh_xe_botgac_barie: {
        role: 'TRỰC BỐT GÁC & QUY TRÌNH AN TOÀN XỬ LÝ BARIE KHI MẤT ĐIỆN',
        steps: [
          'Quy trình thường trực: xe vào vùng nhận diện camera ANPR → kiểm tra biển số khớp danh sách đăng ký → bấm mở Barie hoặc hệ thống tự động mở.',
          'Xử lý xe khách / biển số mờ: đối chiếu giấy tờ, chụp ảnh/nhập tay biển số vào hệ thống trước khi cho qua.',
          'XỬ LÝ AN TOÀN KHI BARIE MẤT ĐIỆN: (1) Ngắt aptomat nguồn cấp riêng cho trụ Barie để đảm bảo an toàn điện; (2) Dùng chìa khóa cơ mở cửa tủ trụ Barie; (3) Xoay tay quay cơ / cần nhả ly hợp (clutch) đúng chiều hướng dẫn trên thân motor để nâng thanh chắn lên phương thẳng đứng; (4) Chốt cố định thanh chắn, cảnh báo phương tiện qua lại chậm; (5) Khi có điện lưới trở lại, khóa lại ly hợp trước khi đóng aptomat cấp nguồn.',
          'Ghi nhật ký thời điểm mất điện, thao tác mở cơ và báo cán bộ kỹ thuật kiểm tra hành trình sau khi khôi phục.',
        ],
      },
      hdvh_ivms: {
        role: 'CHỦ NHIỆM / CÁN BỘ KỸ THUẬT — HỆ THỐNG iVMS / HIKCENTRAL',
        steps: [
          'Đăng nhập Client quản trị iVMS / HikCentral để kiểm tra sức khỏe toàn hệ thống (Health Monitoring): trạng thái Online Camera, NVR, ổ cứng RAID, CPU/RAM máy chủ.',
          'Kiểm tra bản quyền License (VSS Base, ANPR, AcuSeek) và đồng bộ thời gian NTP toàn mạng.',
          'Cấp mới/thu hồi tài khoản người dùng theo đúng nguyên tắc phân quyền tối thiểu.',
          'Kiểm tra trạng thái lưu trữ đủ số ngày theo yêu cầu thiết kế và thực hiện sao lưu cấu hình định kỳ hàng tháng.',
        ],
      },
    };
    const spec = manualMap[key] ?? manualMap.hdvh_digicam_chihuy;
    const stepItems = spec.steps.map((s) => `<li>${esc(s)}</li>`).join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: `TÀI LIỆU HƯỚNG DẪN VẬN HÀNH HỆ THỐNG`,
      subtitle: `${spec.role} — ĐƠN VỊ ${enterprise.siteUnitCode}`,
      signatures: [{ title: 'ĐƠN VỊ BIÊN SOẠN & CHUYỂN GIAO CÔNG NGHỆ', name: company }],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Phạm vi áp dụng & Quy tắc an toàn chung</h2>
        <p>Tài liệu này hướng dẫn quy trình vận hành chuẩn dành cho <b>${esc(spec.role)}</b> tại đơn vị <b>${esc(enterprise.siteUnitCode)}</b>. Mọi thao tác kỹ thuật sâu phải tuân thủ tài liệu chính hãng và quy định bảo mật của đơn vị.</p>
        <h2>2. Quy trình thao tác vận hành chi tiết</h2>
        <ol>${stepItems}</ol>
        <h2>3. Đầu mối hỗ trợ kỹ thuật & Bảo hành</h2>
        <p>- Nhà thầu triển khai: <b>${esc(company)}</b></p>
        <p>- Khi gặp sự cố: ghi nhận mã thiết bị (trên tem QR dán tại vị trí lắp), thời điểm phát sinh và liên hệ đầu mối kỹ thuật để xử lý theo cam kết SLA.</p>
      `,
    });
  }

  // 5. Bộ câu hỏi & Phiếu test thực hành đánh giá năng lực (Mẫu 44)
  if (key === 'bo_test_thuc_hanh' || key === 'bb_huong_dan_ds_ky') {
    const tests = [
      ['01', 'Đăng nhập hệ thống DigiCam / iVMS và chuyển bố cục xem trực tiếp 4/9/16 kênh', 'Thao tác đúng, xem mượt'],
      ['02', 'Xem lại (Playback) theo khung giờ cụ thể và xuất đoạn video bằng chứng ra USB', 'Xuất đúng định dạng MP4/AVI'],
      ['03', 'Điều khiển Camera PTZ quay quét, zoom mục tiêu và trả về vị trí Home', 'Thao tác chính xác'],
      ['04', 'Tra cứu lịch sử biển số xe ra/vào trên phần mềm ANPR/SPM và thêm mới vé tháng', 'Tìm đúng ảnh & biển số'],
      ['05', 'Quy trình ngắt nguồn, mở khóa cơ nâng cần Barie an toàn khi mất điện lưới', 'Đúng trình tự an toàn điện'],
      ['06', 'Kiểm tra trạng thái cảnh báo tủ cảm biến nhiệt ẩm/khí gas & tắt còi xác nhận', 'Nhận biết đúng ngưỡng cảnh báo'],
      ['07', 'Kiểm tra đèn trạng thái UPS 1+1, tủ Rack 42U và quy trình báo sự cố kỹ thuật', 'Đọc đúng thông số tải'],
    ];
    const testRows = tests
      .map((t) => `<tr><td class="center">${t[0]}</td><td>${esc(t[1])}</td><td>${esc(t[2])}</td><td class="center">☐ Đạt &nbsp; ☐ Chưa đạt</td></tr>`)
      .join('');
    const signList = Array.from({ length: 8 }, (_, idx) =>
      `<tr><td class="center">${idx + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`
    ).join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: key === 'bo_test_thuc_hanh'
        ? 'BỘ CÂU HỎI & PHIẾU KIỂM TRA THỰC HÀNH ĐÁNH GIÁ NĂNG LỰC VẬN HÀNH'
        : 'BIÊN BẢN HƯỚNG DẪN SỬ DỤNG, ĐÀO TẠO VẬN HÀNH & DANH SÁCH KÝ XÁC NHẬN',
      subtitle: `Đơn vị ${enterprise.siteUnitCode} — Áp dụng cho Chỉ huy, Cán bộ kỹ thuật & Đội Vệ binh`,
      signatures: sigs,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Nội dung kiểm tra thực hành (Checklist đánh giá năng lực)</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Hạng mục thực hành bắt buộc</th><th>Tiêu chí đạt</th><th>Kết quả</th></tr></thead>
          <tbody>${testRows}</tbody>
        </table>
        <h2>2. Danh sách cán bộ, chiến sĩ tham gia đào tạo & ký xác nhận</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Họ và tên</th><th>Cấp bậc / Chức vụ</th><th>Bộ phận (Chỉ huy / Vệ binh)</th><th>Đánh giá</th><th>Ký tên</th></tr></thead>
          <tbody>${signList}</tbody>
        </table>
      `,
    });
  }

  // 6. Hồ sơ Nhân sự & An ninh vào đơn vị (NS-01 .. NS-05)
  if (key.startsWith('giay_') || key.startsWith('cong_van_') || key.startsWith('ban_cam_ket') || key === 'danh_sach_trien_khai') {
    const activePersonnel = options?.selectedPerson ? [options.selectedPerson] : personnel;
    const pRows = activePersonnel
      .map(
        (p, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="bold">${esc(p.fullName)}</td>
          <td>${esc(p.role)}</td>
          <td class="center">${esc(p.idCardNumber || '[BỔ SUNG CCCD]')}</td>
          <td class="center">${esc(p.phone)}</td>
          <td class="center">${esc(p.vehiclePlate || '—')}</td>
          <td>${esc(p.crewLocation)}</td>
        </tr>`
      )
      .join('');

    if (key === 'ban_cam_ket_ca_nhan') {
      const blocks = (activePersonnel.length ? activePersonnel : [{
        id: 'sample',
        fullName: '[HỌ VÀ TÊN NHÂN SỰ]',
        role: 'Kỹ thuật viên triển khai',
        crewLocation: enterprise.siteUnitCode,
        idCardNumber: '[SỐ CCCD]',
        phone: '[SỐ ĐIỆN THOẠI]',
        safetyTrained: true,
        status: 'active' as const,
      }])
        .map(
          (p, idx) => `
          <div class="${idx > 0 ? 'page-break' : ''}">
            <p><b>Kính gửi:</b> Thủ trưởng / Chỉ huy đơn vị ${esc(enterprise.siteUnitCode)} và Lãnh đạo ${esc(company)}.</p>
            <p>Tôi tên là: <b>${esc(p.fullName)}</b> — Chức vụ: <b>${esc(p.role)}</b></p>
            <p>Ngày sinh: ${esc(p.birthDate || '..../..../......')} — Số CCCD: <b>${esc(p.idCardNumber || '....................')}</b> — Ngày cấp: ${esc(p.idIssueDate || '..../..../......')} — Nơi cấp: ${esc(p.idIssuePlace || 'Cục CSQLHC về TTXH')}</p>
            <p>Số điện thoại liên hệ: ${esc(p.phone || '....................')} — Biển số xe (nếu có): ${esc(p.vehiclePlate || 'Không')} — Quê quán: ${esc(p.hometown || '................................')}</p>
            <h2>NỘI DUNG CAM KẾT</h2>
            <ol>
              <li>Chấp hành nghiêm nội quy doanh trại, quy định bảo mật quân sự, không quay phim, chụp ảnh trái phép khu vực cấm hoặc tiết lộ thông tin công trình dưới mọi hình thức.</li>
              <li>Tuân thủ đầy đủ quy trình An toàn lao động, Phòng chống cháy nổ, trang bị đầy đủ bảo hộ khi làm việc trên cao, thi công điện và hàn cáp quang.</li>
              <li>Ra vào đơn vị đúng cổng, đúng giờ, xuất trình giấy tờ tùy thân theo quy định của lực lượng Vệ binh.</li>
              <li>Chịu hoàn toàn trách nhiệm trước pháp luật và đơn vị nếu vi phạm các nội dung đã cam kết.</li>
            </ol>
            <table class="grid" style="margin-top:10px;">
              <tr>
                <td style="width:50%;"><div class="cccd-box">Ảnh CCCD Mặt trước (${esc(p.fullName)})</div></td>
                <td style="width:50%;"><div class="cccd-box">Ảnh CCCD Mặt sau (${esc(p.fullName)})</div></td>
              </tr>
            </table>
          </div>`
        )
        .join('');
      return wrapAdminDocumentHtml({
        companyName: company,
        locationAndDate: locDate,
        title: 'BẢN CAM KẾT CÁ NHÂN VỀ AN NINH, BẢO MẬT & AN TOÀN LAO ĐỘNG',
        subtitle: `Đính kèm bản sao CCCD — Công trình ${enterprise.siteUnitCode}`,
        signatures: [
          { title: 'XÁC NHẬN CỦA NHÀ THẦU', name: company },
          { title: 'NGƯỜI VIẾT CAM KẾT', subtitle: '(Ký và ghi rõ họ tên)' },
        ],
        bodyHtml: blocks,
      });
    }

    const titleMap: Record<string, string> = {
      giay_gioi_thieu: 'GIẤY GIỚI THIỆU',
      cong_van_cam_ket: 'CÔNG VĂN CAM KẾT QUẢN LÝ LAO ĐỘNG & AN NINH CÔNG TRƯỜNG',
      giay_xac_nhan_nhan_than: 'GIẤY ĐỀ NGHỊ XÁC NHẬN NHÂN THÂN',
      danh_sach_trien_khai: `DANH SÁCH NHÂN SỰ & PHƯƠNG TIỆN TRIỂN KHAI TẠI ${enterprise.siteUnitCode}`,
    };

    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: titleMap[key] || doc.title,
      subtitle: `Dự án: ${enterprise.programName}`,
      signatures: [{ title: 'THỦ TRƯỞNG ĐƠN VỊ / TỔNG GIÁM ĐỐC', subtitle: '(Ký, ghi rõ họ tên và đóng dấu)', name: company }],
      bodyHtml: `
        <p><b>Kính gửi:</b> Thủ trưởng / Chỉ huy đơn vị ${esc(enterprise.siteUnitCode)} (${esc(project.clientName || enterprise.investorName || 'Chủ đầu tư')})</p>
        ${buildProjectMetaBlock(project, enterprise)}
        <p>Để đảm bảo tiến độ khảo sát, thi công lắp đặt và nghiệm thu hệ thống theo hợp đồng đã ký, ${esc(company)} trân trọng giới thiệu và đăng ký danh sách cán bộ, kỹ thuật viên dưới đây vào làm việc tại đơn vị:</p>
        <table class="grid">
          <thead><tr><th>STT</th><th>Họ và tên</th><th>Chức vụ</th><th>Số CCCD</th><th>Điện thoại</th><th>Biển số xe</th><th>Khu vực</th></tr></thead>
          <tbody>${pRows || '<tr><td colspan="7" class="center muted">Chưa có danh sách nhân sự — vui lòng thêm ở mục Nhân sự</td></tr>'}</tbody>
        </table>
        <p>Công ty cam kết toàn bộ nhân sự trên có lý lịch rõ ràng, đã được huấn luyện an toàn lao động và tuân thủ tuyệt đối nội quy, quy định bảo mật của đơn vị.</p>
      `,
    });
  }

  // 7. Nghiệm thu khối lượng hoàn thành (24)
  if (key === 'bb_khoi_luong_hoan_thanh') {
    const boqLines = [
      ...(siteBoq?.deviceRows.map((r) => ({ code: r.type, name: r.name, unit: 'Bộ', qty: r.quantity, price: r.unitPrice, total: r.totalPrice })) ?? []),
      ...(siteBoq?.cableRows.map((r) => ({ code: r.type, name: r.name, unit: 'm', qty: r.billableLengthMeters, price: r.unitPricePerMeter, total: r.totalPrice })) ?? []),
      ...floorBoq.lineItems.map((l) => ({ code: l.code, name: l.name, unit: l.unit, qty: l.quantity, price: l.unitPrice, total: l.totalPrice })),
    ];
    const grand = boqLines.reduce((s, x) => s + x.total, 0);
    const rows = boqLines
      .map(
        (l, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(l.code)}</td>
          <td>${esc(l.name)}</td>
          <td class="center">${esc(l.unit)}</td>
          <td class="right">${l.qty.toLocaleString('vi-VN')}</td>
          <td class="right">${fmtVnd(l.price)}</td>
          <td class="right bold">${fmtVnd(l.total)}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: doc.docNumber,
      locationAndDate: locDate,
      title: 'BIÊN BẢN NGHIỆM THU KHỐI LƯỢNG & GIÁ TRỊ HOÀN THÀNH',
      subtitle: `Mã hồ sơ ${doc.code} — ${enterprise.siteUnitCode}`,
      landscape: true,
      signatures: sigs,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Mã hiệu</th><th>Hạng mục công việc / Vật tư thiết bị</th><th>ĐVT</th><th>Khối lượng NT</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7" class="center muted">Chưa có khối lượng BOQ</td></tr>'}</tbody>
          <tfoot><tr><td colspan="6" class="right bold">TỔNG CỘNG GIÁ TRỊ HOÀN THÀNH</td><td class="right bold">${fmtVnd(grand)}</td></tr></tfoot>
        </table>
      `,
    });
  }

  // 8. Default Standard Construction / Acceptance / Commissioning / Completion Record (01..34)
  return wrapAdminDocumentHtml({
    companyName: company,
    docNumber: doc.docNumber,
    locationAndDate: locDate,
    title: doc.title.toUpperCase(),
    subtitle: `Mã hồ sơ ${doc.code} — Thời gian: ${doc.signTime || '08h30 – 11h00'} ${fmtDateVn(doc.signDate)}`,
    signatures: sigs,
    bodyHtml: `
      ${buildProjectMetaBlock(project, enterprise)}
      <h2>1. Thành phần tham gia</h2>
      <ul>
        ${doc.investorSigner ? `<li><b>Đại diện Chủ đầu tư / Đơn vị sử dụng:</b> ${esc(doc.investorSigner)}</li>` : ''}
        ${doc.designSigner ? `<li><b>Đại diện Tư vấn thiết kế:</b> ${esc(doc.designSigner)}</li>` : ''}
        ${doc.supervisorSigner ? `<li><b>Đại diện Tư vấn giám sát:</b> ${esc(doc.supervisorSigner)}</li>` : ''}
        <li><b>Đại diện Nhà thầu thi công:</b> ${esc(doc.contractorSigner || company)}</li>
      </ul>
      <h2>2. Căn cứ thực hiện</h2>
      <ul>
        <li>Căn cứ Hợp đồng số ${esc(enterprise.contractCode)} và Hồ sơ thiết kế bản vẽ thi công được phê duyệt.</li>
        <li>Căn cứ các quy chuẩn, tiêu chuẩn kỹ thuật hiện hành (TCVN, IEC, quy định an toàn thông tin & PCCC).</li>
        <li>Căn cứ kết quả kiểm tra, đo kiểm thực tế tại hiện trường đơn vị ${esc(enterprise.siteUnitCode)}.</li>
      </ul>
      <h2>3. Nội dung kiểm tra & Kết quả nghiệm thu</h2>
      <p>Các bên đã cùng nhau kiểm tra hồ sơ pháp lý, vật tư thiết bị, chất lượng lắp đặt và thông số vận hành đối với hạng mục <b>${esc(doc.title)}</b>.</p>
      <ul>
        <li><b>Tình trạng kỹ thuật:</b> Thi công đúng bản vẽ thiết kế, đảm bảo mỹ thuật, an toàn điện và đồng bộ hệ thống (${assets.length} thiết bị được quản lý trên sơ đồ số Kubo).</li>
        <li><b>Đánh giá chất lượng:</b> Đạt yêu cầu kỹ thuật theo hồ sơ hợp đồng.</li>
        ${doc.note ? `<li><b>Ghi chú bổ sung:</b> ${esc(doc.note)}</li>` : ''}
      </ul>
      <h2>4. Kết luận</h2>
      <p>Thống nhất nghiệm thu hạng mục trên và đồng ý chuyển bước thi công / bàn giao tiếp theo. Biên bản được lập thành <b>${doc.copiesCount}</b> bản có giá trị pháp lý như nhau.</p>
    `,
  });
}

/** Generate ANAT BTL86 Inspection Test Sheet, Serial Attachment, Technical Explanation or TOC */
export function buildAnatInspectionHtml(
  mode: 'toc' | 'test_sheet' | 'serial_list' | 'explanation_comments',
  project: KuboProject,
  enterprise: EnterpriseOperationsData,
  selectedItem?: InspectionEquipmentRecord
): string {
  const company = enterprise.contractorName || 'CÔNG TY CỔ PHẦN ĐẦU TƯ CÔNG NGHỆ VÀ THƯƠNG MẠI TOÀN CẦU';
  const locDate = `Hà Nội, ${fmtDateVn()}`;
  const items = enterprise.inspectionItems ?? [];
  const comments = enterprise.inspectionComments ?? [];

  if (mode === 'toc') {
    const rows = items
      .map(
        (it, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="center bold">${esc(it.contractItem)}</td>
          <td>${esc(it.equipmentName)} (${esc(it.model)})</td>
          <td class="center">Catalog: ${it.catalogStatus === 'ok' ? 'In 2 mặt ✓' : 'Thiếu'}</td>
          <td class="center">CO: ${esc(it.coNumber || 'Thiếu')} / CQ: ${it.cqStatus === 'ok' ? 'In 1 mặt ✓' : 'Chưa đủ'}</td>
          <td class="center">${esc(it.testSheetCode)}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      locationAndDate: locDate,
      title: 'MỤC LỤC HỒ SƠ KIỂM ĐỊNH GIÁM ĐỊNH AN TOÀN THÔNG TIN (ANAT)',
      subtitle: 'Quy cách đóng quyển: Mục lục & CO/CQ in 1 mặt — Catalog kỹ thuật in 2 mặt',
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Mục HĐ</th><th>Thiết bị / Hệ thống</th><th>Phần Catalog</th><th>Phần CO / CQ</th><th>Phiếu KT</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="center muted">Chưa có thiết bị kiểm định</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  if (mode === 'test_sheet') {
    const item = selectedItem ?? items[0];
    const subRows = (item?.subComponents ?? [])
      .map(
        (sub, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(sub.name)}</td>
          <td>${esc(sub.model)}</td>
          <td>${esc(sub.manufacturer)} / ${esc(sub.origin)}</td>
          <td class="center">${sub.actualQty} ${esc(sub.unit)}</td>
          <td>${esc(sub.coNumber || '—')} (${esc(sub.coDate || '—')})</td>
          <td class="center">${sub.cqStatus === 'ok' ? 'Đạt' : 'Cần bổ sung'}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: item?.testSheetCode || 'PKT-ANAT',
      locationAndDate: locDate,
      title: `PHIẾU KIỂM TRA GIÁM ĐỊNH THIẾT BỊ — MỤC ${item?.contractItem || '1.6'}`,
      subtitle: item ? `${item.equipmentName} (${item.model})` : 'Mẫu phiếu kiểm tra giám định ANAT',
      signatures: [
        { title: 'CÁN BỘ GIÁM ĐỊNH / BTL86', subtitle: '(Ký, ghi rõ họ tên)' },
        { title: 'ĐẠI DIỆN CHỦ ĐẦU TƯ', subtitle: '(Ký, ghi rõ họ tên)' },
        { title: 'ĐẠI DIỆN NHÀ THẦU', name: company },
      ],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Thông tin chung thiết bị kiểm định</h2>
        <table class="grid">
          <tr><td class="bold" style="width:28%;">Hạng mục hợp đồng</td><td>Mục ${esc(item?.contractItem)} — ${esc(item?.sectionTitle)}</td></tr>
          <tr><td class="bold">Tên thiết bị / Model</td><td>${esc(item?.equipmentName)} — <b>${esc(item?.model)}</b></td></tr>
          <tr><td class="bold">Hãng sản xuất / Xuất xứ</td><td>${esc(item?.manufacturer)} — ${esc(item?.origin)}</td></tr>
          <tr><td class="bold">Số lượng (HĐ / Thực tế)</td><td>${item?.contractQty ?? 0} / ${item?.actualQty ?? 0} ${esc(item?.unit ?? 'Bộ')} — Phân bổ: ${esc(item?.allocation ?? '—')}</td></tr>
          <tr><td class="bold">Chứng từ CO / CQ / Catalog</td><td>CO số: ${esc(item?.coNumber || '—')} (${esc(item?.coDate || '—')}) | CQ: ${item?.cqStatus === 'ok' ? 'Đầy đủ' : 'Chưa đủ'} | Catalog: ${item?.catalogStatus === 'ok' ? 'Đầy đủ' : 'Thiếu'}</td></tr>
        </table>
        <h2>2. Thành phần / Linh kiện cấu thành chi tiết</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Thành phần</th><th>Model</th><th>Hãng / Xuất xứ</th><th>Số lượng</th><th>Số C/O</th><th>C/Q</th></tr></thead>
          <tbody>${subRows || '<tr><td colspan="7" class="center muted">Thiết bị nguyên chiếc (không tách linh kiện con)</td></tr>'}</tbody>
        </table>
        <h2>3. Kết quả kiểm tra ngoại quan, chức năng & an toàn thông tin</h2>
        <p>- Đúng chủng loại, model, xuất xứ theo hồ sơ CO/CQ và danh mục hợp đồng: ☐ Đạt &nbsp;&nbsp; ☐ Không đạt</p>
        <p>- Kiểm tra rà quét mã độc, cổng kết nối, tài khoản mặc định & firmware chính hãng: ☐ Đạt &nbsp;&nbsp; ☐ Không đạt</p>
        <p>- Ghi chú / Serial đính kèm: ${esc(item?.serialsText || 'Xem phụ lục danh sách số Serial đính kèm')}</p>
      `,
    });
  }

  if (mode === 'serial_list') {
    const rows: string[] = [];
    let idx = 1;
    for (const it of items) {
      const serials = it.serialsText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (serials.length === 0) {
        rows.push(`<tr><td class="center">${idx++}</td><td>${esc(it.contractItem)}</td><td>${esc(it.equipmentName)}</td><td>${esc(it.model)}</td><td><i>[Chưa nhập Serial]</i></td><td>${esc(it.allocation)}</td></tr>`);
      } else {
        for (const sn of serials) {
          rows.push(`<tr><td class="center">${idx++}</td><td>${esc(it.contractItem)}</td><td>${esc(it.equipmentName)}</td><td>${esc(it.model)}</td><td class="bold">${esc(sn)}</td><td>${esc(it.allocation)}</td></tr>`);
        }
      }
    }
    return wrapAdminDocumentHtml({
      companyName: company,
      locationAndDate: locDate,
      title: 'DANH SÁCH SỐ SERIAL CẢM BIẾN & THIẾT BỊ ĐÍNH KÈM PHIẾU KIỂM TRA',
      subtitle: `Đơn vị ${enterprise.siteUnitCode}`,
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Mục HĐ</th><th>Tên thiết bị</th><th>Model</th><th>Số Serial (S/N)</th><th>Phân bổ vị trí</th></tr></thead>
          <tbody>${rows.join('') || '<tr><td colspan="6" class="center muted">Chưa có thiết bị kiểm định</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  // explanation_comments
  const cRows = comments
    .map(
      (c, i) => `<tr>
        <td class="center">${i + 1}</td>
        <td>${esc(c.source)} (${esc(c.refCode)})</td>
        <td>${esc(c.comment)}</td>
        <td>${esc(c.resolution)}</td>
        <td>${esc(c.owner)}</td>
        <td class="center">${esc(c.dueDate)}</td>
        <td class="center">${c.status === 'resolved' ? 'Đã xử lý' : c.status === 'in_progress' ? 'Đang xử lý' : 'Tồn đọng'}</td>
      </tr>`
    )
    .join('');

  return wrapAdminDocumentHtml({
    companyName: company,
    locationAndDate: locDate,
    title: 'VĂN BẢN GIẢI TRÌNH KỸ THUẬT & BẢNG RÀ SOÁT TỒN ĐỌNG GIÁM ĐỊNH',
    subtitle: `Phúc đáp ý kiến đoàn giám định / BTL86 — ${enterprise.siteUnitCode}`,
    landscape: true,
    bodyHtml: `
      ${buildProjectMetaBlock(project, enterprise)}
      <p>Căn cứ biên bản rà soát hồ sơ kiểm định và ý kiến góp ý của Đoàn giám định kỹ thuật, Nhà thầu tổng hợp nội dung giải trình và phương án khắc phục triệt để như sau:</p>
      <table class="grid">
        <thead><tr><th>STT</th><th>Nguồn / Mã mục</th><th>Nội dung tồn đọng / Comment</th><th>Giải trình kỹ thuật & Phương án xử lý</th><th>Phụ trách</th><th>Hạn xong</th><th>Trạng thái</th></tr></thead>
        <tbody>${cRows || '<tr><td colspan="7" class="center muted">Chưa có ghi nhận tồn đọng / comment giám định</td></tr>'}</tbody>
      </table>
    `,
  });
}

/** Generate TC_13 Technical Bid / Supply Schedule / Spec Compliance / Warranty Dossier */
export function buildTechnicalBidHtml(
  mode: 'tc13_1_supply' | 'tc13_2_specs' | 'tc13_3_method' | 'tc13_4_staff' | 'tc13_8_warranty',
  project: KuboProject,
  enterprise: EnterpriseOperationsData
): string {
  const company = enterprise.contractorName || 'CÔNG TY CỔ PHẦN ĐẦU TƯ CÔNG NGHỆ VÀ THƯƠNG MẠI TOÀN CẦU';
  const locDate = `Hà Nội, ${fmtDateVn()}`;
  const specs = enterprise.technicalSpecs ?? [];
  const tasks = enterprise.ganttTasks ?? [];
  const staff = enterprise.personnel ?? [];

  if (mode === 'tc13_2_specs') {
    const rows = specs
      .map(
        (s, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="center bold">${esc(s.itemCode)}</td>
          <td class="bold">${esc(s.equipmentName)}</td>
          <td>${esc(s.requiredSpec)}</td>
          <td><b>${esc(s.offeredModel)}</b><br/>${esc(s.offeredSpec)}</td>
          <td>${esc(s.manufacturerOrigin)}</td>
          <td>${esc(s.catalogRef)}</td>
          <td class="center bold">${s.compliance === 'pass' ? 'ĐÁP ỨNG' : s.compliance === 'equivalent' ? 'TƯƠNG ĐƯƠNG' : s.compliance === 'pending' ? 'ĐANG RÀ SOÁT' : 'SAI KHÁC'}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: 'TC_13-2',
      locationAndDate: locDate,
      title: 'BẢNG ĐẶC TÍNH & ĐÁP ỨNG THÔNG SỐ KỸ THUẬT HÀNG HÓA (TC_13-2)',
      subtitle: enterprise.programName,
      landscape: true,
      signatures: [{ title: 'ĐẠI DIỆN HỢP PHÁP CỦA NHÀ THẦU', name: company }],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Mục</th><th>Tên hàng hóa</th><th>Yêu cầu của HSMT</th><th>Thông số hàng hóa chào thầu</th><th>Hãng / Xuất xứ</th><th>Tài liệu Catalog</th><th>Đánh giá</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8" class="center muted">Chưa có dòng thông số kỹ thuật — vui lòng thêm ở tab Hồ sơ Thầu TC_13</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  if (mode === 'tc13_1_supply') {
    const rows = tasks
      .map(
        (t, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(t.phaseGroup)}</td>
          <td class="bold">${esc(t.name)}</td>
          <td>${esc(t.crewLocation)}</td>
          <td class="center">Tuần ${t.startWeek} – Tuần ${t.endWeek}</td>
          <td class="center">${t.workers}</td>
          <td class="center">${t.progressPercent}%</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: 'TC_13-1',
      locationAndDate: locDate,
      title: 'BẢNG TIẾN ĐỘ CUNG CẤP HÀNG HÓA & THI CÔNG (MẪU SỐ 05 — TC_13-1)',
      subtitle: `Tổng thời gian thực hiện: ${enterprise.totalWeeks} tuần`,
      signatures: [{ title: 'ĐẠI DIỆN HỢP PHÁP CỦA NHÀ THẦU', name: company }],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Giai đoạn</th><th>Nội dung cung cấp / thi công</th><th>Địa điểm</th><th>Thời gian</th><th>Nhân lực</th><th>Tiến độ</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7" class="center muted">Chưa có kế hoạch tiến độ Gantt</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  if (mode === 'tc13_4_staff') {
    const rows = staff
      .map(
        (p, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td class="bold">${esc(p.fullName)}</td>
          <td>${esc(p.role)}</td>
          <td>${esc(p.crewLocation)}</td>
          <td class="center">${esc(p.phone)}</td>
          <td class="center">${p.safetyTrained ? 'Đã huấn luyện ATLĐ' : 'Chờ huấn luyện'}</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: 'TC_13-4',
      locationAndDate: locDate,
      title: 'KẾ HOẠCH BỐ TRÍ NHÂN SỰ TRIỂN KHAI DỰ ÁN (TC_13-4)',
      signatures: [{ title: 'ĐẠI DIỆN HỢP PHÁP CỦA NHÀ THẦU', name: company }],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <table class="grid">
          <thead><tr><th>STT</th><th>Họ và tên</th><th>Vị trí đảm nhiệm</th><th>Tổ / Địa bàn</th><th>Liên hệ</th><th>Chứng nhận ATLĐ</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="center muted">Chưa có nhân sự</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  if (mode === 'tc13_8_warranty') {
    const rows = specs
      .map(
        (s, i) => `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(s.equipmentName)}</td>
          <td>${esc(s.offeredModel)}</td>
          <td class="center bold">${s.warrantyMonths || 24} tháng</td>
          <td>Bảo hành chính hãng tại chân công trình, thay thế dự phòng nóng trong 24–48h</td>
        </tr>`
      )
      .join('');
    return wrapAdminDocumentHtml({
      companyName: company,
      docNumber: 'TC_13-8',
      locationAndDate: locDate,
      title: 'KẾ HOẠCH BẢO HÀNH, BẢO TRÌ & HỖ TRỢ KỸ THUẬT (TC_13-8)',
      signatures: [{ title: 'ĐẠI DIỆN HỢP PHÁP CỦA NHÀ THẦU', name: company }],
      bodyHtml: `
        ${buildProjectMetaBlock(project, enterprise)}
        <h2>1. Cam kết thời gian bảo hành & SLA ứng cứu sự cố</h2>
        <ul>
          <li><b>Tiếp nhận sự cố 24/7:</b> Phản hồi trong vòng 30 phút qua hotline/trực tuyến.</li>
          <li><b>Có mặt tại hiện trường:</b> Tối đa 04 giờ đối với nội thành và 24 giờ đối với các kho khu vực xa.</li>
          <li><b>Bảo trì định kỳ:</b> 06 tháng/lần vệ sinh ống kính camera, kiểm tra suy hao quang ODF, đo kiểm ắc quy UPS 1+1, kiểm tra nhiệt độ tủ điện TĐ.PP và sao lưu cấu hình NVR/Server.</li>
        </ul>
        <h2>2. Danh mục bảo hành theo từng nhóm thiết bị</h2>
        <table class="grid">
          <thead><tr><th>STT</th><th>Thiết bị</th><th>Model</th><th>Thời hạn BH</th><th>Chế độ bảo hành</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5" class="center">Toàn bộ thiết bị bảo hành tối thiểu 24 tháng kể từ ngày nghiệm thu bàn giao</td></tr>'}</tbody>
        </table>
      `,
    });
  }

  // tc13_3_method
  const elecSteps = project.electrical?.steps ?? [];
  const stepHtml = elecSteps
    .map((st) => `<li><b>${esc(st.code)} — ${esc(st.title)}:</b> ${esc(st.description)} <i>(Hold Point: ${esc(st.holdPoint)})</i></li>`)
    .join('');
  return wrapAdminDocumentHtml({
    companyName: company,
    docNumber: 'TC_13-3',
    locationAndDate: locDate,
    title: 'THUYẾT MINH GIẢI PHÁP KỸ THUẬT & BIỆN PHÁP TỔ CHỨC THI CÔNG (TC_13-3)',
    signatures: [{ title: 'ĐẠI DIỆN HỢP PHÁP CỦA NHÀ THẦU', name: company }],
    bodyHtml: `
      ${buildProjectMetaBlock(project, enterprise)}
      <h2>1. Kiến trúc tổng thể hệ thống</h2>
      <p>Hệ thống được thiết kế đồng bộ gồm: Hạ tầng mạng cáp quang truyền dẫn trục chính & nhánh ODF, Hệ thống Camera giám sát AI/PTZ & Kiểm soát xe ra vào ANPR, Hệ thống giám sát môi trường & phòng cháy, Phòng máy chủ với sàn nâng kỹ thuật, tủ Rack 42U và hệ thống nguồn TĐ.PP + UPS Online 1+1 dự phòng nóng.</p>
      <h2>2. Trình tự biện pháp thi công & Điểm dừng kiểm tra (Hold Points)</h2>
      <ol>${stepHtml || '<li>Khảo sát mặt bằng, định vị tim tuyến cáp quang, hố ga và vị trí cột camera.</li><li>Thi công phần ngầm (đào rãnh, đặt ống HDPE, đổ móng cột, tiếp địa chống sét).</li><li>Kéo rải cáp quang, hàn nối ODF 12 màu chuẩn TIA-598 và đo kiểm OTDR từng sợi.</li><li>Lắp đặt tủ điện TĐ.PP, UPS 1+1, sàn nâng, tủ Rack 42U, Camera và cấu hình VLAN/IP.</li><li>Chạy thử liên động 72h, kiểm định ANAT, đào tạo vận hành và bàn giao hồ sơ hoàn công.</li>'}</ol>
      <h2>3. Biện pháp đảm bảo An toàn lao động, PCCC & Bảo mật đơn vị</h2>
      <p>100% nhân sự có lý lịch rõ ràng, bản cam kết cá nhân kèm CCCD và thẻ ra vào được chỉ huy đơn vị phê duyệt. Thực hiện quy trình LOTO khóa nguồn khi đấu nối tủ điện, kiểm tra tiếp địa &lt; 4 Ohm trước khi đóng điện chạy thử.</p>
    `,
  });
}

/** Generate Daily or Weekly Progress Report with embedded Field Photos (K899 BC tuan 18 / Bao cao ngay) */
export function buildWeeklyReportHtml(
  report: WeeklyReportRecord,
  project: KuboProject,
  enterprise: EnterpriseOperationsData
): string {
  const company = enterprise.contractorName || 'CÔNG TY CỔ PHẦN ĐẦU TƯ CÔNG NGHỆ VÀ THƯƠNG MẠI TOÀN CẦU';
  const locDate = `${report.crewLocation || enterprise.siteUnitCode}, ${fmtDateVn(report.dateIso)}`;
  const matchingPhotos = (enterprise.fieldLogs ?? []).filter(
    (log) =>
      !report.periodLabel ||
      log.weekLabel.toLowerCase().includes(report.periodLabel.toLowerCase().split('(')[0].trim()) ||
      log.dateIso === report.dateIso
  );
  const photosToShow = matchingPhotos.length > 0 ? matchingPhotos.slice(0, 12) : (enterprise.fieldLogs ?? []).slice(0, 8);
  const photoCells = photosToShow
    .map(
      (p) => `
      <td style="width:50%;padding:6px;vertical-align:top;border:1px solid #cbd5e1;">
        ${p.dataUrl ? `<img src="${p.dataUrl}" style="width:100%;max-height:190px;object-fit:cover;border-radius:4px;" />` : '<div class="cccd-box">Ảnh hiện trường</div>'}
        <div style="font-size:9.5pt;margin-top:4px;"><b>${esc(p.dateIso)} — ${esc(p.poleOrZone)}</b>: ${esc(p.caption || p.workCategory)}</div>
      </td>`
    );
  const photoRows: string[] = [];
  for (let i = 0; i < photoCells.length; i += 2) {
    photoRows.push(`<tr>${photoCells[i]}${photoCells[i + 1] ?? '<td style="width:50%;border:1px solid #cbd5e1;"></td>'}</tr>`);
  }

  return wrapAdminDocumentHtml({
    companyName: company,
    locationAndDate: locDate,
    title: report.reportType === 'daily'
      ? `BÁO CÁO CÔNG TÁC TRIỂN KHAI NGÀY — ${enterprise.siteUnitCode}`
      : `BÁO CÁO TIẾN ĐỘ THI CÔNG TUẦN — ${enterprise.siteUnitCode}`,
    subtitle: `${report.title} (${report.periodLabel})`,
    signatures: [
      { title: 'NGƯỜI LẬP BÁO CÁO / CHỈ HUY TRƯỞNG', name: report.authorName },
      { title: 'XÁC NHẬN GIÁM SÁT / ĐƠN VỊ', subtitle: '(Ký, ghi rõ họ tên)' },
    ],
    bodyHtml: `
      ${buildProjectMetaBlock(project, enterprise)}
      <table class="grid">
        <tr>
          <td class="bold" style="width:25%;">Kỳ báo cáo</td><td>${esc(report.periodLabel)}</td>
          <td class="bold" style="width:22%;">Quân số trực tiếp</td><td><b>${report.workerCount}</b> người</td>
        </tr>
        <tr>
          <td class="bold">Khu vực / Tổ đội</td><td>${esc(report.crewLocation)}</td>
          <td class="bold">Tiến độ lũy kế</td><td><b>${report.progressPercent}%</b></td>
        </tr>
      </table>
      <h2>1. Khối lượng công việc đã hoàn thành</h2>
      <p style="white-space:pre-line;">${esc(report.completedWork)}</p>
      <h2>2. Khó khăn, vướng mắc & Kiến nghị</h2>
      <p style="white-space:pre-line;">${esc(report.issuesAndProposals || 'Không có vướng mắc phát sinh.')}</p>
      <h2>3. Kế hoạch triển khai tiếp theo</h2>
      <p style="white-space:pre-line;">${esc(report.nextPlan)}</p>
      <h2>4. Hình ảnh minh chứng hiện trường (${photosToShow.length} ảnh)</h2>
      <table style="width:100%;border-collapse:collapse;margin-top:6px;">
        <tbody>${photoRows.join('') || '<tr><td class="center muted" style="padding:12px;border:1px dashed #cbd5e1;">Chưa có ảnh nhật ký hiện trường — thêm ảnh tại mục Nhật ký & Bàn giao</td></tr>'}</tbody>
      </table>
    `,
  });
}

export function downloadWordDocument(html: string, filenameBase: string): void {
  const safeName = filenameBase.replace(/[\\/:*?"<>|]+/g, '_');
  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.doc') ? safeName : `${safeName}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printDocumentHtml(html: string): boolean {
  const win = window.open('', '_blank', 'width=960,height=760');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 250);
  return true;
}

/** Export 00. Danh mục hồ sơ ký & bàn giao to Excel (.xlsx) matching X265 standard */
export function exportAcceptanceRegistryXlsx(
  docs: AcceptanceDocumentRecord[],
  enterprise: EnterpriseOperationsData
): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`DANH MỤC HỒ SƠ KÝ & BÀN GIAO — ${enterprise.siteUnitCode}`],
    [`Hợp đồng: ${enterprise.contractCode} | Dự án: ${enterprise.programName}`],
    [],
    ['STT', 'Mã HS', 'Giai đoạn', 'Tên hồ sơ, biên bản', 'Số BB', 'Ngày ký', 'Giờ', 'SL bản', 'Chủ đầu tư ký', 'TVTK ký', 'TVGS ký', 'Nhà thầu ký', 'Trạng thái', 'Ghi chú'],
    ...docs.map((d, i) => [
      i + 1,
      d.code,
      ACCEPTANCE_PHASE_LABELS[d.phase],
      d.title,
      d.docNumber,
      d.signDate,
      d.signTime ?? '',
      d.copiesCount,
      d.investorSigner,
      d.designSigner,
      d.supervisorSigner,
      d.contractorSigner,
      ACCEPTANCE_STATUS_LABELS[d.status],
      d.note ?? '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, '1.DanhMucKy');
  XLSX.writeFile(wb, `00_Danh_Muc_Ho_So_Ky_${enterprise.siteUnitCode || 'Kubo'}.xlsx`);
}
