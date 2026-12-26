import React from 'react';
import type {
  AppointmentStatus,
  Doctor,
  DoctorStatus,
  PatientCategory,
  PatientStatus,
} from '../types';
import { getCategoryColor, getDoctorColor } from '../utils/colorUtils';

/**
 * Clean typographic status, category, and doctor labels with crisp color indicators.
 */
export const CategoryLabel: React.FC<{ category: PatientCategory }> = ({ category }) => {
  const theme = getCategoryColor(category);
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${theme.textClass}`}>
      <span
        className={`h-2 w-2 rounded-full shrink-0 ${theme.dotClass}`}
        aria-hidden="true"
      />
      {category}
    </span>
  );
};

export const DoctorLabel: React.FC<{
  doctorId?: string;
  doctorName: string;
  doctors?: Doctor[];
}> = ({ doctorId, doctorName, doctors }) => {
  const theme = getDoctorColor(doctorId || doctorName, doctors);
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-800 whitespace-nowrap">
      <span
        className={`h-3.5 w-1 rounded-full shrink-0 ${theme.barClass}`}
        aria-hidden="true"
      />
      <span>{doctorName}</span>
    </span>
  );
};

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
