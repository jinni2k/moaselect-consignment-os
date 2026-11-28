interface CategoryTheme {
  bgSoft: string;
  accent: string;
  ink: string;
  badge: string;
  silhouette: string;
}

const THEMES: Record<string, CategoryTheme> = {
  '주방·생활용품': {
    bgSoft: '#F8F7F4',
    accent: '#0F4C3A',
    ink: '#1C1917',
    badge: 'KITCHEN & LIVING',
    silhouette:
      '<rect x="380" y="250" width="240" height="440" rx="34" fill="#1C1917"/><rect x="408" y="210" width="184" height="52" rx="14" fill="#0F4C3A"/><rect x="424" y="340" width="152" height="12" rx="6" fill="#E7E5E4" opacity="0.35"/><path d="M620 315 C695 315 695 520 620 520" stroke="#1C1917" stroke-width="26" fill="none" stroke-linecap="round"/>',
  },
  '디지털·PC주변': {
    bgSoft: '#F5F7FA',
    accent: '#1E3A5F',
    ink: '#0F172A',
    badge: 'TECH & DESK',
    silhouette:
      '<rect x="255" y="270" width="490" height="310" rx="22" fill="#0F172A"/><rect x="282" y="297" width="436" height="256" rx="10" fill="#E2E8F0"/><path d="M210 615 L790 615 L750 675 L250 675 Z" fill="#1E3A5F"/><rect x="440" y="634" width="120" height="14" rx="7" fill="#F8FAFC"/>',
  },
  '수납·정리': {
    bgSoft: '#F8F6F2',
    accent: '#7C4A2D',
    ink: '#292524',
    badge: 'STORAGE SYSTEM',
    silhouette:
      '<rect x="300" y="235" width="400" height="110" rx="14" fill="#E7E5E4" stroke="#292524" stroke-width="10"/><rect x="300" y="375" width="400" height="110" rx="14" fill="#F5F5F4" stroke="#292524" stroke-width="10"/><rect x="300" y="515" width="400" height="110" rx="14" fill="#E7E5E4" stroke="#7C4A2D" stroke-width="10"/><circle cx="350" cy="665" r="24" fill="#292524"/><circle cx="650" cy="665" r="24" fill="#292524"/>',
  },
  '홈데코·조명': {
    bgSoft: '#FBF9F5',
    accent: '#B45309',
    ink: '#1F2937',
    badge: 'HOME LIGHTING',
    silhouette:
      '<rect x="220" y="425" width="560" height="72" rx="36" fill="#1F2937"/><rect x="260" y="497" width="480" height="18" rx="9" fill="#F59E0B"/><polygon points="280,515 720,515 800,695 200,695" fill="#FEF3C7" opacity="0.65"/>',
  },
  '캠핑·아웃도어': {
    bgSoft: '#F4F6F4',
    accent: '#2F5233',
    ink: '#1C241E',
    badge: 'OUTDOOR GEAR',
    silhouette:
      '<rect x="240" y="320" width="520" height="74" rx="16" fill="#2F5233"/><line x1="300" y1="394" x2="250" y2="670" stroke="#1C241E" stroke-width="22" stroke-linecap="round"/><line x1="700" y1="394" x2="750" y2="670" stroke="#1C241E" stroke-width="22" stroke-linecap="round"/><line x1="310" y1="535" x2="690" y2="535" stroke="#526055" stroke-width="14"/>',
  },
  '차량용품': {
    bgSoft: '#F4F5F7',
    accent: '#1D4ED8',
    ink: '#111827',
    badge: 'AUTO ACCESSORY',
    silhouette:
      '<circle cx="500" cy="440" r="175" fill="#111827"/><circle cx="500" cy="440" r="118" fill="none" stroke="#1D4ED8" stroke-width="20"/><circle cx="500" cy="440" r="46" fill="#E5E7EB"/><rect x="468" y="610" width="64" height="90" rx="16" fill="#374151"/>',
  },
  '반려동물': {
    bgSoft: '#F9F7F4',
    accent: '#0E7490',
    ink: '#1F2937',
    badge: 'PET CARE',
    silhouette:
      '<rect x="300" y="390" width="400" height="250" rx="48" fill="#E2E8F0" stroke="#1F2937" stroke-width="12"/><ellipse cx="500" cy="390" rx="170" ry="38" fill="#0E7490"/><path d="M500 250 C500 250 545 315 545 348 C545 372 525 390 500 390 C475 390 455 372 455 348 C455 315 500 250 500 250 Z" fill="#38BDF8"/>',
  },
  '건강·피트니스': {
    bgSoft: '#F5F7F6',
    accent: '#047857',
    ink: '#1F2937',
    badge: 'WELLNESS',
    silhouette:
      '<rect x="230" y="420" width="540" height="190" rx="95" fill="#047857"/><circle cx="325" cy="515" r="76" fill="#065F46"/><circle cx="325" cy="515" r="34" fill="#ECFDF5"/><line x1="450" y1="455" x2="690" y2="455" stroke="#A7F3D0" stroke-width="12" stroke-linecap="round"/><line x1="450" y1="515" x2="660" y2="515" stroke="#A7F3D0" stroke-width="12" stroke-linecap="round"/>',
  },
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pickProductSilhouette(title: string, fallback: string): string {
  if (title.includes('반찬통') || title.includes('밀폐')) {
    return '<rect x="260" y="330" width="480" height="270" rx="30" fill="#E2E8F0" stroke="#1C1917" stroke-width="14"/><rect x="240" y="285" width="520" height="58" rx="18" fill="#0F4C3A"/><rect x="315" y="425" width="370" height="16" rx="8" fill="#94A3B8" opacity="0.55"/>';
  }
  if (title.includes('규조토') || title.includes('건조매트')) {
    return '<rect x="210" y="340" width="580" height="270" rx="22" fill="#E7E5E4" stroke="#57534E" stroke-width="10"/><line x1="400" y1="340" x2="400" y2="610" stroke="#A8A29E" stroke-width="6"/><line x1="600" y1="340" x2="600" y2="610" stroke="#A8A29E" stroke-width="6"/><circle cx="305" cy="475" r="46" fill="#0F4C3A" opacity="0.22"/>';
  }
  if (title.includes('충전기') || title.includes('GaN')) {
    return '<rect x="330" y="250" width="340" height="340" rx="40" fill="#1E293B"/><rect x="425" y="590" width="36" height="80" rx="10" fill="#94A3B8"/><rect x="539" y="590" width="36" height="80" rx="10" fill="#94A3B8"/><rect x="410" y="345" width="180" height="28" rx="14" fill="#38BDF8"/><rect x="410" y="405" width="180" height="28" rx="14" fill="#38BDF8"/><rect x="430" y="470" width="140" height="32" rx="8" fill="#E2E8F0"/>';
  }
  if (title.includes('장패드') || title.includes('데스크 매트')) {
    return '<rect x="190" y="320" width="620" height="310" rx="28" fill="#1E3A5F"/><rect x="220" y="350" width="560" height="250" rx="16" fill="none" stroke="#93C5FD" stroke-width="4" stroke-dasharray="14 10"/>';
  }
  if (title.includes('파우치') || title.includes('큐브')) {
    return '<rect x="240" y="280" width="360" height="250" rx="28" fill="#1E3A5F"/><rect x="410" y="390" width="350" height="240" rx="28" fill="#7C4A2D" stroke="#FFFFFF" stroke-width="10"/>';
  }
  if (title.includes('시계')) {
    return '<rect x="230" y="330" width="540" height="250" rx="28" fill="#111827"/><text x="500" y="485" text-anchor="middle" font-family="monospace" font-size="116" font-weight="700" fill="#F8FAFC">09:30</text>';
  }
  if (title.includes('랜턴')) {
    return '<rect x="380" y="270" width="240" height="320" rx="48" fill="#FEF3C7" stroke="#2F5233" stroke-width="18"/><rect x="355" y="230" width="290" height="58" rx="20" fill="#2F5233"/><rect x="355" y="575" width="290" height="64" rx="20" fill="#1C241E"/>';
  }
  if (title.includes('트렁크') || title.includes('정리함')) {
    return '<rect x="220" y="330" width="560" height="290" rx="22" fill="#1F2937"/><line x1="406" y1="330" x2="406" y2="620" stroke="#9CA3AF" stroke-width="8"/><line x1="594" y1="330" x2="594" y2="620" stroke="#9CA3AF" stroke-width="8"/>';
  }
  if (title.includes('청소기')) {
    return '<rect x="250" y="410" width="440" height="120" rx="60" fill="#111827"/><rect x="650" y="438" width="140" height="64" rx="14" fill="#3B82F6"/><rect x="340" y="520" width="84" height="145" rx="24" fill="#374151"/>';
  }
  return fallback;
}

export function renderProductSvg(params: {
  itemNo: string;
  title: string;
  categoryName: string;
  catalogCode?: string;
}): string {
  const theme = THEMES[params.categoryName] ?? THEMES['주방·생활용품']!;
  const safeTitle = escapeXml(params.title.slice(0, 26));
  const safeCategory = escapeXml(params.categoryName);
  const motif = pickProductSilhouette(params.title, theme.silhouette);

  // 1000x1000 pure #FFFFFF outer studio canvas (Coupang WING WING-IMG-001 compliant 1:1 white studio frame)
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <rect width="1000" height="1000" fill="#FFFFFF"/>
  <rect x="64" y="64" width="872" height="872" rx="44" fill="${theme.bgSoft}" stroke="#E5E7EB" stroke-width="3"/>
  <text x="500" y="152" text-anchor="middle" font-family="Pretendard, Malgun Gothic, sans-serif" font-size="24" font-weight="700" fill="${theme.accent}" letter-spacing="3">${escapeXml(theme.badge)}</text>
  <g>${motif}</g>
  <rect x="116" y="758" width="768" height="130" rx="20" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="2"/>
  <text x="150" y="812" font-family="Pretendard, Malgun Gothic, sans-serif" font-size="24" font-weight="600" fill="${theme.accent}">${safeCategory}</text>
  <text x="150" y="856" font-family="Pretendard, Malgun Gothic, sans-serif" font-size="30" font-weight="700" fill="${theme.ink}">${safeTitle}</text>
</svg>`;
}
