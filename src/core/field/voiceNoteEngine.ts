import type { PinCategory, PinSeverity } from '../schema/kuboSchema';

export interface ParsedVoiceFieldNote {
  rawTranscript: string;
  title: string;
  description: string;
  category: PinCategory;
  severity: PinSeverity;
  detectedHeightMeters: number;
  detectedZoneOrPole: string;
  workCategory: string;
}

/**
 * Parses Vietnamese field dictation (from Web Speech API or manual input) into a structured
 * SitePin + FieldPhotoLogRecord draft with auto-classified category, severity, elevation, and pole/zone tag.
 */
export function parseVietnameseFieldVoiceNote(transcript: string): ParsedVoiceFieldNote {
  const clean = transcript.trim();
  const lower = clean.toLowerCase();

  // 1. Category detection
  let category: PinCategory = 'note';
  let workCategory = 'Khảo sát hiện trường';
  if (/(thấm|nứt|hỏng|vỡ|rỉ sét|che khuất|tán cây|vướng|lỗi|cắt tỉa|mất điện)/.test(lower)) {
    category = 'defect';
    workCategory = 'Ghi nhận tồn đọng / Lỗi hiện trường';
  } else if (/(ổ điện|tủ điện|máng cáp|camera|cáp quang|odf|switch|ups|tiếp địa|nguồn|điện)/.test(lower)) {
    category = 'mep_electric';
    workCategory = 'Hạ tầng Điện / ELV / Camera';
  } else if (/(ống nước|thoát nước|cấp nước|hố ga|chống thấm|điều hòa|ngưng tụ)/.test(lower)) {
    category = 'mep_plumbing';
    workCategory = 'Cấp thoát nước / HVAC';
  } else if (/(ảnh|chụp|hình)/.test(lower)) {
    category = 'photo';
    workCategory = 'Ảnh hiện trường';
  }

  // 2. Severity detection
  let severity: PinSeverity = 'info';
  if (/(nghiêm trọng|nguy hiểm|khẩn cấp|chập cháy|ngập|hỏng nặng|không thể|lỗi nặng|critical)/.test(lower)) {
    severity = 'critical';
  } else if (/(cảnh báo|vướng|che|cắt tỉa|thấm|nứt|cần sửa|lệch|thiếu|chú ý|warning)/.test(lower)) {
    severity = 'warning';
  }

  // 3. Height extraction (e.g. "cao 4.5 mét", "cao 4,5m", "cao độ 2.8m")
  let detectedHeightMeters = 1.5;
  const heightMatch = lower.match(/(?:cao độ|cao)\s*(\d+(?:[.,]\d+)?)\s*(?:m|mét)/);
  if (heightMatch) {
    const val = parseFloat(heightMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 0 && val <= 30) {
      detectedHeightMeters = Math.round(val * 100) / 100;
    }
  }

  // 4. Pole / Zone extraction (e.g. "Cột C5", "Kho K15", "Phòng máy chủ")
  let detectedZoneOrPole = 'Hiện trường';
  const poleMatch = clean.match(/(?:cột|kho|khu|phòng|nhà|tủ)\s+[A-Za-z0-9À-ỹ\-_.]+/i);
  if (poleMatch) {
    detectedZoneOrPole = poleMatch[0].trim();
  }

  // 5. Concise title (first clause up to 64 chars — preserve decimal dots like 4.5m!)
  const firstClause = clean.split(/[,;\n]|\.(?:\s|$)/)[0]?.trim() || 'Ghi chú hiện trường';
  const title =
    firstClause.length > 64 ? `${firstClause.slice(0, 61).trim()}...` : firstClause;

  return {
    rawTranscript: clean,
    title,
    description: clean,
    category,
    severity,
    detectedHeightMeters,
    detectedZoneOrPole,
    workCategory,
  };
}
