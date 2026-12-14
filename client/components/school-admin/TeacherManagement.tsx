
import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  MoreVertical,
  Download,
  UserPlus,
  Trash2,
  Edit,
  Loader2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ShieldCheck
} from 'lucide-react';
import TeacherDetailsView from './TeacherDetailsView';
import BulkTeacherImport from './BulkTeacherImport';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { MultiSelect, Option } from "@/components/ui/multi-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncFetch } from '@/lib/syncService';
import { PaginationControls } from '@/components/ui/pagination-controls';
import type { PaginatedResponse } from '@shared/api';
import { cn } from '@/lib/utils';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium shadow-none hover:bg-[color:var(--sa-raised)] sa-ease";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const tableHead = "h-10 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const tableCell = "px-4 py-3";
const chip = "inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]";

interface Teacher {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  staffNumber: string;
  email: string;
  department: string;
  subjects: string[];
  status: string;
  joinDate: string;
  gender?: string;
  completeness?: number;
}

export default function TeacherManagement({ initialViewId, onClearViewId }: { initialViewId?: string | null, onClearViewId?: () => void }) {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Pagination & Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalTeachers, setTotalTeachers] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [activeFilter, setActiveFilter] = useState<'all' | 'incomplete'>('all');
  const [allCount, setAllCount] = useState<number | null>(null);
  const [incompleteCount, setIncompleteCount] = useState<number | null>(null);

  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [currentTeacher, setCurrentTeacher] = useState<Teacher | null>(null);
  const [viewTeacherId, setViewTeacherId] = useState<string | null>(initialViewId || null);
  const [teacherViewMode, setTeacherViewMode] = useState<'view' | 'edit'>('view');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [promoteTargetId, setPromoteTargetId] = useState<string | null>(null);
  const [selectedTeachers, setSelectedTeachers] = useState<string[]>([]);
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  
  const [isBulkCompleteOpen, setIsBulkCompleteOpen] = useState(false);
  const [bulkFields, setBulkFields] = useState({
    gender: '',
    marital_status: '',
    housing_status: '',
    highest_qualification: '',
    completion_year: '',
    institution_name: '',
    field_of_study: '',
    current_role: '',
    location_type: ''
  });
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);

  const { toast } = useToast();
  const [availableSubjects, setAvailableSubjects] = useState<Option[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (initialViewId) {
      setViewTeacherId(initialViewId);
    }
  }, [initialViewId]);

  const handleBulkCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBulkSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const fieldsToSend: any = {};
      Object.entries(bulkFields).forEach(([k, v]) => {
        if (v !== '') {
          fieldsToSend[k] = v;
        }
      });

      if (Object.keys(fieldsToSend).length === 0) {
        toast({
          title: "Warning",
          description: "Please fill in at least one field to update",
          variant: "destructive"
        });
        setIsBulkSubmitting(false);
        return;
      }

      const result = await syncFetch('/api/school/teachers/bulk-complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          teacherIds: selectedTeachers,
          fields: fieldsToSend
        })
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: `Bulk update queued and will sync when online.`,
        });
      } else {
        toast({
          title: "Success",
          description: `Successfully updated ${selectedTeachers.length} teachers`,
        });
      }
      setIsBulkCompleteOpen(false);
      setSelectedTeachers([]);
      setBulkFields({
        gender: '',
        marital_status: '',
        housing_status: '',
        highest_qualification: '',
        completion_year: '',
        institution_name: '',
        field_of_study: '',
        current_role: '',
        location_type: ''
      });
      fetchTeachers();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive"
      });
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const handleBackFromDetails = () => {
    setViewTeacherId(null);
    if (onClearViewId) onClearViewId();
  };

  // Form states
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    username: '',
    department: '',
    subjects: [] as string[],
    password: '12345678', // Default temporary password
    status: 'Active',
    joinDate: new Date().toISOString().split('T')[0],
    gender: ''
  });

  useEffect(() => {
    const fetchSubjects = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const subjectsData = await syncFetch('/api/school/subjects', {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          cacheKey: 'school-subjects-list'
        });
        setAvailableSubjects(subjectsData.map((s: any) => ({ label: s.name, value: s.name })));

        const departmentsData = await syncFetch('/api/school/departments', {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          cacheKey: 'school-departments'
        });
        setDepartments(departmentsData || []);
      } catch (e: any) {
        console.error('Error fetching subjects:', e);
        if (e.message?.includes('No connection and no cached data available')) {
          setAvailableSubjects([]);
        }
      }
    };
    fetchSubjects();
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchTeachers = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams({
        page: currentPage.toString(),
        limit: pageSize.toString(),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(activeFilter === 'incomplete' ? { incomplete: 'true' } : {})
      });

      const data = await syncFetch(`/api/school/teachers?${queryParams.toString()}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: `school-teachers-list-${currentPage}-${pageSize}-${debouncedSearch}-${activeFilter}`
      });

      // Parse PaginatedResponse shape
      const paginatedData = data as PaginatedResponse<Teacher>;
      if (paginatedData && paginatedData.data) {
        setTeachers(paginatedData.data);
        setTotalTeachers(paginatedData.metadata.total);
        setTotalPages(paginatedData.metadata.totalPages);
        
        if (paginatedData.metadata.allCount !== undefined) {
          setAllCount(paginatedData.metadata.allCount);
        }
        if (paginatedData.metadata.incompleteCount !== undefined) {
          setIncompleteCount(paginatedData.metadata.incompleteCount);
        }
      } else if (Array.isArray(data)) {
        // Fallback for offline cached arrays
        setTeachers(data);
        setTotalTeachers(data.length);
        setTotalPages(1);
      }

    } catch (error: any) {
      console.error('Error fetching teachers:', error);
      
      const isOfflineError = error.message?.includes('No connection and no cached data available');
      
      if (isOfflineError) {
        toast({
          title: "Offline Mode",
          description: "No cached teacher data available. Please connect to sync.",
          variant: "destructive" as any,
        });
        setTeachers([]);
      } else {
        toast({
          title: "Error",
          description: "Failed to load teachers list",
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTeachers();
  }, [currentPage, pageSize, debouncedSearch, activeFilter]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    setFormData({
      firstName: '',
      lastName: '',
      email: '',
      username: '',
      department: '',
      subjects: [],
      password: '12345678',
      status: 'Active',
      joinDate: new Date().toISOString().split('T')[0],
      gender: ''
    });
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const subjectsArray = formData.subjects;

      const result = await syncFetch('/api/school/create-teacher', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          email: formData.email,
          password: formData.password,
          name: `${formData.firstName} ${formData.lastName}`,
          username: formData.username,
          department: formData.department,
          subjects: subjectsArray,
          status: formData.status,
          joinDate: formData.joinDate,
          gender: formData.gender || null
        })
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Teacher registration queued and will sync when you are back online.",
        });
      } else {
        toast({
          title: "Success",
          description: "Teacher registered successfully",
        });
      }

      setIsRegisterOpen(false);
      resetForm();
      fetchTeachers();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  const handleEditClick = (teacher: Teacher) => {
    setViewTeacherId(teacher.id);
    setTeacherViewMode('edit');
  };

  const handlePromote = async () => {
    if (!promoteTargetId) return;
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${promoteTargetId}/promote`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Promotion queued and will sync when online.",
        });
      } else {
        toast({
          title: "Success",
          description: "Teacher promoted to School Admin successfully",
        });
      }
      setPromoteTargetId(null);
      fetchTeachers();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };


  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${deleteTargetId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Teacher deletion queued and will sync when online.",
        });
      } else {
        toast({
          title: "Success",
          description: "Teacher deleted successfully",
        });
      }
      setDeleteTargetId(null);
      fetchTeachers();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkDeleteTeachers = async () => {
    if (selectedTeachers.length === 0) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const promises = selectedTeachers.map(id => syncFetch(`/api/school/teachers/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      }));

      const results = await Promise.all(promises);
      const anyOffline = results.some(r => r.offline);

      if (anyOffline) {
        toast({ title: "Offline Mode", description: `Deletion of ${selectedTeachers.length} teachers queued offline.` });
      } else {
        toast({ title: "Success", description: `${selectedTeachers.length} teachers deleted successfully` });
      }

      setSelectedTeachers([]);
      setIsBulkDeleteConfirmOpen(false);
      fetchTeachers();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  // Filtering is now handled entirely server-side via the debouncedSearch query parameter.

  if (viewTeacherId) {
    return (
      <TeacherDetailsView 
        teacherId={viewTeacherId} 
        onBack={handleBackFromDetails} 
        initialMode={teacherViewMode}
      />
    );
  }

  const handleExportPDF = async () => {
    setIsExporting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/teachers?page=1&limit=100000', {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: 'school-teachers-export-all'
      });

      const allTeachers: Teacher[] = result?.data || (Array.isArray(result) ? result : []);
      if (allTeachers.length === 0) {
        toast({ title: "No data", description: "There are no teachers to export.", variant: "destructive" });
        return;
      }

      const doc = new jsPDF();
      doc.setFontSize(18);
      doc.setTextColor(17, 24, 39);
      doc.text('Teaching staff list', 14, 22);
      doc.setFontSize(10);
      doc.setTextColor(107, 116, 135);
      doc.text(`Generated ${new Date().toLocaleDateString()} | Total teachers: ${allTeachers.length}`, 14, 29);

      autoTable(doc, {
        startY: 35,
        head: [['Staff number', 'Full name', 'Email', 'Department', 'Subjects', 'Status', 'Join date']],
        body: allTeachers.map((teacher) => [
          teacher.staffNumber || 'N/A',
          teacher.fullName || '',
          teacher.email || '',
          teacher.department || '',
          (teacher.subjects || []).join(', ') || 'None',
          teacher.status || '',
          teacher.joinDate ? new Date(teacher.joinDate).toLocaleDateString() : ''
        ]),
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [29, 78, 216], fontSize: 10 },
        alternateRowStyles: { fillColor: [249, 250, 251] }
      });

      const date = new Date().toISOString().split('T')[0];
      doc.save(`Teaching_Staff_${date}.pdf`);
      toast({ title: "Export successful", description: `Exported ${allTeachers.length} teachers to PDF.` });
    } catch (error: any) {
      toast({ title: "Export failed", description: error.message, variant: "destructive" });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Teacher management</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage teaching staff, assignments and performance.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedTeachers.length > 0 && (
            <>
              <Button
                variant="outline"
                className={outlineBtn}
                onClick={() => setIsBulkCompleteOpen(true)}
              >
                <ShieldCheck className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                Bulk complete ({selectedTeachers.length})
              </Button>
              <Button
                variant="outline"
                onClick={() => setIsBulkDeleteConfirmOpen(true)}
                disabled={isDeleting}
                className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-negative)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease"
              >
                <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Delete ({selectedTeachers.length})
              </Button>
            </>
          )}
          <Button variant="outline" onClick={handleExportPDF} disabled={isExporting} className={outlineBtn}>
            {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />}
            Export list
          </Button>
          <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className={outlineBtn}>
                <FileSpreadsheet className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Import Excel
              </Button>
            </DialogTrigger>
            <DialogContent className={cn(quietDialog, "sm:max-w-[800px]")}>
              <BulkTeacherImport onImportSuccess={() => {
                setIsImportOpen(false);
                fetchTeachers();
              }} />
            </DialogContent>
          </Dialog>

          <Dialog open={isRegisterOpen} onOpenChange={setIsRegisterOpen}>
            <DialogTrigger asChild>
              <Button onClick={resetForm} className={primaryBtn}>
                <UserPlus className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Add teacher
              </Button>
            </DialogTrigger>
            <DialogContent className={cn(quietDialog, "sm:max-w-[500px]")}>
              <DialogHeader>
                <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Register new teacher</DialogTitle>
                <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                  Create a new teacher account. They will receive login credentials via email.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="firstName" className={fieldLabel}>First name</Label>
                    <Input id="firstName" name="firstName" value={formData.firstName} onChange={handleInputChange} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName" className={fieldLabel}>Last name</Label>
                    <Input id="lastName" name="lastName" value={formData.lastName} onChange={handleInputChange} required />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="email" className={fieldLabel}>Email address</Label>
                    <Input id="email" name="email" type="email" value={formData.email} onChange={handleInputChange} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="username" className={fieldLabel}>Username</Label>
                    <Input id="username" name="username" type="text" value={formData.username} onChange={handleInputChange} />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password" className={fieldLabel}>Temporary password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      value={formData.password}
                      onChange={handleInputChange}
                      required
                      className="pr-10"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-0 top-0 h-full px-3 py-2 text-[color:var(--sa-text-3)] hover:bg-transparent hover:text-[color:var(--sa-text)] sa-ease"
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="h-4 w-4" strokeWidth={1.5} />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="department" className={fieldLabel}>Department</Label>
                    <Select onValueChange={(val) => handleSelectChange('department', val)} defaultValue={formData.department}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select department" />
                      </SelectTrigger>
                      <SelectContent>
                        {departments.map((d: any) => (
                          <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="status" className={fieldLabel}>Status</Label>
                    <Select onValueChange={(val) => handleSelectChange('status', val)} defaultValue={formData.status}>
                      <SelectTrigger>
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Active">Active</SelectItem>
                        <SelectItem value="On Leave">On Leave</SelectItem>
                        <SelectItem value="Suspended">Suspended</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="gender" className={fieldLabel}>Gender</Label>
                    <Select onValueChange={(val) => handleSelectChange('gender', val)} defaultValue={formData.gender}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select gender" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Male">Male</SelectItem>
                        <SelectItem value="Female">Female</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="joinDate" className={fieldLabel}>Join date</Label>
                    <Input id="joinDate" name="joinDate" type="date" value={formData.joinDate} onChange={handleInputChange} required />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subjects" className={fieldLabel}>Subjects</Label>
                  <MultiSelect
                    options={availableSubjects}
                    selected={formData.subjects}
                    onChange={(selected) => setFormData(prev => ({ ...prev, subjects: selected }))}
                    placeholder="Select subjects"
                  />
                </div>

                <DialogFooter>
                  <SubmitButton loading={isFormSubmitting} loadingText="Registering..." className={primaryBtn}>Register teacher</SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className={quietCard}>
        <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Teaching staff</CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Total teachers: {totalTeachers}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <Input
                  placeholder="Search teachers"
                  className="h-9 w-[200px] pl-9 md:w-[300px]"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <Button variant="outline" size="icon" className="h-9 w-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease">
                <Filter className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              </Button>
            </div>
          </div>
          <div className="mt-4">
            <Tabs defaultValue="all" value={activeFilter} onValueChange={(val) => {
              setActiveFilter(val as 'all' | 'incomplete');
              setCurrentPage(1);
            }} className="w-full">
              <TabsList className="h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
                <TabsTrigger value="all" className="sa-ease gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">
                  All staff
                  {allCount !== null && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-1.5 text-xs font-normal tabular-nums text-[color:var(--sa-text-3)]">
                      {allCount}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="incomplete" className="sa-ease gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">
                  Incomplete profiles
                  {incompleteCount !== null && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-full border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-1.5 text-xs font-normal tabular-nums text-amber-600 dark:text-amber-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      {incompleteCount}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          {isLoading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
            </div>
          ) : (
            <>
            <Table>
              <TableHeader className="border-b border-[color:var(--sa-hairline)] [&_tr]:border-0">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-10 w-[50px] px-4">
                    <Checkbox 
                      checked={selectedTeachers.length === teachers.length && teachers.length > 0}
                      onCheckedChange={(checked) => {
                        if (checked) setSelectedTeachers(teachers.map(t => t.id));
                        else setSelectedTeachers([]);
                      }}
                    />
                  </TableHead>
                  <TableHead className={tableHead}>Staff number</TableHead>
                  <TableHead className={tableHead}>Name</TableHead>
                  <TableHead className={tableHead}>Department</TableHead>
                  <TableHead className={tableHead}>Subjects</TableHead>
                  <TableHead className={tableHead}>Completeness</TableHead>
                  <TableHead className={tableHead}>Join date</TableHead>
                  <TableHead className={tableHead}>Status</TableHead>
                  <TableHead className={cn(tableHead, "text-right")}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teachers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-sm text-[color:var(--sa-text-3)]">
                      No teachers found
                    </TableCell>
                  </TableRow>
                ) : (
                  teachers.map((teacher) => (
                    <TableRow key={teacher.id} className={cn("border-b border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]/60", selectedTeachers.includes(teacher.id) && "bg-[color:var(--sa-raised)]")}>
                      <TableCell className={tableCell}>
                        <Checkbox 
                          checked={selectedTeachers.includes(teacher.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedTeachers([...selectedTeachers, teacher.id]);
                            else setSelectedTeachers(selectedTeachers.filter(id => id !== teacher.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className={cn(tableCell, "font-medium tabular-nums text-[color:var(--sa-text-2)]")}>
                        {teacher.staffNumber || 'N/A'}
                      </TableCell>
                      <TableCell className={tableCell}>
                        <div className="flex items-center gap-2">
                          <Avatar className="h-8 w-8">
                            <AvatarFallback className="bg-[color:var(--sa-raised)] text-xs font-medium text-[color:var(--sa-text-2)]">
                              {teacher.firstName[0]}{teacher.lastName[0]}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[color:var(--sa-text)]">{teacher.fullName}</div>
                            <div className="text-xs text-[color:var(--sa-text-3)]">{teacher.email}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className={cn(tableCell, "text-[color:var(--sa-text-2)]")}>{teacher.department}</TableCell>
                      <TableCell className={tableCell}>
                        <div className="flex flex-wrap gap-1">
                          {teacher.subjects && teacher.subjects.length > 0 ? (
                            teacher.subjects.slice(0, 3).map((subject, i) => (
                              <span key={i} className={chip}>
                                {subject}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-[color:var(--sa-text-3)]">None</span>
                          )}
                          {teacher.subjects && teacher.subjects.length > 3 && (
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] px-2 py-0.5 text-xs text-[color:var(--sa-text-3)]">+{teacher.subjects.length - 3}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className={tableCell}>
                        <div className="flex items-center gap-2">
                          <span className="w-9 text-xs font-medium tabular-nums text-[color:var(--sa-text-2)]">{teacher.completeness || 0}%</span>
                          <div className="h-1 w-16 overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                            <div 
                              className={cn(
                                "h-full rounded-full",
                                (teacher.completeness || 0) === 100 
                                  ? 'bg-[color:var(--sa-positive)]' 
                                  : (teacher.completeness || 0) > 50 
                                    ? 'bg-[color:var(--sa-accent)]' 
                                    : 'bg-amber-500'
                              )}
                              style={{ width: `${teacher.completeness || 0}%` }}
                            />
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className={cn(tableCell, "whitespace-nowrap tabular-nums text-[color:var(--sa-text-2)]")}>{teacher.joinDate ? new Date(teacher.joinDate).toLocaleDateString() : 'N/A'}</TableCell>
                      <TableCell className={tableCell}>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                          <span 
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              teacher.status === 'Active'
                                ? "bg-[color:var(--sa-positive)]"
                                : teacher.status === 'Suspended'
                                  ? "bg-[color:var(--sa-negative)]"
                                  : "bg-amber-500"
                            )}
                          />
                          {teacher.status}
                        </span>
                      </TableCell>
                      <TableCell className={cn(tableCell, "text-right")}>
                        <div className="flex items-center justify-end gap-1">
                          <Button 
                            variant="ghost" 
                            size="sm"
                            className="h-8 px-2 text-xs font-medium text-[color:var(--sa-accent-text)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-accent-text)] sa-ease"
                            onClick={() => {
                              setViewTeacherId(teacher.id);
                              setTeacherViewMode('view');
                            }}
                          >
                            <Eye className="mr-1.5 h-4 w-4" strokeWidth={1.5} />
                            View profile
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease">
                                <MoreVertical className="h-4 w-4" strokeWidth={1.5} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
                              <DropdownMenuItem className="sa-ease focus:bg-[color:var(--sa-raised)] focus:text-[color:var(--sa-text)]" onClick={() => handleEditClick(teacher)}>
                                <Edit className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                Edit details
                              </DropdownMenuItem>
                              <DropdownMenuItem className="sa-ease focus:bg-[color:var(--sa-raised)] focus:text-[color:var(--sa-text)]" onClick={() => setPromoteTargetId(teacher.id)}>
                                <ShieldCheck className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                Promote to admin
                              </DropdownMenuItem>
                              <DropdownMenuItem className="sa-ease text-[color:var(--sa-negative)] focus:bg-[color:var(--sa-raised)] focus:text-[color:var(--sa-negative)]" onClick={() => setDeleteTargetId(teacher.id)}>
                                <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
                                Delete account
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            
            <div className="mt-4">
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                pageSize={pageSize}
                totalItems={totalTeachers}
                onPageChange={setCurrentPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!promoteTargetId}
        onOpenChange={(open) => !open && setPromoteTargetId(null)}
        title="Promote to school admin?"
        description="This will grant this teacher full administrative privileges. They will be able to manage all aspects of the school portal."
        confirmLabel="Confirm promotion"
        variant="info"
        loading={isLoading}
        onConfirm={handlePromote}
      />
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete teacher account?"
        description="Are you sure you want to delete this teacher? This action cannot be undone and will remove all their associated data."
        confirmLabel="Delete teacher"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />
      <ConfirmDialog
        open={isBulkDeleteConfirmOpen}
        onOpenChange={(open) => !open && setIsBulkDeleteConfirmOpen(false)}
        title={`Delete ${selectedTeachers.length} teacher accounts?`}
        description={`Are you sure you want to delete the selected teachers? This action cannot be undone and will remove all their associated data.`}
        confirmLabel="Delete teachers"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleBulkDeleteTeachers}
      />
      <Dialog open={isBulkCompleteOpen} onOpenChange={setIsBulkCompleteOpen}>
        <DialogContent className={cn(quietDialog, "max-h-[85vh] overflow-y-auto sm:max-w-[600px]")}>
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Bulk complete profiles ({selectedTeachers.length} selected)</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
              Set values for the selected teachers. Fields left blank will not be updated.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBulkCompleteSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="bulk-gender" className={fieldLabel}>Gender</Label>
                <Select 
                  onValueChange={(val) => setBulkFields(prev => ({ ...prev, gender: val }))}
                  value={bulkFields.gender}
                >
                  <SelectTrigger id="bulk-gender">
                    <SelectValue placeholder="No change" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="bulk-marital" className={fieldLabel}>Marital status</Label>
                <Select 
                  onValueChange={(val) => setBulkFields(prev => ({ ...prev, marital_status: val }))}
                  value={bulkFields.marital_status}
                >
                  <SelectTrigger id="bulk-marital">
                    <SelectValue placeholder="No change" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Single">Single</SelectItem>
                    <SelectItem value="Married">Married</SelectItem>
                    <SelectItem value="Divorced">Divorced</SelectItem>
                    <SelectItem value="Widowed">Widowed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="bulk-housing" className={fieldLabel}>Housing status</Label>
                <Select 
                  onValueChange={(val) => setBulkFields(prev => ({ ...prev, housing_status: val }))}
                  value={bulkFields.housing_status}
                >
                  <SelectTrigger id="bulk-housing">
                    <SelectValue placeholder="No change" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Own House">Own House</SelectItem>
                    <SelectItem value="Rented">Rented</SelectItem>
                    <SelectItem value="School Accommodation">School Accommodation</SelectItem>
                    <SelectItem value="Shared">Shared</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="bulk-location" className={fieldLabel}>Location type</Label>
                <Select 
                  onValueChange={(val) => setBulkFields(prev => ({ ...prev, location_type: val }))}
                  value={bulkFields.location_type}
                >
                  <SelectTrigger id="bulk-location">
                    <SelectValue placeholder="No change" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Urban">Urban</SelectItem>
                    <SelectItem value="Rural">Rural</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="bulk-highest-qualification" className={fieldLabel}>Highest qualification</Label>
                <Select 
                  onValueChange={(val) => setBulkFields(prev => ({ ...prev, highest_qualification: val }))}
                  value={bulkFields.highest_qualification}
                >
                  <SelectTrigger id="bulk-highest-qualification">
                    <SelectValue placeholder="No change" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Certificate">Certificate</SelectItem>
                    <SelectItem value="Diploma">Diploma</SelectItem>
                    <SelectItem value="Bachelor Degree">Bachelor Degree</SelectItem>
                    <SelectItem value="Master Degree">Master Degree</SelectItem>
                    <SelectItem value="PhD">PhD</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="bulk-completion-year" className={fieldLabel}>Completion year</Label>
                <Input 
                  id="bulk-completion-year"
                  type="number" 
                  placeholder="e.g. 2020"
                  value={bulkFields.completion_year}
                  onChange={(e) => setBulkFields(prev => ({ ...prev, completion_year: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bulk-institution" className={fieldLabel}>Institution name</Label>
              <Input 
                id="bulk-institution"
                placeholder="e.g. University of Zambia"
                value={bulkFields.institution_name}
                onChange={(e) => setBulkFields(prev => ({ ...prev, institution_name: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="bulk-field-study" className={fieldLabel}>Field of study</Label>
                <Input 
                  id="bulk-field-study"
                  placeholder="e.g. Mathematics Education"
                  value={bulkFields.field_of_study}
                  onChange={(e) => setBulkFields(prev => ({ ...prev, field_of_study: e.target.value }))}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="bulk-role" className={fieldLabel}>Current role</Label>
                <Input 
                  id="bulk-role"
                  placeholder="e.g. Senior Teacher"
                  value={bulkFields.current_role}
                  onChange={(e) => setBulkFields(prev => ({ ...prev, current_role: e.target.value }))}
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-4">
              <Button 
                type="button" 
                variant="outline" 
                className={outlineBtn}
                onClick={() => setIsBulkCompleteOpen(false)}
              >
                Cancel
              </Button>
              <SubmitButton loading={isBulkSubmitting} loadingText="Updating..." className={primaryBtn}>
                Apply changes
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
