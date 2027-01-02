// server.ts
import express2 from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import "dotenv/config";

// server/apiApp.ts
import express from "express";
import crypto from "crypto";
import "dotenv/config";

// src/utils/appointmentLogic.ts
function formatAppointmentId(num) {
  return `APT-${String(num).padStart(4, "0")}`;
}
function generateNextAppointmentId(existingIds) {
  let maxNum = 0;
  const used = /* @__PURE__ */ new Set();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^APT-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(formatAppointmentId(candidate).toUpperCase())) {
    candidate += 1;
  }
  return formatAppointmentId(candidate);
}
function generateNextDoctorId(existingIds) {
  let maxNum = 0;
  const used = /* @__PURE__ */ new Set();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^DOC-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`DOC-${String(candidate).padStart(3, "0")}`)) {
    candidate += 1;
  }
  return `DOC-${String(candidate).padStart(3, "0")}`;
}
function getLocalDateString(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || void 0,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
function addDaysToDateString(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
function zonedDateTimeToUtcMs(dateStr, timeStr, timeZone) {
  const [y, m, d] = (dateStr || "1970-01-01").split("-").map(Number);
  const [hh, mm] = (timeStr || "00:00").split(":").map(Number);
  if (!timeZone) {
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
  }
  try {
    const utcGuess = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
    const parts = formatter.formatToParts(new Date(utcGuess));
    const py = Number(parts.find((p) => p.type === "year")?.value);
    const pm = Number(parts.find((p) => p.type === "month")?.value);
    const pd = Number(parts.find((p) => p.type === "day")?.value);
    let ph = Number(parts.find((p) => p.type === "hour")?.value);
    if (ph === 24) ph = 0;
    const pmin = Number(parts.find((p) => p.type === "minute")?.value);
    const ps = Number(parts.find((p) => p.type === "second")?.value);
    const zonedAsUtc = Date.UTC(py, pm - 1, pd, ph, pmin, ps, 0);
    const offsetMs = zonedAsUtc - utcGuess;
    return utcGuess - offsetMs;
  } catch {
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
  }
}
function formatTime12h(time24) {
  if (!time24 || !time24.includes(":")) return time24 || "";
  const [hStr, mStr] = time24.split(":");
  let h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return time24;
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${(mStr || "00").padStart(2, "0")} ${suffix}`;
}
function formatDateFriendly(dateStr, todayStr) {
  if (!dateStr) return "\u2014";
  if (todayStr) {
    if (dateStr === todayStr) return "Today";
    if (dateStr === addDaysToDateString(todayStr, 1)) return "Tomorrow";
    if (dateStr === addDaysToDateString(todayStr, -1)) return "Yesterday";
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  }).format(dt);
}
function buildCalendarEventTitle(patientId, patientName, doctorName) {
  return `${patientId} | ${patientName} | ${doctorName}`;
}
function buildCalendarEventDescription(params) {
  const { appointment, patient } = params;
  const phones = patient ? [patient.phone1, patient.phone2, patient.phone3, patient.additionalPhones].filter(Boolean).join(", ") : "";
  const lines = [
    `Appointment ID: ${appointment.appointmentId}`,
    `Patient ID: ${appointment.patientId}`,
    `Patient Name: ${appointment.patientName}`,
    `Category: ${patient?.category ?? "Unknown"}`,
    `Phone Numbers: ${phones || "Not provided"}`,
    `Doctor: ${appointment.doctorName}`,
    `Status: ${appointment.status}`
  ];
  if (appointment.originalAppointmentId) {
    lines.push(`Rescheduled From: ${appointment.originalAppointmentId}`);
  }
  if (appointment.notes) {
    lines.push(`Notes: ${appointment.notes}`);
  }
  return lines.join("\n");
}
function isAppointmentMissed(appt, nowMs, gracePeriodMinutes, timeZone) {
  if (appt.status !== "Upcoming") return false;
  const startMs = zonedDateTimeToUtcMs(appt.date, appt.time, timeZone);
  const cutoffMs = startMs + gracePeriodMinutes * 60 * 1e3;
  return nowMs > cutoffMs;
}
function detectPendingAlerts(params) {
  const { appointments, existingNotifications, patientsById, settings, nowMs } = params;
  const existingKeys = new Set(
    existingNotifications.map((n) => `${n.appointmentId}::${n.type}`)
  );
  const newlyMissedAppointments = [];
  const alertsToCreate = [];
  const nowIso = new Date(nowMs).toISOString();
  for (const appt of appointments) {
    if (appt.status !== "Upcoming") continue;
    const patient = patientsById.get(appt.patientId.toUpperCase());
    const startMs = zonedDateTimeToUtcMs(appt.date, appt.time, settings.timeZone);
    const diffMinutes = (startMs - nowMs) / 6e4;
    if (isAppointmentMissed(appt, nowMs, settings.gracePeriodMinutes, settings.timeZone)) {
      newlyMissedAppointments.push(appt);
      const key = `${appt.appointmentId}::missed`;
      if (settings.missedAlertsEnabled && !appt.missedAlertSent && !existingKeys.has(key)) {
        existingKeys.add(key);
        alertsToCreate.push({
          notificationId: `NTF-${appt.appointmentId}-MISSED`,
          type: "missed",
          appointmentId: appt.appointmentId,
          patientId: appt.patientId,
          patientName: appt.patientName,
          category: patient?.category ?? "General",
          phone: patient?.phone1 ?? "",
          doctorName: appt.doctorName,
          scheduledDate: appt.date,
          scheduledTime: appt.time,
          message: `Missed appointment with ${appt.doctorName} scheduled for ${formatDateFriendly(appt.date)} at ${formatTime12h(appt.time)}.`,
          createdAt: nowIso,
          read: false,
          dismissed: false,
          channel: "In-App"
        });
      }
      continue;
    }
    let matchedType = null;
    let label = "";
    if (settings.reminder15mEnabled && diffMinutes >= 0 && diffMinutes <= 15) {
      matchedType = "upcoming_15m";
      label = "in 15 minutes";
    } else if (settings.reminder1hEnabled && diffMinutes > 15 && diffMinutes <= 60) {
      matchedType = "upcoming_1h";
      label = "in 1 hour";
    } else if (settings.reminder24hEnabled && diffMinutes > 60 && diffMinutes <= 24 * 60) {
      matchedType = "upcoming_24h";
      label = "within 24 hours";
    }
    if (matchedType) {
      if (matchedType === "upcoming_24h" && appt.reminder24hSent) continue;
      if (matchedType === "upcoming_1h" && appt.reminder1hSent) continue;
      const key = `${appt.appointmentId}::${matchedType}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        alertsToCreate.push({
          notificationId: `NTF-${appt.appointmentId}-${matchedType.toUpperCase()}`,
          type: matchedType,
          appointmentId: appt.appointmentId,
          patientId: appt.patientId,
          patientName: appt.patientName,
          category: patient?.category ?? "General",
          phone: patient?.phone1 ?? "",
          doctorName: appt.doctorName,
          scheduledDate: appt.date,
          scheduledTime: appt.time,
          message: `Upcoming appointment ${label} with ${appt.doctorName} at ${formatTime12h(appt.time)}.`,
          createdAt: nowIso,
          read: false,
          dismissed: false,
          channel: "In-App"
        });
      }
    }
  }
  return { newlyMissedAppointments, alertsToCreate };
}

// server/googleWorkspace.ts
var SPREADSHEET_TITLE = "PATIENT MANAGEMENT SYSTEM";
var SHEET_TABS = {
  PATIENTS: "PATIENTS",
  APPOINTMENTS: "APPOINTMENTS",
  DOCTORS: "DOCTORS",
  SETTINGS: "SETTINGS",
  NOTIFICATIONS: "NOTIFICATIONS",
  USERS: "USERS",
  LOGS: "LOGS",
  PATIENT_NOTES: "PATIENT_NOTES",
  FAMILIES: "FAMILIES",
  TRASH: "TRASH"
};
var HEADERS = {
  PATIENTS: [
    "Patient ID",
    "Patient Name",
    "Category",
    "Status",
    "Phone 1",
    "Phone 2",
    "Phone 3",
    "Other Phone Number",
    "Email Address",
    "Added Date",
    "Updated Date",
    "Address",
    "Old ID number",
    "Family ID"
  ],
  APPOINTMENTS: [
    "Appointment ID",
    "Patient ID",
    "Patient Name",
    "Doctor ID",
    "Doctor Name",
    "Appointment Date",
    "Appointment Time",
    "Duration",
    "Status",
    "Notes",
    "Created Date",
    "Updated Date",
    "Calendar Event ID",
    "Original Appointment ID",
    "Reminder 24h Sent",
    "Reminder 1h Sent",
    "Missed Alert Sent"
  ],
  DOCTORS: ["Doctor ID", "Doctor Name", "Status", "Added Date"],
  SETTINGS: ["Key", "Value"],
  NOTIFICATIONS: [
    "Notification ID",
    "Type",
    "Appointment ID",
    "Patient ID",
    "Patient Name",
    "Category",
    "Phone",
    "Doctor Name",
    "Scheduled Date",
    "Scheduled Time",
    "Message",
    "Created At",
    "Read",
    "Dismissed",
    "Channel"
  ],
  USERS: ["User ID", "Email", "Name", "Role", "Status", "Added Date"],
  LOGS: ["Timestamp", "Source", "Level", "Message"],
  PATIENT_NOTES: [
    "Note ID",
    "Patient ID",
    "Content",
    "Created At",
    "Author Email",
    "Author Name",
    "Author Type",
    "Doctor ID"
  ],
  FAMILIES: ["Family ID", "Family Name", "Notes", "Created Date"],
  TRASH: [
    "Trash ID",
    "Item Type",
    "Original ID",
    "Title",
    "Summary",
    "Payload JSON",
    "Deleted At",
    "Deleted By"
  ]
};
var GoogleApiError = class extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function googleFetch(url, accessToken, options = {}, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        ...options.headers || {}
      }
    });
    if (res.status === 204) {
      return void 0;
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.ok) {
      return json;
    }
    const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
    if (retryable && attempt < retries) {
      await sleep(400 * Math.pow(2, attempt));
      continue;
    }
    const message = json?.error?.message || json?.error_description || `Google API request failed with status ${res.status}`;
    const code = json?.error?.status || void 0;
    throw new GoogleApiError(res.status, message, code);
  }
  throw new GoogleApiError(500, "Google API request exhausted retries");
}
async function verifyGoogleAccessToken(accessToken) {
  const info = await googleFetch("https://www.googleapis.com/oauth2/v3/userinfo", accessToken, {}, 1);
  if (!info?.email) {
    throw new GoogleApiError(401, "Invalid Google access token (missing email)");
  }
  return {
    email: info.email.toLowerCase(),
    name: info.name || info.email.split("@")[0],
    picture: info.picture
  };
}
async function listDriveSpreadsheets(accessToken, nameContains) {
  const qParts = [
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    "trashed = false"
  ];
  if (nameContains && nameContains.trim()) {
    const escaped = nameContains.trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(" and "),
    pageSize: "50",
    orderBy: "modifiedTime desc",
    fields: "files(id,name,modifiedTime)",
    includeItemsFromAllDrives: "true",
    supportsAllDrives: "true"
  });
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return res.files || [];
}
var REQUIRED_SCHEMA_TABS = [
  SHEET_TABS.PATIENTS,
  SHEET_TABS.APPOINTMENTS,
  SHEET_TABS.DOCTORS,
  SHEET_TABS.SETTINGS
];
async function findPrimaryClinicSpreadsheet(accessToken) {
  const namedMatches = await listDriveSpreadsheets(accessToken, SPREADSHEET_TITLE);
  const exact = namedMatches.find((f) => f.name.trim().toUpperCase() === SPREADSHEET_TITLE);
  if (exact) return exact;
  if (namedMatches.length > 0) return namedMatches[0];
  const recent = await listDriveSpreadsheets(accessToken);
  const candidates = recent.slice(0, 8);
  for (const file of candidates) {
    try {
      const meta = await getSpreadsheetMetadata(accessToken, file.id);
      const tabSet = new Set(meta.sheets.map((s) => s.properties.title.trim().toUpperCase()));
      if (REQUIRED_SCHEMA_TABS.every((tab) => tabSet.has(tab))) {
        return file;
      }
    } catch {
    }
  }
  return null;
}
async function getSpreadsheetMetadata(accessToken, spreadsheetId) {
  return googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties(title,timeZone),sheets.properties(sheetId,title,index)`,
    accessToken
  );
}
async function readSheetValues(accessToken, spreadsheetId, range) {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );
  return res.values || [];
}
async function createClinicSpreadsheet(accessToken, owner, timeZone) {
  const body = {
    properties: {
      title: SPREADSHEET_TITLE,
      timeZone: timeZone || "Asia/Karachi"
    },
    sheets: Object.values(SHEET_TABS).map((title, index) => ({
      properties: {
        title,
        index,
        gridProperties: {
          frozenRowCount: 1
        }
      }
    }))
  };
  const created = await googleFetch("https://sheets.googleapis.com/v4/spreadsheets", accessToken, {
    method: "POST",
    body: JSON.stringify(body)
  });
  const spreadsheetId = created.spreadsheetId;
  await ensureClinicSchema(accessToken, spreadsheetId, owner, timeZone);
  return {
    spreadsheetId,
    spreadsheetName: created.properties.title || SPREADSHEET_TITLE
  };
}
async function ensureClinicSchema(accessToken, spreadsheetId, owner, defaultTimeZone) {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTabs = /* @__PURE__ */ new Map();
  for (const s of meta.sheets) {
    existingTabs.set(s.properties.title, s.properties.sheetId);
  }
  const addRequests = [];
  for (const tab of Object.values(SHEET_TABS)) {
    if (!existingTabs.has(tab)) {
      addRequests.push({
        addSheet: {
          properties: {
            title: tab,
            gridProperties: { frozenRowCount: 1 }
          }
        }
      });
    }
  }
  if (addRequests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      { method: "POST", body: JSON.stringify({ requests: addRequests }) }
    );
  }
  const updatedMeta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const patientsSheetId = updatedMeta.sheets.find(
    (s) => s.properties.title === SHEET_TABS.PATIENTS
  )?.properties.sheetId;
  const ranges = Object.values(SHEET_TABS).map((tab) => `'${tab}'!A1:Q2`);
  const batchRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&")}`,
    accessToken
  );
  const headerData = [];
  const tabs = Object.values(SHEET_TABS);
  for (let idx = 0; idx < tabs.length; idx++) {
    const tab = tabs[idx];
    const vals = batchRes.valueRanges?.[idx]?.values || [];
    if (vals.length === 0 || (vals[0] || []).length === 0) {
      headerData.push({
        range: `'${tab}'!A1`,
        values: [[...HEADERS[tab]]]
      });
    } else if (tab === SHEET_TABS.PATIENTS) {
      const headerRow = vals[0] || [];
      if (isLegacyPatientsHeader(headerRow)) {
        const allLegacyRows = await readSheetValues(
          accessToken,
          spreadsheetId,
          `'${SHEET_TABS.PATIENTS}'!A2:N`
        );
        const migratedRows = allLegacyRows.map((r) => rowToPatientLegacy(r)).filter((p) => p !== null).map(patientToRow);
        await googleFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            spreadsheetId
          )}/values/${encodeURIComponent(`'${SHEET_TABS.PATIENTS}'!A:Z`)}:clear`,
          accessToken,
          { method: "POST" }
        );
        await googleFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            spreadsheetId
          )}/values/${encodeURIComponent(`'${SHEET_TABS.PATIENTS}'!A1:N${migratedRows.length + 1}`)}?valueInputOption=RAW`,
          accessToken,
          {
            method: "PUT",
            body: JSON.stringify({
              values: [[...HEADERS.PATIENTS], ...migratedRows]
            })
          }
        );
      } else {
        const needsHeaderSync = HEADERS.PATIENTS.some(
          (expected, i) => (headerRow[i] || "").trim().toLowerCase() !== expected.toLowerCase()
        );
        if (needsHeaderSync) {
          headerData.push({
            range: `'${SHEET_TABS.PATIENTS}'!A1:N1`,
            values: [[...HEADERS.PATIENTS]]
          });
        }
      }
    } else if (tab === SHEET_TABS.PATIENT_NOTES) {
      const headerRow = vals[0] || [];
      if (!(headerRow[6] || "").trim() || !(headerRow[7] || "").trim()) {
        headerData.push({
          range: `'${SHEET_TABS.PATIENT_NOTES}'!G1:H1`,
          values: [[HEADERS.PATIENT_NOTES[6], HEADERS.PATIENT_NOTES[7]]]
        });
      }
    }
  }
  if (headerData.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          valueInputOption: "RAW",
          data: headerData
        })
      }
    );
  }
  if (patientsSheetId !== void 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: patientsSheetId,
                  startColumnIndex: 4,
                  endColumnIndex: 8
                },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: "TEXT" }
                  }
                },
                fields: "userEnteredFormat.numberFormat"
              }
            }
          ]
        })
      }
    ).catch(() => {
    });
  }
  const existingSettings = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${SHEET_TABS.SETTINGS}'!A2:B50`
  );
  if (existingSettings.length === 0) {
    const defaults = [
      ["spreadsheetId", spreadsheetId],
      ["spreadsheetName", updatedMeta.properties.title || SPREADSHEET_TITLE],
      ["calendarId", "primary"],
      ["calendarName", "Primary Calendar"],
      ["connectedAccount", owner.email],
      ["timeZone", defaultTimeZone || "Asia/Karachi"],
      ["defaultDurationMinutes", "30"],
      ["gracePeriodMinutes", "30"],
      ["reminder24hEnabled", "true"],
      ["reminder1hEnabled", "true"],
      ["reminder15mEnabled", "true"],
      ["missedAlertsEnabled", "true"],
      ["browserNotificationsEnabled", "true"],
      ["emailNotificationsEnabled", "false"],
      ["notificationRecipients", owner.email],
      ["calendarSyncToken", ""],
      ["lastSyncedAt", (/* @__PURE__ */ new Date()).toISOString()],
      ["clinicName", "DentaDesk Clinic"],
      ["allowDoctorNotes", "true"]
    ];
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${SHEET_TABS.SETTINGS}'!A2:B${defaults.length + 1}`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({ values: defaults })
      }
    );
  }
  const existingUsers = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${SHEET_TABS.USERS}'!A2:F100`
  );
  const ownerExists = existingUsers.some(
    (r) => (r[1] || "").trim().toLowerCase() === owner.email.toLowerCase()
  );
  if (existingUsers.length === 0 || !ownerExists) {
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    await appendRows(accessToken, spreadsheetId, SHEET_TABS.USERS, [
      [
        `USR-${String(existingUsers.length + 1).padStart(3, "0")}`,
        owner.email,
        owner.name,
        "Administrator",
        "Active",
        today
      ]
    ]);
  }
}
async function appendRows(accessToken, spreadsheetId, tabName, rows) {
  if (rows.length === 0) return;
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ values: chunk })
      }
    );
  }
}
async function replaceTabRows(accessToken, spreadsheetId, tabName, colEnd, rows) {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A2:${colEnd}`)}:clear`,
    accessToken,
    { method: "POST", body: JSON.stringify({}) }
  );
  if (rows.length === 0) return;
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const startRow = i + 2;
    const endRow = startRow + chunk.length - 1;
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A${startRow}:${colEnd}${endRow}`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({ values: chunk })
      }
    );
  }
}
async function appendLog(accessToken, spreadsheetId, level, source, message) {
  try {
    await appendRows(accessToken, spreadsheetId, SHEET_TABS.LOGS, [
      [(/* @__PURE__ */ new Date()).toISOString(), source, level, message]
    ]);
  } catch {
  }
}
function isLegacyPatientsHeader(headerRow) {
  if (!headerRow || headerRow.length === 0) return false;
  const colD = (headerRow[3] || "").trim().toLowerCase();
  const colH = (headerRow[7] || "").trim().toLowerCase();
  return colD.includes("phone") && colH === "status";
}
function rowToPatientLegacy(row) {
  const patientId = (row[0] || "").trim();
  if (!patientId) return null;
  const catRaw = (row[2] || "").trim();
  const category = catRaw === "Ortho" ? "Ortho" : "General";
  const statRaw = (row[7] || "").trim();
  const status = statRaw === "Inactive" ? "Inactive" : "Active";
  return {
    patientId,
    fileNumber: (row[10] || "").trim() || void 0,
    familyId: (row[11] || "").trim() || void 0,
    patientName: (row[1] || "").trim(),
    category,
    phone1: String(row[3] ?? "").replace(/^'/, "").trim(),
    phone2: String(row[4] ?? "").replace(/^'/, "").trim(),
    phone3: String(row[5] ?? "").replace(/^'/, "").trim(),
    additionalPhones: String(row[6] ?? "").replace(/^'/, "").trim(),
    emailAddress: "",
    address: "",
    status,
    addedDate: (row[8] || "").trim(),
    updatedDate: (row[9] || "").trim()
  };
}
function rowToPatient(row) {
  const patientId = (row[0] || "").trim();
  if (!patientId) return null;
  const catRaw = (row[2] || "").trim();
  const category = catRaw === "Ortho" ? "Ortho" : "General";
  const statRaw = (row[3] || "").trim();
  const status = statRaw === "Inactive" ? "Inactive" : "Active";
  return {
    patientId,
    patientName: (row[1] || "").trim(),
    category,
    status,
    phone1: String(row[4] ?? "").replace(/^'/, "").trim(),
    phone2: String(row[5] ?? "").replace(/^'/, "").trim(),
    phone3: String(row[6] ?? "").replace(/^'/, "").trim(),
    additionalPhones: String(row[7] ?? "").replace(/^'/, "").trim(),
    emailAddress: (row[8] || "").trim(),
    addedDate: (row[9] || "").trim(),
    updatedDate: (row[10] || "").trim(),
    address: (row[11] || "").trim(),
    fileNumber: (row[12] || "").trim() || void 0,
    familyId: (row[13] || "").trim() || void 0
  };
}
function patientToRow(p) {
  return [
    p.patientId,
    p.patientName,
    p.category,
    p.status,
    p.phone1,
    p.phone2,
    p.phone3,
    p.additionalPhones,
    p.emailAddress || "",
    p.addedDate,
    p.updatedDate,
    p.address || "",
    p.fileNumber || "",
    p.familyId || ""
  ];
}
function rowToAppointment(row) {
  const appointmentId = (row[0] || "").trim();
  if (!appointmentId) return null;
  const statusRaw = (row[8] || "Upcoming").trim();
  const allowed = ["Upcoming", "Completed", "Missed", "Cancelled", "Rescheduled"];
  const status = allowed.includes(statusRaw) ? statusRaw : "Upcoming";
  return {
    appointmentId,
    patientId: (row[1] || "").trim(),
    patientName: (row[2] || "").trim(),
    doctorId: (row[3] || "").trim(),
    doctorName: (row[4] || "").trim(),
    date: (row[5] || "").trim(),
    time: (row[6] || "").trim(),
    durationMinutes: Math.max(5, parseInt(row[7] || "30", 10) || 30),
    status,
    notes: (row[9] || "").trim(),
    createdDate: (row[10] || "").trim(),
    updatedDate: (row[11] || "").trim(),
    calendarEventId: (row[12] || "").trim(),
    originalAppointmentId: (row[13] || "").trim(),
    reminder24hSent: String(row[14] || "").toUpperCase() === "TRUE",
    reminder1hSent: String(row[15] || "").toUpperCase() === "TRUE",
    missedAlertSent: String(row[16] || "").toUpperCase() === "TRUE"
  };
}
function appointmentToRow(a) {
  return [
    a.appointmentId,
    a.patientId,
    a.patientName,
    a.doctorId,
    a.doctorName,
    a.date,
    a.time,
    String(a.durationMinutes),
    a.status,
    a.notes,
    a.createdDate,
    a.updatedDate,
    a.calendarEventId,
    a.originalAppointmentId,
    a.reminder24hSent ? "TRUE" : "FALSE",
    a.reminder1hSent ? "TRUE" : "FALSE",
    a.missedAlertSent ? "TRUE" : "FALSE"
  ];
}
function rowToDoctor(row) {
  const doctorId = (row[0] || "").trim();
  if (!doctorId) return null;
  const status = (row[2] || "").trim() === "Inactive" ? "Inactive" : "Active";
  return {
    doctorId,
    doctorName: (row[1] || "").trim(),
    status,
    addedDate: (row[3] || "").trim()
  };
}
function doctorToRow(d) {
  return [d.doctorId, d.doctorName, d.status, d.addedDate];
}
function rowToNotification(row) {
  const id = (row[0] || "").trim();
  if (!id) return null;
  const typeRaw = (row[1] || "missed").trim();
  const allowed = ["upcoming_24h", "upcoming_1h", "upcoming_15m", "missed"];
  const type = allowed.includes(typeRaw) ? typeRaw : "missed";
  const category = (row[5] || "").trim() === "Ortho" ? "Ortho" : "General";
  return {
    notificationId: id,
    type,
    appointmentId: (row[2] || "").trim(),
    patientId: (row[3] || "").trim(),
    patientName: (row[4] || "").trim(),
    category,
    phone: String(row[6] ?? "").replace(/^'/, "").trim(),
    doctorName: (row[7] || "").trim(),
    scheduledDate: (row[8] || "").trim(),
    scheduledTime: (row[9] || "").trim(),
    message: (row[10] || "").trim(),
    createdAt: (row[11] || "").trim(),
    read: String(row[12] || "").toUpperCase() === "TRUE",
    dismissed: String(row[13] || "").toUpperCase() === "TRUE",
    channel: (row[14] || "In-App").trim()
  };
}
function notificationToRow(n) {
  return [
    n.notificationId,
    n.type,
    n.appointmentId,
    n.patientId,
    n.patientName,
    n.category,
    n.phone,
    n.doctorName,
    n.scheduledDate,
    n.scheduledTime,
    n.message,
    n.createdAt,
    n.read ? "TRUE" : "FALSE",
    n.dismissed ? "TRUE" : "FALSE",
    n.channel
  ];
}
function rowToUser(row) {
  const userId = (row[0] || "").trim();
  const email = (row[1] || "").trim().toLowerCase();
  if (!userId || !email) return null;
  const roleRaw = (row[3] || "Reception").trim();
  const allowedRoles = ["Administrator", "Reception", "Doctor"];
  const role = allowedRoles.includes(roleRaw) ? roleRaw : "Reception";
  const status = (row[4] || "").trim() === "Inactive" ? "Inactive" : "Active";
  return {
    userId,
    email,
    name: (row[2] || email).trim(),
    role,
    status,
    addedDate: (row[5] || "").trim()
  };
}
function userToRow(u) {
  return [u.userId, u.email.toLowerCase(), u.name, u.role, u.status, u.addedDate];
}
function rowToPatientNote(row) {
  const noteId = (row[0] || "").trim();
  const patientId = (row[1] || "").trim();
  if (!noteId || !patientId) return null;
  const authorTypeRaw = (row[6] || "").trim().toLowerCase();
  const authorType = authorTypeRaw === "doctor" ? "doctor" : authorTypeRaw === "staff" ? "staff" : void 0;
  return {
    noteId,
    patientId,
    content: (row[2] || "").trim(),
    createdAt: (row[3] || "").trim(),
    authorEmail: (row[4] || "").trim(),
    authorName: (row[5] || "").trim(),
    authorType,
    authorDoctorId: (row[7] || "").trim() || void 0
  };
}
function patientNoteToRow(n) {
  return [
    n.noteId,
    n.patientId,
    n.content,
    n.createdAt,
    n.authorEmail,
    n.authorName,
    n.authorType || "staff",
    n.authorDoctorId || ""
  ];
}
function rowToFamily(row) {
  const familyId = (row[0] || "").trim();
  const familyName = (row[1] || "").trim();
  if (!familyId || !familyName) return null;
  return {
    familyId,
    familyName,
    notes: (row[2] || "").trim(),
    createdDate: (row[3] || "").trim()
  };
}
function familyToRow(f) {
  return [f.familyId, f.familyName, f.notes || "", f.createdDate || ""];
}
function rowToTrash(row) {
  const trashId = (row[0] || "").trim();
  if (!trashId) return null;
  const allowed = ["patient", "doctor", "appointment", "note", "family"];
  const rawType = (row[1] || "").trim().toLowerCase();
  const itemType = allowed.includes(rawType) ? rawType : "patient";
  return {
    trashId,
    itemType,
    originalId: (row[2] || "").trim(),
    title: (row[3] || "").trim(),
    summary: (row[4] || "").trim(),
    payloadJson: row[5] || "{}",
    deletedAt: (row[6] || "").trim(),
    deletedBy: (row[7] || "").trim()
  };
}
function trashToRow(t) {
  return [
    t.trashId,
    t.itemType,
    t.originalId,
    t.title,
    t.summary,
    t.payloadJson,
    t.deletedAt,
    t.deletedBy
  ];
}
function rowsToSettings(rows, spreadsheetId) {
  const map = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const k = (r[0] || "").trim();
    if (k) map.set(k, String(r[1] ?? "").trim());
  }
  const boolVal = (k, fallback) => {
    const v = map.get(k);
    if (v === void 0 || v === "") return fallback;
    return v.toLowerCase() === "true";
  };
  return {
    spreadsheetId: map.get("spreadsheetId") || spreadsheetId,
    spreadsheetName: map.get("spreadsheetName") || SPREADSHEET_TITLE,
    calendarId: map.get("calendarId") || "primary",
    calendarName: map.get("calendarName") || "Primary Calendar",
    connectedAccount: map.get("connectedAccount") || "",
    timeZone: map.get("timeZone") || "Asia/Karachi",
    defaultDurationMinutes: Math.max(5, parseInt(map.get("defaultDurationMinutes") || "30", 10) || 30),
    gracePeriodMinutes: Math.max(5, parseInt(map.get("gracePeriodMinutes") || "30", 10) || 30),
    reminder24hEnabled: boolVal("reminder24hEnabled", true),
    reminder1hEnabled: boolVal("reminder1hEnabled", true),
    reminder15mEnabled: boolVal("reminder15mEnabled", true),
    missedAlertsEnabled: boolVal("missedAlertsEnabled", true),
    browserNotificationsEnabled: boolVal("browserNotificationsEnabled", true),
    emailNotificationsEnabled: boolVal("emailNotificationsEnabled", false),
    notificationRecipients: map.get("notificationRecipients") || "",
    calendarSyncToken: map.get("calendarSyncToken") || "",
    lastSyncedAt: map.get("lastSyncedAt") || "",
    clinicName: map.get("clinicName") || "DentaDesk Clinic",
    allowDoctorNotes: boolVal("allowDoctorNotes", true)
  };
}
function settingsToRows(s) {
  return [
    ["spreadsheetId", s.spreadsheetId],
    ["spreadsheetName", s.spreadsheetName],
    ["calendarId", s.calendarId],
    ["calendarName", s.calendarName],
    ["connectedAccount", s.connectedAccount],
    ["timeZone", s.timeZone],
    ["defaultDurationMinutes", String(s.defaultDurationMinutes)],
    ["gracePeriodMinutes", String(s.gracePeriodMinutes)],
    ["reminder24hEnabled", s.reminder24hEnabled ? "true" : "false"],
    ["reminder1hEnabled", s.reminder1hEnabled ? "true" : "false"],
    ["reminder15mEnabled", s.reminder15mEnabled ? "true" : "false"],
    ["missedAlertsEnabled", s.missedAlertsEnabled ? "true" : "false"],
    ["browserNotificationsEnabled", s.browserNotificationsEnabled ? "true" : "false"],
    ["emailNotificationsEnabled", s.emailNotificationsEnabled ? "true" : "false"],
    ["notificationRecipients", s.notificationRecipients],
    ["calendarSyncToken", s.calendarSyncToken],
    ["lastSyncedAt", s.lastSyncedAt],
    ["clinicName", s.clinicName],
    ["allowDoctorNotes", s.allowDoctorNotes ? "true" : "false"]
  ];
}
async function readAllClinicData(accessToken, spreadsheetId) {
  const ranges = [
    `'${SHEET_TABS.PATIENTS}'!A1:N`,
    `'${SHEET_TABS.APPOINTMENTS}'!A2:Q`,
    `'${SHEET_TABS.DOCTORS}'!A2:D`,
    `'${SHEET_TABS.SETTINGS}'!A2:B`,
    `'${SHEET_TABS.NOTIFICATIONS}'!A2:O`,
    `'${SHEET_TABS.USERS}'!A2:F`,
    `'${SHEET_TABS.LOGS}'!A2:D`
  ];
  const batch = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?valueRenderOption=FORMATTED_VALUE&${ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&")}`,
    accessToken
  );
  const vr = batch.valueRanges || [];
  const rawPatientRows = vr[0]?.values || [];
  const patientHeader = rawPatientRows[0] || [];
  const patientDataRows = rawPatientRows.slice(1);
  const useLegacyPatients = isLegacyPatientsHeader(patientHeader);
  const patients = patientDataRows.map(useLegacyPatients ? rowToPatientLegacy : rowToPatient).filter((x) => x !== null);
  const appointments = (vr[1]?.values || []).map(rowToAppointment).filter((x) => x !== null);
  const doctors = (vr[2]?.values || []).map(rowToDoctor).filter((x) => x !== null);
  const settings = rowsToSettings(vr[3]?.values || [], spreadsheetId);
  const notifications = (vr[4]?.values || []).map(rowToNotification).filter((x) => x !== null);
  const users = (vr[5]?.values || []).map(rowToUser).filter((x) => x !== null);
  const logs = (vr[6]?.values || []).filter((r) => r[0]).slice(-50).reverse().map((r) => ({
    timestamp: r[0] || "",
    source: r[1] || "",
    level: r[2] === "ERROR" ? "ERROR" : r[2] === "WARN" ? "WARN" : "INFO",
    message: r[3] || ""
  }));
  let patientNotes = [];
  try {
    const noteRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.PATIENT_NOTES}'!A2:H`
    );
    patientNotes = noteRows.map(rowToPatientNote).filter((x) => x !== null);
  } catch {
    patientNotes = [];
  }
  let families = [];
  try {
    const familyRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.FAMILIES}'!A2:D`
    );
    families = familyRows.map(rowToFamily).filter((x) => x !== null);
  } catch {
    families = [];
  }
  let trash = [];
  try {
    const trashRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.TRASH}'!A2:H`
    );
    trash = trashRows.map(rowToTrash).filter((x) => x !== null);
  } catch {
    trash = [];
  }
  return {
    patients,
    appointments,
    doctors,
    settings,
    notifications,
    users,
    logs,
    patientNotes,
    families,
    trash
  };
}
async function ensureOptionalTab(accessToken, spreadsheetId, tabName, headers, endColLetter) {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const exists = meta.sheets.some((s) => s.properties.title === tabName);
  if (!exists) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: tabName,
                  gridProperties: { frozenRowCount: 1 }
                }
              }
            }
          ]
        })
      }
    );
  }
  const existingHeader = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${tabName}'!A1:${endColLetter}1`
  ).catch(() => []);
  const currentCols = existingHeader[0] || [];
  if (currentCols.length < headers.length) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A1:${endColLetter}1`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({ values: [[...headers]] })
      }
    );
  }
}
async function ensurePatientNotesTab(accessToken, spreadsheetId) {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.PATIENT_NOTES, HEADERS.PATIENT_NOTES, "H");
}
async function ensureFamiliesTab(accessToken, spreadsheetId) {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.FAMILIES, HEADERS.FAMILIES, "D");
}
async function ensureTrashTab(accessToken, spreadsheetId) {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.TRASH, HEADERS.TRASH, "H");
}
async function listGoogleCalendars(accessToken) {
  const res = await googleFetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    accessToken
  );
  return (res.items || []).map((c) => ({
    id: c.id,
    summary: c.summary || c.id,
    primary: c.primary,
    timeZone: c.timeZone
  }));
}
function buildEventPayload(params) {
  const { appointment, patient, timeZone } = params;
  const startMs = zonedDateTimeToUtcMs(appointment.date, appointment.time, timeZone);
  const endMs = startMs + Math.max(5, appointment.durationMinutes) * 6e4;
  let summary = buildCalendarEventTitle(
    appointment.patientId,
    appointment.patientName,
    appointment.doctorName
  );
  let colorId;
  let status = "confirmed";
  if (appointment.status === "Missed") {
    summary += " [MISSED]";
    colorId = "11";
  } else if (appointment.status === "Completed") {
    summary += " [COMPLETED]";
    colorId = "10";
  } else if (appointment.status === "Rescheduled") {
    summary += " [RESCHEDULED]";
    colorId = "8";
  } else if (appointment.status === "Cancelled") {
    summary += " [CANCELLED]";
    status = "cancelled";
  }
  return {
    summary,
    description: buildCalendarEventDescription({ appointment, patient }),
    start: {
      dateTime: new Date(startMs).toISOString(),
      timeZone
    },
    end: {
      dateTime: new Date(endMs).toISOString(),
      timeZone
    },
    status,
    ...colorId ? { colorId } : {},
    reminders: {
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 15 },
        { method: "popup", minutes: 60 },
        { method: "popup", minutes: 1440 }
      ]
    },
    extendedProperties: {
      private: {
        dentadeskAppointmentId: appointment.appointmentId,
        dentadeskPatientId: appointment.patientId
      }
    }
  };
}
async function createCalendarEvent(params) {
  const { accessToken, calendarId, appointment, patient, timeZone } = params;
  const targetCal = calendarId || "primary";
  const payload = buildEventPayload({ appointment, patient, timeZone });
  const created = await googleFetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events`,
    accessToken,
    { method: "POST", body: JSON.stringify(payload) }
  );
  return created.id;
}
async function updateCalendarEvent(params) {
  const { accessToken, calendarId, eventId, appointment, patient, timeZone } = params;
  const targetCal = calendarId || "primary";
  if (!eventId) {
    return createCalendarEvent({ accessToken, calendarId: targetCal, appointment, patient, timeZone });
  }
  const payload = buildEventPayload({ appointment, patient, timeZone });
  try {
    const updated = await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/${encodeURIComponent(eventId)}`,
      accessToken,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
    return updated.id;
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 404) {
      return createCalendarEvent({ accessToken, calendarId: targetCal, appointment, patient, timeZone });
    }
    throw err;
  }
}
async function deleteCalendarEvent(params) {
  const { accessToken, calendarId, eventId } = params;
  if (!eventId) return;
  const targetCal = calendarId || "primary";
  try {
    await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/${encodeURIComponent(eventId)}`,
      accessToken,
      { method: "DELETE" }
    );
  } catch (err) {
    if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) {
      return;
    }
    throw err;
  }
}
async function syncCalendarChanges(accessToken, calendarId, syncToken) {
  const targetCal = calendarId || "primary";
  const params = new URLSearchParams({ singleEvents: "true", showDeleted: "true", maxResults: "250" });
  if (syncToken) {
    params.set("syncToken", syncToken);
  } else {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    params.set("timeMin", since);
  }
  try {
    const res = await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events?${params.toString()}`,
      accessToken
    );
    return {
      nextSyncToken: res.nextSyncToken || syncToken || "",
      events: res.items || []
    };
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 410) {
      return syncCalendarChanges(accessToken, targetCal, void 0);
    }
    throw err;
  }
}

// src/utils/patientLogic.ts
var PATIENT_EXCEL_HEADERS = [
  "Patient ID",
  "Patient Name",
  "Category",
  "Status",
  "Phone 1",
  "Phone 2",
  "Phone 3",
  "Other Phone Number",
  "Email Address",
  "Added Date",
  "Updated Date",
  "Address"
];
var PATIENT_FULL_HEADERS = [
  ...PATIENT_EXCEL_HEADERS,
  "Old ID number",
  "Family ID"
];
function normalizePhoneText(value) {
  if (value === null || value === void 0) return "";
  let str = String(value).trim();
  if (!str) return "";
  if (str.startsWith('="') && str.endsWith('"')) {
    str = str.slice(2, -1).trim();
  }
  if (str.startsWith("'")) {
    str = str.slice(1).trim();
  }
  return str.replace(/\s+/g, " ").trim();
}
function extractPatientNumericSuffix(patientId) {
  const match = patientId.trim().match(/^PAT-(\d+)$/i);
  if (!match) return 0;
  return parseInt(match[1], 10) || 0;
}
function formatPatientId(num) {
  return `PAT-${String(num).padStart(4, "0")}`;
}
function generateNextPatientId(existingIds) {
  let maxNum = 0;
  const used = /* @__PURE__ */ new Set();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const n = extractPatientNumericSuffix(trimmed);
    if (n > maxNum) maxNum = n;
  }
  let candidate = maxNum + 1;
  while (used.has(formatPatientId(candidate).toUpperCase())) {
    candidate += 1;
  }
  return formatPatientId(candidate);
}
function generateNextFamilyId(existingIds) {
  let maxNum = 0;
  const used = /* @__PURE__ */ new Set();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^FAM-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`FAM-${String(candidate).padStart(3, "0")}`)) {
    candidate += 1;
  }
  return `FAM-${String(candidate).padStart(3, "0")}`;
}
function generateNextTrashId() {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `TRSH-${Date.now()}-${rand}`;
}
function findDuplicateOldIdNumber(patients, candidateOldId, excludePatientId) {
  const target = candidateOldId.trim().toUpperCase();
  if (!target) return null;
  const exclude = excludePatientId ? excludePatientId.trim().toUpperCase() : "";
  for (const p of patients) {
    const pid = p.patientId.trim().toUpperCase();
    if (exclude && pid === exclude) continue;
    const existingOld = (p.fileNumber || "").trim().toUpperCase();
    if (existingOld && existingOld === target) return p;
  }
  return null;
}

// server/apiApp.ts
var INITIAL_ADMIN_EMAIL = (process.env.INITIAL_ADMIN_EMAIL || "drbaburandassociates@gmail.com").toLowerCase();
var tokenCache = /* @__PURE__ */ new Map();
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing Google authorization token." });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Empty Google authorization token." });
    return;
  }
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const cached = tokenCache.get(hash);
  if (cached && cached.expiresAt > Date.now()) {
    req.accessToken = token;
    req.googleUser = cached.user;
    next();
    return;
  }
  try {
    const user = await verifyGoogleAccessToken(token);
    tokenCache.set(hash, { user, expiresAt: Date.now() + 6e4 });
    req.accessToken = token;
    req.googleUser = user;
    next();
  } catch (err) {
    const status = err instanceof GoogleApiError ? err.status : 401;
    res.status(status === 401 ? 401 : 403).json({
      error: "Google session expired or invalid. Please sign in again."
    });
  }
}
function getSpreadsheetId(req) {
  const id = String(
    req.headers["x-spreadsheet-id"] || req.query.spreadsheetId || req.body?.spreadsheetId || ""
  ).trim();
  if (!id || !/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
    throw new GoogleApiError(400, "Missing or invalid Spreadsheet ID.");
  }
  return id;
}
function resolveUserRole(users, email, ownerEmail) {
  const normalized = email.toLowerCase();
  if (normalized === INITIAL_ADMIN_EMAIL || ownerEmail && normalized === ownerEmail.toLowerCase()) {
    return "Administrator";
  }
  const match = users.find((u) => u.email.toLowerCase() === normalized);
  if (!match) {
    return users.length === 0 ? "Administrator" : null;
  }
  if (match.status !== "Active") {
    return null;
  }
  return match.role;
}
function assertRole(role, allowed) {
  if (!role) {
    throw new GoogleApiError(
      403,
      "Your Google account is not authorized or is inactive in this clinic."
    );
  }
  if (!allowed.includes(role)) {
    throw new GoogleApiError(403, `This action requires ${allowed.join(" or ")} permission.`);
  }
}
function handleError(res, err) {
  if (err instanceof GoogleApiError) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message,
      code: err.code
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  res.status(500).json({ error: message });
}
function validateCategory(val) {
  if (val === "Ortho" || val === "General") return val;
  throw new GoogleApiError(400, 'Category must strictly be "Ortho" or "General".');
}
function validatePatientStatus(val) {
  if (val === "Active" || val === "Inactive") return val;
  throw new GoogleApiError(400, 'Patient status must strictly be "Active" or "Inactive".');
}
function validateAppointmentStatus(val) {
  const allowed = [
    "Upcoming",
    "Completed",
    "Missed",
    "Cancelled",
    "Rescheduled"
  ];
  if (typeof val === "string" && allowed.includes(val)) {
    return val;
  }
  throw new GoogleApiError(400, "Invalid appointment status.");
}
function createApiApp() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "dentadesk" });
  });
  app.use("/api", requireAuth);
  app.get("/api/workspace/bootstrap", async (req, res) => {
    try {
      const requestedId = String(req.query.spreadsheetId || "").trim();
      let sheet = null;
      if (requestedId && /^[a-zA-Z0-9_-]{10,}$/.test(requestedId)) {
        try {
          const meta = await getSpreadsheetMetadata(req.accessToken, requestedId);
          sheet = { id: meta.spreadsheetId, name: meta.properties.title };
        } catch {
          sheet = null;
        }
      }
      if (!sheet) {
        const found = await findPrimaryClinicSpreadsheet(req.accessToken);
        if (found) {
          sheet = { id: found.id, name: found.name };
        }
      }
      const calendars = await listGoogleCalendars(req.accessToken).catch(() => []);
      res.json({
        user: req.googleUser,
        spreadsheet: sheet,
        calendars
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/workspace/init-spreadsheet", async (req, res) => {
    try {
      const timeZone = String(req.body?.timeZone || "Asia/Karachi").trim();
      const existingId = String(req.body?.spreadsheetId || "").trim();
      let result;
      if (existingId && /^[a-zA-Z0-9_-]{10,}$/.test(existingId)) {
        const meta = await getSpreadsheetMetadata(req.accessToken, existingId);
        await ensureClinicSchema(req.accessToken, existingId, req.googleUser, timeZone);
        result = {
          spreadsheetId: meta.spreadsheetId,
          spreadsheetName: meta.properties.title
        };
      } else {
        result = await createClinicSpreadsheet(req.accessToken, req.googleUser, timeZone);
      }
      const data = await readAllClinicData(req.accessToken, result.spreadsheetId);
      const role = resolveUserRole(data.users, req.googleUser.email, data.settings.connectedAccount) || "Administrator";
      await appendLog(
        req.accessToken,
        result.spreadsheetId,
        "INFO",
        "init",
        `Connected spreadsheet ${result.spreadsheetName}`
      );
      res.json({ ...data, currentUserRole: role });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.get("/api/drive/spreadsheets", async (req, res) => {
    try {
      const search = String(req.query.q || "").trim();
      const files = await listDriveSpreadsheets(req.accessToken, search);
      res.json({ files });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.get("/api/drive/spreadsheets/:id/tabs", async (req, res) => {
    try {
      const id = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
        throw new GoogleApiError(400, "Invalid spreadsheet ID.");
      }
      const meta = await getSpreadsheetMetadata(req.accessToken, id);
      res.json({
        spreadsheetId: meta.spreadsheetId,
        title: meta.properties.title,
        tabs: meta.sheets.map((s) => s.properties.title)
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.get("/api/drive/spreadsheets/:id/values", async (req, res) => {
    try {
      const id = String(req.params.id || "").trim();
      const tab = String(req.query.tab || "").trim();
      if (!/^[a-zA-Z0-9_-]{10,}$/.test(id) || !tab) {
        throw new GoogleApiError(400, "Spreadsheet ID and tab name are required.");
      }
      const escapedTab = tab.replace(/'/g, "''");
      const values = await readSheetValues(req.accessToken, id, `'${escapedTab}'!A1:Z5000`);
      res.json({ values });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.get("/api/calendar/list", async (req, res) => {
    try {
      const calendars = await listGoogleCalendars(req.accessToken);
      res.json({ calendars });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.get("/api/clinic/data", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      res.json({ ...data, currentUserRole: role });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/patients", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const patientName = String(req.body?.patientName || "").trim();
      if (!patientName) throw new GoogleApiError(400, "Patient name is required.");
      const category = validateCategory(req.body?.category);
      const status = validatePatientStatus(req.body?.status || "Active");
      const requestedId = String(req.body?.patientId || "").trim();
      if (requestedId) {
        const dup = data.patients.find(
          (p) => p.patientId.trim().toUpperCase() === requestedId.toUpperCase()
        );
        if (dup) {
          throw new GoogleApiError(409, `Patient ID "${requestedId}" already exists.`);
        }
      }
      const patientId = requestedId || generateNextPatientId(data.patients.map((p) => p.patientId));
      const today = getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone);
      const fileNumber = String(req.body?.fileNumber || "").trim() || void 0;
      if (fileNumber) {
        const dupOld = findDuplicateOldIdNumber(data.patients, fileNumber);
        if (dupOld) {
          throw new GoogleApiError(
            409,
            `This ID already available (${dupOld.patientName} \u2014 ${dupOld.patientId}).`
          );
        }
      }
      const familyId = String(req.body?.familyId || "").trim() || void 0;
      const patient = {
        patientId,
        fileNumber,
        familyId,
        patientName,
        category,
        phone1: normalizePhoneText(req.body?.phone1),
        phone2: normalizePhoneText(req.body?.phone2),
        phone3: normalizePhoneText(req.body?.phone3),
        additionalPhones: normalizePhoneText(req.body?.additionalPhones),
        emailAddress: String(req.body?.emailAddress || "").trim(),
        address: String(req.body?.address || "").trim(),
        status,
        addedDate: today,
        updatedDate: today
      };
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.PATIENTS, [
        patientToRow(patient)
      ]);
      res.status(201).json({ patient });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/patients/:patientId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.patientId || "").trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, "Patient not found.");
      const existing = data.patients[idx];
      const patientName = String(req.body?.patientName ?? existing.patientName).trim();
      if (!patientName) throw new GoogleApiError(400, "Patient name is required.");
      const nextFileNumber = req.body?.fileNumber !== void 0 ? String(req.body.fileNumber || "").trim() || void 0 : existing.fileNumber;
      if (nextFileNumber) {
        const dupOld = findDuplicateOldIdNumber(data.patients, nextFileNumber, existing.patientId);
        if (dupOld) {
          throw new GoogleApiError(
            409,
            `This ID already available (${dupOld.patientName} \u2014 ${dupOld.patientId}).`
          );
        }
      }
      const updated = {
        ...existing,
        fileNumber: nextFileNumber,
        familyId: req.body?.familyId !== void 0 ? String(req.body.familyId || "").trim() || void 0 : existing.familyId,
        patientName,
        category: req.body?.category ? validateCategory(req.body.category) : existing.category,
        phone1: req.body?.phone1 !== void 0 ? normalizePhoneText(req.body.phone1) : existing.phone1,
        phone2: req.body?.phone2 !== void 0 ? normalizePhoneText(req.body.phone2) : existing.phone2,
        phone3: req.body?.phone3 !== void 0 ? normalizePhoneText(req.body.phone3) : existing.phone3,
        additionalPhones: req.body?.additionalPhones !== void 0 ? normalizePhoneText(req.body.additionalPhones) : existing.additionalPhones,
        emailAddress: req.body?.emailAddress !== void 0 ? String(req.body.emailAddress || "").trim() : existing.emailAddress || "",
        address: req.body?.address !== void 0 ? String(req.body.address || "").trim() : existing.address || "",
        status: req.body?.status ? validatePatientStatus(req.body.status) : existing.status,
        updatedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      const updatedList = [...data.patients];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        "N",
        updatedList.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/patients/:patientId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.patientId || "").trim().toUpperCase();
      const target = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, "Patient not found.");
      const deleteAppointments = String(req.query.deleteAppointments ?? "true") !== "false";
      const archivedAppts = deleteAppointments ? data.appointments.filter((a) => a.patientId.trim().toUpperCase() === targetId) : [];
      const archivedNotifs = deleteAppointments ? data.notifications.filter((n) => n.patientId.trim().toUpperCase() === targetId) : [];
      const archivedNotes = data.patientNotes.filter(
        (n) => n.patientId.trim().toUpperCase() === targetId
      );
      const trashItem = {
        trashId: generateNextTrashId(),
        itemType: "patient",
        originalId: target.patientId,
        title: `${target.patientName} (${target.patientId})`,
        summary: `${target.category} \u2022 ${target.status}${target.fileNumber ? ` \u2022 Old ID #${target.fileNumber}` : ""} \u2022 ${archivedAppts.length} appt(s), ${archivedNotes.length} note(s)`,
        payloadJson: JSON.stringify({
          patient: target,
          appointments: archivedAppts,
          notifications: archivedNotifs,
          notes: archivedNotes
        }),
        deletedAt: (/* @__PURE__ */ new Date()).toISOString(),
        deletedBy: req.googleUser.name || req.googleUser.email
      };
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);
      const remainingPatients = data.patients.filter(
        (p) => p.patientId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        "N",
        remainingPatients.map(patientToRow)
      );
      if (deleteAppointments && archivedAppts.length > 0) {
        const remainingAppointments = data.appointments.filter(
          (a) => a.patientId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          "Q",
          remainingAppointments.map(appointmentToRow)
        );
        for (const appt of archivedAppts) {
          if (appt.calendarEventId) {
            await deleteCalendarEvent({
              accessToken: req.accessToken,
              calendarId: data.settings.calendarId,
              eventId: appt.calendarEventId
            }).catch(() => {
            });
          }
        }
      }
      if (deleteAppointments && archivedNotifs.length > 0) {
        const remainingNotifications = data.notifications.filter(
          (n) => n.patientId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          "O",
          remainingNotifications.map(notificationToRow)
        );
      }
      if (archivedNotes.length > 0) {
        const remainingNotes = data.patientNotes.filter(
          (n) => n.patientId.trim().toUpperCase() !== targetId
        );
        await ensurePatientNotesTab(req.accessToken, spreadsheetId);
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENT_NOTES,
          "H",
          remainingNotes.map(patientNoteToRow)
        );
      }
      await appendLog(
        req.accessToken,
        spreadsheetId,
        "INFO",
        "patientDelete",
        `Moved patient ${target.patientId} (${target.patientName}) to Trash.`
      );
      res.json({
        deletedPatientId: target.patientId,
        deletedAppointmentsCount: archivedAppts.length,
        trashItem
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/patients/:patientId/notes", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      if (role === "Doctor" && data.settings.allowDoctorNotes === false) {
        throw new GoogleApiError(
          403,
          "Doctor accounts are not allowed to post notes. Ask an Administrator to enable this in Settings."
        );
      }
      const targetId = String(req.params.patientId || "").trim().toUpperCase();
      const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
      if (!patient) throw new GoogleApiError(404, "Patient not found.");
      const content = String(req.body?.content || "").trim();
      if (!content) throw new GoogleApiError(400, "Note text is required.");
      const authorType = req.body?.authorType === "doctor" ? "doctor" : "staff";
      const authorDoctorId = authorType === "doctor" ? String(req.body?.authorDoctorId || "").trim() || void 0 : void 0;
      const authorName = String(req.body?.authorName || "").trim() || req.googleUser.name || req.googleUser.email.split("@")[0];
      await ensurePatientNotesTab(req.accessToken, spreadsheetId);
      const note = {
        noteId: `NOTE-${Date.now()}-${Math.floor(Math.random() * 1e3).toString().padStart(3, "0")}`,
        patientId: patient.patientId,
        content,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        authorEmail: req.googleUser.email,
        authorName,
        authorType,
        authorDoctorId
      };
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.PATIENT_NOTES, [
        patientNoteToRow(note)
      ]);
      res.status(201).json({ note });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/patients/:patientId/notes/:noteId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      if (role === "Doctor" && data.settings.allowDoctorNotes === false) {
        throw new GoogleApiError(
          403,
          "Doctor accounts are not allowed to delete notes. Ask an Administrator to enable this in Settings."
        );
      }
      const noteId = String(req.params.noteId || "").trim();
      const target = data.patientNotes.find((n) => n.noteId === noteId);
      if (!target) {
        throw new GoogleApiError(404, "Note not found.");
      }
      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === target.patientId.trim().toUpperCase()
      );
      const trashItem = {
        trashId: generateNextTrashId(),
        itemType: "note",
        originalId: target.noteId,
        title: `Note on ${patient?.patientName || target.patientId}`,
        summary: target.content.slice(0, 120),
        payloadJson: JSON.stringify({ note: target }),
        deletedAt: (/* @__PURE__ */ new Date()).toISOString(),
        deletedBy: req.googleUser.name || req.googleUser.email
      };
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);
      const remaining = data.patientNotes.filter((n) => n.noteId !== noteId);
      await ensurePatientNotesTab(req.accessToken, spreadsheetId);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.PATIENT_NOTES,
        "H",
        remaining.map(patientNoteToRow)
      );
      res.json({ deletedNoteId: noteId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/patients/bulk-import", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const incoming = Array.isArray(req.body?.records) ? req.body.records : [];
      if (incoming.length === 0) {
        throw new GoogleApiError(400, "No valid patient records provided for import.");
      }
      if (incoming.length > 5e3) {
        throw new GoogleApiError(400, "Maximum 5,000 records per import batch.");
      }
      const today = getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone);
      const byId = /* @__PURE__ */ new Map();
      const working = [...data.patients];
      working.forEach((p, idx) => byId.set(p.patientId.trim().toUpperCase(), idx));
      let importedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const toAppend = [];
      for (const rec of incoming) {
        const id = String(rec.patientId || "").trim();
        const name = String(rec.patientName || "").trim();
        if (!id || !name) {
          skippedCount += 1;
          continue;
        }
        const category = validateCategory(rec.category);
        const status = validatePatientStatus(rec.status || "Active");
        const key = id.toUpperCase();
        if (byId.has(key)) {
          if (rec.action === "update") {
            const idx = byId.get(key);
            const prev = working[idx];
            working[idx] = {
              ...prev,
              fileNumber: rec.fileNumber !== void 0 ? String(rec.fileNumber || "").trim() || prev.fileNumber : prev.fileNumber,
              patientName: name,
              category,
              phone1: normalizePhoneText(rec.phone1),
              phone2: normalizePhoneText(rec.phone2),
              phone3: normalizePhoneText(rec.phone3),
              additionalPhones: normalizePhoneText(rec.additionalPhones),
              emailAddress: rec.emailAddress !== void 0 ? String(rec.emailAddress || "").trim() : prev.emailAddress || "",
              address: rec.address !== void 0 ? String(rec.address || "").trim() : prev.address || "",
              status,
              updatedDate: String(rec.updatedDate || "").trim() || today
            };
            updatedCount += 1;
          } else {
            skippedCount += 1;
          }
        } else {
          const newPatient = {
            patientId: id,
            fileNumber: String(rec.fileNumber || "").trim() || void 0,
            patientName: name,
            category,
            phone1: normalizePhoneText(rec.phone1),
            phone2: normalizePhoneText(rec.phone2),
            phone3: normalizePhoneText(rec.phone3),
            additionalPhones: normalizePhoneText(rec.additionalPhones),
            emailAddress: String(rec.emailAddress || "").trim(),
            address: String(rec.address || "").trim(),
            status,
            addedDate: String(rec.addedDate || "").trim() || today,
            updatedDate: String(rec.updatedDate || "").trim() || today
          };
          working.push(newPatient);
          toAppend.push(newPatient);
          byId.set(key, working.length - 1);
          importedCount += 1;
        }
      }
      if (updatedCount > 0) {
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          "N",
          working.map(patientToRow)
        );
      } else if (toAppend.length > 0) {
        await appendRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          toAppend.map(patientToRow)
        );
      }
      await appendLog(
        req.accessToken,
        spreadsheetId,
        "INFO",
        "bulkImport",
        `Imported ${importedCount}, updated ${updatedCount}, skipped ${skippedCount} patients.`
      );
      res.json({
        importedCount,
        updatedCount,
        skippedCount,
        patients: working
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/doctors", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const doctorName = String(req.body?.doctorName || "").trim();
      if (!doctorName) throw new GoogleApiError(400, "Doctor name is required.");
      const doctor = {
        doctorId: generateNextDoctorId(data.doctors.map((d) => d.doctorId)),
        doctorName,
        status: req.body?.status === "Inactive" ? "Inactive" : "Active",
        addedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.DOCTORS, [
        doctorToRow(doctor)
      ]);
      res.status(201).json({ doctor });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/doctors/:doctorId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const targetId = String(req.params.doctorId || "").trim().toUpperCase();
      const idx = data.doctors.findIndex((d) => d.doctorId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, "Doctor not found.");
      const existing = data.doctors[idx];
      const doctorName = String(req.body?.doctorName ?? existing.doctorName).trim();
      if (!doctorName) throw new GoogleApiError(400, "Doctor name is required.");
      const updated = {
        ...existing,
        doctorName,
        status: req.body?.status === "Inactive" ? "Inactive" : "Active"
      };
      const updatedList = [...data.doctors];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.DOCTORS,
        "D",
        updatedList.map(doctorToRow)
      );
      res.json({ doctor: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/doctors/:doctorId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const targetId = String(req.params.doctorId || "").trim().toUpperCase();
      const target = data.doctors.find((d) => d.doctorId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, "Doctor not found.");
      const trashItem = {
        trashId: generateNextTrashId(),
        itemType: "doctor",
        originalId: target.doctorId,
        title: `${target.doctorName} (${target.doctorId})`,
        summary: `Doctor \u2022 ${target.status}`,
        payloadJson: JSON.stringify({ doctor: target }),
        deletedAt: (/* @__PURE__ */ new Date()).toISOString(),
        deletedBy: req.googleUser.name || req.googleUser.email
      };
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);
      const remaining = data.doctors.filter(
        (d) => d.doctorId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.DOCTORS,
        "D",
        remaining.map(doctorToRow)
      );
      await appendLog(
        req.accessToken,
        spreadsheetId,
        "INFO",
        "doctorDelete",
        `Moved doctor ${target.doctorId} (${target.doctorName}) to Trash.`
      );
      res.json({ deletedDoctorId: target.doctorId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/appointments/:appointmentId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.appointmentId || "").trim().toUpperCase();
      const target = data.appointments.find(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (!target) throw new GoogleApiError(404, "Appointment not found.");
      const archivedNotifs = data.notifications.filter(
        (n) => n.appointmentId.trim().toUpperCase() === targetId
      );
      const trashItem = {
        trashId: generateNextTrashId(),
        itemType: "appointment",
        originalId: target.appointmentId,
        title: `${target.patientName} \u2014 ${target.date} ${target.time}`,
        summary: `${target.doctorName} \u2022 ${target.status}`,
        payloadJson: JSON.stringify({ appointment: target, notifications: archivedNotifs }),
        deletedAt: (/* @__PURE__ */ new Date()).toISOString(),
        deletedBy: req.googleUser.name || req.googleUser.email
      };
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);
      const remainingAppts = data.appointments.filter(
        (a) => a.appointmentId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        "Q",
        remainingAppts.map(appointmentToRow)
      );
      if (archivedNotifs.length > 0) {
        const remainingNotifs = data.notifications.filter(
          (n) => n.appointmentId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          "O",
          remainingNotifs.map(notificationToRow)
        );
      }
      if (target.calendarEventId) {
        await deleteCalendarEvent({
          accessToken: req.accessToken,
          calendarId: data.settings.calendarId,
          eventId: target.calendarEventId
        }).catch(() => {
        });
      }
      res.json({ deletedAppointmentId: target.appointmentId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/appointments", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const patientId = String(req.body?.patientId || "").trim();
      const doctorId = String(req.body?.doctorId || "").trim();
      const date = String(req.body?.date || "").trim();
      const time = String(req.body?.time || "").trim();
      const durationMinutes = Math.max(
        5,
        Math.min(
          480,
          parseInt(String(req.body?.durationMinutes || data.settings.defaultDurationMinutes), 10) || 30
        )
      );
      const notes = String(req.body?.notes || "").trim();
      if (!patientId || !doctorId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        throw new GoogleApiError(
          400,
          "Patient, doctor, valid date (YYYY-MM-DD), and time (HH:mm) are required."
        );
      }
      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === patientId.toUpperCase()
      );
      if (!patient) throw new GoogleApiError(404, "Selected patient not found.");
      const doctor = data.doctors.find(
        (d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase()
      );
      if (!doctor) throw new GoogleApiError(404, "Selected doctor not found.");
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const appt = {
        appointmentId: generateNextAppointmentId(data.appointments.map((a) => a.appointmentId)),
        patientId: patient.patientId,
        patientName: patient.patientName,
        doctorId: doctor.doctorId,
        doctorName: doctor.doctorName,
        date,
        time,
        durationMinutes,
        status: "Upcoming",
        notes,
        createdDate: nowIso,
        updatedDate: nowIso,
        calendarEventId: "",
        originalAppointmentId: "",
        reminder24hSent: false,
        reminder1hSent: false,
        missedAlertSent: false
      };
      let calendarError = null;
      try {
        appt.calendarEventId = await createCalendarEvent({
          accessToken: req.accessToken,
          calendarId: data.settings.calendarId,
          appointment: appt,
          patient,
          timeZone: data.settings.timeZone
        });
      } catch (err) {
        calendarError = err instanceof Error ? err.message : "Calendar event sync failed";
        await appendLog(
          req.accessToken,
          spreadsheetId,
          "WARN",
          "calendar",
          `Event create failed for ${appt.appointmentId}: ${calendarError}`
        );
      }
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.APPOINTMENTS, [
        appointmentToRow(appt)
      ]);
      res.status(201).json({ appointment: appt, calendarWarning: calendarError });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/appointments/:appointmentId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      const targetId = String(req.params.appointmentId || "").trim().toUpperCase();
      const idx = data.appointments.findIndex(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (idx === -1) throw new GoogleApiError(404, "Appointment not found.");
      const existing = data.appointments[idx];
      const nextStatus = req.body?.status ? validateAppointmentStatus(req.body.status) : existing.status;
      const isScheduleEdit = req.body?.date && req.body.date !== existing.date || req.body?.time && req.body.time !== existing.time || req.body?.doctorId && req.body.doctorId !== existing.doctorId || nextStatus === "Cancelled";
      if (isScheduleEdit && role === "Doctor") {
        throw new GoogleApiError(
          403,
          "Only Administrator or Reception can reschedule, edit times, or cancel."
        );
      }
      let doctorId = existing.doctorId;
      let doctorName = existing.doctorName;
      if (req.body?.doctorId && req.body.doctorId !== existing.doctorId) {
        const doc = data.doctors.find(
          (d) => d.doctorId.trim().toUpperCase() === String(req.body.doctorId).trim().toUpperCase()
        );
        if (!doc) throw new GoogleApiError(404, "Selected doctor not found.");
        doctorId = doc.doctorId;
        doctorName = doc.doctorName;
      }
      const date = req.body?.date ? String(req.body.date).trim() : existing.date;
      const time = req.body?.time ? String(req.body.time).trim() : existing.time;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        throw new GoogleApiError(400, "Valid date (YYYY-MM-DD) and time (HH:mm) are required.");
      }
      const updated = {
        ...existing,
        doctorId,
        doctorName,
        date,
        time,
        durationMinutes: req.body?.durationMinutes !== void 0 ? Math.max(
          5,
          Math.min(
            480,
            parseInt(String(req.body.durationMinutes), 10) || existing.durationMinutes
          )
        ) : existing.durationMinutes,
        status: nextStatus,
        notes: req.body?.notes !== void 0 ? String(req.body.notes).trim() : existing.notes,
        updatedDate: (/* @__PURE__ */ new Date()).toISOString()
      };
      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === updated.patientId.toUpperCase()
      );
      let calendarWarning = null;
      try {
        updated.calendarEventId = await updateCalendarEvent({
          accessToken: req.accessToken,
          calendarId: data.settings.calendarId,
          eventId: updated.calendarEventId,
          appointment: updated,
          patient,
          timeZone: data.settings.timeZone
        });
      } catch (err) {
        calendarWarning = err instanceof Error ? err.message : "Calendar update failed";
        await appendLog(
          req.accessToken,
          spreadsheetId,
          "WARN",
          "calendar",
          `Event update failed for ${updated.appointmentId}: ${calendarWarning}`
        );
      }
      const allAppointments = [...data.appointments];
      allAppointments[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        "Q",
        allAppointments.map(appointmentToRow)
      );
      res.json({ appointment: updated, calendarWarning });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/appointments/:appointmentId/reschedule", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.appointmentId || "").trim().toUpperCase();
      const idx = data.appointments.findIndex(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (idx === -1) throw new GoogleApiError(404, "Original appointment not found.");
      const orig = data.appointments[idx];
      const date = String(req.body?.date || "").trim();
      const time = String(req.body?.time || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        throw new GoogleApiError(400, "New valid date and time are required.");
      }
      const doctorId = req.body?.doctorId ? String(req.body.doctorId).trim() : orig.doctorId;
      const doctor = data.doctors.find(
        (d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase()
      );
      const doctorName = doctor ? doctor.doctorName : orig.doctorName;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const updatedOriginal = {
        ...orig,
        status: "Rescheduled",
        updatedDate: nowIso
      };
      const newAppt = {
        appointmentId: generateNextAppointmentId(data.appointments.map((a) => a.appointmentId)),
        patientId: orig.patientId,
        patientName: orig.patientName,
        doctorId: doctor ? doctor.doctorId : orig.doctorId,
        doctorName,
        date,
        time,
        durationMinutes: Math.max(
          5,
          Math.min(
            480,
            parseInt(String(req.body?.durationMinutes || orig.durationMinutes), 10) || orig.durationMinutes
          )
        ),
        status: "Upcoming",
        notes: req.body?.notes !== void 0 ? String(req.body.notes).trim() : orig.notes,
        createdDate: nowIso,
        updatedDate: nowIso,
        calendarEventId: "",
        originalAppointmentId: orig.appointmentId,
        reminder24hSent: false,
        reminder1hSent: false,
        missedAlertSent: false
      };
      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === orig.patientId.toUpperCase()
      );
      let calendarWarning = null;
      try {
        if (updatedOriginal.calendarEventId) {
          await updateCalendarEvent({
            accessToken: req.accessToken,
            calendarId: data.settings.calendarId,
            eventId: updatedOriginal.calendarEventId,
            appointment: updatedOriginal,
            patient,
            timeZone: data.settings.timeZone
          });
        }
        newAppt.calendarEventId = await createCalendarEvent({
          accessToken: req.accessToken,
          calendarId: data.settings.calendarId,
          appointment: newAppt,
          patient,
          timeZone: data.settings.timeZone
        });
      } catch (err) {
        calendarWarning = err instanceof Error ? err.message : "Calendar sync failed";
      }
      const allAppointments = [...data.appointments];
      allAppointments[idx] = updatedOriginal;
      allAppointments.push(newAppt);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        "Q",
        allAppointments.map(appointmentToRow)
      );
      res.status(201).json({
        originalAppointment: updatedOriginal,
        newAppointment: newAppt,
        calendarWarning
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/alerts/check", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      const patientsById = new Map(
        data.patients.map((p) => [p.patientId.trim().toUpperCase(), p])
      );
      const { newlyMissedAppointments, alertsToCreate } = detectPendingAlerts({
        appointments: data.appointments,
        patientsById,
        existingNotifications: data.notifications,
        settings: data.settings,
        nowMs: Date.now()
      });
      let updatedAppointments = [...data.appointments];
      const missedIds = new Set(newlyMissedAppointments.map((a) => a.appointmentId));
      const rem24Ids = new Set(
        alertsToCreate.filter((n) => n.type === "upcoming_24h").map((n) => n.appointmentId)
      );
      const rem1Ids = new Set(
        alertsToCreate.filter((n) => n.type === "upcoming_1h").map((n) => n.appointmentId)
      );
      const missedAlertIds = new Set(
        alertsToCreate.filter((n) => n.type === "missed").map((n) => n.appointmentId)
      );
      let appointmentsDirty = false;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      updatedAppointments = updatedAppointments.map((a) => {
        let changed = false;
        const copy = { ...a };
        if (missedIds.has(a.appointmentId) && a.status === "Upcoming") {
          copy.status = "Missed";
          copy.updatedDate = nowIso;
          changed = true;
        }
        if (rem24Ids.has(a.appointmentId) && !a.reminder24hSent) {
          copy.reminder24hSent = true;
          changed = true;
        }
        if (rem1Ids.has(a.appointmentId) && !a.reminder1hSent) {
          copy.reminder1hSent = true;
          changed = true;
        }
        if (missedAlertIds.has(a.appointmentId) && !a.missedAlertSent) {
          copy.missedAlertSent = true;
          changed = true;
        }
        if (changed) appointmentsDirty = true;
        return copy;
      });
      if (appointmentsDirty) {
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          "Q",
          updatedAppointments.map(appointmentToRow)
        );
        for (const missed of newlyMissedAppointments) {
          const updated = updatedAppointments.find(
            (a) => a.appointmentId === missed.appointmentId
          );
          if (updated?.calendarEventId) {
            await updateCalendarEvent({
              accessToken: req.accessToken,
              calendarId: data.settings.calendarId,
              eventId: updated.calendarEventId,
              appointment: updated,
              patient: patientsById.get(updated.patientId.toUpperCase()),
              timeZone: data.settings.timeZone
            }).catch(() => {
            });
          }
        }
      }
      if (alertsToCreate.length > 0) {
        await appendRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          alertsToCreate.map(notificationToRow)
        );
      }
      res.json({
        newlyMissedCount: newlyMissedAppointments.length,
        newAlerts: alertsToCreate,
        appointments: updatedAppointments,
        notifications: [...data.notifications, ...alertsToCreate]
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/notifications/:notificationId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      const targetId = String(req.params.notificationId || "").trim();
      const idx = data.notifications.findIndex((n) => n.notificationId === targetId);
      if (idx === -1) throw new GoogleApiError(404, "Notification not found.");
      const updatedList = [...data.notifications];
      updatedList[idx] = {
        ...updatedList[idx],
        read: req.body?.read !== void 0 ? Boolean(req.body.read) : updatedList[idx].read,
        dismissed: req.body?.dismissed !== void 0 ? Boolean(req.body.dismissed) : updatedList[idx].dismissed
      };
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.NOTIFICATIONS,
        "O",
        updatedList.map(notificationToRow)
      );
      res.json({ notification: updatedList[idx] });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/notifications/mark-all-read", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception", "Doctor"]);
      const updatedList = data.notifications.map((n) => ({ ...n, read: true }));
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.NOTIFICATIONS,
        "O",
        updatedList.map(notificationToRow)
      );
      res.json({ notifications: updatedList });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/calendar/sync", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const changes = await syncCalendarChanges(
        req.accessToken,
        data.settings.calendarId,
        data.settings.calendarSyncToken || void 0
      );
      let syncedCount = 0;
      const updatedAppointments = [...data.appointments];
      const byEventId = /* @__PURE__ */ new Map();
      updatedAppointments.forEach((a, i) => {
        if (a.calendarEventId) byEventId.set(a.calendarEventId, i);
      });
      for (const ev of changes.events) {
        const apptIdx = byEventId.get(ev.id) ?? updatedAppointments.findIndex(
          (a) => a.appointmentId === ev.extendedProperties?.private?.dentadeskAppointmentId
        );
        if (apptIdx === -1) continue;
        const curr = updatedAppointments[apptIdx];
        if (ev.status === "cancelled" && curr.status === "Upcoming") {
          updatedAppointments[apptIdx] = {
            ...curr,
            status: "Cancelled",
            updatedDate: (/* @__PURE__ */ new Date()).toISOString()
          };
          syncedCount += 1;
          continue;
        }
        if (ev.start?.dateTime && curr.status === "Upcoming") {
          const startDt = new Date(ev.start.dateTime);
          const localDate = getLocalDateString(startDt, data.settings.timeZone);
          const timeParts = new Intl.DateTimeFormat("en-GB", {
            timeZone: data.settings.timeZone,
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
          }).format(startDt);
          if (localDate !== curr.date || timeParts !== curr.time) {
            updatedAppointments[apptIdx] = {
              ...curr,
              date: localDate,
              time: timeParts,
              updatedDate: (/* @__PURE__ */ new Date()).toISOString()
            };
            syncedCount += 1;
          }
        }
      }
      if (syncedCount > 0) {
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          "Q",
          updatedAppointments.map(appointmentToRow)
        );
      }
      const nextSettings = {
        ...data.settings,
        calendarSyncToken: changes.nextSyncToken,
        lastSyncedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.SETTINGS,
        "B",
        settingsToRows(nextSettings)
      );
      res.json({
        syncedChanges: syncedCount,
        settings: nextSettings,
        appointments: updatedAppointments
      });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/settings", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const incoming = req.body || {};
      const next = {
        ...data.settings,
        calendarId: String(incoming.calendarId ?? data.settings.calendarId).trim() || "primary",
        calendarName: String(incoming.calendarName ?? data.settings.calendarName).trim() || "Primary Calendar",
        timeZone: String(incoming.timeZone ?? data.settings.timeZone).trim() || "Asia/Karachi",
        defaultDurationMinutes: Math.max(
          5,
          Math.min(
            240,
            parseInt(
              String(incoming.defaultDurationMinutes ?? data.settings.defaultDurationMinutes),
              10
            ) || 30
          )
        ),
        gracePeriodMinutes: Math.max(
          5,
          Math.min(
            240,
            parseInt(
              String(incoming.gracePeriodMinutes ?? data.settings.gracePeriodMinutes),
              10
            ) || 30
          )
        ),
        reminder24hEnabled: incoming.reminder24hEnabled !== void 0 ? Boolean(incoming.reminder24hEnabled) : data.settings.reminder24hEnabled,
        reminder1hEnabled: incoming.reminder1hEnabled !== void 0 ? Boolean(incoming.reminder1hEnabled) : data.settings.reminder1hEnabled,
        reminder15mEnabled: incoming.reminder15mEnabled !== void 0 ? Boolean(incoming.reminder15mEnabled) : data.settings.reminder15mEnabled,
        missedAlertsEnabled: incoming.missedAlertsEnabled !== void 0 ? Boolean(incoming.missedAlertsEnabled) : data.settings.missedAlertsEnabled,
        browserNotificationsEnabled: incoming.browserNotificationsEnabled !== void 0 ? Boolean(incoming.browserNotificationsEnabled) : data.settings.browserNotificationsEnabled,
        emailNotificationsEnabled: incoming.emailNotificationsEnabled !== void 0 ? Boolean(incoming.emailNotificationsEnabled) : data.settings.emailNotificationsEnabled,
        notificationRecipients: String(
          incoming.notificationRecipients ?? data.settings.notificationRecipients
        ).trim(),
        clinicName: String(incoming.clinicName ?? data.settings.clinicName).trim() || "DentaDesk Clinic",
        allowDoctorNotes: incoming.allowDoctorNotes !== void 0 ? Boolean(incoming.allowDoctorNotes) : data.settings.allowDoctorNotes,
        lastSyncedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.SETTINGS,
        "B",
        settingsToRows(next)
      );
      res.json({ settings: next });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/users", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const email = String(req.body?.email || "").trim().toLowerCase();
      const name = String(req.body?.name || "").trim();
      const userRole = req.body?.role === "Administrator" || req.body?.role === "Doctor" ? req.body.role : "Reception";
      if (!email || !email.includes("@")) {
        throw new GoogleApiError(400, "A valid Google email address is required.");
      }
      if (data.users.some((u) => u.email.toLowerCase() === email)) {
        throw new GoogleApiError(409, "This email is already registered.");
      }
      const newUser = {
        userId: `USR-${String(data.users.length + 1).padStart(3, "0")}`,
        email,
        name: name || email.split("@")[0],
        role: userRole,
        status: "Active",
        addedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.USERS, [userToRow(newUser)]);
      res.status(201).json({ user: newUser });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/users/:userId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      const targetId = String(req.params.userId || "").trim();
      const idx = data.users.findIndex((u) => u.userId === targetId);
      if (idx === -1) throw new GoogleApiError(404, "User not found.");
      const existing = data.users[idx];
      const nextRole = req.body?.role === "Administrator" || req.body?.role === "Reception" || req.body?.role === "Doctor" ? req.body.role : existing.role;
      const nextStatus = req.body?.status === "Inactive" ? "Inactive" : "Active";
      const updated = {
        ...existing,
        name: String(req.body?.name ?? existing.name).trim() || existing.name,
        role: nextRole,
        status: nextStatus
      };
      const updatedList = [...data.users];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.USERS,
        "F",
        updatedList.map(userToRow)
      );
      res.json({ user: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/families", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const familyName = String(req.body?.familyName || "").trim();
      if (!familyName) throw new GoogleApiError(400, "Family name is required.");
      const notes = String(req.body?.notes || "").trim();
      const memberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map((m) => String(m || "").trim().toUpperCase()).filter(Boolean) : [];
      const family = {
        familyId: generateNextFamilyId(data.families.map((f) => f.familyId)),
        familyName,
        notes,
        createdDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      await ensureFamiliesTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.FAMILIES, [familyToRow(family)]);
      let updatedPatients = data.patients;
      if (memberIds.length > 0) {
        const set = new Set(memberIds);
        updatedPatients = data.patients.map(
          (p) => set.has(p.patientId.trim().toUpperCase()) ? { ...p, familyId: family.familyId } : p
        );
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          "N",
          updatedPatients.map(patientToRow)
        );
      }
      res.status(201).json({ family, patients: updatedPatients });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/families/:familyId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.familyId || "").trim().toUpperCase();
      const idx = data.families.findIndex((f) => f.familyId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, "Family not found.");
      const existing = data.families[idx];
      const familyName = String(req.body?.familyName ?? existing.familyName).trim();
      if (!familyName) throw new GoogleApiError(400, "Family name is required.");
      const updated = {
        ...existing,
        familyName,
        notes: req.body?.notes !== void 0 ? String(req.body.notes || "").trim() : existing.notes
      };
      const list = [...data.families];
      list[idx] = updated;
      await ensureFamiliesTab(req.accessToken, spreadsheetId);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.FAMILIES,
        "D",
        list.map(familyToRow)
      );
      res.json({ family: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/families/:familyId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetId = String(req.params.familyId || "").trim().toUpperCase();
      const target = data.families.find((f) => f.familyId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, "Family not found.");
      const memberIds = data.patients.filter((p) => (p.familyId || "").trim().toUpperCase() === targetId).map((p) => p.patientId);
      const trashItem = {
        trashId: generateNextTrashId(),
        itemType: "family",
        originalId: target.familyId,
        title: `${target.familyName} (${target.familyId})`,
        summary: `Family \u2022 ${memberIds.length} member(s) unlinked`,
        payloadJson: JSON.stringify({ family: target, memberIds }),
        deletedAt: (/* @__PURE__ */ new Date()).toISOString(),
        deletedBy: req.googleUser.name || req.googleUser.email
      };
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);
      const remainingFamilies = data.families.filter(
        (f) => f.familyId.trim().toUpperCase() !== targetId
      );
      await ensureFamiliesTab(req.accessToken, spreadsheetId);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.FAMILIES,
        "D",
        remainingFamilies.map(familyToRow)
      );
      let updatedPatients = data.patients;
      if (memberIds.length > 0) {
        updatedPatients = data.patients.map(
          (p) => (p.familyId || "").trim().toUpperCase() === targetId ? { ...p, familyId: void 0 } : p
        );
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          "N",
          updatedPatients.map(patientToRow)
        );
      }
      res.json({ deletedFamilyId: target.familyId, trashItem, patients: updatedPatients });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/families/:familyId/members", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const targetFamilyId = String(req.params.familyId || "").trim().toUpperCase();
      const family = data.families.find((f) => f.familyId.trim().toUpperCase() === targetFamilyId);
      if (!family) throw new GoogleApiError(404, "Family not found.");
      const patientId = String(req.body?.patientId || "").trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === patientId);
      if (idx === -1) throw new GoogleApiError(404, "Patient not found.");
      const updated = {
        ...data.patients[idx],
        familyId: family.familyId,
        updatedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      const list = [...data.patients];
      list[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        "N",
        list.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/families/:familyId/members/:patientId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const patientId = String(req.params.patientId || "").trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === patientId);
      if (idx === -1) throw new GoogleApiError(404, "Patient not found.");
      const updated = {
        ...data.patients[idx],
        familyId: void 0,
        updatedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
      };
      const list = [...data.patients];
      list[idx] = updated;
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        "N",
        list.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.post("/api/trash/:trashId/restore", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const trashId = String(req.params.trashId || "").trim();
      const item = data.trash.find((t) => t.trashId === trashId);
      if (!item) throw new GoogleApiError(404, "Trash item not found.");
      let payload = {};
      try {
        payload = JSON.parse(item.payloadJson || "{}");
      } catch {
        throw new GoogleApiError(400, "Archived item data could not be read.");
      }
      if (item.itemType === "patient") {
        const patient = payload.patient;
        if (!patient) throw new GoogleApiError(400, "Patient snapshot missing.");
        if (data.patients.some(
          (p) => p.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase()
        )) {
          throw new GoogleApiError(
            409,
            `Patient ID ${patient.patientId} already exists in active records.`
          );
        }
        await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.PATIENTS, [
          patientToRow(patient)
        ]);
        const archivedAppts = Array.isArray(payload.appointments) ? payload.appointments : [];
        if (archivedAppts.length > 0) {
          const existingApptIds = new Set(data.appointments.map((a) => a.appointmentId));
          const toRestoreAppts = archivedAppts.filter((a) => !existingApptIds.has(a.appointmentId));
          for (const appt of toRestoreAppts) {
            if (appt.status === "Upcoming") {
              try {
                appt.calendarEventId = await createCalendarEvent({
                  accessToken: req.accessToken,
                  calendarId: data.settings.calendarId,
                  appointment: appt,
                  patient,
                  timeZone: data.settings.timeZone
                });
              } catch {
              }
            }
          }
          if (toRestoreAppts.length > 0) {
            await appendRows(
              req.accessToken,
              spreadsheetId,
              SHEET_TABS.APPOINTMENTS,
              toRestoreAppts.map(appointmentToRow)
            );
          }
        }
        const archivedNotifs = Array.isArray(payload.notifications) ? payload.notifications : [];
        if (archivedNotifs.length > 0) {
          const existingNIds = new Set(data.notifications.map((n) => n.notificationId));
          const toRestoreNotifs = archivedNotifs.filter((n) => !existingNIds.has(n.notificationId));
          if (toRestoreNotifs.length > 0) {
            await appendRows(
              req.accessToken,
              spreadsheetId,
              SHEET_TABS.NOTIFICATIONS,
              toRestoreNotifs.map(notificationToRow)
            );
          }
        }
        const archivedNotes = Array.isArray(payload.notes) ? payload.notes : [];
        if (archivedNotes.length > 0) {
          await ensurePatientNotesTab(req.accessToken, spreadsheetId);
          const existingNoteIds = new Set(data.patientNotes.map((n) => n.noteId));
          const toRestoreNotes = archivedNotes.filter((n) => !existingNoteIds.has(n.noteId));
          if (toRestoreNotes.length > 0) {
            await appendRows(
              req.accessToken,
              spreadsheetId,
              SHEET_TABS.PATIENT_NOTES,
              toRestoreNotes.map(patientNoteToRow)
            );
          }
        }
      } else if (item.itemType === "doctor") {
        assertRole(role, ["Administrator"]);
        const doctor = payload.doctor;
        if (!doctor) throw new GoogleApiError(400, "Doctor snapshot missing.");
        if (!data.doctors.some(
          (d) => d.doctorId.trim().toUpperCase() === doctor.doctorId.trim().toUpperCase()
        )) {
          await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.DOCTORS, [
            doctorToRow(doctor)
          ]);
        }
      } else if (item.itemType === "appointment") {
        const appt = payload.appointment;
        if (!appt) throw new GoogleApiError(400, "Appointment snapshot missing.");
        if (!data.appointments.some(
          (a) => a.appointmentId.trim().toUpperCase() === appt.appointmentId.trim().toUpperCase()
        )) {
          if (appt.status === "Upcoming") {
            try {
              const patient = data.patients.find(
                (p) => p.patientId.trim().toUpperCase() === appt.patientId.trim().toUpperCase()
              );
              appt.calendarEventId = await createCalendarEvent({
                accessToken: req.accessToken,
                calendarId: data.settings.calendarId,
                appointment: appt,
                patient,
                timeZone: data.settings.timeZone
              });
            } catch {
            }
          }
          await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.APPOINTMENTS, [
            appointmentToRow(appt)
          ]);
        }
        const archivedNotifs = Array.isArray(payload.notifications) ? payload.notifications : [];
        if (archivedNotifs.length > 0) {
          await appendRows(
            req.accessToken,
            spreadsheetId,
            SHEET_TABS.NOTIFICATIONS,
            archivedNotifs.map(notificationToRow)
          );
        }
      } else if (item.itemType === "note") {
        const note = payload.note;
        if (!note) throw new GoogleApiError(400, "Note snapshot missing.");
        await ensurePatientNotesTab(req.accessToken, spreadsheetId);
        if (!data.patientNotes.some((n) => n.noteId === note.noteId)) {
          await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.PATIENT_NOTES, [
            patientNoteToRow(note)
          ]);
        }
      } else if (item.itemType === "family") {
        const family = payload.family;
        if (!family) throw new GoogleApiError(400, "Family snapshot missing.");
        await ensureFamiliesTab(req.accessToken, spreadsheetId);
        if (!data.families.some(
          (f) => f.familyId.trim().toUpperCase() === family.familyId.trim().toUpperCase()
        )) {
          await appendRows(req.accessToken, spreadsheetId, SHEET_TABS.FAMILIES, [
            familyToRow(family)
          ]);
        }
        const memberIds = Array.isArray(payload.memberIds) ? payload.memberIds : [];
        if (memberIds.length > 0) {
          const set = new Set(memberIds.map((m) => String(m).trim().toUpperCase()));
          const nextPatients = data.patients.map(
            (p) => set.has(p.patientId.trim().toUpperCase()) && !p.familyId ? { ...p, familyId: family.familyId } : p
          );
          await replaceTabRows(
            req.accessToken,
            spreadsheetId,
            SHEET_TABS.PATIENTS,
            "N",
            nextPatients.map(patientToRow)
          );
        }
      }
      const remainingTrash = data.trash.filter((t) => t.trashId !== trashId);
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.TRASH,
        "H",
        remainingTrash.map(trashToRow)
      );
      res.json({ restoredTrashId: trashId, restoredType: item.itemType, title: item.title });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/trash/:trashId", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator", "Reception"]);
      const trashId = String(req.params.trashId || "").trim();
      const target = data.trash.find((t) => t.trashId === trashId);
      if (!target) throw new GoogleApiError(404, "Trash item not found.");
      if (target.itemType === "doctor" && role !== "Administrator") {
        throw new GoogleApiError(403, "Only Administrator can permanently delete doctors.");
      }
      const remaining = data.trash.filter((t) => t.trashId !== trashId);
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await replaceTabRows(
        req.accessToken,
        spreadsheetId,
        SHEET_TABS.TRASH,
        "H",
        remaining.map(trashToRow)
      );
      res.json({ permanentlyDeletedId: trashId });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.delete("/api/trash", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      assertRole(role, ["Administrator"]);
      await ensureTrashTab(req.accessToken, spreadsheetId);
      await replaceTabRows(req.accessToken, spreadsheetId, SHEET_TABS.TRASH, "H", []);
      res.json({ clearedCount: data.trash.length });
    } catch (err) {
      handleError(res, err);
    }
  });
  app.put("/api/sheet/:tabName", async (req, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser.email,
        data.settings.connectedAccount
      );
      const tabName = String(req.params.tabName || "").trim().toUpperCase();
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
      if (!rows) throw new GoogleApiError(400, "Rows array is required.");
      if (tabName === "PATIENTS") {
        assertRole(role, ["Administrator", "Reception"]);
        const seenIds = /* @__PURE__ */ new Set();
        const clean = rows.map((r, i) => {
          const patientId = String(r?.patientId || "").trim();
          const patientName = String(r?.patientName || "").trim();
          if (!patientId || !patientName) {
            throw new GoogleApiError(400, `Row ${i + 1}: Patient ID and Name are required.`);
          }
          const key = patientId.toUpperCase();
          if (seenIds.has(key)) {
            throw new GoogleApiError(400, `Duplicate Patient ID "${patientId}" found.`);
          }
          seenIds.add(key);
          return {
            patientId,
            fileNumber: String(r?.fileNumber || "").trim() || void 0,
            familyId: String(r?.familyId || "").trim() || void 0,
            patientName,
            category: validateCategory(r?.category || "General"),
            phone1: normalizePhoneText(r?.phone1),
            phone2: normalizePhoneText(r?.phone2),
            phone3: normalizePhoneText(r?.phone3),
            additionalPhones: normalizePhoneText(r?.additionalPhones),
            emailAddress: String(r?.emailAddress || "").trim(),
            address: String(r?.address || "").trim(),
            status: validatePatientStatus(r?.status || "Active"),
            addedDate: String(r?.addedDate || "").trim() || getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone),
            updatedDate: getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
          };
        });
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          "N",
          clean.map(patientToRow)
        );
        res.json({ tabName, count: clean.length, patients: clean });
        return;
      }
      if (tabName === "DOCTORS") {
        assertRole(role, ["Administrator"]);
        const clean = rows.map((r, i) => {
          const doctorId = String(r?.doctorId || "").trim();
          const doctorName = String(r?.doctorName || "").trim();
          if (!doctorId || !doctorName) {
            throw new GoogleApiError(400, `Row ${i + 1}: Doctor ID and Name are required.`);
          }
          return {
            doctorId,
            doctorName,
            status: r?.status === "Inactive" ? "Inactive" : "Active",
            addedDate: String(r?.addedDate || "").trim() || getLocalDateString(/* @__PURE__ */ new Date(), data.settings.timeZone)
          };
        });
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.DOCTORS,
          "D",
          clean.map(doctorToRow)
        );
        res.json({ tabName, count: clean.length, doctors: clean });
        return;
      }
      if (tabName === "APPOINTMENTS") {
        assertRole(role, ["Administrator", "Reception"]);
        const clean = rows.map((r, i) => {
          const appointmentId = String(r?.appointmentId || "").trim();
          if (!appointmentId) {
            throw new GoogleApiError(400, `Row ${i + 1}: Appointment ID is required.`);
          }
          return {
            appointmentId,
            patientId: String(r?.patientId || "").trim(),
            patientName: String(r?.patientName || "").trim(),
            doctorId: String(r?.doctorId || "").trim(),
            doctorName: String(r?.doctorName || "").trim(),
            date: String(r?.date || "").trim(),
            time: String(r?.time || "").trim(),
            durationMinutes: Math.max(5, parseInt(String(r?.durationMinutes || 30), 10) || 30),
            status: validateAppointmentStatus(r?.status || "Upcoming"),
            notes: String(r?.notes || "").trim(),
            createdDate: String(r?.createdDate || "").trim() || (/* @__PURE__ */ new Date()).toISOString(),
            updatedDate: (/* @__PURE__ */ new Date()).toISOString(),
            calendarEventId: String(r?.calendarEventId || "").trim(),
            originalAppointmentId: String(r?.originalAppointmentId || "").trim(),
            reminder24hSent: Boolean(r?.reminder24hSent),
            reminder1hSent: Boolean(r?.reminder1hSent),
            missedAlertSent: Boolean(r?.missedAlertSent)
          };
        });
        await replaceTabRows(
          req.accessToken,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          "Q",
          clean.map(appointmentToRow)
        );
        res.json({ tabName, count: clean.length, appointments: clean });
        return;
      }
      throw new GoogleApiError(400, "Unsupported sheet tab.");
    } catch (err) {
      handleError(res, err);
    }
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });
  return app;
}

// server.ts
var PORT = Number(process.env.PORT) || 3e3;
async function startServer() {
  const app = createApiApp();
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      appType: "spa"
    });
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest("/@vite/client");
        if (!transformed?.code) {
          next();
          return;
        }
        const patched = transformed.code.replace(/await wsTransport\.connect\(handlers\);/g, "return;").replace(/await wsTransport\.disconnect\(\);/g, "return;").replace(/wsTransport\.send\(data\);/g, "return;");
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express2.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`DentaDesk server listening on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
