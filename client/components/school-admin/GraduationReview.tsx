import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, GraduationCap, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { isOnSubdomain } from '@/lib/subdomain';

interface GraduationCandidate {
  studentId: string;
  fullName: string;
  studentNumber: string | null;
  className: string;
}

export default function GraduationReview() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const portalBase = isOnSubdomain() ? '' : '/school-admin';

  const [students, setStudents] = useState<GraduationCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [finalGrade, setFinalGrade] = useState('Grade 12');
  const [targetAcademicYear, setTargetAcademicYear] = useState('');
  const [inSeason, setInSeason] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setError('Your session has expired. Sign in again to continue.');
        return;
      }
      const data = await syncFetch('/api/school/promotions/graduation-candidates', {
        headers: { Authorization: `Bearer ${session.access_token}` },
        forceSync: true,
      });
      const list: GraduationCandidate[] = Array.isArray(data?.students) ? data.students : [];
      setStudents(list);
      setSelectedIds(list.map((s) => s.studentId));
      setFinalGrade(data?.finalGrade || 'Grade 12');
      setTargetAcademicYear(data?.targetAcademicYear || '');
      setInSeason(Boolean(data?.inSeason));
    } catch (err: any) {
      setError(err?.message || 'Failed to load final-grade students.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) =>
      s.fullName.toLowerCase().includes(q) ||
      (s.studentNumber || '').toLowerCase().includes(q) ||
      s.className.toLowerCase().includes(q)
    );
  }, [students, query]);

  const allFilteredSelected = filtered.length > 0 && filtered.every((s) => selectedSet.has(s.studentId));

  const toggleStudent = (studentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleAllFiltered = () => {
    const visibleIds = filtered.map((s) => s.studentId);
    if (allFilteredSelected) {
      const visible = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleGraduate = async () => {
    if (selectedIds.length === 0 || isSaving) return;
    setIsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({
          title: 'Session expired',
          description: 'Sign in again to continue.',
          variant: 'destructive',
        });
        return;
      }
      const selected = new Set(selectedIds);
      const promotions = students
        .filter((s) => selected.has(s.studentId))
        .map((s) => ({ studentId: s.studentId, action: 'promote', targetClassId: null }));
      const academicYear = targetAcademicYear || new Date().getFullYear().toString();

      const result = await syncFetch('/api/school/promotions/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ targetAcademicYear: academicYear, promotions }),
      });

      if (result?.offline) {
        toast({ title: 'Offline Mode', description: 'Graduation updates queued for sync.' });
      } else {
        toast({
          title: 'Students marked as graduated',
          description: result?.message || `${promotions.length} students marked as Alumni.`,
        });
      }
      await loadCandidates();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to mark students as graduated',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const goBack = () => navigate(`${portalBase}/dashboard`);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex items-start gap-3">
        <Button
          variant="outline"
          onClick={goBack}
          className="mt-0.5 h-8 shrink-0 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2.5 text-sm font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          <span className="sr-only sm:not-sr-only sm:ml-1.5">Back</span>
        </Button>
        <div className="min-w-0">
          <h1 className="text-lg font-medium text-[color:var(--sa-text)]">Graduation review</h1>
          <p className="mt-0.5 text-sm text-[color:var(--sa-text-3)]">
            Review final-grade students before marking them as Alumni
            {targetAcademicYear ? ` for ${targetAcademicYear}` : ''}.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-[color:var(--sa-text-3)]">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
          <p className="text-sm">Loading final-grade students...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-6 py-14 text-center">
          <p className="text-sm font-medium text-[color:var(--sa-text)]">Could not load students</p>
          <p className="max-w-md text-sm text-[color:var(--sa-text-3)]">{error}</p>
          <div className="mt-1 flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => void loadCandidates()}
              className="h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
            >
              Try again
            </Button>
            <Button
              variant="outline"
              onClick={goBack}
              className="h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
            >
              Back to dashboard
            </Button>
          </div>
        </div>
      ) : students.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-6 py-14 text-center">
          <CheckCircle2 className="h-5 w-5 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
          <h2 className="text-sm font-medium text-[color:var(--sa-text)]">No final-grade students to graduate</h2>
          <p className="max-w-md text-sm text-[color:var(--sa-text-3)]">
            Every {finalGrade} student is already marked as graduated or left.
          </p>
          <Button
            variant="outline"
            onClick={goBack}
            className="mt-2 h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
          >
            Back to dashboard
          </Button>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sa-hairline)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                  <GraduationCap className="h-4 w-4 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
                </div>
                <div>
                  <p className="text-sm font-medium text-[color:var(--sa-text)]">
                    {finalGrade} students
                  </p>
                  <p className="text-xs text-[color:var(--sa-text-3)]">
                    {students.length} {students.length === 1 ? 'student' : 'students'} not yet marked as graduated or left
                  </p>
                </div>
              </div>
              <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                {selectedIds.length} of {students.length} selected
              </span>
            </div>

            {!inSeason && (
              <div className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-4 py-2.5">
                <p className="text-xs leading-relaxed text-[color:var(--sa-text-3)]">
                  Graduation season runs from 1 December to 30 January. You can still mark students as graduated at any time.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sa-hairline)] px-4 py-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[color:var(--sa-text-2)]">
                <Checkbox
                  checked={allFilteredSelected}
                  onCheckedChange={toggleAllFiltered}
                  aria-label="Select all listed students"
                />
                {query.trim() ? 'Select all matching' : 'Select all'}
              </label>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, ID or class"
                  aria-label="Search students"
                  className="h-8 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] pl-8 text-sm text-[color:var(--sa-text)] shadow-none placeholder:text-[color:var(--sa-text-3)] focus-visible:ring-1 focus-visible:ring-[color:var(--sa-accent)]"
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-[color:var(--sa-text-3)]">
                No students match "{query.trim()}".
              </div>
            ) : (
              <ul className="divide-y divide-[color:var(--sa-hairline)]">
                {filtered.map((student) => (
                  <li key={student.studentId}>
                    <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[color:var(--sa-raised)]">
                      <Checkbox
                        checked={selectedSet.has(student.studentId)}
                        onCheckedChange={() => toggleStudent(student.studentId)}
                        aria-label={`Select ${student.fullName}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[color:var(--sa-text)]">{student.fullName}</span>
                        <span className="block text-xs tabular-nums text-[color:var(--sa-text-3)]">
                          {student.studentNumber || 'No Student ID'} · {student.className}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="sticky bottom-4 z-10 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <p className="text-xs leading-relaxed text-[color:var(--sa-text-3)]">
              Marking a student as graduated only changes their status to Alumni. No records, past results or enrollments are deleted.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                onClick={goBack}
                disabled={isSaving}
                className="h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
              >
                Cancel
              </Button>
              <Button
                className="h-9 rounded-lg bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
                onClick={() => void handleGraduate()}
                disabled={isSaving || selectedIds.length === 0}
              >
                {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
                Graduate {selectedIds.length} {selectedIds.length === 1 ? 'student' : 'students'}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
