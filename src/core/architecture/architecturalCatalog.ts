import type {
  CeilingType,
  DoorVariant,
  OpeningElement,
  WindowVariant,
} from '../schema/kuboSchema';

export interface DoorPreset {
  id: DoorVariant;
  name: string;
  shortName: string;
  defaultWidth: number;
  defaultHeight: number;
  frameColor: string;
  panelColor: string;
  description: string;
}

export interface WindowPreset {
  id: WindowVariant;
  name: string;
  shortName: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultSillHeight: number;
  frameColor: string;
  description: string;
}

export interface CeilingPreset {
  id: CeilingType;
  name: string;
  shortName: string;
  defaultColor: string;
  thickness: number;
  description: string;
}

export const DOOR_PRESETS: DoorPreset[] = [
  {
    id: 'single',
    name: 'Cửa đi 1 cánh mở quay',
    shortName: '1 cánh',
    defaultWidth: 0.9,
    defaultHeight: 2.15,
    frameColor: '#78350F',
    panelColor: '#B45309',
    description: 'Cửa thông phòng / cửa gỗ 1 cánh tiêu chuẩn',
  },
  {
    id: 'double',
    name: 'Cửa đi 2 cánh mở quay',
    shortName: '2 cánh',
    defaultWidth: 1.6,
    defaultHeight: 2.2,
    frameColor: '#78350F',
    panelColor: '#A16207',
    description: 'Cửa chính / cửa sảnh 2 cánh đối xứng',
  },
  {
    id: 'sliding',
    name: 'Cửa đi lùa kính nhôm',
    shortName: 'Cửa lùa',
    defaultWidth: 1.8,
    defaultHeight: 2.2,
    frameColor: '#334155',
    panelColor: '#7DD3FC',
    description: 'Cửa trượt ray nhôm kính ban công / ngăn phòng',
  },
  {
    id: 'folding',
    name: 'Cửa xếp trượt nhiều cánh',
    shortName: 'Xếp trượt',
    defaultWidth: 2.4,
    defaultHeight: 2.2,
    frameColor: '#1E293B',
    panelColor: '#93C5FD',
    description: 'Cửa xếp 4 cánh mở rộng tối đa mặt tiền / sân vườn',
  },
  {
    id: 'roller',
    name: 'Cửa cuốn / Cửa kho công nghiệp',
    shortName: 'Cửa cuốn',
    defaultWidth: 3.0,
    defaultHeight: 3.2,
    frameColor: '#475569',
    panelColor: '#94A3B8',
    description: 'Cửa cuốn nan thép + hộp lô cuốn cho nhà kho / gara',
  },
  {
    id: 'glass_pivot',
    name: 'Cửa kính cường lực văn phòng',
    shortName: 'Kính bản lề',
    defaultWidth: 1.2,
    defaultHeight: 2.2,
    frameColor: '#94A3B8',
    panelColor: '#BAE6FD',
    description: 'Cửa kính thủy lực không khung có tay nắm inox',
  },
  {
    id: 'arch',
    name: 'Cửa vòm / Ô thông không cánh',
    shortName: 'Vòm thông',
    defaultWidth: 1.2,
    defaultHeight: 2.2,
    frameColor: '#CBD5E1',
    panelColor: '#CBD5E1',
    description: 'Ô cửa vòm mở thông không gian không cánh',
  },
];

export const WINDOW_PRESETS: WindowPreset[] = [
  {
    id: 'casement_2',
    name: 'Cửa sổ 2 cánh mở quay',
    shortName: '2 cánh quay',
    defaultWidth: 1.4,
    defaultHeight: 1.3,
    defaultSillHeight: 0.9,
    frameColor: '#334155',
    description: 'Cửa sổ nhôm kính 2 cánh có đố đứng giữa',
  },
  {
    id: 'sliding_2',
    name: 'Cửa sổ lùa 2 cánh',
    shortName: 'Cửa sổ lùa',
    defaultWidth: 1.5,
    defaultHeight: 1.2,
    defaultSillHeight: 0.9,
    frameColor: '#334155',
    description: 'Cửa sổ trượt 2 ray tiết kiệm diện tích',
  },
  {
    id: 'fixed',
    name: 'Vách kính cố định / Cửa lớn',
    shortName: 'Vách kính',
    defaultWidth: 2.0,
    defaultHeight: 1.8,
    defaultSillHeight: 0.4,
    frameColor: '#1E293B',
    description: 'Ô kính cố định khổ lớn lấy sáng cho văn phòng / showroom',
  },
  {
    id: 'awning',
    name: 'Cửa sổ mở hất (WC / Kho)',
    shortName: 'Mở hất',
    defaultWidth: 0.8,
    defaultHeight: 0.6,
    defaultSillHeight: 1.8,
    frameColor: '#475569',
    description: 'Cửa sổ bật nghiêng chống mưa cho WC, hành lang, nhà kho',
  },
  {
    id: 'bay',
    name: 'Cửa sổ lồi Panorama (3 cánh)',
    shortName: 'Cửa lồi',
    defaultWidth: 2.2,
    defaultHeight: 1.4,
    defaultSillHeight: 0.75,
    frameColor: '#334155',
    description: 'Cửa sổ lồi nhô ra ngoài có bệ ngồi đọc sách & 3 mặt kính',
  },
  {
    id: 'louver',
    name: 'Cửa chớp / Lam gió nhà kho',
    shortName: 'Lam gió',
    defaultWidth: 1.2,
    defaultHeight: 0.8,
    defaultSillHeight: 2.2,
    frameColor: '#64748B',
    description: 'Ô lam chớp thông gió công nghiệp lắp cao trên tường kho',
  },
];

export const CEILING_PRESETS: CeilingPreset[] = [
  {
    id: 'none',
    name: 'Không hiển thị trần (Mở)',
    shortName: 'Mở',
    defaultColor: '#F1F5F9',
    thickness: 0,
    description: 'Giữ không gian mở phía trên để dễ quan sát mặt bằng',
  },
  {
    id: 'flat_gypsum',
    name: 'Trần thạch cao phẳng + Đèn âm trần',
    shortName: 'Thạch cao',
    defaultColor: '#F8FAFC',
    thickness: 0.12,
    description: 'Trần kín phẳng kèm đèn downlight — chuẩn cho căn hộ & phòng kín trong kho',
  },
  {
    id: 'recessed_led',
    name: 'Trần thạch cao giật cấp hắt đèn LED',
    shortName: 'Giật cấp LED',
    defaultColor: '#F8FAFC',
    thickness: 0.2,
    description: 'Trần có viền giật cấp thụt âm và dải LED hắt sáng vàng ấm',
  },
  {
    id: 'grid_600',
    name: 'Trần thả khung xương nổi 600×600',
    shortName: 'Trần thả 600',
    defaultColor: '#F1F5F9',
    thickness: 0.1,
    description: 'Trần tấm thả caro 600×600 + đèn panel LED văn phòng / phòng kỹ thuật',
  },
  {
    id: 'wood_slat',
    name: 'Trần lam gỗ trang trí',
    shortName: 'Lam gỗ',
    defaultColor: '#A16207',
    thickness: 0.14,
    description: 'Hệ thanh lam gỗ chạy song song trên nền trần tối sang trọng',
  },
  {
    id: 'exposed_truss',
    name: 'Trần kho / Xưởng kèo thép & xà gồ',
    shortName: 'Kèo thép kho',
    defaultColor: '#64748B',
    thickness: 0.25,
    description: 'Hệ dầm kèo thép chữ I + xà gồ mái phẳng chuyên dụng cho kho xưởng',
  },
  {
    id: 'pitched_metal',
    name: 'Mái tôn 2 mái dốc + Kèo thép kho',
    shortName: 'Mái tôn dốc',
    defaultColor: '#475569',
    thickness: 0.2,
    description: 'Mái tôn gân sóng 2 mái dốc kèm hệ vì kèo tam giác công nghiệp',
  },
];

export function getDoorPreset(variant?: string): DoorPreset {
  return DOOR_PRESETS.find((p) => p.id === variant) ?? DOOR_PRESETS[0];
}

export function getWindowPreset(variant?: string): WindowPreset {
  return WINDOW_PRESETS.find((p) => p.id === variant) ?? WINDOW_PRESETS[0];
}

export function getCeilingPreset(type?: CeilingType): CeilingPreset {
  return CEILING_PRESETS.find((p) => p.id === type) ?? CEILING_PRESETS[0];
}

export function resolveOpeningVariant(op: Pick<OpeningElement, 'type' | 'variant'>): DoorVariant | WindowVariant {
  if (op.type === 'arch') return 'arch';
  if (op.type === 'door') {
    if (op.variant && DOOR_PRESETS.some((p) => p.id === op.variant)) {
      return op.variant as DoorVariant;
    }
    return 'single';
  }
  if (op.variant && WINDOW_PRESETS.some((p) => p.id === op.variant)) {
    return op.variant as WindowVariant;
  }
  return 'casement_2';
}
