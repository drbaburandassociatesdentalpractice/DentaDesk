import type { AppSettings } from '../types';

export function generateAppsScriptCode(settings: AppSettings): string {
  const spreadsheetId = settings.spreadsheetId || 'YOUR_SPREADSHEET_ID';
  const calendarId = settings.calendarId || 'primary';
  const timeZone = settings.timeZone || 'Asia/Karachi';
  const graceMinutes = settings.gracePeriodMinutes || 30;
  const recipients = settings.notificationRecipients || settings.connectedAccount || '';

  return `/**
 * DentaDesk — Google Apps Script Background Automation
 * ---------------------------------------------------
 * Runs automatically even when all computers and browsers are closed.
 *
 * Handles:
 *  - Initial spreadsheet creation / tab verification
 *  - Unique ID generation (PAT-0001 / APT-0001)
 *  - Automatic missed appointment detection (${graceMinutes}-minute grace period)
 *  - Upcoming appointment reminders (24h, 1h, 15m)
 *  - Persistent notification creation in NOTIFICATIONS tab (deduplicated)
 *  - Google Calendar event updates on missed detection
 *  - Email alert delivery to configured recipients
 *  - Error logging in LOGS tab
 *
 * SETUP INSTRUCTIONS:
 *  1. Open https://script.google.com while signed into ${settings.connectedAccount || 'your clinic Google account'}.
 *  2. Create a new project named "DentaDesk Automation".
 *  3. Paste this entire file into Code.gs and save.
 *  4. Click "Project Settings" -> set Time Zone to "${timeZone}".
 *  5. Run "setupTriggers()" ONCE from the editor toolbar and grant permissions.
 *  6. (Optional) Click "Verify Spreadsheet Schema" by running "ensureSchema()".
 */

var CONFIG = {
  SPREADSHEET_ID: '${spreadsheetId.replace(/'/g, "\\'")}',
  CALENDAR_ID: '${calendarId.replace(/'/g, "\\'")}',
  TIME_ZONE: '${timeZone.replace(/'/g, "\\'")}',
  GRACE_PERIOD_MINUTES: ${graceMinutes},
  REMINDER_24H_ENABLED: ${settings.reminder24hEnabled ? 'true' : 'false'},
  REMINDER_1H_ENABLED: ${settings.reminder1hEnabled ? 'true' : 'false'},
  REMINDER_15M_ENABLED: ${settings.reminder15mEnabled ? 'true' : 'false'},
  MISSED_ALERTS_ENABLED: ${settings.missedAlertsEnabled ? 'true' : 'false'},
  EMAIL_NOTIFICATIONS_ENABLED: ${settings.emailNotificationsEnabled ? 'true' : 'false'},
  NOTIFICATION_RECIPIENTS: '${recipients.replace(/'/g, "\\'")}'
};

var TABS = {
  PATIENTS: 'PATIENTS',
  APPOINTMENTS: 'APPOINTMENTS',
  DOCTORS: 'DOCTORS',
  SETTINGS: 'SETTINGS',
  NOTIFICATIONS: 'NOTIFICATIONS',
  USERS: 'USERS',
  LOGS: 'LOGS'
};

/**
 * Creates the PATIENT MANAGEMENT SYSTEM spreadsheet if SPREADSHEET_ID is blank,
 * or verifies all required tabs and exact column headers on the configured sheet.
 */
function ensureSchema() {
  var ss;
  if (CONFIG.SPREADSHEET_ID && CONFIG.SPREADSHEET_ID !== 'YOUR_SPREADSHEET_ID') {
    ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  } else {
    ss = SpreadsheetApp.create('PATIENT MANAGEMENT SYSTEM');
    CONFIG.SPREADSHEET_ID = ss.getId();
    logEntry('INFO', 'ensureSchema', 'Created spreadsheet ID: ' + ss.getId());
  }

  ensureTab(ss, TABS.PATIENTS, [
    'Patient ID', 'Patient Name', 'Category', 'Phone 1', 'Phone 2', 'Phone 3',
    'Additional Phone Numbers', 'Status', 'Added Date', 'Updated Date'
  ]);
  ensureTab(ss, TABS.APPOINTMENTS, [
    'Appointment ID', 'Patient ID', 'Patient Name', 'Doctor ID', 'Doctor Name',
    'Appointment Date', 'Appointment Time', 'Duration', 'Status', 'Notes',
    'Created Date', 'Updated Date', 'Calendar Event ID', 'Original Appointment ID',
    'Reminder 24h Sent', 'Reminder 1h Sent', 'Missed Alert Sent'
  ]);
  ensureTab(ss, TABS.DOCTORS, [
    'Doctor ID', 'Doctor Name', 'Status', 'Added Date'
  ]);
  ensureTab(ss, TABS.SETTINGS, ['Key', 'Value']);
  ensureTab(ss, TABS.NOTIFICATIONS, [
    'Notification ID', 'Type', 'Appointment ID', 'Patient ID', 'Patient Name',
    'Category', 'Phone', 'Doctor Name', 'Scheduled Date', 'Scheduled Time',
    'Message', 'Created At', 'Read', 'Dismissed', 'Channel'
  ]);
  ensureTab(ss, TABS.USERS, [
    'User ID', 'Email', 'Name', 'Role', 'Status', 'Added Date'
  ]);
  ensureTab(ss, TABS.LOGS, ['Timestamp', 'Source', 'Level', 'Message']);

  return ss;
}

function ensureTab(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  // Format phone columns as plain text to preserve leading zeros
  if (name === TABS.PATIENTS) {
    sheet.getRange('D:G').setNumberFormat('@');
  }
  return sheet;
}

/**
 * Installs time-driven triggers:
 *  - Every 5 minutes: checkMissedAndUpcomingAppointments()
 */
function setupTriggers() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'checkMissedAndUpcomingAppointments') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger('checkMissedAndUpcomingAppointments')
    .timeBased()
    .everyMinutes(5)
    .create();

  logEntry('INFO', 'setupTriggers', 'Installed 5-minute automated check trigger.');
}

/**
 * Main scheduled automation job.
 * Runs safely even when no user has the web app open.
 */
function checkMissedAndUpcomingAppointments() {
  try {
    var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    var liveSettings = readSettingsMap(ss);
    var tz = liveSettings.timeZone || CONFIG.TIME_ZONE;
    var graceMinutes = Number(liveSettings.gracePeriodMinutes || CONFIG.GRACE_PERIOD_MINUTES);
    var calId = liveSettings.calendarId || CONFIG.CALENDAR_ID;
    var recipients = (liveSettings.notificationRecipients || CONFIG.NOTIFICATION_RECIPIENTS || '').trim();
    var emailEnabled = String(liveSettings.emailNotificationsEnabled || CONFIG.EMAIL_NOTIFICATIONS_ENABLED) === 'true';

    var patientMap = readPatientMap(ss);
    var notifSheet = ss.getSheetByName(TABS.NOTIFICATIONS);
    var existingNotifKeys = readExistingNotificationKeys(notifSheet);
    var apptSheet = ss.getSheetByName(TABS.APPOINTMENTS);
    if (!apptSheet || apptSheet.getLastRow() < 2) return;

    var data = apptSheet.getRange(2, 1, apptSheet.getLastRow() - 1, 17).getValues();
    var now = new Date();
    var nowIso = now.toISOString();
    var calendar = getClinicCalendar(calId);
    var updated = false;

    for (var i = 0; i < data.length; i++) {
      var row = data[i];
      var apptId = String(row[0] || '').trim();
      var patientId = String(row[1] || '').trim();
      var patientName = String(row[2] || '').trim();
      var doctorName = String(row[4] || '').trim();
      var dateVal = formatDateCell(row[5], tz);
      var timeVal = formatTimeCell(row[6], tz);
      var status = String(row[8] || '').trim();
      var calEventId = String(row[12] || '').trim();
      var rem24h = String(row[14] || '').toUpperCase() === 'TRUE';
      var rem1h = String(row[15] || '').toUpperCase() === 'TRUE';
      var missedSent = String(row[16] || '').toUpperCase() === 'TRUE';

      // NEVER alter Completed, Cancelled, Rescheduled, or already Missed appointments
      if (!apptId || status !== 'Upcoming') continue;

      var scheduled = parseClinicDateTime(dateVal, timeVal, tz);
      if (!scheduled) continue;

      var diffMinutes = (scheduled.getTime() - now.getTime()) / 60000;
      var patient = patientMap[patientId.toUpperCase()] || { category: 'General', phone1: '' };

      // 1. Automatic missed appointment detection
      if (diffMinutes < -graceMinutes) {
        data[i][8] = 'Missed';
        data[i][11] = nowIso;
        updated = true;

        // Update Google Calendar event title/description to reflect MISSED status
        if (calendar && calEventId) {
          try {
            var ev = calendar.getEventById(calEventId);
            if (ev) {
              ev.setTitle(patientId + ' | ' + patientName + ' | ' + doctorName + ' [MISSED]');
              ev.setDescription(
                'Appointment ID: ' + apptId + '\\n' +
                'Patient ID: ' + patientId + '\\n' +
                'Patient Name: ' + patientName + '\\n' +
                'Category: ' + patient.category + '\\n' +
                'Phone: ' + patient.phone1 + '\\n' +
                'Doctor: ' + doctorName + '\\n' +
                'Status: Missed'
              );
              ev.setColor(CalendarApp.EventColor.RED);
            }
          } catch (calErr) {
            logEntry('WARN', 'calendarSync', 'Could not update event ' + calEventId + ': ' + calErr.message);
          }
        }

        var missedKey = apptId + '::missed';
        if (CONFIG.MISSED_ALERTS_ENABLED && !missedSent && !existingNotifKeys[missedKey]) {
          var missedMsg = 'Missed appointment with ' + doctorName + ' scheduled for ' + dateVal + ' at ' + timeVal + '.';
          appendNotification(notifSheet, {
            id: 'NTF-' + apptId + '-MISSED',
            type: 'missed',
            apptId: apptId,
            patientId: patientId,
            patientName: patientName,
            category: patient.category,
            phone: patient.phone1,
            doctorName: doctorName,
            date: dateVal,
            time: timeVal,
            message: missedMsg,
            createdAt: nowIso,
            channel: emailEnabled && recipients ? 'In-App + Email' : 'In-App'
          });
          data[i][16] = 'TRUE';
          existingNotifKeys[missedKey] = true;

          if (emailEnabled && recipients) {
            sendAlertEmail(recipients, 'MISSED APPOINTMENT: ' + patientId + ' ' + patientName, missedMsg, patient, doctorName, dateVal, timeVal);
          }
        }
        continue;
      }

      // 2. Upcoming 24-hour reminder
      if (CONFIG.REMINDER_24H_ENABLED && !rem24h && diffMinutes > 60 && diffMinutes <= 1440) {
        var key24 = apptId + '::upcoming_24h';
        if (!existingNotifKeys[key24]) {
          var msg24 = 'Upcoming appointment within 24 hours with ' + doctorName + ' on ' + dateVal + ' at ' + timeVal + '.';
          appendNotification(notifSheet, {
            id: 'NTF-' + apptId + '-UPCOMING_24H',
            type: 'upcoming_24h',
            apptId: apptId,
            patientId: patientId,
            patientName: patientName,
            category: patient.category,
            phone: patient.phone1,
            doctorName: doctorName,
            date: dateVal,
            time: timeVal,
            message: msg24,
            createdAt: nowIso,
            channel: emailEnabled && recipients ? 'In-App + Email' : 'In-App'
          });
          data[i][14] = 'TRUE';
          updated = true;
          existingNotifKeys[key24] = true;
          if (emailEnabled && recipients) {
            sendAlertEmail(recipients, 'UPCOMING (24h): ' + patientId + ' ' + patientName, msg24, patient, doctorName, dateVal, timeVal);
          }
        }
      }

      // 3. Upcoming 1-hour reminder
      if (CONFIG.REMINDER_1H_ENABLED && !rem1h && diffMinutes > 15 && diffMinutes <= 60) {
        var key1h = apptId + '::upcoming_1h';
        if (!existingNotifKeys[key1h]) {
          var msg1h = 'Upcoming appointment in 1 hour with ' + doctorName + ' at ' + timeVal + '.';
          appendNotification(notifSheet, {
            id: 'NTF-' + apptId + '-UPCOMING_1H',
            type: 'upcoming_1h',
            apptId: apptId,
            patientId: patientId,
            patientName: patientName,
            category: patient.category,
            phone: patient.phone1,
            doctorName: doctorName,
            date: dateVal,
            time: timeVal,
            message: msg1h,
            createdAt: nowIso,
            channel: emailEnabled && recipients ? 'In-App + Email' : 'In-App'
          });
          data[i][15] = 'TRUE';
          updated = true;
          existingNotifKeys[key1h] = true;
          if (emailEnabled && recipients) {
            sendAlertEmail(recipients, 'UPCOMING (1h): ' + patientId + ' ' + patientName, msg1h, patient, doctorName, dateVal, timeVal);
          }
        }
      }

      // 4. Upcoming 15-minute reminder
      if (CONFIG.REMINDER_15M_ENABLED && diffMinutes >= 0 && diffMinutes <= 15) {
        var key15 = apptId + '::upcoming_15m';
        if (!existingNotifKeys[key15]) {
          var msg15 = 'Upcoming appointment in 15 minutes with ' + doctorName + ' at ' + timeVal + '.';
          appendNotification(notifSheet, {
            id: 'NTF-' + apptId + '-UPCOMING_15M',
            type: 'upcoming_15m',
            apptId: apptId,
            patientId: patientId,
            patientName: patientName,
            category: patient.category,
            phone: patient.phone1,
            doctorName: doctorName,
            date: dateVal,
            time: timeVal,
            message: msg15,
            createdAt: nowIso,
            channel: 'In-App'
          });
          existingNotifKeys[key15] = true;
        }
      }
    }

    if (updated) {
      apptSheet.getRange(2, 1, data.length, 17).setValues(data);
    }
  } catch (err) {
    logEntry('ERROR', 'checkMissedAndUpcomingAppointments', err.message || String(err));
  }
}

/**
 * Generates the next unique sequential Patient ID (e.g. PAT-0001).
 */
function generateNextPatientId() {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(TABS.PATIENTS);
  if (!sheet || sheet.getLastRow() < 2) return 'PAT-0001';
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  var maxNum = 0;
  for (var i = 0; i < ids.length; i++) {
    var m = String(ids[i][0] || '').match(/^PAT-(\\d+)$/i);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  return 'PAT-' + ('0000' + (maxNum + 1)).slice(-4);
}

function readSettingsMap(ss) {
  var sheet = ss.getSheetByName(TABS.SETTINGS);
  var map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] || '').trim();
    if (k) map[k] = String(rows[i][1] || '').trim();
  }
  return map;
}

function readPatientMap(ss) {
  var sheet = ss.getSheetByName(TABS.PATIENTS);
  var map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  for (var i = 0; i < rows.length; i++) {
    var id = String(rows[i][0] || '').trim();
    if (!id) continue;
    map[id.toUpperCase()] = {
      patientId: id,
      patientName: String(rows[i][1] || ''),
      category: String(rows[i][2] || 'General'),
      phone1: String(rows[i][3] || ''),
      status: String(rows[i][7] || 'Active')
    };
  }
  return map;
}

function readExistingNotificationKeys(sheet) {
  var keys = {};
  if (!sheet || sheet.getLastRow() < 2) return keys;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues();
  for (var i = 0; i < rows.length; i++) {
    var type = String(rows[i][1] || '').trim();
    var apptId = String(rows[i][2] || '').trim();
    if (apptId && type) keys[apptId + '::' + type] = true;
  }
  return keys;
}

function appendNotification(sheet, n) {
  sheet.appendRow([
    n.id, n.type, n.apptId, n.patientId, n.patientName, n.category,
    "'" + n.phone, n.doctorName, n.date, n.time, n.message,
    n.createdAt, 'FALSE', 'FALSE', n.channel
  ]);
}

function getClinicCalendar(calendarId) {
  try {
    if (!calendarId || calendarId === 'primary') return CalendarApp.getDefaultCalendar();
    return CalendarApp.getCalendarById(calendarId) || CalendarApp.getDefaultCalendar();
  } catch (err) {
    logEntry('WARN', 'getClinicCalendar', err.message);
    return null;
  }
}

function sendAlertEmail(recipients, subject, message, patient, doctorName, dateVal, timeVal) {
  try {
    var body = [
      message,
      '',
      'Patient: ' + patient.patientName + ' (' + patient.patientId + ')',
      'Category: ' + patient.category,
      'Phone: ' + patient.phone1,
      'Doctor: ' + doctorName,
      'Scheduled: ' + dateVal + ' at ' + timeVal
    ].join('\\n');
    MailApp.sendEmail(recipients, '[DentaDesk] ' + subject, body);
  } catch (err) {
    logEntry('ERROR', 'sendAlertEmail', err.message);
  }
}

function formatDateCell(val, tz) {
  if (val instanceof Date) return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  return String(val || '').trim();
}

function formatTimeCell(val, tz) {
  if (val instanceof Date) return Utilities.formatDate(val, tz, 'HH:mm');
  return String(val || '').trim();
}

function parseClinicDateTime(dateStr, timeStr, tz) {
  if (!dateStr || !timeStr) return null;
  try {
    var formatted = dateStr + ' ' + timeStr + ':00';
    return Utilities.parseDate(formatted, tz, 'yyyy-MM-dd HH:mm:ss');
  } catch (err) {
    return null;
  }
}

function logEntry(level, source, message) {
  try {
    var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    var sheet = ss.getSheetByName(TABS.LOGS);
    if (sheet) {
      sheet.appendRow([new Date().toISOString(), source, level, message]);
    }
  } catch (e) {
    console.log('[' + level + '] ' + source + ': ' + message);
  }
}
`;
}

export function generateAppsScriptManifest(timeZone: string): string {
  return JSON.stringify(
    {
      timeZone: timeZone || 'Asia/Karachi',
      dependencies: {},
      exceptionLogging: 'STACKDRIVER',
      runtimeVersion: 'V8',
    },
    null,
    2
  );
}
