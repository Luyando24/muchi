import React, { useState, useEffect } from 'react';
import { 
  CheckCircle, 
  XCircle, 
  Clock, 
  UserPlus, 
  Mail, 
  Phone, 
  GraduationCap, 
  Building, 
  MoreVertical,
  Search,
  Filter,
  Eye,
  Check,
  X,
  Loader2
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger 
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { cn } from '@/lib/utils';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const cardHeader = "border-b border-[color:var(--sa-hairline)] p-5 pb-4";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const chip = "inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)]";
const th = "h-9 px-3 text-xs font-medium text-[color:var(--sa-text-3)]";
const td = "px-3 py-2.5";
const rowClass = "border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]";
const headRowClass = "border-[color:var(--sa-hairline)] hover:bg-transparent";
const quietDialog = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const dialogTitle = "text-lg font-medium text-[color:var(--sa-text)]";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const inputIcon = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]";

interface Application {
  id: string;
  full_name: string;
  email: string;
  phone_number: string;
  grade_level: string;
  previous_school: string;
  guardian_name: string;
  guardian_phone: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export default function ApplicationsView() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [isEnrollDialogOpen, setIsEnrollDialogOpen] = useState(false);
  const [classes, setClasses] = useState<any[]>([]);
  const [enrollForm, setEnrollForm] = useState({
    classId: '',
    academicYear: new Date().getFullYear().toString(),
    password: Math.random().toString(36).slice(-8) // Generate a random temporary password
  });
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const fetchApplications = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch('/api/school/applications', {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      setApplications(data);
    } catch (error) {
      console.error('Error fetching applications:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchClasses = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch('/api/school/classes?limit=500', {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      setClasses(data?.data || data);
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchClasses();
  }, []);

  const handleUpdateStatus = async (id: string, status: 'approved' | 'rejected') => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      await syncFetch(`/api/school/applications/${id}`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}` 
        },
        body: JSON.stringify({ status })
      });

      toast({ title: "Status Updated", description: `Application ${status} successfully.` });
      fetchApplications();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handleEnroll = async () => {
    if (!selectedApp) return;
    if (!enrollForm.classId || !enrollForm.academicYear || !enrollForm.password) {
      toast({ title: "Error", description: "Please fill in all enrollment details", variant: "destructive" });
      return;
    }

    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/applications/${selectedApp.id}/approve-enroll`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}` 
        },
        body: JSON.stringify(enrollForm)
      });

      if (result.offline) {
        toast({ 
          title: "Offline Mode", 
          description: "Student enrollment queued for sync. Credentials will be generated when online." 
        });
      } else {
        toast({ 
          title: "Student Enrolled", 
          description: (
            <div className="flex flex-col gap-2">
              <p>{selectedApp.full_name} has been enrolled successfully.</p>
              <div className="space-y-1 rounded border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2 font-mono text-xs tabular-nums">
                <p>Email: {result.email}</p>
                <p>Student #: {result.studentNumber}</p>
                <p>Password: {enrollForm.password}</p>
              </div>
              <p className="text-xs text-[color:var(--sa-text-3)]">Please share these credentials with the student.</p>
            </div>
          )
        });
      }
      setIsEnrollDialogOpen(false);
      setSelectedApp(null);
      fetchApplications();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredApplications = applications.filter(app => {
    const matchesSearch = app.full_name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                         app.email.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'all' || app.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'approved': return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-positive)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
          Approved
        </span>
      );
      case 'rejected': return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-negative)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
          Rejected
        </span>
      );
      default: return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Pending
        </span>
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Student applications</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Review and manage online admission requests.</p>
        </div>
      </div>

      <Card className={quietCard}>
        <CardHeader className={cardHeader}>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-96">
              <Search className={inputIcon} strokeWidth={1.5} />
              <Input 
                placeholder="Search by name or email..." 
                className="h-9 pl-9"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 w-[150px]">
                  <SelectValue placeholder="All status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-5">
          <Table>
            <TableHeader>
              <TableRow className={headRowClass}>
                <TableHead className={th}>Applicant</TableHead>
                <TableHead className={th}>Grade</TableHead>
                <TableHead className={th}>Contact</TableHead>
                <TableHead className={th}>Guardian</TableHead>
                <TableHead className={th}>Date</TableHead>
                <TableHead className={th}>Status</TableHead>
                <TableHead className={cn(th, "text-right")}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow className={headRowClass}><TableCell colSpan={7} className={cn(td, "py-10 text-center text-sm text-[color:var(--sa-text-3)]")}>Loading applications...</TableCell></TableRow>
              ) : filteredApplications.length === 0 ? (
                <TableRow className={headRowClass}><TableCell colSpan={7} className={cn(td, "py-10 text-center text-sm text-[color:var(--sa-text-3)]")}>No applications found.</TableCell></TableRow>
              ) : (
                filteredApplications.map((app) => (
                  <TableRow key={app.id} className={rowClass}>
                    <TableCell className={td}>
                      <div className="font-medium text-[color:var(--sa-text)]">{app.full_name}</div>
                      <div className="text-xs text-[color:var(--sa-text-3)]">{app.previous_school || 'No previous school'}</div>
                    </TableCell>
                    <TableCell className={td}><span className={chip}>{app.grade_level}</span></TableCell>
                    <TableCell className={td}>
                      <div className="flex flex-col gap-1 text-xs text-[color:var(--sa-text-2)]">
                        <div className="flex items-center gap-1.5"><Mail className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> {app.email}</div>
                        <div className="flex items-center gap-1.5"><Phone className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> {app.phone_number || 'N/A'}</div>
                      </div>
                    </TableCell>
                    <TableCell className={td}>
                      <div className="text-sm text-[color:var(--sa-text)]">{app.guardian_name || 'N/A'}</div>
                      <div className="text-xs text-[color:var(--sa-text-3)]">{app.guardian_phone || ''}</div>
                    </TableCell>
                    <TableCell className={cn(td, "whitespace-nowrap text-xs tabular-nums text-[color:var(--sa-text-2)]")}>{new Date(app.created_at).toLocaleDateString()}</TableCell>
                    <TableCell className={td}>{getStatusBadge(app.status)}</TableCell>
                    <TableCell className={cn(td, "text-right")}>
                      <div className="flex justify-end gap-2">
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease" onClick={() => setSelectedApp(app)}><Eye className="h-4 w-4" strokeWidth={1.5} /></Button>
                          </DialogTrigger>
                          <DialogContent className={cn(quietDialog, "max-w-md")}>
                            <DialogHeader>
                              <DialogTitle className={dialogTitle}>Application details</DialogTitle>
                              <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Full application for {app.full_name}</DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4 py-4">
                              <div className="grid grid-cols-2 gap-4">
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Full name</Label><p className="mt-1 text-sm text-[color:var(--sa-text)]">{app.full_name}</p></div>
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Grade level</Label><p className="mt-1 text-sm text-[color:var(--sa-text)]">{app.grade_level}</p></div>
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Email</Label><p className="mt-1 text-sm text-[color:var(--sa-text)]">{app.email}</p></div>
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Phone</Label><p className="mt-1 text-sm tabular-nums text-[color:var(--sa-text)]">{app.phone_number || 'N/A'}</p></div>
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Guardian name</Label><p className="mt-1 text-sm text-[color:var(--sa-text)]">{app.guardian_name || 'N/A'}</p></div>
                                <div><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Guardian phone</Label><p className="mt-1 text-sm tabular-nums text-[color:var(--sa-text)]">{app.guardian_phone || 'N/A'}</p></div>
                                <div className="col-span-2"><Label className="text-xs font-normal text-[color:var(--sa-text-3)]">Previous school</Label><p className="mt-1 text-sm text-[color:var(--sa-text)]">{app.previous_school || 'N/A'}</p></div>
                              </div>
                            </div>
                            <DialogFooter className="flex-col gap-2 sm:flex-row">
                              {app.status === 'pending' && (
                                <>
                                  <Button variant="outline" className={cn(outlineBtn, "text-[color:var(--sa-negative)] hover:text-[color:var(--sa-negative)]")} onClick={() => handleUpdateStatus(app.id, 'rejected')}>
                                    <X className="mr-2 h-4 w-4" strokeWidth={1.5} /> Reject
                                  </Button>
                                  <Button className={primaryBtn} onClick={() => { setSelectedApp(app); setIsEnrollDialogOpen(true); }}>
                                    <Check className="mr-2 h-4 w-4" strokeWidth={1.5} /> Approve & enroll
                                  </Button>
                                </>
                              )}
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Enroll Dialog */}
      <Dialog open={isEnrollDialogOpen} onOpenChange={setIsEnrollDialogOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Approve & enroll student</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
              Assign {selectedApp?.full_name} to a class and create their portal account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className={fieldLabel}>Assigned class</Label>
              <Select value={enrollForm.classId} onValueChange={(v) => setEnrollForm({...enrollForm, classId: v})}>
                <SelectTrigger>
                  <SelectValue placeholder="Select class" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map(cls => (
                    <SelectItem key={cls.id} value={cls.id}>{cls.name} ({cls.level})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Academic year</Label>
              <Input 
                value={enrollForm.academicYear} 
                onChange={(e) => setEnrollForm({...enrollForm, academicYear: e.target.value})}
              />
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Temporary portal password</Label>
              <Input 
                value={enrollForm.password} 
                onChange={(e) => setEnrollForm({...enrollForm, password: e.target.value})}
              />
              <p className={caption}>The student will use this password for their first login.</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className={outlineBtn} onClick={() => setIsEnrollDialogOpen(false)}>Cancel</Button>
            <Button className={primaryBtn} onClick={handleEnroll} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
              {submitting ? 'Enrolling...' : 'Complete enrollment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
