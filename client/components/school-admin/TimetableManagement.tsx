
import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  Trash2,
  Edit,
  Loader2,
  Clock,
  Calendar as CalendarIcon
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface TimetableEntry {
  id: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  class_id: string;
  subject_id: string;
  teacher_id: string | null;
  room: string | null;
  class?: { name: string };
  subject?: { name: string; code: string };
  teacher?: { full_name: string };
}

interface Class {
  id: string;
  name: string;
}

interface Subject {
  id: string;
  name: string;
  code: string;
}

interface Teacher {
  id: string;
  fullName: string;
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TIMES = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const quietSelect = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const accentButton = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const quietTh = "h-10 text-xs font-medium text-[color:var(--sa-text-3)]";

export default function TimetableManagement() {
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [selectedTerm, setSelectedTerm] = useState<string>('Term 1');
  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { toast } = useToast();

  // Dialog State
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    id: '',
    day_of_week: 'Monday',
    start_time: '08:00',
    end_time: '09:00',
    class_id: '',
    subject_id: '',
    teacher_id: 'null', // 'null' string for select value
    room: ''
  });

  useEffect(() => {
    fetchInitialData();
  }, []);

  useEffect(() => {
    if (selectedClassId) {
      fetchTimetable();
    }
  }, [selectedClassId]);

  const fetchInitialData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };

      // Fetch school settings first for defaults
      const settings = await syncFetch('/api/school/settings', { headers });
      if (settings) {
        setSelectedTerm(settings.current_term || 'Term 1');
        setSelectedYear(settings.academic_year || new Date().getFullYear().toString());
      }

      const [classesData, subjectsData, teachersData] = await Promise.all([
        syncFetch('/api/school/classes?limit=500', { headers }),
        syncFetch('/api/school/subjects', { headers }),
        syncFetch('/api/school/teachers?limit=500', { headers })
      ]);

      if (classesData) {
        setClasses(classesData?.data || classesData);
      }
      if (subjectsData) setSubjects(subjectsData);
      if (teachersData) {
        setTeachers(teachersData?.data || teachersData);
      }

    } catch (error) {
      console.error('Error fetching initial data:', error);
    }
  };

  const fetchTimetable = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      let url = '/api/school/timetables';
      const params = new URLSearchParams();
      if (selectedClassId && selectedClassId !== 'all') params.append('class_id', selectedClassId);
      if (selectedYear) params.append('academic_year', selectedYear);
      if (selectedTerm) params.append('term', selectedTerm);

      if (params.toString()) {
        url += `?${params.toString()}`;
      }

      const data = await syncFetch(url, {
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (data) {
        setEntries(data);
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = isEditing ? `/api/school/timetables/${formData.id}` : '/api/school/timetables';
      const method = isEditing ? 'PUT' : 'POST';

      // Prepare payload (convert 'null' string to actual null)
      const payload = {
        ...formData,
        teacher_id: formData.teacher_id === 'null' ? null : formData.teacher_id,
        academic_year: selectedYear,
        term: selectedTerm
      };

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: `Timetable entry ${isEditing ? 'update' : 'creation'} queued offline.` });
      } else {
        toast({ title: "Success", description: `Timetable entry ${isEditing ? 'updated' : 'created'} successfully` });
      }
      setIsDialogOpen(false);
      fetchTimetable();
      resetForm();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/timetables/${deleteTargetId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Timetable deletion queued offline." });
      } else {
        toast({ title: "Success", description: "Entry deleted successfully" });
      }
      setDeleteTargetId(null);
      fetchTimetable();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  const resetForm = () => {
    setFormData({
      id: '',
      day_of_week: 'Monday',
      start_time: '08:00',
      end_time: '09:00',
      class_id: selectedClassId !== 'all' ? selectedClassId : '',
      subject_id: '',
      teacher_id: 'null',
      room: ''
    });
    setIsEditing(false);
  };

  const openEditDialog = (entry: TimetableEntry) => {
    setFormData({
      id: entry.id,
      day_of_week: entry.day_of_week,
      start_time: entry.start_time.substring(0, 5),
      end_time: entry.end_time.substring(0, 5),
      class_id: entry.class_id,
      subject_id: entry.subject_id,
      teacher_id: entry.teacher_id || 'null',
      room: entry.room || ''
    });
    setIsEditing(true);
    setIsDialogOpen(true);
  };

  // Helper to get entry for a specific slot
  const getEntry = (day: string, time: string) => {
    return entries.find(e =>
      e.day_of_week === day &&
      e.start_time.substring(0, 5) === time
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Timetable management</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage class schedules and teacher assignments</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedYear} onValueChange={setSelectedYear}>
            <SelectTrigger className={`w-[120px] ${quietSelect}`}>
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(year => (
                <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={selectedTerm} onValueChange={setSelectedTerm}>
            <SelectTrigger className={`w-[120px] ${quietSelect}`}>
              <SelectValue placeholder="Term" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Term 1">Term 1</SelectItem>
              <SelectItem value="Term 2">Term 2</SelectItem>
              <SelectItem value="Term 3">Term 3</SelectItem>
            </SelectContent>
          </Select>
          <Select value={selectedClassId} onValueChange={setSelectedClassId}>
            <SelectTrigger className={`w-[200px] ${quietSelect}`}>
              <SelectValue placeholder="Select class" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All classes (list view)</SelectItem>
              {classes.map(c => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Dialog open={isDialogOpen} onOpenChange={(open) => {
            setIsDialogOpen(open);
            if (!open) resetForm();
          }}>
            <DialogTrigger asChild>
              <Button onClick={resetForm} className={accentButton}>
                <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add entry
              </Button>
            </DialogTrigger>
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">{isEditing ? 'Edit' : 'Add'} timetable entry</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className={fieldLabel}>Day</Label>
                    <Select value={formData.day_of_week} onValueChange={v => setFormData({ ...formData, day_of_week: v })}>
                      <SelectTrigger className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DAYS.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className={fieldLabel}>Time</Label>
                    <Select value={formData.start_time} onValueChange={v => setFormData({ ...formData, start_time: v })}>
                      <SelectTrigger className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIMES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className={fieldLabel}>Class</Label>
                  <Select value={formData.class_id} onValueChange={v => setFormData({ ...formData, class_id: v })}>
                    <SelectTrigger className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                      <SelectValue placeholder="Select class" />
                    </SelectTrigger>
                    <SelectContent>
                      {classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={fieldLabel}>Subject</Label>
                  <Select value={formData.subject_id} onValueChange={v => setFormData({ ...formData, subject_id: v })}>
                    <SelectTrigger className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                      <SelectValue placeholder="Select subject" />
                    </SelectTrigger>
                    <SelectContent>
                      {subjects.map(s => <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={fieldLabel}>Teacher (optional)</Label>
                  <Select value={formData.teacher_id} onValueChange={v => setFormData({ ...formData, teacher_id: v })}>
                    <SelectTrigger className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                      <SelectValue placeholder="Select teacher" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="null">No teacher assigned</SelectItem>
                      {teachers.map(t => <SelectItem key={t.id} value={t.id}>{t.fullName}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={fieldLabel}>Room (optional)</Label>
                  <Input
                    placeholder="e.g. Room 101"
                    value={formData.room}
                    onChange={e => setFormData({ ...formData, room: e.target.value })}
                    className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none"
                  />
                </div>

                <DialogFooter>
                  <SubmitButton
                    loading={isFormSubmitting}
                    loadingText="Saving..."
                    className={accentButton}
                  >
                    Save
                  </SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className={quietCard}>
        <CardContent className="p-5">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
            </div>
          ) : selectedClassId === 'all' ? (
            // List View
            <Table>
              <TableHeader>
                <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className={quietTh}>Day and time</TableHead>
                  <TableHead className={quietTh}>Class</TableHead>
                  <TableHead className={quietTh}>Subject</TableHead>
                  <TableHead className={quietTh}>Teacher</TableHead>
                  <TableHead className={quietTh}>Room</TableHead>
                  <TableHead className={`${quietTh} text-right`}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id} className="border-b border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]/60">
                    <TableCell className="py-3">
                      <div className="text-sm font-medium text-[color:var(--sa-text)]">{entry.day_of_week}</div>
                      <div className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{entry.start_time.substring(0, 5)} - {entry.end_time.substring(0, 5)}</div>
                    </TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{entry.class?.name}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{entry.subject?.name}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{entry.teacher?.full_name || 'Unassigned'}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{entry.room || '-'}</TableCell>
                    <TableCell className="py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
                          onClick={() => openEditDialog(entry)}
                        >
                          <Edit className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                          onClick={() => setDeleteTargetId(entry.id)}
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {entries.length === 0 && (
                  <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                      No timetable entries found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          ) : (
            // Grid View
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={`${quietTh} w-24`}>Time</TableHead>
                    {DAYS.map(day => (
                      <TableHead key={day} className={`${quietTh} min-w-[150px]`}>{day}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {TIMES.map(time => (
                    <TableRow key={time} className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                      <TableCell className="py-3 text-sm font-medium">
                        <div className="flex items-center gap-2 tabular-nums text-[color:var(--sa-text)]">
                          <Clock className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                          {time}
                        </div>
                      </TableCell>
                      {DAYS.map(day => {
                        const entry = getEntry(day, time);
                        return (
                          <TableCell key={`${day}-${time}`} className="p-2">
                            {entry ? (
                              <div className="group relative rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2">
                                <div className="text-sm font-medium text-[color:var(--sa-text)]">{entry.subject?.name}</div>
                                <div className="text-xs text-[color:var(--sa-text-2)]">{entry.teacher?.full_name}</div>
                                {entry.room && <div className="mt-1 text-xs text-[color:var(--sa-text-3)]">{entry.room}</div>}

                                <div className="absolute right-1 top-1 flex gap-0.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-0.5 opacity-0 sa-ease group-hover:opacity-100">
                                  <button onClick={() => openEditDialog(entry)} className="p-1 text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-text)]">
                                    <Edit className="h-4 w-4" strokeWidth={1.5} />
                                  </button>
                                  <button onClick={() => setDeleteTargetId(entry.id)} className="p-1 text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-negative)]">
                                    <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                className="flex h-full min-h-[60px] cursor-pointer items-center justify-center rounded-md border border-dashed border-[color:var(--sa-hairline)] opacity-0 sa-ease hover:bg-[color:var(--sa-raised)] hover:opacity-100"
                                onClick={() => {
                                  resetForm();
                                  setFormData(prev => ({
                                    ...prev,
                                    day_of_week: day,
                                    start_time: time,
                                    class_id: selectedClassId
                                  }));
                                  setIsDialogOpen(true);
                                }}
                              >
                                <Plus className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                              </div>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete timetable entry?"
        description="Are you sure you want to delete this timetable entry? This action cannot be undone."
        confirmLabel="Delete entry"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
