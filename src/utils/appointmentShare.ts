import type { Appointment, AppointmentStatus, Patient } from '../types';
import {
  formatDateFriendly,
  formatTime12h,
  sortAppointmentsChronologically,
} from './appointmentLogic';
import { getCategoryColor, getDoctorColor } from './colorUtils';

export interface ScheduleShareOptions {
  clinicName: string;
  date: string; // YYYY-MM-DD
  todayStr: string;
  doctorName?: string; // undefined or 'All' means all doctors
  appointments: Appointment[];
  patientsById: Map<string, Patient>;
  includePhones: boolean;
  includeInactiveStatuses: boolean; // Cancelled & Rescheduled
}

export function filterAppointmentsForSchedule(options: ScheduleShareOptions): Appointment[] {
  const { date, doctorName, appointments, includeInactiveStatuses } = options;
  return sortAppointmentsChronologically(
    appointments.filter((a) => {
      if (a.date !== date) return false;
      if (doctorName && doctorName !== 'All' && a.doctorName !== doctorName) return false;
      if (!includeInactiveStatuses && (a.status === 'Cancelled' || a.status === 'Rescheduled')) {
        return false;
      }
      return true;
    }),
    'asc'
  );
}

function formatLongDate(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function buildWhatsAppScheduleText(options: ScheduleShareOptions): string {
  const rows = filterAppointmentsForSchedule(options);
  const clinic = options.clinicName.trim() || 'DentaDesk Clinic';
  const dateLabel = formatLongDate(options.date);
  const doctorLabel =
    options.doctorName && options.doctorName !== 'All' ? options.doctorName : 'All Doctors';

  const lines: string[] = [
    `*${clinic}*`,
    `Appointments — ${dateLabel}`,
    `Doctor: ${doctorLabel}`,
    `Total: ${rows.length}`,
    '',
  ];

  if (rows.length === 0) {
    lines.push('No appointments scheduled for this day.');
    return lines.join('\n');
  }

  rows.forEach((appt, idx) => {
    const patient = options.patientsById.get(appt.patientId.trim().toUpperCase());
    const idParts = [appt.patientId];
    if (patient?.fileNumber) idParts.push(`File #${patient.fileNumber}`);
    const cat = patient?.category ? ` · ${patient.category}` : '';
    lines.push(
      `${idx + 1}. *${formatTime12h(appt.time)}* — ${appt.patientName} (${idParts.join(' / ')}${cat})`
    );
    const meta: string[] = [appt.doctorName, `${appt.durationMinutes} min`, appt.status];
    if (options.includePhones && patient?.phone1) {
      meta.push(patient.phone1);
    }
    lines.push(`   ${meta.join(' · ')}`);
    if (appt.notes) {
      lines.push(`   Note: ${appt.notes}`);
    }
  });

  return lines.join('\n');
}

function getStatusColors(status: AppointmentStatus): {
  bg: string;
  text: string;
  border: string;
} {
  switch (status) {
    case 'Completed':
      return { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' };
    case 'Missed':
      return { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca' };
    case 'Cancelled':
      return { bg: '#f1f5f9', text: '#475569', border: '#cbd5e1' };
    case 'Rescheduled':
      return { bg: '#eef2fa', text: '#173782', border: '#c7d2fe' };
    default:
      return { bg: '#fffbeb', text: '#b45309', border: '#fde68a' };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 0 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

export function renderScheduleToCanvas(options: ScheduleShareOptions): HTMLCanvasElement {
  const rows = filterAppointmentsForSchedule(options);
  const clinic = options.clinicName.trim() || 'DentaDesk Clinic';
  const doctorLabel =
    options.doctorName && options.doctorName !== 'All' ? options.doctorName : 'All Doctors';
  const friendlyDate = formatDateFriendly(options.date, options.todayStr);
  const fullDate = formatLongDate(options.date);

  const width = 1080;
  const padX = 56;
  const headerH = 228;
  const statsH = 92;
  const tableHeaderH = 54;
  const rowH = 104;
  const emptyH = 180;
  const footerH = 76;
  const bodyH = rows.length === 0 ? emptyH : tableHeaderH + rows.length * rowH;
  const height = headerH + statsH + bodyH + footerH + 36;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const fontSans = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const fontMono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

  // Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Navy top header banner
  ctx.fillStyle = '#173782';
  ctx.fillRect(0, 0, width, headerH);

  // Accent bar
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(0, headerH - 6, width, 6);

  // Brand tag
  ctx.fillStyle = '#c7d2fe';
  ctx.font = `700 18px ${fontSans}`;
  ctx.fillText('APPOINTMENT SCHEDULE', padX, 58);

  // Clinic name
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 44px ${fontSans}`;
  ctx.fillText(truncateText(ctx, clinic, width - padX * 2), padX, 114);

  // Date & doctor line
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `500 24px ${fontSans}`;
  const dateDisplay = friendlyDate === fullDate ? fullDate : `${friendlyDate} · ${fullDate}`;
  ctx.fillText(truncateText(ctx, dateDisplay, width - padX * 2), padX, 158);

  ctx.fillStyle = '#bfdbfe';
  ctx.font = `600 21px ${fontSans}`;
  ctx.fillText(`Doctor: ${truncateText(ctx, doctorLabel, width - padX * 2 - 120)}`, padX, 194);

  // Stats strip
  const upcomingCount = rows.filter((a) => a.status === 'Upcoming').length;
  const completedCount = rows.filter((a) => a.status === 'Completed').length;
  const missedCount = rows.filter((a) => a.status === 'Missed').length;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, headerH, width, statsH);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, headerH + statsH);
  ctx.lineTo(width, headerH + statsH);
  ctx.stroke();

  const statItems = [
    { label: 'TOTAL', value: rows.length, color: '#0f172a' },
    { label: 'UPCOMING', value: upcomingCount, color: '#b45309' },
    { label: 'COMPLETED', value: completedCount, color: '#047857' },
    { label: 'MISSED', value: missedCount, color: missedCount > 0 ? '#b91c1c' : '#64748b' },
  ];
  const statColW = (width - padX * 2) / statItems.length;
  statItems.forEach((st, i) => {
    const x = padX + i * statColW;
    if (i > 0) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(x - 16, headerH + 20);
      ctx.lineTo(x - 16, headerH + statsH - 20);
      ctx.stroke();
    }
    ctx.fillStyle = '#64748b';
    ctx.font = `700 14px ${fontSans}`;
    ctx.fillText(st.label, x, headerH + 34);
    ctx.fillStyle = st.color;
    ctx.font = `700 32px ${fontMono}`;
    ctx.fillText(String(st.value), x, headerH + 72);
  });

  // Main card area
  const cardTop = headerH + statsH + 20;
  const cardX = 32;
  const cardW = width - cardX * 2;
  drawRoundedRect(ctx, cardX, cardTop, cardW, bodyH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (rows.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 24px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText('No appointments scheduled for this selection.', width / 2, cardTop + emptyH / 2 + 8);
    ctx.textAlign = 'left';
  } else {
    // Column positions
    const colTimeX = cardX + 28;
    const colPatientX = cardX + 186;
    const colDoctorX = cardX + 616;
    const colStatusRight = cardX + cardW - 28;

    // Table header
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cardX + 16, cardTop);
    ctx.lineTo(cardX + cardW - 16, cardTop);
    ctx.arcTo(cardX + cardW, cardTop, cardX + cardW, cardTop + 16, 16);
    ctx.lineTo(cardX + cardW, cardTop + tableHeaderH);
    ctx.lineTo(cardX, cardTop + tableHeaderH);
    ctx.lineTo(cardX, cardTop + 16);
    ctx.arcTo(cardX, cardTop, cardX + 16, cardTop, 16);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(cardX, cardTop + tableHeaderH);
    ctx.lineTo(cardX + cardW, cardTop + tableHeaderH);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = `700 15px ${fontSans}`;
    ctx.fillText('TIME', colTimeX, cardTop + 33);
    ctx.fillText('PATIENT', colPatientX, cardTop + 33);
    ctx.fillText('DOCTOR', colDoctorX, cardTop + 33);
    ctx.textAlign = 'right';
    ctx.fillText('STATUS', colStatusRight, cardTop + 33);
    ctx.textAlign = 'left';

    rows.forEach((appt, idx) => {
      const y = cardTop + tableHeaderH + idx * rowH;
      const patient = options.patientsById.get(appt.patientId.trim().toUpperCase());

      if (appt.status === 'Missed') {
        ctx.fillStyle = '#fef2f2';
        ctx.fillRect(cardX + 1, y + 1, cardW - 2, rowH - 2);
      } else if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(cardX + 1, y + 1, cardW - 2, rowH - 2);
      }

      if (idx > 0) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cardX, y);
        ctx.lineTo(cardX + cardW, y);
        ctx.stroke();
      }

      // Doctor color left accent bar on each row
      const docTheme = getDoctorColor(appt.doctorId || appt.doctorName);
      ctx.fillStyle = appt.status === 'Missed' ? '#dc2626' : docTheme.hex;
      ctx.fillRect(cardX + 1, y + 1, 7, rowH - 2);

      // Time + duration
      ctx.fillStyle = '#173782';
      ctx.font = `700 22px ${fontMono}`;
      ctx.fillText(formatTime12h(appt.time), colTimeX, y + 46);
      ctx.fillStyle = '#64748b';
      ctx.font = `500 16px ${fontSans}`;
      ctx.fillText(`${appt.durationMinutes} min`, colTimeX, y + 74);

      // Patient name + ID / File No. + Category + optional phone
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 22px ${fontSans}`;
      ctx.fillText(truncateText(ctx, appt.patientName, 405), colPatientX, y + 42);

      const idParts = [appt.patientId];
      if (patient?.fileNumber) idParts.push(`File #${patient.fileNumber}`);
      if (patient?.category) idParts.push(patient.category);
      if (options.includePhones && patient?.phone1) idParts.push(patient.phone1);

      ctx.fillStyle = '#475569';
      ctx.font = `500 16px ${fontMono}`;
      ctx.fillText(truncateText(ctx, idParts.join(' · '), 405), colPatientX, y + 73);

      // Doctor name with color swatch
      ctx.fillStyle = docTheme.hex;
      ctx.beginPath();
      ctx.arc(colDoctorX - 10, y + 46, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.font = `600 19px ${fontSans}`;
      ctx.fillText(truncateText(ctx, appt.doctorName, 200), colDoctorX + 2, y + 52);

      // Optional category tiny color label
      if (patient?.category) {
        const catTheme = getCategoryColor(patient.category);
        ctx.fillStyle = catTheme.hex;
        ctx.font = `700 13px ${fontSans}`;
        ctx.fillText(patient.category.toUpperCase(), colDoctorX + 2, y + 76);
      }

      // Status pill
      const colors = getStatusColors(appt.status);
      ctx.font = `700 16px ${fontSans}`;
      const statusText = appt.status.toUpperCase();
      const pillW = Math.max(114, ctx.measureText(statusText).width + 28);
      const pillH = 36;
      const pillX = colStatusRight - pillW;
      const pillY = y + (rowH - pillH) / 2;

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 8);
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = colors.text;
      ctx.textAlign = 'center';
      ctx.fillText(statusText, pillX + pillW / 2, pillY + 24);
      ctx.textAlign = 'left';
    });
  }

  // Footer
  const footerY = cardTop + bodyH + 44;
  ctx.fillStyle = '#64748b';
  ctx.font = `500 16px ${fontSans}`;
  ctx.fillText('Generated by DentaDesk · Google Sheets & Calendar', padX, footerY);
  ctx.textAlign = 'right';
  const generatedTime = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  }).format(new Date());
  ctx.fillText(`Exported ${generatedTime}`, width - padX, footerY);
  ctx.textAlign = 'left';

  return canvas;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate PNG image.'));
      },
      'image/png',
      1
    );
  });
}
