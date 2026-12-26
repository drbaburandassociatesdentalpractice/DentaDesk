import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Patient, PatientCategory, PatientStatus } from '../types';
import { PATIENT_CATEGORIES, PATIENT_STATUSES } from '../utils/patientLogic';

interface PatientFormModalProps {
  open: boolean;
  editingPatient: Patient | null;
  suggestedId: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    patientId?: string;
    fileNumber?: string;
    patientName: string;
    category: PatientCategory;
    phone1: string;
    phone2: string;
    phone3: string;
    additionalPhones: string;
    status: PatientStatus;
  }) => Promise<void>;
}

export const PatientFormModal: React.FC<PatientFormModalProps> = ({
  open,
  editingPatient,
  suggestedId,
  busy,
  onClose,
  onSubmit,
}) => {
  const [patientId, setPatientId] = useState('');
  const [fileNumber, setFileNumber] = useState('');
  const [patientName, setPatientName] = useState('');
  const [category, setCategory] = useState<PatientCategory>('General');
  const [phone1, setPhone1] = useState('');
  const [phone2, setPhone2] = useState('');
  const [phone3, setPhone3] = useState('');
  const [additionalPhones, setAdditionalPhones] = useState('');
  const [status, setStatus] = useState<PatientStatus>('Active');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingPatient) {
      setPatientId(editingPatient.patientId);
      setFileNumber(editingPatient.fileNumber || '');
      setPatientName(editingPatient.patientName);
      setCategory(editingPatient.category);
      setPhone1(editingPatient.phone1);
      setPhone2(editingPatient.phone2);
      setPhone3(editingPatient.phone3);
      setAdditionalPhones(editingPatient.additionalPhones);
      setStatus(editingPatient.status);
    } else {
      setPatientId(suggestedId);
      setFileNumber('');
      setPatientName('');
      setCategory('General');
      setPhone1('');
      setPhone2('');
      setPhone3('');
      setAdditionalPhones('');
      setStatus('Active');
    }
  }, [open, editingPatient, suggestedId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!patientName.trim()) {
      setError('Patient name is required.');
      return;
    }
    try {
      await onSubmit({
        patientId: editingPatient ? undefined : patientId.trim() || undefined,
        fileNumber: fileNumber.trim(),
        patientName: patientName.trim(),
        category,
        phone1: phone1.trim(),
        phone2: phone2.trim(),
        phone3: phone3.trim(),
        additionalPhones: additionalPhones.trim(),
        status,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save patient.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-form-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="patient-form-title" className="text-lg font-semibold text-slate-900">
            {editingPatient ? 'Edit Patient' : 'Add Patient'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient form"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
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
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
              />
              {!editingPatient && (
                <p className="mt-1 text-xs text-slate-500">Auto-generated unique ID.</p>
              )}
            </div>

            <div>
              <label htmlFor="pf-file-no" className="block text-sm font-medium text-slate-700">
                File No. / Old ID <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                id="pf-file-no"
                type="text"
                value={fileNumber}
                onChange={(e) => setFileNumber(e.target.value)}
                placeholder="e.g. F-1042 or old file #"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
              <p className="mt-1 text-xs text-slate-500">Keep your manual paper file number.</p>
            </div>
          </div>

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
                  className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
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
                Additional Phone Numbers
              </label>
              <input
                id="pf-extra-phones"
                type="text"
                value={additionalPhones}
                onChange={(e) => setAdditionalPhones(e.target.value)}
                placeholder="Comma-separated"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
            >
              {busy ? 'Saving...' : editingPatient ? 'Save Changes' : 'Add Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
