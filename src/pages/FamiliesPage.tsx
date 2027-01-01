import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Edit2,
  Plus,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Family, Patient, UserRole } from '../types';
import { CategoryLabel, PatientStatusLabel } from '../components/StatusLabels';
import { RowActionsMenu } from '../components/RowActionsMenu';
import { getCategoryColor } from '../utils/colorUtils';

interface FamiliesPageProps {
  families: Family[];
  patients: Patient[];
  userRole: UserRole;
  busy: boolean;
  focusedFamilyId?: string | null;
  onClearFocus?: () => void;
  onCreateFamily: (payload: {
    familyName: string;
    notes?: string;
    memberIds?: string[];
  }) => Promise<void>;
  onUpdateFamily: (
    familyId: string,
    payload: { familyName?: string; notes?: string }
  ) => Promise<void>;
  onRequestDeleteFamily: (family: Family, memberCount: number) => void;
  onAddMember: (familyId: string, patientId: string) => Promise<void>;
  onRemoveMember: (familyId: string, patientId: string) => Promise<void>;
  onViewPatient: (patientId: string) => void;
}

export const FamiliesPage: React.FC<FamiliesPageProps> = ({
  families,
  patients,
  userRole,
  busy,
  focusedFamilyId = null,
  onClearFocus,
  onCreateFamily,
  onUpdateFamily,
  onRequestDeleteFamily,
  onAddMember,
  onRemoveMember,
  onViewPatient,
}) => {
  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingFamily, setEditingFamily] = useState<Family | null>(null);
  const [familyName, setFamilyName] = useState('');
  const [familyNotes, setFamilyNotes] = useState('');
  const [initialMemberIds, setInitialMemberIds] = useState<string[]>([]);
  const [formMemberSearch, setFormMemberSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Add-member picker modal state
  const [pickerFamily, setPickerFamily] = useState<Family | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerError, setPickerError] = useState<string | null>(null);

  useEffect(() => {
    if (focusedFamilyId) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        next.add(focusedFamilyId.trim().toUpperCase());
        return next;
      });
      const el = document.getElementById(`family-card-${focusedFamilyId.trim().toUpperCase()}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onClearFocus?.();
    }
  }, [focusedFamilyId, onClearFocus]);

  const membersByFamilyId = useMemo(() => {
    const map = new Map<string, Patient[]>();
    for (const p of patients) {
      if (!p.familyId) continue;
      const key = p.familyId.trim().toUpperCase();
      const list = map.get(key) || [];
      list.push(p);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.patientName.localeCompare(b.patientName));
    }
    return map;
  }, [patients]);

  const familyNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of families) {
      map.set(f.familyId.trim().toUpperCase(), f.familyName);
    }
    return map;
  }, [families]);

  const stats = useMemo(() => {
    const totalFamilies = families.length;
    let linkedPatients = 0;
    let largestFamily = 0;
    for (const f of families) {
      const count = membersByFamilyId.get(f.familyId.trim().toUpperCase())?.length || 0;
      linkedPatients += count;
      if (count > largestFamily) largestFamily = count;
    }
    return { totalFamilies, linkedPatients, largestFamily };
  }, [families, membersByFamilyId]);

  const filteredFamilies = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...families].sort((a, b) => a.familyName.localeCompare(b.familyName));
    if (!q) return list;
    return list.filter((f) => {
      if (
        f.familyId.toLowerCase().includes(q) ||
        f.familyName.toLowerCase().includes(q) ||
        (f.notes || '').toLowerCase().includes(q)
      ) {
        return true;
      }
      const members = membersByFamilyId.get(f.familyId.trim().toUpperCase()) || [];
      return members.some(
        (m) =>
          m.patientName.toLowerCase().includes(q) ||
          m.patientId.toLowerCase().includes(q) ||
          (m.fileNumber || '').toLowerCase().includes(q) ||
          m.phone1.toLowerCase().includes(q)
      );
    });
  }, [families, membersByFamilyId, search]);

  const toggleExpand = (familyId: string) => {
    const key = familyId.trim().toUpperCase();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openCreateModal = () => {
    setEditingFamily(null);
    setFamilyName('');
    setFamilyNotes('');
    setInitialMemberIds([]);
    setFormMemberSearch('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (family: Family) => {
    setEditingFamily(family);
    setFamilyName(family.familyName);
    setFamilyNotes(family.notes || '');
    setInitialMemberIds([]);
    setFormMemberSearch('');
    setFormError(null);
    setFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!familyName.trim()) {
      setFormError('Family name is required.');
      return;
    }
    try {
      if (editingFamily) {
        await onUpdateFamily(editingFamily.familyId, {
          familyName: familyName.trim(),
          notes: familyNotes.trim(),
        });
      } else {
        await onCreateFamily({
          familyName: familyName.trim(),
          notes: familyNotes.trim(),
          memberIds: initialMemberIds,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save family.');
    }
  };

  const formCandidatePatients = useMemo(() => {
    const q = formMemberSearch.trim().toLowerCase();
    return [...patients]
      .filter((p) => {
        if (!q) return true;
        return (
          p.patientName.toLowerCase().includes(q) ||
          p.patientId.toLowerCase().includes(q) ||
          (p.fileNumber || '').toLowerCase().includes(q) ||
          p.phone1.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aUnlinked = a.familyId ? 1 : 0;
        const bUnlinked = b.familyId ? 1 : 0;
        if (aUnlinked !== bUnlinked) return aUnlinked - bUnlinked;
        return a.patientName.localeCompare(b.patientName);
      })
      .slice(0, 60);
  }, [patients, formMemberSearch]);

  const pickerCandidates = useMemo(() => {
    if (!pickerFamily) return [];
    const familyKey = pickerFamily.familyId.trim().toUpperCase();
    const q = pickerSearch.trim().toLowerCase();
    return [...patients]
      .filter((p) => (p.familyId || '').trim().toUpperCase() !== familyKey)
      .filter((p) => {
        if (!q) return true;
        return (
          p.patientName.toLowerCase().includes(q) ||
          p.patientId.toLowerCase().includes(q) ||
          (p.fileNumber || '').toLowerCase().includes(q) ||
          p.phone1.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aUnlinked = a.familyId ? 1 : 0;
        const bUnlinked = b.familyId ? 1 : 0;
        if (aUnlinked !== bUnlinked) return aUnlinked - bUnlinked;
        return a.patientName.localeCompare(b.patientName);
      })
      .slice(0, 60);
  }, [patients, pickerFamily, pickerSearch]);

  const handleToggleInitialMember = (patientId: string) => {
    setInitialMemberIds((prev) =>
      prev.includes(patientId) ? prev.filter((id) => id !== patientId) : [...prev, patientId]
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Families</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Group related patients together so you can immediately see how many members visit from each family.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
          >
            <Plus className="h-4 w-4" />
            Create Family
          </button>
        )}
      </div>

      {/* Summary Stats */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Total Families</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {stats.totalFamilies}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Linked Patients</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#173782]">
            {stats.linkedPatients}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Largest Family</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {stats.largestFamily}{' '}
            <span className="text-xs font-normal text-slate-500">
              {stats.largestFamily === 1 ? 'member' : 'members'}
            </span>
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search families or member names, IDs, phones..."
          aria-label="Search families"
          className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
        />
      </div>

      {/* Families List */}
      {families.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
            <Users className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">No families created yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            Create a family group to link siblings, spouses, parents, or household members together.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
            >
              <Plus className="h-4 w-4" />
              Create First Family
            </button>
          )}
        </div>
      ) : filteredFamilies.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          No families match your search.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFamilies.map((fam) => {
            const key = fam.familyId.trim().toUpperCase();
            const members = membersByFamilyId.get(key) || [];
            const activeCount = members.filter((m) => m.status === 'Active').length;
            const orthoCount = members.filter((m) => m.category === 'Ortho').length;
            const generalCount = members.length - orthoCount;
            const isExpanded = expandedIds.has(key) || Boolean(search.trim());
            const orthoTheme = getCategoryColor('Ortho');
            const generalTheme = getCategoryColor('General');

            return (
              <section
                key={fam.familyId}
                id={`family-card-${key}`}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <button
                    type="button"
                    onClick={() => toggleExpand(fam.familyId)}
                    className="flex flex-1 min-w-[220px] items-start gap-3 text-left"
                  >
                    <span className="mt-0.5 text-slate-400">
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-slate-900">
                          {fam.familyName}
                        </h2>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                          {fam.familyId}
                        </span>
                      </div>
                      {fam.notes && (
                        <p className="mt-0.5 text-xs text-slate-500">{fam.notes}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                        <span className="font-semibold text-[#173782]">
                          {members.length} {members.length === 1 ? 'member' : 'members'}
                        </span>
                        <span>Active: {activeCount}</span>
                        <span className="inline-flex items-center gap-1">
                          <span className={`h-2 w-2 rounded-full ${orthoTheme.dotClass}`} />
                          Ortho: {orthoCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className={`h-2 w-2 rounded-full ${generalTheme.dotClass}`} />
                          General: {generalCount}
                        </span>
                      </div>
                    </div>
                  </button>

                  {canManage && (
                    <div className="flex items-center gap-2 shrink-0">
                      <RowActionsMenu
                        ariaLabel={`Actions for ${fam.familyName}`}
                        primaryAction={{
                          label: 'Add Member',
                          onClick: () => {
                            setPickerFamily(fam);
                            setPickerSearch('');
                            setPickerError(null);
                          },
                        }}
                        items={[
                          {
                            label: 'Edit Family',
                            icon: <Edit2 className="h-3.5 w-3.5" />,
                            onClick: () => openEditModal(fam),
                          },
                          {
                            label: 'Move to Trash',
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            danger: true,
                            dividerAbove: true,
                            onClick: () => onRequestDeleteFamily(fam, members.length),
                          },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/40">
                    {members.length === 0 ? (
                      <div className="px-5 py-6 text-center text-sm text-slate-500">
                        No patients linked to this family yet.
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setPickerFamily(fam);
                              setPickerSearch('');
                              setPickerError(null);
                            }}
                            className="ml-2 font-semibold text-[#173782] hover:underline"
                          >
                            Add a member
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-slate-200/70 bg-slate-50 text-xs font-semibold text-slate-500">
                            <tr>
                              <th className="px-5 py-2.5">Patient</th>
                              <th className="px-4 py-2.5">ID / Old ID</th>
                              <th className="px-4 py-2.5">Category</th>
                              <th className="px-4 py-2.5">Phone</th>
                              <th className="px-4 py-2.5">Status</th>
                              {canManage && (
                                <th className="px-5 py-2.5 text-right">Member</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {members.map((m) => (
                              <tr key={m.patientId} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => onViewPatient(m.patientId)}
                                    className="hover:text-[#173782] hover:underline"
                                  >
                                    {m.patientName}
                                  </button>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                                  <span>{m.patientId}</span>
                                  {m.fileNumber && (
                                    <span className="text-slate-400"> · Old ID #{m.fileNumber}</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <CategoryLabel category={m.category} />
                                </td>
                                <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                                  {m.phone1 || '—'}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <PatientStatusLabel status={m.status} />
                                </td>
                                {canManage && (
                                  <td className="px-5 py-3 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void onRemoveMember(fam.familyId, m.patientId)}
                                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                                      title="Unlink from family (does not delete patient)"
                                    >
                                      <UserMinus className="h-3.5 w-3.5" />
                                      Remove
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit Family Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="family-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 id="family-modal-title" className="text-lg font-bold text-slate-900">
                {editingFamily ? 'Edit Family' : 'Create Family'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
              {formError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="family-name-input" className="block text-sm font-medium text-slate-700">
                  Family Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="family-name-input"
                  type="text"
                  required
                  autoFocus
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  placeholder="e.g., Khan Family"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="family-notes-input" className="block text-sm font-medium text-slate-700">
                  Notes (Optional)
                </label>
                <textarea
                  id="family-notes-input"
                  rows={2}
                  value={familyNotes}
                  onChange={(e) => setFamilyNotes(e.target.value)}
                  placeholder="Household contact note, primary guardian, address hint..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                />
              </div>

              {!editingFamily && patients.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-slate-700">
                      Link Initial Members (Optional)
                    </label>
                    {initialMemberIds.length > 0 && (
                      <span className="text-xs font-semibold text-[#173782] tabular-nums">
                        {initialMemberIds.length} selected
                      </span>
                    )}
                  </div>
                  <input
                    type="search"
                    value={formMemberSearch}
                    onChange={(e) => setFormMemberSearch(e.target.value)}
                    placeholder="Search patients to include..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {formCandidatePatients.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        No matching patients.
                      </p>
                    ) : (
                      formCandidatePatients.map((p) => {
                        const checked = initialMemberIds.includes(p.patientId);
                        const existingFam = p.familyId
                          ? familyNameById.get(p.familyId.trim().toUpperCase())
                          : undefined;
                        return (
                          <label
                            key={p.patientId}
                            className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-slate-50"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleInitialMember(p.patientId)}
                                className="rounded border-slate-300"
                              />
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate">
                                  {p.patientName}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500 truncate">
                                  {p.patientId}
                                  {p.fileNumber ? ` · Old ID #${p.fileNumber}` : ''}
                                  {p.phone1 ? ` · ${p.phone1}` : ''}
                                </p>
                              </div>
                            </div>
                            {existingFam && (
                              <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                In {existingFam}
                              </span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !familyName.trim()}
                  className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
                >
                  {busy ? 'Saving...' : editingFamily ? 'Save Changes' : 'Create Family'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Member Picker Modal */}
      {pickerFamily && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-member-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="add-member-title" className="text-base font-bold text-slate-900">
                  Add Member to {pickerFamily.familyName}
                </h2>
                <p className="text-xs text-slate-500">
                  Select a patient to link to this family.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerFamily(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 flex-1 overflow-hidden flex flex-col">
              {pickerError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {pickerError}
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  autoFocus
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search patient by name, ID, Old ID, or phone..."
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>

              <div className="flex-1 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                {pickerCandidates.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-slate-500">
                    No other patients available to add.
                  </p>
                ) : (
                  pickerCandidates.map((p) => {
                    const otherFam = p.familyId
                      ? familyNameById.get(p.familyId.trim().toUpperCase())
                      : undefined;
                    return (
                      <div
                        key={p.patientId}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {p.patientName}
                          </p>
                          <p className="font-mono text-xs text-slate-500 truncate">
                            {p.patientId}
                            {p.fileNumber ? ` · Old ID #${p.fileNumber}` : ''}
                            {p.phone1 ? ` · ${p.phone1}` : ''}
                          </p>
                          {otherFam && (
                            <p className="mt-0.5 text-[11px] text-amber-700">
                              Currently in {otherFam} (adding moves them here)
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setPickerError(null);
                            try {
                              await onAddMember(pickerFamily.familyId, p.patientId);
                              setExpandedIds((prev) => {
                                const next = new Set(prev);
                                next.add(pickerFamily.familyId.trim().toUpperCase());
                                return next;
                              });
                            } catch (err) {
                              setPickerError(
                                err instanceof Error ? err.message : 'Failed to add member.'
                              );
                            }
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#173782] bg-white px-3 py-1.5 text-xs font-semibold text-[#173782] hover:bg-[#eef2fa] disabled:opacity-50"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
