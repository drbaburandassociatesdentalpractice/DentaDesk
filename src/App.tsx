import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  CalendarDays,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Stethoscope,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Appointment,
  AppSettings,
  ClinicDataBundle,
  Doctor,
  DoctorStatus,
  Family,
  NotificationRecord,
  PageRoute,
  Patient,
  PatientCategory,
  PatientStatus,
  TrashRecord,
  UserRecord,
  UserRole,
  VisitInactivityFilter,
} from './types';
import {
  auth,
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
  reconnectGoogleSession,
} from './services/auth';
import { ApiError, clinicApi, type CalendarOption } from './services/api';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useTheme } from './hooks/useTheme';
import { generateNextPatientId } from './utils/patientLogic';
import { getLocalDateString } from './utils/appointmentLogic';
import { SignedOutScreen } from './components/SignedOutScreen';
import { SessionReconnectScreen } from './components/SessionReconnectScreen';
import { SpreadsheetSetupScreen } from './components/SpreadsheetSetupScreen';
import { ThemeToggle } from './components/ThemeToggle';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LiveAlertPopup } from './components/LiveAlertPopup';
import { PatientFormModal } from './components/PatientFormModal';
import { BulkImportModal } from './components/BulkImportModal';
import { AppointmentFormModal } from './components/AppointmentFormModal';
import { AppointmentShareModal } from './components/AppointmentShareModal';
import { PatientProfileModal } from './components/PatientProfileModal';
import { SheetEditorModal, type EditableSheetTab } from './components/SheetEditorModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { DashboardPage } from './pages/DashboardPage';
import { PatientsPage } from './pages/PatientsPage';
import { FamiliesPage } from './pages/FamiliesPage';
import { AppointmentsPage, type AppointmentsViewTab } from './pages/AppointmentsPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { TrashPage } from './pages/TrashPage';
import { SettingsPage } from './pages/SettingsPage';

const LAST_SPREADSHEET_KEY = 'dentadesk_last_spreadsheet_id';
const getAccountSpreadsheetKey = (email?: string | null) =>
  email ? `dentadesk_sheet_id_${email.trim().toLowerCase()}` : LAST_SPREADSHEET_KEY;
const readRememberedSpreadsheetId = (email?: string | null): string | undefined => {
  if (typeof localStorage === 'undefined') return undefined;
  return (
    (email ? localStorage.getItem(getAccountSpreadsheetKey(email)) : null) ||
    localStorage.getItem(LAST_SPREADSHEET_KEY) ||
    undefined
  );
};
const saveRememberedSpreadsheetId = (spreadsheetId: string, email?: string | null) => {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LAST_SPREADSHEET_KEY, spreadsheetId);
  if (email) {
    localStorage.setItem(getAccountSpreadsheetKey(email), spreadsheetId);
  }
};

interface ConfirmState {
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  variant: 'primary' | 'danger';
  checkboxLabel?: string;
  checkboxDefault?: boolean;
  onConfirm: (checkboxChecked: boolean) => Promise<void>;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const { theme, toggleTheme } = useTheme();

  // Auth state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const userEmailRef = useRef<string | null>(null);
  const bootstrappedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    userEmailRef.current = user?.email ?? null;
  }, [user?.email]);

  // Workspace / Sheets state
  const [bootstrapping, setBootstrapping] = useState(false);
  const [spreadsheetId, setSpreadsheetId] = useState<string | null>(null);
  const [needsSpreadsheetSetup, setNeedsSpreadsheetSetup] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<CalendarOption[]>([]);
  const [clinicData, setClinicData] = useState<ClinicDataBundle | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Navigation & UI state
  const [route, setRoute] = useState<PageRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'warn' | 'error'; text: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);

  // Modals
  const [patientModalOpen, setPatientModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [profilePatientId, setProfilePatientId] = useState<string | null>(null);

  const [apptModalOpen, setApptModalOpen] = useState(false);
  const [apptModalMode, setApptModalMode] = useState<'create' | 'edit' | 'reschedule'>('create');
  const [apptInitialPatientId, setApptInitialPatientId] = useState<string | undefined>(undefined);
  const [targetAppointment, setTargetAppointment] = useState<Appointment | null>(null);

  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareInitialDate, setShareInitialDate] = useState('');
  const [shareInitialDoctorId, setShareInitialDoctorId] = useState('All');

  const [sheetEditorOpen, setSheetEditorOpen] = useState(false);
  const [sheetEditorTab, setSheetEditorTab] = useState<EditableSheetTab>('PATIENTS');
  const [focusedFamilyId, setFocusedFamilyId] = useState<string | null>(null);

  // Navigation filter handoffs from Dashboard stats
  const [patientNavFilter, setPatientNavFilter] = useState<{
    category: 'All' | PatientCategory;
    status: 'All' | PatientStatus;
    inactivity: VisitInactivityFilter;
    nonce: number;
  }>({ category: 'All', status: 'All', inactivity: 'all', nonce: 0 });
  const [appointmentsNavTab, setAppointmentsNavTab] = useState<{
    tab: AppointmentsViewTab;
    nonce: number;
  }>({ tab: 'today', nonce: 0 });

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(true);
  const browserNotifiedRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((kind: 'success' | 'warn' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const handleSessionExpired = useCallback((message: string) => {
    clearAccessToken();
    bootstrappedTokenRef.current = null;
    if (auth.currentUser) {
      setUser(auth.currentUser);
      setNeedsAuth(false);
      setNeedsReconnect(true);
      setAuthNotice(message);
    } else {
      setUser(null);
      setNeedsReconnect(false);
      setNeedsAuth(true);
      setAuthNotice(message);
    }
  }, []);

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired(
          'Your Google access token expired after about 1 hour. Click Continue below to refresh it — you are still signed in.'
        );
        return;
      }
      const message = err instanceof Error ? err.message : fallback;
      showToast('error', message);
    },
    [handleSessionExpired, showToast]
  );

  // Bootstrap connected spreadsheet after sign-in
  const bootstrapWorkspace = useCallback(
    async (emailOverride?: string | null) => {
      setBootstrapping(true);
      setSetupError(null);
      setConnectionError(null);
      try {
        const accountEmail = emailOverride ?? userEmailRef.current ?? null;
        const rememberedId = readRememberedSpreadsheetId(accountEmail);
        const boot = await clinicApi.bootstrap(rememberedId);
        setCalendars(boot.calendars || []);

        if (!boot.spreadsheet) {
          setNeedsSpreadsheetSetup(true);
          setSpreadsheetId(null);
          setClinicData(null);
          return;
        }

        saveRememberedSpreadsheetId(boot.spreadsheet.id, boot.user?.email || accountEmail);
        setSpreadsheetId(boot.spreadsheet.id);
        setNeedsSpreadsheetSetup(false);
        setLoadingData(true);
        const data = await clinicApi.fetchAllData(boot.spreadsheet.id);
        setClinicData(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleSessionExpired(
            'Your Google access token expired. Click Continue below to reconnect Google Sheets — you are still signed in.'
          );
        } else {
          setNeedsSpreadsheetSetup(false);
          setConnectionError(
            err instanceof Error
              ? err.message
              : 'Unable to open your Google Sheets database. Please retry.'
          );
        }
      } finally {
        setBootstrapping(false);
        setLoadingData(false);
      }
    },
    [handleSessionExpired]
  );

  // Auth listener (runs once so reloads never double-bootstrap)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setNeedsReconnect(false);
        setAuthNotice(null);
        setIsCheckingAuth(false);
        if (bootstrappedTokenRef.current !== token) {
          bootstrappedTokenRef.current = token;
          void bootstrapWorkspace(signedInUser.email);
        }
      },
      () => {
        bootstrappedTokenRef.current = null;
        setUser(null);
        setNeedsReconnect(false);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        setClinicData(null);
        setConnectionError(null);
      },
      (signedInUser) => {
        bootstrappedTokenRef.current = null;
        setUser(signedInUser);
        setNeedsAuth(false);
        setNeedsReconnect(true);
        setIsCheckingAuth(false);
        setConnectionError(null);
      }
    );
    return unsubscribe;
  }, [bootstrapWorkspace]);

  const formatAuthError = (err: unknown) => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : '';
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      return `This domain ("${host}") is not authorized for Google Sign-In. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, then try again.`;
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in pop-up was blocked by the browser. Please allow pop-ups for this site and try again.';
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Sign-in pop-up was closed before finishing. Please try again.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error during Google sign-in. Check your internet connection and try again.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Google Sign-In is not enabled for this Firebase project.';
    }
    return code || msg
      ? `Could not complete Google sign-in (${code || msg}).`
      : 'Could not complete Google sign-in. Please try again.';
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setNeedsAuth(false);
      setNeedsReconnect(false);
      bootstrappedTokenRef.current = res.accessToken;
      await bootstrapWorkspace(res.user.email);
    } catch (err) {
      setAuthNotice(formatAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleReconnect = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await reconnectGoogleSession(user?.email);
      setUser(res.user);
      setNeedsAuth(false);
      setNeedsReconnect(false);
      bootstrappedTokenRef.current = res.accessToken;
      await bootstrapWorkspace(res.user.email);
    } catch (err) {
      setAuthNotice(formatAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    bootstrappedTokenRef.current = null;
    await logout();
    setUser(null);
    setNeedsReconnect(false);
    setNeedsAuth(true);
    setAuthNotice(null);
    setClinicData(null);
    setSpreadsheetId(null);
    setNeedsSpreadsheetSetup(false);
    setConnectionError(null);
  };

  const handleCreateSpreadsheet = async (timeZone: string) => {
    setSetupBusy(true);
    setSetupError(null);
    setConnectionError(null);
    try {
      const data = await clinicApi.initSpreadsheet({ timeZone });
      saveRememberedSpreadsheetId(data.settings.spreadsheetId, user?.email);
      setSpreadsheetId(data.settings.spreadsheetId);
      setClinicData(data);
      setNeedsSpreadsheetSetup(false);
      showToast('success', 'Created PATIENT MANAGEMENT SYSTEM spreadsheet in Google Drive.');
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to create spreadsheet.');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleConnectExistingSpreadsheet = async (id: string, timeZone: string) => {
    setSetupBusy(true);
    setSetupError(null);
    setConnectionError(null);
    try {
      const data = await clinicApi.initSpreadsheet({ spreadsheetId: id, timeZone });
      saveRememberedSpreadsheetId(data.settings.spreadsheetId, user?.email);
      setSpreadsheetId(data.settings.spreadsheetId);
      setClinicData(data);
      setNeedsSpreadsheetSetup(false);
      showToast('success', `Connected to ${data.settings.spreadsheetName}.`);
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to connect spreadsheet.');
    } finally {
      setSetupBusy(false);
    }
  };

  const refreshData = useCallback(async () => {
    if (!spreadsheetId || !isOnline) return;
    setLoadingData(true);
    try {
      const data = await clinicApi.fetchAllData(spreadsheetId);
      setClinicData(data);
    } catch (err) {
      handleApiError(err, 'Failed to sync with Google Sheets.');
    } finally {
      setLoadingData(false);
    }
  }, [spreadsheetId, isOnline, handleApiError]);

  const fireBrowserNotifications = useCallback(
    (alerts: NotificationRecord[], enabled: boolean) => {
      if (!enabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return;
      }
      for (const a of alerts) {
        if (browserNotifiedRef.current.has(a.notificationId)) continue;
        browserNotifiedRef.current.add(a.notificationId);
        try {
          new Notification(
            a.type === 'missed'
              ? `Missed Appointment: ${a.patientName}`
              : `Upcoming Appointment: ${a.patientName}`,
            {
              body: `${a.patientId} (${a.category}) · ${a.doctorName} · ${a.scheduledDate} ${a.scheduledTime}`,
              icon: '/pwa-192x192.png',
              tag: a.notificationId,
            }
          );
        } catch {
          // Notification API may be restricted inside some frames
        }
      }
    },
    []
  );

  const runAlertCheck = useCallback(
    async (silent = false) => {
      if (!spreadsheetId || !isOnline) return;
      if (!silent) setCheckingAlerts(true);
      try {
        const res = await clinicApi.checkAlerts(spreadsheetId);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                appointments: res.appointments,
                notifications: res.notifications,
              }
            : prev
        );
        if (res.newAlerts.length > 0) {
          fireBrowserNotifications(
            res.newAlerts,
            clinicData?.settings.browserNotificationsEnabled ?? true
          );
        }
        if (!silent) {
          showToast(
            'success',
            res.newAlerts.length > 0 || res.newlyMissedCount > 0
              ? `Found ${res.newlyMissedCount} newly missed and ${res.newAlerts.length} new alert(s).`
              : 'All appointments checked — no new alerts.'
          );
        }
      } catch (err) {
        if (!silent) handleApiError(err, 'Failed to check alerts.');
      } finally {
        if (!silent) setCheckingAlerts(false);
      }
    },
    [spreadsheetId, isOnline, clinicData?.settings.browserNotificationsEnabled, fireBrowserNotifications, handleApiError, showToast]
  );

  // Automatic 60-second alert polling while app is open
  useEffect(() => {
    if (!spreadsheetId || !clinicData || !isOnline) return;
    const interval = window.setInterval(() => {
      void runAlertCheck(true);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [spreadsheetId, Boolean(clinicData), isOnline, runAlertCheck]);

  // Run initial alert check once clinic data loads
  const initialCheckedRef = useRef<string | null>(null);
  useEffect(() => {
    if (spreadsheetId && clinicData && initialCheckedRef.current !== spreadsheetId) {
      initialCheckedRef.current = spreadsheetId;
      void runAlertCheck(true);
    }
  }, [spreadsheetId, clinicData, runAlertCheck]);

  // Derived alert counts & active pop-ups
  const activePopupAlerts = useMemo(
    () => (clinicData?.notifications || []).filter((n) => !n.dismissed && !n.read),
    [clinicData?.notifications]
  );
  const unreadUpcomingCount = useMemo(
    () =>
      (clinicData?.notifications || []).filter((n) => !n.read && n.type !== 'missed').length,
    [clinicData?.notifications]
  );
  const unreadMissedCount = useMemo(
    () =>
      (clinicData?.notifications || []).filter((n) => !n.read && n.type === 'missed').length,
    [clinicData?.notifications]
  );

  const profilePatient = useMemo(
    () =>
      profilePatientId && clinicData
        ? clinicData.patients.find((p) => p.patientId === profilePatientId) || null
        : null,
    [profilePatientId, clinicData]
  );

  // Patient handlers
  const handleSavePatient = async (payload: {
    patientId?: string;
    fileNumber?: string;
    familyId?: string;
    patientName: string;
    category: PatientCategory;
    phone1: string;
    phone2: string;
    phone3: string;
    additionalPhones: string;
    emailAddress?: string;
    address?: string;
    status: PatientStatus;
  }) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      if (editingPatient) {
        const res = await clinicApi.updatePatient(spreadsheetId, editingPatient.patientId, payload);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                patients: prev.patients.map((p) =>
                  p.patientId === res.patient.patientId ? res.patient : p
                ),
              }
            : prev
        );
        showToast('success', `Saved changes for ${res.patient.patientName}.`);
      } else {
        const res = await clinicApi.createPatient(spreadsheetId, payload);
        setClinicData((prev) =>
          prev ? { ...prev, patients: [...prev.patients, res.patient] } : prev
        );
        showToast('success', `Added ${res.patient.patientName} (${res.patient.patientId}) to Google Sheets.`);
      }
      setPatientModalOpen(false);
      setEditingPatient(null);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestTogglePatientStatus = (patient: Patient) => {
    const nextStatus: PatientStatus = patient.status === 'Active' ? 'Inactive' : 'Active';
    setConfirmState({
      title: `Set ${patient.patientName} as ${nextStatus}?`,
      description:
        nextStatus === 'Inactive'
          ? 'The patient will remain in your Google Sheet with their complete appointment history preserved.'
          : 'The patient will be marked Active for ongoing visits and future appointments.',
      details: [`Patient ID: ${patient.patientId}`, `Category: ${patient.category}`],
      confirmLabel: `Set ${nextStatus}`,
      variant: 'primary',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        const res = await clinicApi.updatePatient(spreadsheetId, patient.patientId, {
          status: nextStatus,
        });
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                patients: prev.patients.map((p) =>
                  p.patientId === res.patient.patientId ? res.patient : p
                ),
              }
            : prev
        );
        showToast('success', `${patient.patientName} is now ${nextStatus}.`);
      },
    });
  };

  const handleRequestDeletePatient = (patient: Patient) => {
    const apptCount = (clinicData?.appointments || []).filter(
      (a) => a.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase()
    ).length;
    setConfirmChecked(true);
    setConfirmState({
      title: `Move ${patient.patientName} to Trash?`,
      description:
        'This removes the patient from your active list and stores them in Trash. You can restore them anytime until you permanently delete them from Trash.',
      details: [
        `Patient ID: ${patient.patientId}${patient.fileNumber ? ` · Old ID #${patient.fileNumber}` : ''}`,
        `Category: ${patient.category}`,
        `Appointments linked: ${apptCount}`,
      ],
      confirmLabel: 'Move to Trash',
      variant: 'danger',
      checkboxLabel:
        apptCount > 0
          ? `Also move this patient's ${apptCount} appointment(s), reminders, and notes to Trash`
          : 'Also archive any linked reminders and notes',
      checkboxDefault: true,
      onConfirm: async (deleteAppointments) => {
        if (!spreadsheetId) return;
        const res = await clinicApi.deletePatient(
          spreadsheetId,
          patient.patientId,
          deleteAppointments
        );
        const upper = patient.patientId.trim().toUpperCase();
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                patients: prev.patients.filter((p) => p.patientId.trim().toUpperCase() !== upper),
                appointments: deleteAppointments
                  ? prev.appointments.filter((a) => a.patientId.trim().toUpperCase() !== upper)
                  : prev.appointments,
                notifications: deleteAppointments
                  ? prev.notifications.filter((n) => n.patientId.trim().toUpperCase() !== upper)
                  : prev.notifications,
                patientNotes: (prev.patientNotes || []).filter(
                  (n) => n.patientId.trim().toUpperCase() !== upper
                ),
                trash: [res.trashItem, ...(prev.trash || [])],
              }
            : prev
        );
        if (profilePatientId?.trim().toUpperCase() === upper) {
          setProfilePatientId(null);
        }
        showToast(
          'success',
          deleteAppointments && res.deletedAppointmentsCount > 0
            ? `Moved ${patient.patientName} and ${res.deletedAppointmentsCount} appointment(s) to Trash.`
            : `Moved ${patient.patientName} to Trash. You can restore it anytime.`
        );
      },
    });
  };

  const handleAddPatientNote = async (
    patientId: string,
    payload: {
      content: string;
      authorType: 'staff' | 'doctor';
      authorName: string;
      authorDoctorId?: string;
    }
  ) => {
    if (!spreadsheetId) return;
    const res = await clinicApi.addPatientNote(spreadsheetId, patientId, payload);
    setClinicData((prev) =>
      prev ? { ...prev, patientNotes: [res.note, ...(prev.patientNotes || [])] } : prev
    );
    showToast('success', `Note posted by ${res.note.authorName}.`);
  };

  const handleDeletePatientNote = async (patientId: string, noteId: string) => {
    if (!spreadsheetId) return;
    try {
      const res = await clinicApi.deletePatientNote(spreadsheetId, patientId, noteId);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              patientNotes: (prev.patientNotes || []).filter((n) => n.noteId !== noteId),
              trash: [res.trashItem, ...(prev.trash || [])],
            }
          : prev
      );
      showToast('success', 'Note moved to Trash. You can restore it anytime.');
    } catch (err) {
      handleApiError(err, 'Failed to delete note.');
    }
  };

  // Appointment handlers
  const handleSaveAppointment = async (payload: {
    patientId: string;
    doctorId: string;
    date: string;
    time: string;
    durationMinutes: number;
    notes: string;
  }) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      if (apptModalMode === 'reschedule' && targetAppointment) {
        const res = await clinicApi.rescheduleAppointment(
          spreadsheetId,
          targetAppointment.appointmentId,
          payload
        );
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                appointments: [
                  ...prev.appointments.map((a) =>
                    a.appointmentId === res.originalAppointment.appointmentId
                      ? res.originalAppointment
                      : a
                  ),
                  res.newAppointment,
                ],
              }
            : prev
        );
        showToast(
          res.calendarWarning ? 'warn' : 'success',
          res.calendarWarning
            ? `Rescheduled in Sheets (Calendar note: ${res.calendarWarning}).`
            : `Rescheduled to ${res.newAppointment.date} ${res.newAppointment.time} — original history preserved.`
        );
      } else if (apptModalMode === 'edit' && targetAppointment) {
        const res = await clinicApi.updateAppointment(
          spreadsheetId,
          targetAppointment.appointmentId,
          payload
        );
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                appointments: prev.appointments.map((a) =>
                  a.appointmentId === res.appointment.appointmentId ? res.appointment : a
                ),
              }
            : prev
        );
        showToast(
          res.calendarWarning ? 'warn' : 'success',
          res.calendarWarning
            ? `Updated in Sheets (Calendar note: ${res.calendarWarning}).`
            : 'Appointment updated and synced with Google Calendar.'
        );
      } else {
        const res = await clinicApi.createAppointment(spreadsheetId, payload);
        setClinicData((prev) =>
          prev ? { ...prev, appointments: [...prev.appointments, res.appointment] } : prev
        );
        showToast(
          res.calendarWarning ? 'warn' : 'success',
          res.calendarWarning
            ? `Saved in Sheets (Calendar note: ${res.calendarWarning}).`
            : `Scheduled ${res.appointment.patientName} and added to Google Calendar.`
        );
      }
      setApptModalOpen(false);
      setTargetAppointment(null);
      setApptInitialPatientId(undefined);
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateAppointmentStatus = async (
    appt: Appointment,
    status: Appointment['status']
  ) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.updateAppointment(spreadsheetId, appt.appointmentId, { status });
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              appointments: prev.appointments.map((a) =>
                a.appointmentId === res.appointment.appointmentId ? res.appointment : a
              ),
            }
          : prev
      );
      showToast('success', `Marked ${appt.patientName}'s appointment as ${status}.`);
    } catch (err) {
      handleApiError(err, 'Failed to update appointment status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestCancelAppointment = (appt: Appointment) => {
    setConfirmState({
      title: `Cancel appointment for ${appt.patientName}?`,
      description:
        'The appointment will stay in history marked as Cancelled and its Google Calendar event will be cancelled.',
      details: [
        `Appointment ID: ${appt.appointmentId}`,
        `Scheduled: ${appt.date} at ${appt.time}`,
        `Doctor: ${appt.doctorName}`,
      ],
      confirmLabel: 'Cancel Appointment',
      variant: 'danger',
      onConfirm: async () => {
        await handleUpdateAppointmentStatus(appt, 'Cancelled');
      },
    });
  };

  const handleRequestDeleteAppointment = (appt: Appointment) => {
    setConfirmState({
      title: `Move appointment to Trash?`,
      description:
        'This moves the appointment to Trash where you can restore it anytime until permanently deleted.',
      details: [
        `Appointment ID: ${appt.appointmentId}`,
        `Patient: ${appt.patientName} (${appt.patientId})`,
        `Scheduled: ${appt.date} at ${appt.time}`,
      ],
      confirmLabel: 'Move to Trash',
      variant: 'danger',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        const res = await clinicApi.deleteAppointment(spreadsheetId, appt.appointmentId);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                appointments: prev.appointments.filter(
                  (a) => a.appointmentId !== appt.appointmentId
                ),
                trash: [res.trashItem, ...(prev.trash || [])],
              }
            : prev
        );
        showToast('success', `Moved ${appt.patientName}'s appointment to Trash.`);
      },
    });
  };

  // Notification handlers
  const handleDismissAlert = async (alert: NotificationRecord) => {
    if (!spreadsheetId) return;
    setBusyAlertId(alert.notificationId);
    try {
      const res = await clinicApi.updateNotification(spreadsheetId, alert.notificationId, {
        dismissed: true,
        read: true,
      });
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) =>
                n.notificationId === res.notification.notificationId ? res.notification : n
              ),
            }
          : prev
      );
    } catch (err) {
      handleApiError(err, 'Failed to dismiss notification.');
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleMarkNotificationRead = async (n: NotificationRecord) => {
    if (!spreadsheetId) return;
    try {
      const res = await clinicApi.updateNotification(spreadsheetId, n.notificationId, {
        read: true,
      });
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              notifications: prev.notifications.map((item) =>
                item.notificationId === res.notification.notificationId ? res.notification : item
              ),
            }
          : prev
      );
    } catch (err) {
      handleApiError(err, 'Failed to update notification.');
    }
  };

  const handleMarkAllRead = async () => {
    if (!spreadsheetId) return;
    try {
      const res = await clinicApi.markAllNotificationsRead(spreadsheetId);
      setClinicData((prev) => (prev ? { ...prev, notifications: res.notifications } : prev));
      showToast('success', 'All notifications marked as read.');
    } catch (err) {
      handleApiError(err, 'Failed to mark notifications read.');
    }
  };

  const handleAlertComplete = async (alert: NotificationRecord) => {
    if (!clinicData) return;
    const appt = clinicData.appointments.find((a) => a.appointmentId === alert.appointmentId);
    setBusyAlertId(alert.notificationId);
    try {
      if (appt) await handleUpdateAppointmentStatus(appt, 'Completed');
      await handleDismissAlert(alert);
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleAlertReschedule = (alert: NotificationRecord) => {
    if (!clinicData) return;
    const appt = clinicData.appointments.find((a) => a.appointmentId === alert.appointmentId);
    if (!appt) {
      setProfilePatientId(alert.patientId);
      return;
    }
    setTargetAppointment(appt);
    setApptModalMode('reschedule');
    setApptModalOpen(true);
    void handleDismissAlert(alert);
  };

  const handleSyncCalendar = async () => {
    if (!spreadsheetId) return;
    setSyncingCalendar(true);
    try {
      const res = await clinicApi.syncCalendar(spreadsheetId);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              settings: res.settings,
              appointments: res.appointments,
            }
          : prev
      );
      showToast(
        'success',
        res.syncedChanges > 0
          ? `Synced ${res.syncedChanges} update(s) from Google Calendar.`
          : 'Google Calendar is up to date.'
      );
    } catch (err) {
      handleApiError(err, 'Calendar sync failed.');
    } finally {
      setSyncingCalendar(false);
    }
  };

  // Doctor handlers
  const handleAddDoctor = async (name: string) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.createDoctor(spreadsheetId, {
        doctorName: name,
        status: 'Active',
      });
      setClinicData((prev) =>
        prev ? { ...prev, doctors: [...prev.doctors, res.doctor] } : prev
      );
      showToast('success', `Added ${res.doctor.doctorName}.`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateDoctor = async (
    doctorId: string,
    payload: { doctorName?: string; status?: DoctorStatus }
  ) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.updateDoctor(spreadsheetId, doctorId, payload);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              doctors: prev.doctors.map((d) => (d.doctorId === doctorId ? res.doctor : d)),
            }
          : prev
      );
      showToast('success', `Updated ${res.doctor.doctorName}.`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestToggleDoctorStatus = (doctor: Doctor) => {
    const nextStatus: DoctorStatus = doctor.status === 'Active' ? 'Inactive' : 'Active';
    setConfirmState({
      title: `${nextStatus === 'Inactive' ? 'Deactivate' : 'Reactivate'} ${doctor.doctorName}?`,
      description:
        nextStatus === 'Inactive'
          ? 'All historical appointments with this doctor will remain intact. They simply will not appear in new booking dropdowns.'
          : 'This doctor will be available for new appointments again.',
      confirmLabel: nextStatus === 'Inactive' ? 'Deactivate' : 'Reactivate',
      variant: nextStatus === 'Inactive' ? 'danger' : 'primary',
      onConfirm: async () => {
        await handleUpdateDoctor(doctor.doctorId, { status: nextStatus });
      },
    });
  };

  const handleRequestDeleteDoctor = (doctor: Doctor) => {
    const apptCount = (clinicData?.appointments || []).filter(
      (a) => a.doctorId === doctor.doctorId
    ).length;
    setConfirmState({
      title: `Move ${doctor.doctorName} to Trash?`,
      description:
        'This moves the doctor to Trash. You can restore them anytime until permanently deleted. Existing appointments keep the doctor name for history.',
      details: [`Doctor ID: ${doctor.doctorId}`, `Linked appointments: ${apptCount}`],
      confirmLabel: 'Move to Trash',
      variant: 'danger',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        const res = await clinicApi.deleteDoctor(spreadsheetId, doctor.doctorId);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                doctors: prev.doctors.filter((d) => d.doctorId !== doctor.doctorId),
                trash: [res.trashItem, ...(prev.trash || [])],
              }
            : prev
        );
        showToast('success', `Moved ${doctor.doctorName} to Trash.`);
      },
    });
  };

  // Family handlers
  const handleCreateFamily = async (payload: {
    familyName: string;
    notes?: string;
    memberIds?: string[];
  }) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.createFamily(spreadsheetId, payload);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              families: [...(prev.families || []), res.family],
              patients: res.patients,
            }
          : prev
      );
      showToast('success', `Created family "${res.family.familyName}".`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateFamily = async (
    familyId: string,
    payload: { familyName?: string; notes?: string }
  ) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.updateFamily(spreadsheetId, familyId, payload);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              families: (prev.families || []).map((f) =>
                f.familyId === familyId ? res.family : f
              ),
            }
          : prev
      );
      showToast('success', `Updated family "${res.family.familyName}".`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestDeleteFamily = (family: Family, memberCount: number) => {
    setConfirmState({
      title: `Move "${family.familyName}" to Trash?`,
      description:
        memberCount > 0
          ? `The ${memberCount} linked patient(s) will NOT be deleted — they will simply be unlinked from this family until you restore it.`
          : 'This moves the family group to Trash where you can restore it anytime.',
      details: [`Family ID: ${family.familyId}`, `Linked members: ${memberCount}`],
      confirmLabel: 'Move to Trash',
      variant: 'danger',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        const res = await clinicApi.deleteFamily(spreadsheetId, family.familyId);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                families: (prev.families || []).filter((f) => f.familyId !== family.familyId),
                patients: res.patients,
                trash: [res.trashItem, ...(prev.trash || [])],
              }
            : prev
        );
        showToast('success', `Moved family "${family.familyName}" to Trash.`);
      },
    });
  };

  const handleAddFamilyMember = async (familyId: string, patientId: string) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.addFamilyMember(spreadsheetId, familyId, patientId);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              patients: prev.patients.map((p) =>
                p.patientId === res.patient.patientId ? res.patient : p
              ),
            }
          : prev
      );
      showToast('success', `Added ${res.patient.patientName} to family.`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRemoveFamilyMember = async (familyId: string, patientId: string) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.removeFamilyMember(spreadsheetId, familyId, patientId);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              patients: prev.patients.map((p) =>
                p.patientId === res.patient.patientId ? res.patient : p
              ),
            }
          : prev
      );
      showToast('success', `Removed ${res.patient.patientName} from family.`);
    } catch (err) {
      handleApiError(err, 'Failed to remove family member.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenFamily = (familyId: string) => {
    setProfilePatientId(null);
    setFocusedFamilyId(familyId);
    setRoute('families');
  };

  // Trash / Restore handlers
  const handleRestoreTrashItem = async (item: TrashRecord) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.restoreTrashItem(spreadsheetId, item.trashId);
      const fresh = await clinicApi.fetchAllData(spreadsheetId);
      setClinicData(fresh);
      showToast('success', `Restored ${res.title}.`);
    } catch (err) {
      handleApiError(err, 'Failed to restore item.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestPermanentDeleteTrash = (item: TrashRecord) => {
    setConfirmState({
      title: `Delete "${item.title}" permanently?`,
      description:
        'This permanently deletes this record from Trash and Google Sheets. It cannot be restored afterward.',
      details: [`Type: ${item.itemType}`, `Original ID: ${item.originalId}`],
      confirmLabel: 'Delete Permanently',
      variant: 'danger',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        await clinicApi.deleteTrashItemPermanently(spreadsheetId, item.trashId);
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                trash: (prev.trash || []).filter((t) => t.trashId !== item.trashId),
              }
            : prev
        );
        showToast('success', `Permanently deleted "${item.title}".`);
      },
    });
  };

  const handleRequestEmptyTrash = () => {
    const count = (clinicData?.trash || []).length;
    setConfirmState({
      title: `Empty Trash (${count} item${count === 1 ? '' : 's'})?`,
      description:
        'Every item currently in Trash will be permanently deleted from Google Sheets. This action cannot be undone.',
      confirmLabel: 'Empty Trash',
      variant: 'danger',
      onConfirm: async () => {
        if (!spreadsheetId) return;
        const res = await clinicApi.emptyTrash(spreadsheetId);
        setClinicData((prev) => (prev ? { ...prev, trash: [] } : prev));
        showToast('success', `Permanently cleared ${res.clearedCount} item(s) from Trash.`);
      },
    });
  };

  // In-app Sheet Editor save handler
  const handleSaveSheetTab = async (tabName: EditableSheetTab, rows: any[]) => {
    if (!spreadsheetId) return;
    const res = await clinicApi.saveSheetTab(spreadsheetId, tabName, rows);
    setClinicData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        patients: res.patients ?? prev.patients,
        doctors: res.doctors ?? prev.doctors,
        appointments: res.appointments ?? prev.appointments,
      };
    });
    showToast('success', `Saved ${res.count} row(s) to ${tabName} sheet.`);
  };

  // Settings & Users handlers
  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.updateSettings(spreadsheetId, patch);
      setClinicData((prev) => (prev ? { ...prev, settings: res.settings } : prev));
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddUser = async (email: string, name: string, role: UserRole) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.addUser(spreadsheetId, { email, name, role });
      setClinicData((prev) => (prev ? { ...prev, users: [...prev.users, res.user] } : prev));
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateUser = async (target: UserRecord, patch: Partial<UserRecord>) => {
    if (!spreadsheetId) return;
    setActionBusy(true);
    try {
      const res = await clinicApi.updateUser(spreadsheetId, target.userId, patch);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) => (u.userId === target.userId ? res.user : u)),
            }
          : prev
      );
      showToast('success', `Updated access for ${res.user.email}.`);
    } catch (err) {
      handleApiError(err, 'Failed to update user.');
    } finally {
      setActionBusy(false);
    }
  };

  // Loading auth spinner
  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <img src="/icon.svg" alt="DentaDesk" className="h-10 w-10 rounded-lg" />
          <p className="text-sm font-medium text-slate-600">Loading DentaDesk...</p>
        </div>
      </div>
    );
  }

  // Signed-out connect screen (never fake seed data!)
  if (needsAuth) {
    return (
      <SignedOutScreen
        onSignIn={handleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  // Signed-in user whose ~1-hour Google Workspace token expired
  if (needsReconnect && user) {
    return (
      <SessionReconnectScreen
        displayName={user.displayName}
        email={user.email || ''}
        photoURL={user.photoURL}
        isReconnecting={isSigningIn}
        notice={authNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
        onReconnect={() => void handleReconnect()}
        onSwitchAccount={() => void handleSignIn()}
        onLogout={() => void handleLogout()}
      />
    );
  }

  // Connection error state (never falsely prompt to create a new spreadsheet)
  if (connectionError && !bootstrapping) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="DentaDesk" className="h-8 w-8 rounded-lg" />
            <span className="text-lg font-bold tracking-tight text-[#173782]">DentaDesk</span>
          </div>
          <h1 className="mt-5 text-xl font-bold text-slate-900">
            Could not open your Google Sheet
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Your existing spreadsheet was not modified. Check your internet connection and Google permissions, then try again.
          </p>
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 break-words">
            {connectionError}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void bootstrapWorkspace(user?.email)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#122b68] transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Retry connection
            </button>
            <button
              type="button"
              onClick={() => {
                setConnectionError(null);
                setSetupError(null);
                setNeedsSpreadsheetSetup(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Select spreadsheet
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // First-run Google Sheets setup (only shown when no existing spreadsheet was found)
  if (needsSpreadsheetSetup) {
    return (
      <SpreadsheetSetupScreen
        userEmail={user?.email || ''}
        onCreateNew={handleCreateSpreadsheet}
        onConnectExisting={handleConnectExistingSpreadsheet}
        onRetrySearch={() => void bootstrapWorkspace(user?.email)}
        onLogout={handleLogout}
        busy={setupBusy}
        error={setupError}
      />
    );
  }

  // Bootstrapping live Sheets data
  if (bootstrapping || !clinicData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3 text-center px-6">
          <RefreshCw className="h-6 w-6 animate-spin text-[#173782]" />
          <p className="text-sm font-medium text-slate-700">
            Syncing with Google Sheets &amp; Google Calendar...
          </p>
        </div>
      </div>
    );
  }

  const todayDateStr = getLocalDateString(new Date(), clinicData.settings.timeZone);
  const trashCount = (clinicData.trash || []).length;
  const navItems: Array<{
    id: PageRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'amber' | 'red' | 'slate';
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'patients', label: 'Patients', icon: Users },
    { id: 'families', label: 'Families', icon: Home },
    {
      id: 'appointments',
      label: 'Appointments',
      icon: CalendarDays,
      badge: unreadUpcomingCount > 0 ? unreadUpcomingCount : undefined,
      badgeTone: 'amber',
    },
    { id: 'doctors', label: 'Doctors', icon: Stethoscope },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadMissedCount + unreadUpcomingCount > 0 ? unreadMissedCount + unreadUpcomingCount : undefined,
      badgeTone: unreadMissedCount > 0 ? 'red' : 'amber',
    },
    {
      id: 'trash',
      label: 'Trash',
      icon: Trash2,
      badge: trashCount > 0 ? trashCount : undefined,
      badgeTone: 'slate',
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-slate-200 px-5">
        <img src="/icon.svg" alt="DentaDesk" className="h-8 w-8 rounded-lg shrink-0" />
        <span className="text-lg font-bold tracking-tight text-[#173782] whitespace-nowrap">
          DentaDesk
        </span>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto space-y-1 px-3 py-4" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setRoute(item.id);
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#eef2fa] text-[#173782] font-semibold'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-3 whitespace-nowrap">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                    item.badgeTone === 'red'
                      ? 'bg-red-600 text-white'
                      : item.badgeTone === 'slate'
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Alert Counter Summary */}
      {(unreadUpcomingCount > 0 || unreadMissedCount > 0) && (
        <div className="mx-3 mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Upcoming alerts</span>
            <span className="font-bold text-amber-700 tabular-nums">{unreadUpcomingCount}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Missed alerts</span>
            <span className={`font-bold tabular-nums ${unreadMissedCount > 0 ? 'text-red-600' : 'text-slate-700'}`}>
              {unreadMissedCount}
            </span>
          </div>
        </div>
      )}

      <div className="shrink-0 border-t border-slate-200 p-3 space-y-2.5">
        <PWAInstallButton compact fullWidth />
        <div className="px-2">
          <p className="truncate text-xs font-medium text-slate-900">
            {user?.displayName || user?.email}
          </p>
          <p className="truncate text-[11px] text-slate-500">{clinicData.currentUserRole}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white sticky top-0 h-screen max-h-dvh overflow-hidden z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile slide-out drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[80] flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative flex h-full max-h-dvh w-64 max-w-[82vw] flex-col overflow-hidden bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {clinicData.settings.clinicName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <button
              type="button"
              disabled={loadingData || !isOnline}
              onClick={refreshData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loadingData ? 'animate-spin' : ''}`} />
              Sync Sheets
            </button>
          </div>
        </header>

        {/* Offline warning banner */}
        {!isOnline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            You are offline. Changes cannot be saved to Google Sheets until synchronization is restored.
          </div>
        )}

        {/* Transient toast */}
        {toast && (
          <div className="px-4 sm:px-6 pt-4">
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
                toast.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : toast.kind === 'warn'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active page content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto">
          {route === 'dashboard' && (
            <DashboardPage
              patients={clinicData.patients}
              appointments={clinicData.appointments}
              doctors={clinicData.doctors}
              notifications={clinicData.notifications}
              timeZone={clinicData.settings.timeZone}
              userRole={clinicData.currentUserRole}
              onAddPatient={() => {
                setEditingPatient(null);
                setPatientModalOpen(true);
              }}
              onImportPatients={() => setBulkImportOpen(true)}
              onScheduleAppointment={() => {
                setTargetAppointment(null);
                setApptInitialPatientId(undefined);
                setApptModalMode('create');
                setApptModalOpen(true);
              }}
              onViewPatient={(pid) => setProfilePatientId(pid)}
              onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
              onRescheduleAppointment={(appt) => {
                setTargetAppointment(appt);
                setApptModalMode('reschedule');
                setApptModalOpen(true);
              }}
              onDeleteAppointment={handleRequestDeleteAppointment}
              onOpenNotifications={() => setRoute('notifications')}
              onShareToday={() => {
                setShareInitialDate(todayDateStr);
                setShareInitialDoctorId('All');
                setShareModalOpen(true);
              }}
              onOpenPatientsFilter={(opts) => {
                setPatientNavFilter({
                  category: opts.category ?? 'All',
                  status: opts.status ?? 'All',
                  inactivity: opts.inactivity ?? 'all',
                  nonce: Date.now(),
                });
                setRoute('patients');
              }}
              onOpenAppointmentsTab={(tab) => {
                setAppointmentsNavTab({ tab, nonce: Date.now() });
                setRoute('appointments');
              }}
            />
          )}

          {route === 'patients' && (
            <PatientsPage
              patients={clinicData.patients}
              appointments={clinicData.appointments}
              families={clinicData.families || []}
              timeZone={clinicData.settings.timeZone}
              userRole={clinicData.currentUserRole}
              initialCategory={patientNavFilter.category}
              initialStatus={patientNavFilter.status}
              initialInactivity={patientNavFilter.inactivity}
              filterNonce={patientNavFilter.nonce}
              onAddPatient={() => {
                setEditingPatient(null);
                setPatientModalOpen(true);
              }}
              onImportPatients={() => setBulkImportOpen(true)}
              onOpenSheetEditor={() => {
                setSheetEditorTab('PATIENTS');
                setSheetEditorOpen(true);
              }}
              onOpenFamily={handleOpenFamily}
              onEditPatient={(p) => {
                setEditingPatient(p);
                setPatientModalOpen(true);
              }}
              onViewPatient={(pid) => setProfilePatientId(pid)}
              onToggleStatus={handleRequestTogglePatientStatus}
              onDeletePatient={handleRequestDeletePatient}
            />
          )}

          {route === 'families' && (
            <FamiliesPage
              families={clinicData.families || []}
              patients={clinicData.patients}
              userRole={clinicData.currentUserRole}
              busy={actionBusy}
              focusedFamilyId={focusedFamilyId}
              onClearFocus={() => setFocusedFamilyId(null)}
              onCreateFamily={handleCreateFamily}
              onUpdateFamily={handleUpdateFamily}
              onRequestDeleteFamily={handleRequestDeleteFamily}
              onAddMember={handleAddFamilyMember}
              onRemoveMember={handleRemoveFamilyMember}
              onViewPatient={(pid) => setProfilePatientId(pid)}
            />
          )}

          {route === 'appointments' && (
            <AppointmentsPage
              appointments={clinicData.appointments}
              patients={clinicData.patients}
              doctors={clinicData.doctors}
              timeZone={clinicData.settings.timeZone}
              userRole={clinicData.currentUserRole}
              syncingCalendar={syncingCalendar}
              initialTab={appointmentsNavTab.tab}
              tabNonce={appointmentsNavTab.nonce}
              onSyncCalendar={handleSyncCalendar}
              onShareSchedule={(date, doctorId) => {
                setShareInitialDate(date);
                setShareInitialDoctorId(doctorId);
                setShareModalOpen(true);
              }}
              onSchedule={() => {
                setTargetAppointment(null);
                setApptInitialPatientId(undefined);
                setApptModalMode('create');
                setApptModalOpen(true);
              }}
              onEdit={(appt) => {
                setTargetAppointment(appt);
                setApptModalMode('edit');
                setApptModalOpen(true);
              }}
              onReschedule={(appt) => {
                setTargetAppointment(appt);
                setApptModalMode('reschedule');
                setApptModalOpen(true);
              }}
              onUpdateStatus={handleUpdateAppointmentStatus}
              onRequestCancel={handleRequestCancelAppointment}
              onRequestDeleteAppointment={handleRequestDeleteAppointment}
              onViewPatient={(pid) => setProfilePatientId(pid)}
            />
          )}

          {route === 'doctors' && (
            <DoctorsPage
              doctors={clinicData.doctors}
              appointments={clinicData.appointments}
              userRole={clinicData.currentUserRole}
              busy={actionBusy}
              onAddDoctor={handleAddDoctor}
              onUpdateDoctor={handleUpdateDoctor}
              onRequestToggleStatus={handleRequestToggleDoctorStatus}
              onRequestDeleteDoctor={handleRequestDeleteDoctor}
            />
          )}

          {route === 'notifications' && (
            <NotificationsPage
              notifications={clinicData.notifications}
              timeZone={clinicData.settings.timeZone}
              checkingAlerts={checkingAlerts}
              onCheckAlertsNow={() => void runAlertCheck(false)}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllRead}
              onDismiss={handleDismissAlert}
              onViewPatient={(pid) => setProfilePatientId(pid)}
              onMarkCompleted={handleAlertComplete}
              onReschedule={handleAlertReschedule}
            />
          )}

          {route === 'trash' && (
            <TrashPage
              trash={clinicData.trash || []}
              userRole={clinicData.currentUserRole}
              busy={actionBusy}
              onRestoreItem={handleRestoreTrashItem}
              onRequestPermanentDelete={handleRequestPermanentDeleteTrash}
              onRequestEmptyTrash={handleRequestEmptyTrash}
            />
          )}

          {route === 'settings' && (
            <SettingsPage
              settings={clinicData.settings}
              users={clinicData.users}
              logs={clinicData.logs}
              calendars={calendars}
              currentUserEmail={user?.email || ''}
              currentUserRole={clinicData.currentUserRole}
              busy={actionBusy}
              onSaveSettings={handleSaveSettings}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onReconnectSpreadsheet={() => {
                setNeedsSpreadsheetSetup(true);
                setSetupError(null);
              }}
              onOpenSheetEditor={() => {
                setSheetEditorTab('PATIENTS');
                setSheetEditorOpen(true);
              }}
              onRefreshCalendars={async () => {
                const res = await clinicApi.listCalendars();
                setCalendars(res.calendars);
              }}
            />
          )}
        </main>
      </div>

      {/* Live in-app upcoming & missed appointment pop-up alerts */}
      <LiveAlertPopup
        alerts={activePopupAlerts}
        todayDateStr={todayDateStr}
        onViewPatient={(pid) => setProfilePatientId(pid)}
        onMarkCompleted={handleAlertComplete}
        onReschedule={handleAlertReschedule}
        onDismiss={handleDismissAlert}
        busyId={busyAlertId}
      />

      {/* Modals */}
      <PatientFormModal
        open={patientModalOpen}
        editingPatient={editingPatient}
        suggestedId={generateNextPatientId(clinicData.patients.map((p) => p.patientId))}
        existingPatients={clinicData.patients}
        families={clinicData.families || []}
        trash={clinicData.trash || []}
        busy={actionBusy}
        onClose={() => {
          setPatientModalOpen(false);
          setEditingPatient(null);
        }}
        onSubmit={handleSavePatient}
      />

      {spreadsheetId && (
        <BulkImportModal
          open={bulkImportOpen}
          spreadsheetId={spreadsheetId}
          existingPatients={clinicData.patients}
          onClose={() => setBulkImportOpen(false)}
          onImportComplete={(updatedPatients, summaryText) => {
            setClinicData((prev) => (prev ? { ...prev, patients: updatedPatients } : prev));
            showToast('success', summaryText);
          }}
        />
      )}

      <AppointmentFormModal
        open={apptModalOpen}
        mode={apptModalMode}
        patients={clinicData.patients}
        doctors={clinicData.doctors}
        initialPatientId={apptInitialPatientId}
        targetAppointment={targetAppointment}
        defaultDurationMinutes={clinicData.settings.defaultDurationMinutes}
        timeZone={clinicData.settings.timeZone}
        busy={actionBusy}
        onClose={() => {
          setApptModalOpen(false);
          setTargetAppointment(null);
          setApptInitialPatientId(undefined);
        }}
        onSubmit={handleSaveAppointment}
      />

      <PatientProfileModal
        patient={profilePatient}
        appointments={clinicData.appointments}
        doctors={clinicData.doctors}
        families={clinicData.families || []}
        allPatients={clinicData.patients}
        patientNotes={clinicData.patientNotes || []}
        timeZone={clinicData.settings.timeZone}
        userRole={clinicData.currentUserRole}
        currentUserName={user?.displayName || user?.email || 'Clinic Staff'}
        allowDoctorNotes={clinicData.settings.allowDoctorNotes !== false}
        busy={actionBusy}
        onClose={() => setProfilePatientId(null)}
        onEdit={(p) => {
          setProfilePatientId(null);
          setEditingPatient(p);
          setPatientModalOpen(true);
        }}
        onDeletePatient={handleRequestDeletePatient}
        onBookAppointment={(pid) => {
          setProfilePatientId(null);
          setTargetAppointment(null);
          setApptInitialPatientId(pid);
          setApptModalMode('create');
          setApptModalOpen(true);
        }}
        onEditAppointment={(appt) => {
          setProfilePatientId(null);
          setTargetAppointment(appt);
          setApptModalMode('edit');
          setApptModalOpen(true);
        }}
        onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
        onRescheduleAppointment={(appt) => {
          setProfilePatientId(null);
          setTargetAppointment(appt);
          setApptModalMode('reschedule');
          setApptModalOpen(true);
        }}
        onAddNote={handleAddPatientNote}
        onDeleteNote={handleDeletePatientNote}
        onOpenFamily={handleOpenFamily}
      />

      {spreadsheetId && (
        <SheetEditorModal
          open={sheetEditorOpen}
          initialTab={sheetEditorTab}
          spreadsheetId={spreadsheetId}
          spreadsheetName={clinicData.settings.spreadsheetName}
          patients={clinicData.patients}
          doctors={clinicData.doctors}
          appointments={clinicData.appointments}
          families={clinicData.families || []}
          userRole={clinicData.currentUserRole}
          onClose={() => setSheetEditorOpen(false)}
          onSaveTab={handleSaveSheetTab}
        />
      )}

      <AppointmentShareModal
        open={shareModalOpen}
        clinicName={clinicData.settings.clinicName}
        initialDate={shareInitialDate || todayDateStr}
        todayStr={todayDateStr}
        initialDoctorId={shareInitialDoctorId}
        doctors={clinicData.doctors}
        appointments={clinicData.appointments}
        patients={clinicData.patients}
        onClose={() => setShareModalOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        details={confirmState?.details}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant}
        busy={actionBusy}
        checkboxLabel={confirmState?.checkboxLabel}
        checkboxChecked={confirmChecked}
        onCheckboxChange={confirmState?.checkboxLabel ? setConfirmChecked : undefined}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setActionBusy(true);
          try {
            await confirmState.onConfirm(confirmChecked);
            setConfirmState(null);
          } catch (err) {
            handleApiError(err, 'Operation failed.');
          } finally {
            setActionBusy(false);
          }
        }}
      />
    </div>
  );
}
