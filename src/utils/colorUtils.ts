import type { Doctor, PatientCategory } from '../types';

export interface ColorTheme {
  hex: string;
  softBg: string;
  text: string;
  border: string;
  barClass: string;
  dotClass: string;
  textClass: string;
  softBgClass: string;
  borderClass: string;
}

const DOCTOR_PALETTE: ColorTheme[] = [
  {
    hex: '#2563eb',
    softBg: '#eff6ff',
    text: '#1d4ed8',
    border: '#bfdbfe',
    barClass: 'bg-blue-600',
    dotClass: 'bg-blue-600',
    textClass: 'text-blue-700',
    softBgClass: 'bg-blue-50',
    borderClass: 'border-blue-200',
  },
  {
    hex: '#7c3aed',
    softBg: '#f5f3ff',
    text: '#6d28d9',
    border: '#ddd6fe',
    barClass: 'bg-violet-600',
    dotClass: 'bg-violet-600',
    textClass: 'text-violet-700',
    softBgClass: 'bg-violet-50',
    borderClass: 'border-violet-200',
  },
  {
    hex: '#0d9488',
    softBg: '#f0fdfa',
    text: '#0f766e',
    border: '#99f6e4',
    barClass: 'bg-teal-600',
    dotClass: 'bg-teal-600',
    textClass: 'text-teal-700',
    softBgClass: 'bg-teal-50',
    borderClass: 'border-teal-200',
  },
  {
    hex: '#ea580c',
    softBg: '#fff7ed',
    text: '#c2410c',
    border: '#fed7aa',
    barClass: 'bg-orange-600',
    dotClass: 'bg-orange-600',
    textClass: 'text-orange-700',
    softBgClass: 'bg-orange-50',
    borderClass: 'border-orange-200',
  },
  {
    hex: '#db2777',
    softBg: '#fdf2f8',
    text: '#be185d',
    border: '#fbcfe8',
    barClass: 'bg-pink-600',
    dotClass: 'bg-pink-600',
    textClass: 'text-pink-700',
    softBgClass: 'bg-pink-50',
    borderClass: 'border-pink-200',
  },
  {
    hex: '#0891b2',
    softBg: '#ecfeff',
    text: '#0e7490',
    border: '#a5f3fc',
    barClass: 'bg-cyan-600',
    dotClass: 'bg-cyan-600',
    textClass: 'text-cyan-700',
    softBgClass: 'bg-cyan-50',
    borderClass: 'border-cyan-200',
  },
  {
    hex: '#ca8a04',
    softBg: '#fefce8',
    text: '#a16207',
    border: '#fef08a',
    barClass: 'bg-yellow-600',
    dotClass: 'bg-yellow-600',
    textClass: 'text-yellow-800',
    softBgClass: 'bg-yellow-50',
    borderClass: 'border-yellow-200',
  },
  {
    hex: '#059669',
    softBg: '#ecfdf5',
    text: '#047857',
    border: '#a7f3d0',
    barClass: 'bg-emerald-600',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
    softBgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
];

export const CATEGORY_COLORS: Record<PatientCategory, ColorTheme> = {
  Ortho: {
    hex: '#4f46e5',
    softBg: '#eef2ff',
    text: '#3730a3',
    border: '#c7d2fe',
    barClass: 'bg-indigo-600',
    dotClass: 'bg-indigo-600',
    textClass: 'text-indigo-700',
    softBgClass: 'bg-indigo-50',
    borderClass: 'border-indigo-200',
  },
  General: {
    hex: '#0d9488',
    softBg: '#f0fdfa',
    text: '#0f766e',
    border: '#99f6e4',
    barClass: 'bg-teal-600',
    dotClass: 'bg-teal-600',
    textClass: 'text-teal-700',
    softBgClass: 'bg-teal-50',
    borderClass: 'border-teal-200',
  },
  Aligner: {
    hex: '#0284c7',
    softBg: '#f0f9ff',
    text: '#0369a1',
    border: '#bae6fd',
    barClass: 'bg-sky-600',
    dotClass: 'bg-sky-600',
    textClass: 'text-sky-700',
    softBgClass: 'bg-sky-50',
    borderClass: 'border-sky-200',
  },
};

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getDoctorColor(
  doctorIdOrName: string,
  doctors?: Doctor[]
): ColorTheme {
  const key = (doctorIdOrName || '').trim().toUpperCase();
  if (doctors && doctors.length > 0 && key) {
    const idx = doctors.findIndex(
      (d) =>
        d.doctorId.trim().toUpperCase() === key ||
        d.doctorName.trim().toUpperCase() === key
    );
    if (idx >= 0) {
      return DOCTOR_PALETTE[idx % DOCTOR_PALETTE.length];
    }
  }
  if (!key) return DOCTOR_PALETTE[0];
  return DOCTOR_PALETTE[hashString(key) % DOCTOR_PALETTE.length];
}

export function getCategoryColor(category: PatientCategory): ColorTheme {
  return CATEGORY_COLORS[category] || CATEGORY_COLORS.General;
}
