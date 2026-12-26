import React, { useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import type { Appointment, Doctor, DoctorStatus, UserRole } from '../types';
import { getDoctorColor } from '../utils/colorUtils';
import { PatientStatusLabel } from '../components/StatusLabels';

interface DoctorsPageProps {
  doctors: Doctor[];
  appointments: Appointment[];
  userRole: UserRole;
  busy: boolean;
  onAddDoctor: (name: string) => Promise<void>;
  onUpdateDoctor: (doctorId: string, payload: { doctorName?: string; status?: DoctorStatus }) => Promise<void>;
  onRequestToggleStatus: (doctor: Doctor) => void;
  onRequestDeleteDoctor: (doctor: Doctor) => void;
}

export const DoctorsPage: React.FC<DoctorsPageProps> = ({
  doctors,
  appointments,
  userRole,
  busy,
  onAddDoctor,
  onUpdateDoctor,
  onRequestToggleStatus,
  onRequestDeleteDoctor,
}) => {
  const isAdmin = userRole === 'Administrator';
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newName.trim()) {
      setError('Doctor name is required.');
      return;
    }
    try {
      await onAddDoctor(newName.trim());
      setNewName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add doctor.');
    }
  };

  const handleSaveEdit = async (doctorId: string) => {
    if (!editingName.trim()) return;
    setError(null);
    try {
      await onUpdateDoctor(doctorId, { doctorName: editingName.trim() });
      setEditingId(null);
      setEditingName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update doctor.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Doctors</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Manage clinic doctors. Each doctor automatically gets a distinct color bar across schedules.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {isAdmin && (
        <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex-1 min-w-[240px]">
            <label htmlFor="new-doctor-name" className="block text-sm font-medium text-slate-700">
              Add New Doctor
            </label>
            <input
              id="new-doctor-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Dr. Babur"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            Add Doctor
          </button>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {doctors.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No doctors added yet. Add your first doctor above before scheduling appointments.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Doctor ID</th>
                  <th className="px-4 py-3">Doctor Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Total Appointments</th>
                  <th className="px-4 py-3">Added Date</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {doctors.map((d) => {
                  const apptCount = appointments.filter((a) => a.doctorId === d.doctorId).length;
                  const isEditing = editingId === d.doctorId;
                  const theme = getDoctorColor(d.doctorId, doctors);
                  return (
                    <tr key={d.doctorId} className="hover:bg-slate-50/70">
                      <td
                        className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 border-l-4"
                        style={{ borderLeftColor: theme.hex }}
                      >
                        {d.doctorId}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-sm"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSaveEdit(d.doctorId)}
                              className="rounded bg-[#173782] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="text-xs text-slate-500 hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-2.5">
                            <span
                              className={`h-3 w-3 rounded-full shrink-0 ${theme.dotClass}`}
                              aria-hidden="true"
                            />
                            {d.doctorName}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <PatientStatusLabel status={d.status} />
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-700">{apptCount}</td>
                      <td className="px-4 py-3 tabular-nums text-xs text-slate-500">
                        {d.addedDate || '—'}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3 text-xs font-medium">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(d.doctorId);
                                setEditingName(d.doctorName);
                              }}
                              className="inline-flex items-center gap-1 text-[#173782] hover:underline"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestToggleStatus(d)}
                              className="text-slate-600 hover:text-slate-900 hover:underline"
                            >
                              {d.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteDoctor(d)}
                              className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
