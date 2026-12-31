import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Users,
  Trash2,
  Loader2,
  Key,
  Pencil,
  FileSpreadsheet,
  Calendar,
  Plus,
  Phone,
  Mail,
  Trash,
  Briefcase,
  MessageSquare,
  ArrowUpRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import * as XLSX from 'xlsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Progress } from '@/components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { PaginationControls } from '@/components/ui/pagination-controls';

interface Teacher {
  id: string;
  full_name: string;
  email?: string;
  role: string;
  employment_status: string;
  staff_number?: string;
  created_at: string;
}

interface Task {
  id: string;
  school_id: string;
  title: string;
  description: string;
  status: string; // 'pending' | 'completed'
  category: string;
  due_date?: string;
  created_at: string;
  completed_at?: string;
}

interface Contact {
  id: string;
  school_id: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  created_at: string;
}

interface ContactLog {
  id: string;
  school_id: string;
  contacted_at: string;
  contacted_by: string;
  contacted_with?: string;
  channel: string;
  summary: string;
  status_outcome: string;
  next_step: string;
  created_at: string;
  contacted_by_profile?: { id: string; full_name: string };
  school_contacts?: { id: string; name: string };
}

interface UsageStats {
  studentCount: number;
  teacherCount: number;
  classCount: number;
  active7d: number;
  active30d: number;
}

interface License {
  id: string;
  status: 'active' | 'expired' | 'suspended' | 'pending';
  start_date: string;
  end_date: string;
  plan: string;
  license_key: string;
  created_at: string;
}

interface SchoolDetailsProps {
  schoolId: string;
  schoolName: string;
  onBack: () => void;
}

export default function SchoolDetails({ schoolId, schoolName, onBack }: SchoolDetailsProps) {
  // Directory States
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletionProgress, setDeletionProgress] = useState(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetTeacher, setResetTeacher] = useState<Teacher | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  // Pagination States for Teachers Table
  const [teacherPage, setTeacherPage] = useState(1);
  const [teacherPageSize, setTeacherPageSize] = useState(10);

  // Reset page when search or school changes
  useEffect(() => {
    setTeacherPage(1);
  }, [searchQuery, schoolId]);

  // Project Management States
  const [projectLoading, setProjectLoading] = useState(true);
  const [onboardingStatus, setOnboardingStatus] = useState('Pending');
  const [licenses, setLicenses] = useState<License[]>([]);
  const [adminNotes, setAdminNotes] = useState('');
  const [isUpdatingProject, setIsUpdatingProject] = useState(false);

  const getDisplayOnboardingStatus = () => {
    if (!stats) return onboardingStatus;
    const tc = stats.teacherCount || 0;
    const sc = stats.studentCount || 0;
    if (onboardingStatus === 'Active & Onboarded' || (tc > 20 && sc > 500)) {
      return 'Active & Onboarded';
    }
    if (onboardingStatus === 'In Progress' || (tc >= 5 && sc >= 100)) {
      return 'In Progress';
    }
    return 'Pending';
  };

  // Tasks States
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('general');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [isAddingTask, setIsAddingTask] = useState(false);

  // Contacts States
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [isContactDialogOpen, setIsContactDialogOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);

  // Contact Logs States
  const [contactLogs, setContactLogs] = useState<ContactLog[]>([]);
  const [logContactedWith, setLogContactedWith] = useState('general');
  const [logChannel, setLogChannel] = useState('Call');
  const [logSummary, setLogSummary] = useState('');
  const [logOutcome, setLogOutcome] = useState('');
  const [logNextStep, setLogNextStep] = useState('');
  const [isLoggingContact, setIsLoggingContact] = useState(false);

  // Stats State
  const [stats, setStats] = useState<UsageStats | null>(null);

  const { toast } = useToast();

  useEffect(() => {
    fetchTeachers();
    fetchProjectDetails();
  }, [schoolId]);

  const fetchTeachers = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/teachers`, {
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to fetch teachers');
      const data = await response.json();
      setTeachers(data);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchProjectDetails = async () => {
    setProjectLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/project-details`, {
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      if (!response.ok) throw new Error('Failed to fetch school project details');
      const data = await response.json();
      
      const tc = data.stats?.teacherCount || 0;
      const sc = data.stats?.studentCount || 0;
      let computedStatus = data.school.onboarding_status || 'Pending';
      if (computedStatus === 'Active & Onboarded' || (tc > 20 && sc > 500)) {
        computedStatus = 'Active & Onboarded';
      } else if (computedStatus === 'In Progress' || (tc >= 5 && sc >= 100)) {
        computedStatus = 'In Progress';
      } else {
        computedStatus = 'Pending';
      }

      setOnboardingStatus(computedStatus);
      setLicenses(data.school.school_licenses || []);
      setAdminNotes(data.school.admin_notes || '');
      setTasks(data.tasks);
      setContacts(data.contacts);
      setContactLogs(data.contactLogs);
      setStats(data.stats);
    } catch (error: any) {
      console.error('Error fetching project details:', error);
      toast({
        variant: "destructive",
        title: "Error fetching project details",
        description: error.message,
      });
    } finally {
      setProjectLoading(false);
    }
  };

  const handleUpdateProjectDetails = async () => {
    setIsUpdatingProject(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/project-details`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          onboarding_status: onboardingStatus,
          admin_notes: adminNotes
        })
      });

      if (!response.ok) throw new Error('Failed to update project status');
      toast({
        title: "Project details updated",
        description: "Status and notes saved successfully.",
      });
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } finally {
      setIsUpdatingProject(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle) return;

    setIsAddingTask(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          title: taskTitle,
          category: taskCategory,
          due_date: taskDueDate || null
        })
      });

      if (!response.ok) throw new Error('Failed to create task');
      toast({ title: "Task added" });
      setTaskTitle('');
      setTaskDueDate('');
      setTaskCategory('general');
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not add task",
        description: error.message,
      });
    } finally {
      setIsAddingTask(false);
    }
  };

  const handleToggleTaskStatus = async (task: Task) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
      const response = await fetch(`/api/admin/schools/${schoolId}/tasks/${task.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ status: nextStatus })
      });

      if (!response.ok) throw new Error('Failed to update task');
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not update task",
        description: error.message,
      });
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/tasks/${taskId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to delete task');
      toast({ title: "Task deleted" });
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not delete task",
        description: error.message,
      });
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName) return;

    setIsAddingContact(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const isEditing = !!editingContact;
      const url = isEditing 
        ? `/api/admin/schools/${schoolId}/contacts/${editingContact.id}` 
        : `/api/admin/schools/${schoolId}/contacts`;
      const method = isEditing ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          name: contactName,
          role: contactRole,
          phone: contactPhone,
          email: contactEmail
        })
      });

      if (!response.ok) throw new Error(isEditing ? 'Failed to update contact' : 'Failed to add contact');
      toast({ title: isEditing ? "Contact updated" : "Contact added" });
      
      // Reset contact fields
      setContactName('');
      setContactRole('');
      setContactPhone('');
      setContactEmail('');
      setEditingContact(null);
      setIsContactDialogOpen(false);
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not save contact",
        description: error.message,
      });
    } finally {
      setIsAddingContact(false);
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/contacts/${contactId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to delete contact');
      toast({ title: "Contact deleted" });
      
      // If logging with target was this contact, reset it
      if (logContactedWith === contactId) {
        setLogContactedWith('general');
      }
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not delete contact",
        description: error.message,
      });
    }
  };

  const handleLogContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logSummary) return;

    setIsLoggingContact(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/contact-logs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          contacted_with: logContactedWith === 'general' ? null : logContactedWith,
          channel: logChannel,
          summary: logSummary,
          status_outcome: logOutcome,
          next_step: logNextStep
        })
      });

      if (!response.ok) throw new Error('Failed to log interaction');
      toast({ title: "Interaction logged" });
      setLogSummary('');
      setLogOutcome('');
      setLogNextStep('');
      setLogContactedWith('general');
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not log interaction",
        description: error.message,
      });
    } finally {
      setIsLoggingContact(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/schools/${schoolId}/contact-logs/${logId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to delete interaction log');
      toast({ title: "Interaction log deleted" });
      fetchProjectDetails();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not delete interaction log",
        description: error.message,
      });
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(teachers.map(t => t.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleBulkDelete = async () => {
    setIsDeleting(true);
    setDeletionProgress(0);
    const BATCH_SIZE = 10;
    const totalToDelete = selectedIds.length;
    let deletedCount = 0;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No active session found.');

      for (let i = 0; i < totalToDelete; i += BATCH_SIZE) {
        const batch = selectedIds.slice(i, i + BATCH_SIZE);
        
        const response = await fetch(`/api/admin/schools/${schoolId}/teachers/bulk-delete-permanent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({ teacherIds: batch })
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.message || 'Deletion batch failed');
        }

        const result = await response.json();
        deletedCount += result.deletedCount || batch.length;
        
        const progress = Math.min(Math.round(((i + batch.length) / totalToDelete) * 100), 100);
        setDeletionProgress(progress);
      }
      
      toast({
        title: "Accounts deleted",
        description: `Removed ${deletedCount} teacher accounts permanently.`,
      });
      
      setSelectedIds([]);
      fetchTeachers();
    } catch (error: any) {
      console.error('Bulk deletion error:', error);
      toast({
        variant: "destructive",
        title: "Removal failed or incomplete",
        description: error.message,
      });
    } finally {
      setIsDeleting(false);
      setDeletionProgress(0);
      setShowDeleteConfirm(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTeacher || !newPassword) return;
    if (newPassword.length < 6) {
      toast({
        variant: "destructive",
        title: "Password too short",
        description: "Password must be at least 6 characters long.",
      });
      return;
    }

    setIsResetting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No active session found.');

      const response = await fetch(`/api/admin/users/${resetTeacher.id}/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ password: newPassword })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to reset password');
      }

      toast({
        title: "Password updated",
        description: `Password updated for ${resetTeacher.full_name}.`,
      });
      
      setShowResetDialog(false);
      setNewPassword('');
      setResetTeacher(null);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setIsResetting(false);
    }
  };

  const handleExportToExcel = () => {
    if (teachers.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no teacher records available for export.",
        variant: "destructive"
      });
      return;
    }

    try {
      const exportData = teachers.map(teacher => ({
        'Full Name': teacher.full_name,
        'Email': teacher.email || 'N/A',
        'Staff Number': teacher.staff_number || 'PENDING',
        'Status': teacher.employment_status,
        'Joined Date': new Date(teacher.created_at).toLocaleDateString()
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Teachers Directory");

      const fileName = `${schoolName.replace(/\s+/g, '_')}_Teachers_Directory.xlsx`;
      XLSX.writeFile(wb, fileName);

      toast({
        title: "Export complete",
        description: `Teacher directory has been exported to ${fileName}`,
      });
    } catch (error: any) {
      console.error('Export error:', error);
      toast({
        title: "Export failed",
        description: error.message || "An error occurred while exporting the data.",
        variant: "destructive"
      });
    }
  };

  const openAddContactDialog = () => {
    setEditingContact(null);
    setContactName('');
    setContactRole('');
    setContactPhone('');
    setContactEmail('');
    setIsContactDialogOpen(true);
  };

  const openEditContactDialog = (contact: Contact) => {
    setEditingContact(contact);
    setContactName(contact.name);
    setContactRole(contact.role);
    setContactPhone(contact.phone);
    setContactEmail(contact.email);
    setIsContactDialogOpen(true);
  };

  const filteredTeachers = teachers.filter(t => 
    t.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (t.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (t.staff_number || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalTeachers = filteredTeachers.length;
  const totalTeacherPages = Math.ceil(totalTeachers / teacherPageSize);
  const paginatedTeachers = filteredTeachers.slice((teacherPage - 1) * teacherPageSize, teacherPage * teacherPageSize);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={onBack} disabled={isDeleting} className="text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4 mr-2" strokeWidth={1.5} /> Back to schools
        </Button>
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-[28px] font-medium leading-tight text-foreground">{schoolName}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
              {(() => {
                const onboardingStatusDisplay = getDisplayOnboardingStatus();
                return (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        onboardingStatusDisplay === 'Active & Onboarded' ? "bg-emerald-500" :
                        onboardingStatusDisplay === 'In Progress' ? "bg-slate-300 dark:bg-slate-600" :
                        "bg-amber-500"
                      )}
                      aria-hidden="true"
                    />
                    {onboardingStatusDisplay}
                  </span>
                );
              })()}
              {(() => {
                const activeLicense = licenses.find(l =>
                  l.status === 'active' && new Date(l.end_date) > new Date()
                );
                return activeLicense ? (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="tabular-nums">Active license: {activeLicense.plan} (expires {new Date(activeLicense.end_date).toLocaleDateString()})</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500" aria-hidden="true" />
                    No active license
                  </span>
                );
              })()}
            </div>
          </div>
          
          {selectedIds.length > 0 && !isDeleting && (
            <Button 
              variant="destructive" 
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Remove permanently (<span className="tabular-nums">{selectedIds.length}</span>)
            </Button>
          )}
        </div>

        {isDeleting && (
          <div className="space-y-2 pt-4 border-t border-border">
            <div className="flex justify-between text-sm font-medium text-foreground">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                Removing accounts...
              </span>
              <span className="tabular-nums">{deletionProgress}%</span>
            </div>
            <Progress value={deletionProgress} className="h-2 bg-muted" />
            <p className="text-xs text-muted-foreground">Keep this window open while the removal is in progress.</p>
          </div>
        )}
      </div>

      <Tabs defaultValue="directory" className="space-y-6">
        <TabsList className="grid w-full grid-cols-3 h-auto">
          <TabsTrigger value="directory" className="text-[13px] py-2">
            <Users className="h-4 w-4 mr-1.5 shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">Staff directory</span>
            <span className="sm:hidden">Staff</span>
          </TabsTrigger>
          <TabsTrigger value="project" className="text-[13px] py-2">
            <Briefcase className="h-4 w-4 mr-1.5 shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">Onboarding &amp; tasks</span>
            <span className="sm:hidden">Onboarding</span>
          </TabsTrigger>
          <TabsTrigger value="engagement" className="text-[13px] py-2">
            <MessageSquare className="h-4 w-4 mr-1.5 shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">Contacts &amp; engagement</span>
            <span className="sm:hidden">Contacts</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: STAFF DIRECTORY */}
        <TabsContent value="directory">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base font-medium">Staff records</CardTitle>
                  <CardDescription>Manage permanent teacher accounts for this school.</CardDescription>
                </div>
                <div className="flex flex-col md:flex-row items-center gap-3 w-full md:w-auto">
                  <div className="relative w-full md:w-80">
                    <Input
                      placeholder="Search by name, email or staff number"
                      className="w-full"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <Button 
                    variant="outline" 
                    onClick={handleExportToExcel}
                    className="w-full md:w-auto"
                  >
                    <FileSpreadsheet className="h-4 w-4 mr-2 text-muted-foreground" strokeWidth={1.5} />
                    Export to Excel
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-border overflow-x-auto w-full max-w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">
                        <Checkbox 
                          checked={teachers.length > 0 && selectedIds.length === teachers.length}
                          onCheckedChange={handleSelectAll}
                        />
                      </TableHead>
                      <TableHead className="text-xs">Full name</TableHead>
                      <TableHead className="text-xs hidden sm:table-cell">Email / login</TableHead>
                      <TableHead className="text-xs">Staff number</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs text-right pr-6 hidden md:table-cell">Joined date</TableHead>
                      <TableHead className="w-20 text-right pr-6 text-xs">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="h-64 text-center">
                          <div className="flex flex-col items-center justify-center space-y-3">
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                            <p className="text-sm text-muted-foreground">Loading staff directory...</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : paginatedTeachers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="h-64 text-center">
                          <div className="flex flex-col items-center justify-center space-y-1">
                            <p className="text-sm font-medium text-foreground">No matching records found</p>
                            <p className="text-xs text-muted-foreground">Try adjusting your search.</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedTeachers.map((teacher) => (
                        <TableRow key={teacher.id} className={cn(
                          "transition-colors",
                          selectedIds.includes(teacher.id) ? "bg-muted/50" : "hover:bg-muted/40"
                        )}>
                          <TableCell>
                            <Checkbox 
                              checked={selectedIds.includes(teacher.id)}
                              onCheckedChange={() => handleToggleSelect(teacher.id)}
                            />
                          </TableCell>
                          <TableCell className="font-medium text-foreground">{teacher.full_name}</TableCell>
                          <TableCell className="text-[13px] text-muted-foreground hidden sm:table-cell">{teacher.email || 'N/A'}</TableCell>
                          <TableCell>
                            <code className="rounded bg-muted px-2 py-1 text-xs font-mono tabular-nums text-muted-foreground">
                              {teacher.staff_number || 'PENDING'}
                            </code>
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                              <span className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                teacher.employment_status === 'Active' ? 'bg-emerald-500' : 'bg-rose-500'
                              )} aria-hidden="true" />
                              {teacher.employment_status}
                            </span>
                          </TableCell>
                          <TableCell className="text-[13px] text-muted-foreground text-right pr-6 tabular-nums hidden md:table-cell">
                            {new Date(teacher.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </TableCell>
                          <TableCell className="text-right pr-6">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                setResetTeacher(teacher);
                                setShowResetDialog(true);
                              }}
                              title="Change password"
                              aria-label={`Change password for ${teacher.full_name}`}
                            >
                              <Key className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <PaginationControls
                currentPage={teacherPage}
                totalPages={totalTeacherPages}
                pageSize={teacherPageSize}
                onPageChange={setTeacherPage}
                onPageSizeChange={(size) => {
                  setTeacherPageSize(size);
                  setTeacherPage(1);
                }}
                totalItems={totalTeachers}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: PROJECT & ONBOARDING */}
        <TabsContent value="project">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Status updates, Notes, and Stats */}
            <div className="lg:col-span-2 space-y-6">
              
              {/* Onboarding & Subscription Status Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">Project status & onboarding</CardTitle>
                  <CardDescription>Track subscription status, onboarding phase and internal notes.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {projectLoading ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : (
                    <>
                      <div className="max-w-md space-y-2">
                        <Label htmlFor="onboarding-status">Onboarding phase</Label>
                        <Select value={onboardingStatus} onValueChange={setOnboardingStatus}>
                          <SelectTrigger id="onboarding-status">
                            <SelectValue placeholder="Select phase" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Pending">Pending (not started)</SelectItem>
                            <SelectItem value="In Progress">In progress (active setup)</SelectItem>
                            <SelectItem value="Active & Onboarded">Active and fully onboarded</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="admin-notes">Private administrator notes</Label>
                        <Textarea 
                          id="admin-notes"
                          placeholder="Subscription reminders, key stakeholder notes, special implementation rules..."
                          rows={4}
                          value={adminNotes}
                          onChange={(e) => setAdminNotes(e.target.value)}
                        />
                      </div>

                      <Button 
                        onClick={handleUpdateProjectDetails} 
                        disabled={isUpdatingProject}
                      >
                        {isUpdatingProject && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Save project details
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Usage Metrics Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">System usage</CardTitle>
                  <CardDescription>How actively this school is using MUCHI.</CardDescription>
                </CardHeader>
                <CardContent>
                  {projectLoading ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : stats ? (
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                      <div className="rounded-lg border border-border bg-muted/40 p-4">
                        <p className="text-[13px] text-muted-foreground">Students</p>
                        <p className="mt-1 text-2xl font-medium leading-none tabular-nums text-foreground">{stats.studentCount}</p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-4">
                        <p className="text-[13px] text-muted-foreground">Teachers</p>
                        <p className="mt-1 text-2xl font-medium leading-none tabular-nums text-foreground">{stats.teacherCount}</p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-4">
                        <p className="text-[13px] text-muted-foreground">Classes</p>
                        <p className="mt-1 text-2xl font-medium leading-none tabular-nums text-foreground">{stats.classCount}</p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-4">
                        <p className="text-[13px] text-muted-foreground">Active (7 days)</p>
                        <p className="mt-1 text-2xl font-medium leading-none tabular-nums text-foreground">{stats.active7d}</p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-4 col-span-2 md:col-span-1">
                        <p className="text-[13px] text-muted-foreground">Active (30 days)</p>
                        <p className="mt-1 text-2xl font-medium leading-none tabular-nums text-foreground">{stats.active30d}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground text-center">Failed to load statistics.</p>
                  )}
                </CardContent>
              </Card>

            </div>

            {/* Task Checklist & Reminders Card */}
            <div className="lg:col-span-1">
              <Card className="h-full flex flex-col">
                <CardHeader>
                  <CardTitle className="text-base font-medium">Implementation checklist</CardTitle>
                  <CardDescription>Setup tasks and onboarding actions for this school.</CardDescription>
                </CardHeader>
                <CardContent className="flex-1 space-y-4">
                  {/* Task Form */}
                  <form onSubmit={handleAddTask} className="space-y-3 bg-muted/40 p-3 rounded-lg border border-border">
                    <div className="space-y-1">
                      <Label htmlFor="task-title" className="text-xs">New task title</Label>
                      <Input 
                        id="task-title"
                        placeholder="e.g. Upload timetables"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="task-category" className="text-xs">Category</Label>
                        <Select value={taskCategory} onValueChange={setTaskCategory}>
                          <SelectTrigger id="task-category" className="h-8 text-xs">
                            <SelectValue placeholder="Category" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="general">General</SelectItem>
                            <SelectItem value="onboarding">Onboarding</SelectItem>
                            <SelectItem value="billing">Billing</SelectItem>
                            <SelectItem value="support">Support</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="task-due" className="text-xs">Due date</Label>
                        <Input 
                          id="task-due"
                          type="date"
                          value={taskDueDate}
                          onChange={(e) => setTaskDueDate(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                    <Button 
                      type="submit" 
                      disabled={isAddingTask || !taskTitle}
                      className="w-full h-8 text-xs"
                    >
                      {isAddingTask ? 'Adding...' : 'Add task'}
                    </Button>
                  </form>

                  {/* Tasks List */}
                  {projectLoading ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : tasks.length === 0 ? (
                    <div className="text-center py-8 border border-dashed border-border rounded-lg">
                      <p className="text-xs font-medium text-foreground">All tasks completed</p>
                      <p className="text-xs text-muted-foreground mt-1">Add a task above to start tracking onboarding setup.</p>
                    </div>
                  ) : (
                    <div className="space-y-2 overflow-y-auto max-h-96 pr-1">
                      {tasks.map((task) => (
                        <div 
                          key={task.id} 
                          className={cn(
                            "flex items-start justify-between gap-2 p-2.5 rounded-lg border text-sm transition-colors",
                            task.status === 'completed' 
                              ? "bg-muted/40 border-border" 
                              : "border-border"
                          )}
                        >
                          <div className="flex items-start gap-2.5 flex-1 min-w-0">
                            <Checkbox 
                              checked={task.status === 'completed'}
                              onCheckedChange={() => handleToggleTaskStatus(task)}
                              className="mt-0.5"
                            />
                            <div className="min-w-0">
                              <p className={cn(
                                "font-medium leading-tight break-words text-xs",
                                task.status === 'completed' ? "text-muted-foreground line-through" : "text-foreground"
                              )}>{task.title}</p>
                              <div className="flex items-center gap-2 mt-1 flex-wrap">
                                <span className="text-xs text-muted-foreground capitalize">
                                  {task.category}
                                </span>
                                {task.due_date && (
                                  <span className="text-xs text-muted-foreground inline-flex items-center gap-1 tabular-nums">
                                    <Calendar className="h-4 w-4 shrink-0" strokeWidth={1.5} /> 
                                    {new Date(task.due_date).toLocaleDateString()}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            onClick={() => handleDeleteTask(task.id)}
                            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                            aria-label={`Delete task ${task.title}`}
                          >
                            <Trash className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

          </div>
        </TabsContent>

        {/* TAB 3: CONTACTS & ENGAGEMENT */}
        <TabsContent value="engagement">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Contacts list & Logger Form */}
            <div className="lg:col-span-1 space-y-6">
              
              {/* School Representatives (Contacts) Directory */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle className="text-base font-medium">School contacts</CardTitle>
                    <CardDescription>Key stakeholders at the school.</CardDescription>
                  </div>
                  <Button size="icon" variant="outline" onClick={openAddContactDialog} className="h-8 w-8" aria-label="Add contact">
                    <Plus className="h-4 w-4" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {projectLoading ? (
                    <div className="flex justify-center py-4">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : contacts.length === 0 ? (
                    <div className="text-center py-6">
                      <p className="text-xs text-muted-foreground">No contacts added yet</p>
                      <Button variant="link" size="sm" onClick={openAddContactDialog} className="text-xs">
                        Add representative
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2 overflow-y-auto max-h-96 pr-1">
                      {contacts.map((contact) => (
                        <div key={contact.id} className="p-3 bg-muted/40 rounded-lg border border-border flex flex-col gap-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-medium text-foreground text-sm break-words">{contact.name}</p>
                              <p className="text-xs text-muted-foreground">{contact.role || 'Representative'}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                onClick={() => openEditContactDialog(contact)}
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                aria-label={`Edit ${contact.name}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                onClick={() => handleDeleteContact(contact.id)}
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                aria-label={`Delete ${contact.name}`}
                              >
                                <Trash className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>

                          <div className="space-y-1 mt-1 border-t border-border pt-2">
                            {contact.phone && (
                              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                                <Phone className="h-4 w-4 shrink-0" strokeWidth={1.5} /> {contact.phone}
                              </p>
                            )}
                            {contact.email && (
                              <p className="text-xs text-muted-foreground flex items-center gap-1.5 min-w-0">
                                <Mail className="h-4 w-4 shrink-0" strokeWidth={1.5} /> <span className="truncate">{contact.email}</span>
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Log Communication Form */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">Log interaction</CardTitle>
                  <CardDescription>Record calls, emails or meetings in the engagement history.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleLogContact} className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="log-contact" className="text-xs">Contacted person</Label>
                        <Select value={logContactedWith} onValueChange={setLogContactedWith}>
                          <SelectTrigger id="log-contact" className="h-9">
                            <SelectValue placeholder="Select contact" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="general">General (no specific contact)</SelectItem>
                            {contacts.map(c => (
                              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="log-channel" className="text-xs">Channel</Label>
                        <Select value={logChannel} onValueChange={setLogChannel}>
                          <SelectTrigger id="log-channel" className="h-9">
                            <SelectValue placeholder="Select channel" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Call">Call</SelectItem>
                            <SelectItem value="Email">Email</SelectItem>
                            <SelectItem value="WhatsApp">WhatsApp</SelectItem>
                            <SelectItem value="In-Person">In-person</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="log-summary" className="text-xs">Discussion summary</Label>
                      <Textarea 
                        id="log-summary"
                        placeholder="What was discussed? What issues came up?"
                        value={logSummary}
                        onChange={(e) => setLogSummary(e.target.value)}
                        rows={3}
                        className="text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="log-outcome" className="text-xs">Outcome</Label>
                        <Input 
                          id="log-outcome"
                          placeholder="e.g. Satisfied, promised payment"
                          value={logOutcome}
                          onChange={(e) => setLogOutcome(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="log-next" className="text-xs">Next step</Label>
                        <Input 
                          id="log-next"
                          placeholder="e.g. Call back on Monday"
                          value={logNextStep}
                          onChange={(e) => setLogNextStep(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>

                    <Button 
                      type="submit" 
                      disabled={isLoggingContact || !logSummary} 
                      className="w-full"
                    >
                      {isLoggingContact ? 'Saving...' : 'Log interaction'}
                    </Button>
                  </form>
                </CardContent>
              </Card>

            </div>

            {/* Engagement Timeline History */}
            <div className="lg:col-span-2">
              <Card className="h-full flex flex-col">
                <CardHeader>
                  <CardTitle className="text-base font-medium">Engagement history</CardTitle>
                  <CardDescription>Record of contact with the school administration.</CardDescription>
                </CardHeader>
                <CardContent className="flex-1">
                  {projectLoading ? (
                    <div className="flex justify-center py-10">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : contactLogs.length === 0 ? (
                    <div className="text-center py-16 border border-dashed border-border rounded-lg">
                      <p className="text-sm font-medium text-foreground">No engagement logged yet</p>
                      <p className="text-xs text-muted-foreground mt-1">Use the form to record the first interaction.</p>
                    </div>
                  ) : (
                    <div className="max-h-96 overflow-y-auto pr-1">
                      <div className="space-y-5">
                        {contactLogs.map((log) => (
                          <div key={log.id} className="flex gap-3">
                            {/* Timeline marker */}
                            <div className="flex flex-col items-center">
                              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
                              <span className="mt-1 w-px flex-1 bg-border" aria-hidden="true" />
                            </div>

                            <div className="min-w-0 flex-1 rounded-lg border border-border bg-muted/40 p-4">
                              {/* Header */}
                              <div className="flex justify-between items-start gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                                    <span>{log.channel}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {new Date(log.contacted_at).toLocaleDateString(undefined, {
                                        month: 'short',
                                        day: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })}
                                    </span>
                                  </div>
                                  <h4 className="mt-1 text-sm font-medium text-foreground break-words">
                                    Logged by {log.contacted_by_profile?.full_name || 'System Admin'}
                                    {log.school_contacts && (
                                      <>
                                        <span className="font-normal text-muted-foreground"> with </span>
                                        <span>{log.school_contacts.name}</span>
                                      </>
                                    )}
                                  </h4>
                                </div>
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  onClick={() => handleDeleteLog(log.id)}
                                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                                  aria-label="Delete interaction log"
                                >
                                  <Trash className="h-4 w-4" />
                                </Button>
                              </div>

                              {/* Summary */}
                              <p className="text-sm text-foreground mt-3 leading-relaxed break-words whitespace-pre-line bg-card p-3 rounded-md border border-border">
                                {log.summary}
                              </p>

                              {/* Metadata outcomes / next step */}
                              {(log.status_outcome || log.next_step) && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3 pt-3 border-t border-border">
                                  {log.status_outcome && (
                                    <div>
                                      <span className="block text-xs text-muted-foreground">Outcome</span>
                                      <span className="text-[13px] text-foreground">{log.status_outcome}</span>
                                    </div>
                                  )}
                                  {log.next_step && (
                                    <div>
                                      <span className="block text-xs text-muted-foreground">Next step</span>
                                      <span className="text-[13px] text-foreground flex items-center gap-1.5">
                                        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} /> {log.next_step}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

          </div>
        </TabsContent>
      </Tabs>

      {/* dialog for adding/editing school representatives */}
      <Dialog open={isContactDialogOpen} onOpenChange={setIsContactDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingContact ? 'Edit contact' : 'Add contact'}</DialogTitle>
            <DialogDescription>
              Contact details for school stakeholders involved in follow-ups.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddContact} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="contact-name">Full name</Label>
              <Input
                id="contact-name"
                placeholder="e.g. Mr. John Phiri"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-role">Role</Label>
              <Input
                id="contact-role"
                placeholder="e.g. Head teacher, ICT coordinator, bursar"
                value={contactRole}
                onChange={(e) => setContactRole(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="contact-phone">Phone number</Label>
                <Input
                  id="contact-phone"
                  placeholder="e.g. +260977000000"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contact-email">Email address</Label>
                <Input
                  id="contact-email"
                  type="email"
                  placeholder="e.g. john@school.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsContactDialogOpen(false)}>
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={isAddingContact || !contactName}
              >
                {isAddingContact && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingContact ? 'Save changes' : 'Add contact'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title="Delete teacher accounts permanently"
        description={`This permanently deletes ${selectedIds.length} teacher accounts, including their database profiles and login records. This cannot be undone.`}
        confirmLabel="Delete permanently"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleBulkDelete}
      />

      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Enter a new login password for {resetTeacher?.full_name}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                type="password"
                placeholder="Min 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowResetDialog(false)}>
              Cancel
            </Button>
            <Button 
              onClick={handleResetPassword} 
              disabled={isResetting || !newPassword || newPassword.length < 6}
            >
              {isResetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Update password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
