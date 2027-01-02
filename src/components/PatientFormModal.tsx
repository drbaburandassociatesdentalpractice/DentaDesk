import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Users, X } from 'lucide-react';
import type { Family, Patient, PatientCategory, PatientStatus, TrashRecord } from '../types';
import {
  findDuplicateOldIdNumber,
  findDuplicatePatientId,
  PATIENT_CATEGORIES,
  PATIENT_STATUSES,
} from '../utils/patientLogic';

interface PatientFormModalProps {
  open: boolean;
  editingPatient: Patient | null;
  suggestedId: string;
  existingPatients: Patient[];
  families: Family[];
  trash: TrashRecord[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    patientId?: string;
    fileNumber?: string;
    familyId?: string;
    patientName: string;
    category: PatientCategory;
    phone1: string;
    phone2: string;
    phone3: string;
    additionalPhones: string;
    emailAddress: string;
    address: string;
    status: PatientStatus;
  }) => Promise<void>;
}

export const PatientFormModal: React.FC<PatientFormModalProps> = ({
  open,
  editingPatient,
  suggestedId,
  existingPatients,
  families,
  trash,
  busy,
  onClose,
  onSubmit,
}) => {
  const [patientId, setPatientId] = useState('');
  const [fileNumber, setFileNumber] = useState('');
  const [familyId, setFamilyId] = useState('');
  const [patientName, setPatientName] = useState('');
  const [category, setCategory] = useState<PatientCategory>('General');
  const [phone1, setPhone1] = useState('');
  const [phone2, setPhone2] = useState('');
  const [phone3, setPhone3] = useState('');
  const [additionalPhones, setAdditionalPhones] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<PatientStatus>('Active');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingPatient) {
      setPatientId(editingPatient.patientId);
      setFileNumber(editingPatient.fileNumber || '');
      setFamilyId(editingPatient.familyId || '');
      setPatientName(editingPatient.patientName);
      setCategory(editingPatient.category);
      setPhone1(editingPatient.phone1);
      setPhone2(editingPatient.phone2);
      setPhone3(editingPatient.phone3);
      setAdditionalPhones(editingPatient.additionalPhones);
      setEmailAddress(editingPatient.emailAddress || '');
      setAddress(editingPatient.address || '');
      setStatus(editingPatient.status);
    } else {
      setPatientId(suggestedId);
      setFileNumber('');
      setFamilyId('');
      setPatientName('');
      setCategory('General');
      setPhone1('');
      setPhone2('');
      setPhone3('');
      setAdditionalPhones('');
      setEmailAddress('');
      setAddress('');
      setStatus('Active');
    }
  }, [open, editingPatient, suggestedId]);

  const familyMemberCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of existingPatients) {
      if (p.familyId) {
        counts.set(p.familyId, (counts.get(p.familyId) || 0) + 1);
      }
    }
    return counts;
  }, [existingPatients]);

  const duplicatePatientIdMatch = useMemo(() => {
    if (editingPatient) return null;
    return findDuplicatePatientId(existingPatients, patientId);
  }, [editingPatient, existingPatients, patientId]);

  const duplicateOldIdMatch = useMemo(() => {
    return findDuplicateOldIdNumber(
      existingPatients,
      fileNumber,
      editingPatient?.patientId
    );
  }, [existingPatients, fileNumber, editingPatient?.patientId]);

  const trashOldIdMatch = useMemo(() => {
    const target = fileNumber.trim().toUpperCase();
    if (!target || duplicateOldIdMatch) return null;
    for (const item of trash) {
      if (item.itemType !== 'patient') continue;
      try {
        const parsed = JSON.parse(item.payloadJson || '{}');
        const oldId = (parsed?.patient?.fileNumber || '').trim().toUpperCase();
        if (oldId && oldId === target) {
          return parsed.patient as Patient;
        }
      } catch {
        // ignore invalid json
      }
    }
    return null;
  }, [fileNumber, trash, duplicateOldIdMatch]);

  if (!open) return null;

  const hasDuplicateError = Boolean(duplicatePatientIdMatch || duplicateOldIdMatch);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!patientName.trim()) {
      setError('Patient name is required.');
      return;
    }
    if (duplicatePatientIdMatch) {
      setError(
        `This ID already available (${duplicatePatientIdMatch.patientName} — ${duplicatePatientIdMatch.patientId}).`
      );
      return;
    }
    if (duplicateOldIdMatch) {
      setError(
        `This ID already available (${duplicateOldIdMatch.patientName} — ${duplicateOldIdMatch.patientId}).`
      );
      return;
    }
    try {
      await onSubmit({
        patientId: editingPatient ? undefined : patientId.trim() || undefined,
        fileNumber: fileNumber.trim(),
        familyId: familyId.trim(),
        patientName: patientName.trim(),
        category,
        phone1: phone1.trim(),
        phone2: phone2.trim(),
        phone3: phone3.trim(),
        additionalPhones: additionalPhones.trim(),
        emailAddress: emailAddress.trim(),
        address: address.trim(),
        status,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save patient.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-form-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="patient-form-title" className="text-lg font-bold text-slate-900">
            {editingPatient ? 'Edit Patient' : 'Add Patient'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient form"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-id" className="block text-sm font-medium text-slate-700">
                Patient ID
              </label>
              <input
                id="pf-id"
                type="text"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                disabled={Boolean(editingPatient)}
                className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 transition-colors disabled:bg-slate-50 disabled:text-slate-500 ${
                  duplicatePatientIdMatch
                    ? 'border-red-500 bg-red-50/50 text-red-900 focus:border-red-500 focus:ring-red-200'
                    : 'border-slate-300 text-slate-900 focus:border-[#173782] focus:ring-[#173782]/15'
                }`}
              />
              {duplicatePatientIdMatch ? (
                <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  This ID already available ({duplicatePatientIdMatch.patientName})
                </p>
              ) : !editingPatient ? (
                <p className="mt-1 text-xs text-slate-500">Auto-generated unique ID.</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="pf-file-no"
                className={`block text-sm font-medium ${
                  duplicateOldIdMatch ? 'text-red-700' : 'text-slate-700'
                }`}
              >
                Old ID number <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                id="pf-file-no"
                type="text"
                value={fileNumber}
                onChange={(e) => setFileNumber(e.target.value)}
                placeholder="e.g. F-1042 or manual file #"
                aria-invalid={Boolean(duplicateOldIdMatch)}
                className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 transition-colors ${
                  duplicateOldIdMatch
                    ? 'border-red-500 bg-red-50/60 text-red-900 placeholder:text-red-400 focus:border-red-500 focus:ring-red-200'
                    : trashOldIdMatch
                      ? 'border-amber-400 bg-amber-50/40 text-slate-900 focus:border-amber-500 focus:ring-amber-200'
                      : 'border-slate-300 text-slate-900 focus:border-[#173782] focus:ring-[#173782]/15'
                }`}
              />
              {duplicateOldIdMatch ? (
                <p
                  role="alert"
                  className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  This ID already available ({duplicateOldIdMatch.patientName} ·{' '}
                  {duplicateOldIdMatch.patientId})
                </p>
              ) : trashOldIdMatch ? (
                <p className="mt-1 text-xs font-medium text-amber-700">
                  Found in Trash ({trashOldIdMatch.patientName}). You can restore it from Trash.
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Saved in the &ldquo;Old ID number&rdquo; sheet column.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-status" className="block text-sm font-medium text-slate-700">
                Status
              </label>
              <select
                id="pf-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PatientStatus)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {PATIENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pf-family" className="block text-sm font-medium text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-slate-400" />
                  Family <span className="text-slate-400 font-normal">(Optional)</span>
                </span>
              </label>
              <select
                id="pf-family"
                value={familyId}
                onChange={(e) => setFamilyId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">No family linked</option>
                {families.map((f) => {
                  const count = familyMemberCounts.get(f.familyId) || 0;
                  return (
                    <option key={f.familyId} value={f.familyId}>
                      {f.familyName} ({count} {count === 1 ? 'member' : 'members'})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="pf-name" className="block text-sm font-medium text-slate-700">
              Patient Name <span className="text-red-500">*</span>
            </label>
            <input
              id="pf-name"
              type="text"
              required
              autoFocus
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Full name"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">
              Category <span className="text-red-500">*</span>
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {PATIENT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                    category === cat
                      ? 'border-[#173782] bg-[#eef2fa] text-[#173782]'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-phone1" className="block text-sm font-medium text-slate-700">
                Phone 1 (Primary)
              </label>
              <input
                id="pf-phone1"
                type="tel"
                value={phone1}
                onChange={(e) => setPhone1(e.target.value)}
                placeholder="03001234567"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pf-phone2" className="block text-sm font-medium text-slate-700">
                Phone 2
              </label>
              <input
                id="pf-phone2"
                type="tel"
                value={phone2}
                onChange={(e) => setPhone2(e.target.value)}
                placeholder="Optional"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-phone3" className="block text-sm font-medium text-slate-700">
                Phone 3
              </label>
              <input
                id="pf-phone3"
                type="tel"
                value={phone3}
                onChange={(e) => setPhone3(e.target.value)}
                placeholder="Optional"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pf-extra-phones" className="block text-sm font-medium text-slate-700">
                Other Phone Number
              </label>
              <input
                id="pf-extra-phones"
                type="text"
                value={additionalPhones}
                onChange={(e) => setAdditionalPhones(e.target.value)}
                placeholder="Optional"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pf-email" className="block text-sm font-medium text-slate-700">
              Email Address <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <input
              id="pf-email"
              type="email"
              value={emailAddress}
              onChange={(e) => setEmailAddress(e.target.value)}
              placeholder="patient@example.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="pf-address" className="block text-sm font-medium text-slate-700">
              Address <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <textarea
              id="pf-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, area, city"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || hasDuplicateError}
              className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {busy ? 'Saving...' : editingPatient ? 'Save Changes' : 'Add Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
