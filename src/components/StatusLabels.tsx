import React from 'react';
import type { AppointmentStatus, DoctorStatus, PatientCategory, PatientStatus } from '../types';

/**
 * Unboxed typographic status and category labels per clean SaaS table discipline
 * (no decorative pill boxes or capsules; paired with semantic text colors and explicit text).
 */
export const CategoryLabel: React.FC<{ category: PatientCategory }> = ({ category }) => (
  <span
    className={`text-sm font-medium ${
      category === 'Ortho' ? 'text-[#173782]' : 'text-slate-700'
    }`}
  >
    {category}
  </span>
);

export const PatientStatusLabel: React.FC<{ status: PatientStatus | DoctorStatus }> = ({ status }) => (
  <span
    className={`text-sm font-medium ${
      status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
    }`}
  >
    {status}
  </span>
);

export const AppointmentStatusLabel: React.FC<{ status: AppointmentStatus }> = ({ status }) => {
  const colorMap: Record<AppointmentStatus, string> = {
    Upcoming: 'text-amber-700',
    Completed: 'text-emerald-700',
    Missed: 'text-red-600 font-semibold',
    Cancelled: 'text-slate-500 line-through',
    Rescheduled: 'text-slate-600',
  };
  return <span className={`text-sm font-medium ${colorMap[status]}`}>{status}</span>;
};
