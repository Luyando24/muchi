import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Calendar,
  User,
  BookOpen,
  GraduationCap,
  Edit,
  Download,
  Briefcase,
  Plus,
  Trash2,
  Clock,
  Heart,
  Home,
  Shield,
  AlertTriangle,
  Loader2
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { useToast } from "@/components/ui/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelect, Option } from "@/components/ui/multi-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from '@/lib/utils';

interface TeacherDetailsViewProps {
  teacherId: string;
  onBack: () => void;
  initialMode?: 'view' | 'edit';
}

interface WorkHistoryEntry {
  id: string;
  position: string;
  employer: string;
  startDate: string;
  endDate: string;
  description: string;
}

interface TeacherDetails {
  profile: {
    id: string;
    full_name: string;
    email: string;
    phone_number: string;
    address: string;
    date_of_birth: string;
    gender: string;
    department: string;
    subjects: string[];
    qualifications: string[];
    work_history: WorkHistoryEntry[];
    joinDate: string;
    status: string;
    avatar_url: string;
    staff_number?: string;
    totalClassesCount?: number;
    marital_status?: string;
    housing_status?: string;
    living_with_spouse?: boolean;
    disability_status?: string;
    accommodation_provided?: string;
    highest_qualification?: string;
    institution_name?: string;
    completion_year?: number;
    field_of_study?: string;
    current_role?: string;
    location_type?: string;
  };
  classes: Array<{
    id: string;
    name: string;
    capacity: number;
  }>;
  headOfSubjects: Array<{
    id: string;
    name: string;
    code: string;
  }>;
  teachingAssignments: Array<{
    id: string;
    class_id: string;
    subject_id: string;
    classes: { name: string };
    subjects: { name: string, code: string, department: string };
  }>;
  cpdRecords?: Array<{
    id: string;
    teacher_id: string;
    school_id: string;
    course_name: string;
    provider: string;
    category: string;
    hours: number;
    completion_date: string;
    certificate_url?: string;
    created_at: string;
  }>;
  careerHistory?: Array<{
    id: string;
    teacher_id: string;
    school_id: string;
    previous_role?: string;
    new_role: string;
    type: string;
    change_date: string;
    notes?: string;
    created_at: string;
  }>;
}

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
const ghostIconBtn = "h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease";
const emptyState = "rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] py-10 text-center text-sm text-[color:var(--sa-text-3)]";

function DetailBlock({
  label,
  value,
  icon: Icon,
  valueClassName
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ElementType;
  valueClassName?: string;
}) {
  return (
    <div className="space-y-1 py-2.5 first:pt-0 last:pb-0">
      <p className="flex items-center gap-1.5 text-xs text-[color:var(--sa-text-3)]">
        {Icon && <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />}
        {label}
      </p>
      <p className={cn("text-sm text-[color:var(--sa-text)]", valueClassName)}>{value}</p>
    </div>
  );
}

export default function TeacherDetailsView({ teacherId, onBack, initialMode }: TeacherDetailsViewProps) {
  const navigate = useNavigate();
  const [teacher, setTeacher] = useState<TeacherDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  // Mode State
  const [viewMode, setViewMode] = useState<'view' | 'edit'>(initialMode || 'view');

  // Dialog States - Removed Edit Profile Dialog in favor of full screen

  // Form States
  const [profileForm, setProfileForm] = useState<any>({});
  const [isFormSaving, setIsFormSaving] = useState(false);
  const [availableSubjects, setAvailableSubjects] = useState<Option[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);

  // CPD state & handlers
  const [isAddCpdOpen, setIsAddCpdOpen] = useState(false);
  const [cpdForm, setCpdForm] = useState({
    course_name: '',
    provider: '',
    category: 'Pedagogy',
    hours: '',
    completion_date: new Date().toISOString().split('T')[0],
    certificate_url: ''
  });
  const [isCpdSubmitting, setIsCpdSubmitting] = useState(false);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);

  useEffect(() => {
    const fetchCurrentUserProfile = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) return;

        const { data, error } = await supabase
          .from('profiles')
          .select('id, role, secondary_role, current_role')
          .eq('id', session.user.id)
          .single();

        if (data) {
          setCurrentUserProfile(data);
        }
      } catch (err) {
        console.error("Error fetching current user profile:", err);
      }
    };
    fetchCurrentUserProfile();
  }, []);

  const hasPromotionAuth = () => {
    if (!currentUserProfile) return false;
    if (currentUserProfile.role === 'system_admin' || currentUserProfile.secondary_role === 'system_admin') {
      return true;
    }
    const isSchoolAdmin = currentUserProfile.role === 'school_admin' || currentUserProfile.secondary_role === 'school_admin';
    const currentRole = (currentUserProfile.current_role || '').toLowerCase();
    const isHeadOrDeputy = currentRole === 'headteacher' || currentRole === 'deputy headteacher';
    return isSchoolAdmin && isHeadOrDeputy;
  };

  const handleAddCpd = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCpdSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${teacherId}/cpd`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(cpdForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "CPD record queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "CPD record added successfully" });
      }
      setIsAddCpdOpen(false);
      setCpdForm({
        course_name: '',
        provider: '',
        category: 'Pedagogy',
        hours: '',
        completion_date: new Date().toISOString().split('T')[0],
        certificate_url: ''
      });

      // Refresh teacher data
      try {
        const data = await syncFetch(`/api/school/teachers/${teacherId}`, {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          forceSync: true
        });
        setTeacher(data);
      } catch (err) {
        console.error('Failed to refresh teacher data:', err);
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setIsCpdSubmitting(false);
    }
  };

  const handleDeleteCpd = async (cpdId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${teacherId}/cpd/${cpdId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "CPD record deletion queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "CPD record deleted successfully" });
      }

      // Refresh teacher data
      try {
        const data = await syncFetch(`/api/school/teachers/${teacherId}`, {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          forceSync: true
        });
        setTeacher(data);
      } catch (err) {
        console.error('Failed to refresh teacher data:', err);
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  // Career History state & handlers
  const [isAddCareerOpen, setIsAddCareerOpen] = useState(false);
  const [careerForm, setCareerForm] = useState({
    previous_role: '',
    new_role: '',
    type: 'Promotion',
    change_date: new Date().toISOString().split('T')[0],
    notes: ''
  });
  const [isCareerSubmitting, setIsCareerSubmitting] = useState(false);

  const handleAddCareer = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCareerSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${teacherId}/career`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(careerForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Career history record queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "Career history record added successfully" });
      }
      setIsAddCareerOpen(false);
      setCareerForm({
        previous_role: '',
        new_role: '',
        type: 'Promotion',
        change_date: new Date().toISOString().split('T')[0],
        notes: ''
      });

      // Refresh teacher data
      try {
        const data = await syncFetch(`/api/school/teachers/${teacherId}`, {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          forceSync: true
        });
        setTeacher(data);
      } catch (err) {
        console.error('Failed to refresh teacher data:', err);
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setIsCareerSubmitting(false);
    }
  };

  const handleDeleteCareer = async (careerId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/teachers/${teacherId}/career/${careerId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Career history record deletion queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "Career history record deleted successfully" });
      }

      // Refresh teacher data
      try {
        const data = await syncFetch(`/api/school/teachers/${teacherId}`, {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          forceSync: true
        });
        setTeacher(data);
      } catch (err) {
        console.error('Failed to refresh teacher data:', err);
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  useEffect(() => {
    const fetchSubjects = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const data = await syncFetch('/api/school/class-subjects/allocation-options', {
          headers: { 'Authorization': `Bearer ${session.access_token}` }
        });
        if (data) {
          setAvailableSubjects(data);
        }

        const deptData = await syncFetch('/api/school/departments', {
          headers: { 'Authorization': `Bearer ${session.access_token}` }
        });
        if (deptData) {
          setDepartments(deptData);
        }
      } catch (e) {
        console.error('Error fetching subjects:', e);
      }
    };
    fetchSubjects();
  }, []);

  useEffect(() => {
    const fetchTeacherDetails = async () => {
      setIsLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        const headers = { 'Authorization': `Bearer ${session.access_token}` };

        const data = await syncFetch(`/api/school/teachers/${teacherId}`, { headers });

        if (!data) throw new Error('Failed to fetch teacher details');

        setTeacher(data);

        // Initialize profile form
        setProfileForm({
          firstName: data.profile.full_name.split(' ')[0],
          lastName: data.profile.full_name.split(' ').slice(1).join(' '),
          email: data.profile.email,
          username: data.profile.username || '',
          phone_number: data.profile.phone_number || '',
          address: data.profile.address || '',
          date_of_birth: data.profile.date_of_birth || '',
          department: data.profile.department || '',
          subjects: data.teachingAssignments ? data.teachingAssignments.map((ta: any) => ta.id) : [],
          qualifications: (data.profile.qualifications || []).join(', '),
          work_history: data.profile.work_history || [],
          status: data.profile.status,
          marital_status: data.profile.marital_status || '',
          housing_status: data.profile.housing_status || '',
          living_with_spouse: data.profile.living_with_spouse || false,
          disability_status: data.profile.disability_status || '',
          accommodation_provided: data.profile.accommodation_provided || '',
          highest_qualification: data.profile.highest_qualification || '',
          institution_name: data.profile.institution_name || '',
          completion_year: data.profile.completion_year || '',
          field_of_study: data.profile.field_of_study || '',
          current_role: data.profile.current_role || '',
          location_type: data.profile.location_type || '',
          gender: data.profile.gender || '',
        });

      } catch (error: any) {
        console.error('Error fetching data:', error);
        toast({
          title: "Error",
          description: "Failed to load teacher data.",
          variant: "destructive"
        });
      } finally {
        setIsLoading(false);
      }
    };

    if (teacherId) {
      fetchTeacherDetails();
    }
  }, [teacherId, toast]);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacher) return;

    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const subjectsArray = profileForm.subjects;

      const qualificationsArray = typeof profileForm.qualifications === 'string'
        ? profileForm.qualifications.split(',').map((s: string) => s.trim()).filter((s: string) => s)
        : profileForm.qualifications;

      // Note: mutations like PUT use syncFetch as well, which triggers cache invalidation
      const res = await syncFetch(`/api/school/teachers/${teacher.profile.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          ...profileForm,
          subjects: subjectsArray,
          qualifications: qualificationsArray
        })
      });

      toast({ title: "Success", description: "Profile updated successfully" });
      setViewMode('view');

      // Refresh data using syncFetch (which is now clean from cache because of PUT invalidation)
      const data = await syncFetch(`/api/school/teachers/${teacherId}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });
      if (data) {
        setTeacher(data);
      }

    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setProfileForm((prev: any) => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setProfileForm((prev: any) => {
      const updated = { ...prev, [name]: value };
      if (name === 'marital_status' && value !== 'Married') {
        updated.living_with_spouse = false;
      }
      return updated;
    });
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  if (!teacher) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-4">
        <h3 className="text-xl font-medium text-[color:var(--sa-text)]">Teacher not found</h3>
        <Button onClick={onBack} className={primaryBtn}>Go back</Button>
      </div>
    );
  }

  const { profile, classes, headOfSubjects, teachingAssignments } = teacher;

  const handleExportReport = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.setTextColor(17, 24, 39);
    doc.text(`Teacher report: ${profile.full_name}`, 14, 20);
    doc.setFontSize(10);
    doc.setTextColor(107, 116, 135);
    doc.text(`Staff number: ${profile.staff_number || 'N/A'} | Department: ${profile.department || 'N/A'} | Status: ${profile.status || 'N/A'}`, 14, 27);
    doc.text(`Generated ${new Date().toLocaleDateString()}`, 14, 33);
    doc.setDrawColor(220, 220, 220);
    doc.line(14, 37, 196, 37);

    autoTable(doc, {
      startY: 43,
      head: [['Field', 'Value']],
      body: [
        ['Full name', profile.full_name || 'N/A'],
        ['Email', profile.email || 'N/A'],
        ['Phone', profile.phone_number || 'N/A'],
        ['Address', profile.address || 'N/A'],
        ['Gender', profile.gender || 'N/A'],
        ['Date of birth', profile.date_of_birth ? new Date(profile.date_of_birth).toLocaleDateString() : 'N/A'],
        ['Department', profile.department || 'N/A'],
        ['Joined', profile.joinDate ? new Date(profile.joinDate).toLocaleDateString() : 'N/A'],
        ['Marital status', profile.marital_status || 'N/A'],
        ['Housing', profile.housing_status || 'N/A'],
        ['Highest qualification', profile.highest_qualification || 'N/A'],
        ['Institution', profile.institution_name || 'N/A'],
        ['Qualifications', (profile.qualifications || []).join(', ') || 'None']
      ],
      styles: { fontSize: 9, cellPadding: 2.5 },
      headStyles: { fillColor: [29, 78, 216], fontSize: 10 },
      alternateRowStyles: { fillColor: [249, 250, 251] }
    });

    let cursorY = ((doc as any).lastAutoTable?.finalY || 60) + 10;

    if (classes.length > 0) {
      doc.setFontSize(12);
      doc.setTextColor(17, 24, 39);
      doc.text('Class teacher responsibilities', 14, cursorY);
      autoTable(doc, {
        startY: cursorY + 4,
        head: [['Class name', 'Capacity']],
        body: classes.map(cls => [cls.name, String(cls.capacity ?? '')]),
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [29, 78, 216], fontSize: 10 }
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 10;
    }

    if (teachingAssignments.length > 0) {
      doc.setFontSize(12);
      doc.setTextColor(17, 24, 39);
      doc.text('Teaching assignments', 14, cursorY);
      autoTable(doc, {
        startY: cursorY + 4,
        head: [['Subject', 'Class']],
        body: teachingAssignments.map(assignment => [
          assignment.subjects?.name || 'N/A',
          assignment.classes?.name || 'N/A'
        ]),
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [29, 78, 216], fontSize: 10 }
      });
    }

    const safeName = (profile.staff_number || profile.full_name || 'teacher').replace(/[^a-z0-9]+/gi, '_');
    doc.save(`Teacher_Report_${safeName}_${new Date().toISOString().split('T')[0]}.pdf`);
    toast({ title: "Export successful", description: "Teacher report exported to PDF." });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            aria-label="Back"
            className="h-9 w-9 shrink-0 text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </Button>
          <div>
            <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">{profile.full_name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-[color:var(--sa-text-2)]">
              <span className={chip}>{profile.department || 'No department'}</span>
              <span className="tabular-nums">Staff #: {profile.staff_number || 'N/A'}</span>
              <span className="text-[color:var(--sa-text-3)]">·</span>
              <span className="tabular-nums">Joined {new Date(profile.joinDate).toLocaleDateString()}</span>
              <span className="text-[color:var(--sa-text-3)]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    profile.status === 'Active' ? "bg-[color:var(--sa-positive)]" : "bg-[color:var(--sa-text-3)]"
                  )}
                />
                {profile.status}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'view' ? (
            <>
              <Button variant="outline" onClick={() => setViewMode('edit')} className={outlineBtn}>
                <Edit className="h-4 w-4" strokeWidth={1.5} />
                Edit profile
              </Button>
              <Button variant="outline" onClick={handleExportReport} className={outlineBtn}>
                <Download className="h-4 w-4" strokeWidth={1.5} />
                Export report
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => setViewMode('view')} className={outlineBtn}>
              Cancel editing
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {/* Left Column - Profile Info */}
        <div className="space-y-6">
          <Card className={quietCard}>
            <CardHeader className={cardHeader}>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Personal information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5 p-5">
              <div className="flex justify-center">
                <Avatar className="h-32 w-32 rounded-lg border border-[color:var(--sa-hairline)]">
                  <AvatarImage src={profile.avatar_url} className="rounded-lg object-cover" />
                  <AvatarFallback className="rounded-lg bg-[color:var(--sa-raised)] text-4xl font-normal text-[color:var(--sa-text-3)]">
                    {profile.full_name.charAt(0)}
                  </AvatarFallback>
                </Avatar>
              </div>

              <div className="divide-y divide-[color:var(--sa-hairline)] border-t border-[color:var(--sa-hairline)] pt-1">
                <DetailBlock label="Email" icon={Mail} value={profile.email || 'No email provided'} valueClassName="truncate" />
                <DetailBlock label="Phone" icon={Phone} value={profile.phone_number || 'No phone number'} />
                <DetailBlock label="Address" icon={MapPin} value={profile.address || 'No address provided'} />
                <DetailBlock
                  label="Date of birth"
                  icon={Calendar}
                  value={profile.date_of_birth ? new Date(profile.date_of_birth).toLocaleDateString() : 'Not set'}
                  valueClassName="tabular-nums"
                />
              </div>

              <div className="border-t border-[color:var(--sa-hairline)] pt-4">
                <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Demographics and housing</h4>
                <div className="mt-1 divide-y divide-[color:var(--sa-hairline)]">
                  <DetailBlock label="Gender" icon={User} value={profile.gender || 'Not set'} />
                  <DetailBlock label="Marital status" icon={Heart} value={profile.marital_status || 'Not set'} />
                  {profile.marital_status === 'Married' && (
                    <DetailBlock label="Living with spouse" value={profile.living_with_spouse ? 'Yes' : 'No'} />
                  )}
                  <DetailBlock label="Disability" icon={Shield} value={profile.disability_status || 'None'} />
                  <DetailBlock label="Housing" icon={Home} value={profile.housing_status || 'Not set'} />
                  <DetailBlock label="School accommodation" icon={Home} value={profile.accommodation_provided || 'Not set'} />
                  <DetailBlock label="Location type" icon={MapPin} value={profile.location_type || 'Not set'} />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className={quietCard}>
            <CardHeader className={cardHeader}>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Qualifications</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {profile.qualifications && profile.qualifications.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {profile.qualifications.map((qual, i) => (
                    <span key={i} className={chip}>
                      <GraduationCap className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      {qual}
                    </span>
                  ))}
                </div>
              ) : (
                <p className={caption}>No qualifications listed.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column - Tabs */}
        <div className="md:col-span-2">
          <Tabs defaultValue="overview" className="w-full">
            <TabsList className="grid h-10 w-full grid-cols-3 rounded-lg bg-[color:var(--sa-raised)] p-1">
              <TabsTrigger
                value="overview"
                className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
              >
                Overview and classes
              </TabsTrigger>
              <TabsTrigger
                value="subjects"
                className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
              >
                Subjects and responsibilities
              </TabsTrigger>
              <TabsTrigger
                value="professional"
                className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
              >
                Professional history
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview" className="mt-6 space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Total involved classes</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                      {profile.totalClassesCount ?? classes.length}
                    </p>
                    <p className="mt-1.5 text-xs text-[color:var(--sa-text-3)]">All assigned classes</p>
                  </CardContent>
                </Card>
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Subjects taught</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                      {teachingAssignments?.length || 0}
                    </p>
                    <p className="mt-1.5 text-xs text-[color:var(--sa-text-3)]">Active teaching roles</p>
                  </CardContent>
                </Card>
              </div>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Class teacher responsibilities</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                    Classes where this teacher is the assigned class teacher
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5">
                  {classes.length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow className={headRowClass}>
                          <TableHead className={th}>Class name</TableHead>
                          <TableHead className={cn(th, "text-right")}>Capacity</TableHead>
                          <TableHead className={cn(th, "text-right")}>Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {classes.map((cls) => (
                          <TableRow key={cls.id} className={rowClass}>
                            <TableCell className={cn(td, "font-medium")}>{cls.name}</TableCell>
                            <TableCell className={cn(td, "text-right tabular-nums")}>{cls.capacity}</TableCell>
                            <TableCell className={cn(td, "text-right")}>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => navigate('../academics')}
                                className="h-8 text-xs font-medium text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
                              >
                                View class
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className={emptyState}>
                      No classes assigned as class teacher.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Subjects Tab */}
            <TabsContent value="subjects" className="mt-6 space-y-6">
              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Subject specializations</CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  {profile.subjects && profile.subjects.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {profile.subjects.map((subject, i) => (
                        <span key={i} className={chip}>
                          <BookOpen className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                          {subject}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className={caption}>No subjects listed.</p>
                  )}
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Teaching assignments</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                    Specific classes and subjects this teacher is assigned to
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5">
                  {teachingAssignments && teachingAssignments.length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow className={headRowClass}>
                          <TableHead className={th}>Class</TableHead>
                          <TableHead className={th}>Subject</TableHead>
                          <TableHead className={th}>Code</TableHead>
                          <TableHead className={th}>Department</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {teachingAssignments.map((assignment) => (
                          <TableRow key={assignment.id} className={rowClass}>
                            <TableCell className={cn(td, "font-medium")}>{assignment.classes?.name}</TableCell>
                            <TableCell className={td}>{assignment.subjects?.name}</TableCell>
                            <TableCell className={td}>
                              <span className={cn(chip, "font-mono")}>{assignment.subjects?.code}</span>
                            </TableCell>
                            <TableCell className={td}>{assignment.subjects?.department}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className={emptyState}>
                      No specific class teaching assignments found.
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Head of department or subject head</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                    Subjects where this teacher is the designated head
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5">
                  {headOfSubjects.length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow className={headRowClass}>
                          <TableHead className={th}>Subject name</TableHead>
                          <TableHead className={th}>Code</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {headOfSubjects.map((subject) => (
                          <TableRow key={subject.id} className={rowClass}>
                            <TableCell className={cn(td, "font-medium")}>{subject.name}</TableCell>
                            <TableCell className={cn(td, "font-mono tabular-nums")}>{subject.code}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className={emptyState}>
                      No subject leadership roles assigned.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Professional Tab */}
            <TabsContent value="professional" className="mt-6 space-y-6">
              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                    <GraduationCap className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    Qualifications
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  {profile.qualifications && profile.qualifications.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {profile.qualifications.map((qual, i) => (
                        <div key={i} className="flex items-center gap-2.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                          <GraduationCap className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                          <span className="text-sm font-medium text-[color:var(--sa-text)]">{qual}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={caption}>No qualifications listed.</p>
                  )}
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                    <GraduationCap className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    Academic and government analytics details
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className={caption}>Highest qualification</p>
                      <p className="mt-1 text-sm font-medium text-[color:var(--sa-text)]">{profile.highest_qualification || 'Not set'}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className={caption}>Field of study</p>
                      <p className="mt-1 text-sm font-medium text-[color:var(--sa-text)]">{profile.field_of_study || 'Not set'}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className={caption}>Institution</p>
                      <p className="mt-1 text-sm font-medium text-[color:var(--sa-text)]">{profile.institution_name || 'Not set'}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className={caption}>Completion year</p>
                      <p className="mt-1 text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{profile.completion_year || 'Not set'}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 md:col-span-2">
                      <p className={caption}>Current role</p>
                      <p className="mt-1 text-sm font-medium text-[color:var(--sa-text)]">{profile.current_role || 'Not set'}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                    <Briefcase className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    Work history
                  </CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                    Previous professional experience and roles
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5">
                  {profile.work_history && profile.work_history.length > 0 ? (
                    <div className="divide-y divide-[color:var(--sa-hairline)]">
                      {profile.work_history.map((work, i) => (
                        <div key={i} className="py-4 first:pt-0 last:pb-0">
                          <div className="flex flex-col gap-1 md:flex-row md:items-start md:justify-between">
                            <div>
                              <h4 className="text-sm font-medium text-[color:var(--sa-text)]">{work.position}</h4>
                              <p className="text-sm text-[color:var(--sa-text-2)]">{work.employer}</p>
                            </div>
                            <span className={cn(chip, "w-fit tabular-nums")}>
                              <Clock className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                              {work.startDate} — {work.endDate || 'Present'}
                            </span>
                          </div>
                          {work.description && (
                            <p className="mt-2 text-sm leading-relaxed text-[color:var(--sa-text-2)]">
                              {work.description}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className={emptyState}>
                      <Briefcase className="mx-auto mb-3 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      <p>No work history entries found.</p>
                      <Button
                        variant="link"
                        size="sm"
                        className="mt-1 h-8 text-xs font-medium text-[color:var(--sa-accent-text)]"
                        onClick={() => setViewMode('edit')}
                      >
                        Add first experience
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Continuous Professional Development (CPD) */}
              <Card className={quietCard}>
                <CardHeader className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] p-5 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                      <GraduationCap className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      Continuous professional development (CPD)
                    </CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                      Training courses, workshops and certifications logged for this teacher
                    </CardDescription>
                  </div>
                  <Button size="sm" onClick={() => setIsAddCpdOpen(true)} className="h-8 shrink-0 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease">
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                    Log training
                  </Button>
                </CardHeader>
                <CardContent className="p-5">
                  {teacher.cpdRecords && teacher.cpdRecords.length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow className={headRowClass}>
                          <TableHead className={th}>Course name</TableHead>
                          <TableHead className={th}>Provider</TableHead>
                          <TableHead className={th}>Category</TableHead>
                          <TableHead className={cn(th, "text-right")}>Hours</TableHead>
                          <TableHead className={th}>Completion date</TableHead>
                          <TableHead className={cn(th, "text-right")}>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {teacher.cpdRecords.map((cpd) => (
                          <TableRow key={cpd.id} className={rowClass}>
                            <TableCell className={cn(td, "font-medium")}>{cpd.course_name}</TableCell>
                            <TableCell className={td}>{cpd.provider}</TableCell>
                            <TableCell className={td}>
                              <span className={chip}>{cpd.category}</span>
                            </TableCell>
                            <TableCell className={cn(td, "text-right tabular-nums")}>{cpd.hours} hrs</TableCell>
                            <TableCell className={cn(td, "tabular-nums")}>{new Date(cpd.completion_date).toLocaleDateString()}</TableCell>
                            <TableCell className={cn(td, "text-right")}>
                              <Button
                                variant="ghost"
                                size="icon"
                                className={ghostIconBtn}
                                onClick={() => handleDeleteCpd(cpd.id)}
                              >
                                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className={emptyState}>
                      No CPD records found for this teacher.
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Career progression & Internal Roles */}
              <Card className={quietCard}>
                <CardHeader className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] p-5 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                      <Briefcase className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      Career progression and internal roles
                    </CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                      Timeline of official roles, promotions, transfers and demotions
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => setIsAddCareerOpen(true)}
                    disabled={!hasPromotionAuth()}
                    title={!hasPromotionAuth() ? "Only headteacher or deputy headteacher can log career events" : ""}
                    className="h-8 shrink-0 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                    Log career event
                  </Button>
                </CardHeader>
                <CardContent className="p-5">
                  {teacher.careerHistory && teacher.careerHistory.length > 0 ? (
                    <div className="divide-y divide-[color:var(--sa-hairline)]">
                      {teacher.careerHistory.map((career, i) => (
                        <div key={i} className="py-4 first:pt-0 last:pb-0">
                          <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-medium text-[color:var(--sa-text)]">{career.new_role}</h4>
                                <span className="inline-flex items-center gap-1.5 text-xs text-[color:var(--sa-text-2)]">
                                  <span
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      career.type === 'Promotion' ? "bg-[color:var(--sa-positive)]" :
                                      career.type === 'Transfer' ? "bg-[color:var(--sa-accent)]" : "bg-[color:var(--sa-text-3)]"
                                    )}
                                  />
                                  {career.type}
                                </span>
                              </div>
                              {career.previous_role && (
                                <p className="mt-0.5 text-sm text-[color:var(--sa-text-3)]">Previous role: {career.previous_role}</p>
                              )}
                              {career.notes && (
                                <p className="mt-2 text-sm leading-relaxed text-[color:var(--sa-text-2)]">{career.notes}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={cn(chip, "w-fit tabular-nums")}>
                                <Clock className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                {new Date(career.change_date).toLocaleDateString()}
                              </span>
                              {hasPromotionAuth() && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className={cn(ghostIconBtn, "h-8 w-8")}
                                  onClick={() => handleDeleteCareer(career.id)}
                                >
                                  <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className={emptyState}>
                      No career progression records found.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Full Screen Edit View */}
      {viewMode === 'edit' && (
        <Card className={cn(quietCard, "mt-8")}>
          <CardHeader className={cardHeader}>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Edit teacher profile</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
              Update the professional and personal details of this teacher.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <form onSubmit={handleProfileUpdate} className="space-y-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="firstName" className={fieldLabel}>First name</Label>
                  <Input id="firstName" name="firstName" value={profileForm.firstName} onChange={handleInputChange} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName" className={fieldLabel}>Last name</Label>
                  <Input id="lastName" name="lastName" value={profileForm.lastName} onChange={handleInputChange} required />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="email" className={fieldLabel}>Email</Label>
                  <Input id="email" name="email" type="email" value={profileForm.email} onChange={handleInputChange} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="username" className={fieldLabel}>Username</Label>
                  <Input id="username" name="username" type="text" value={profileForm.username} onChange={handleInputChange} />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="phone_number" className={fieldLabel}>Phone number</Label>
                  <Input id="phone_number" name="phone_number" value={profileForm.phone_number} onChange={handleInputChange} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="gender" className={fieldLabel}>Gender</Label>
                  <Select
                    name="gender"
                    value={profileForm.gender || ''}
                    onValueChange={(val) => handleSelectChange('gender', val)}
                  >
                    <SelectTrigger id="gender">
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Male">Male</SelectItem>
                      <SelectItem value="Female">Female</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="address" className={fieldLabel}>Address</Label>
                <Textarea id="address" name="address" value={profileForm.address} onChange={handleInputChange} className="min-h-[100px]" />
              </div>

              <div className="border-t border-[color:var(--sa-hairline)] pt-6">
                <h4 className="mb-4 text-sm font-medium text-[color:var(--sa-text)]">Demographics and disability</h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="marital_status" className={fieldLabel}>Marital status</Label>
                    <Select
                      name="marital_status"
                      value={profileForm.marital_status || ''}
                      onValueChange={(val) => handleSelectChange('marital_status', val)}
                    >
                      <SelectTrigger id="marital_status">
                        <SelectValue placeholder="Select marital status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Single">Single</SelectItem>
                        <SelectItem value="Married">Married</SelectItem>
                        <SelectItem value="Divorced">Divorced</SelectItem>
                        <SelectItem value="Widowed">Widowed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {profileForm.marital_status === 'Married' && (
                    <div className="mt-8 flex h-10 items-center justify-between rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3">
                      <Label htmlFor="living_with_spouse" className={cn(fieldLabel, "cursor-pointer")}>Living with spouse</Label>
                      <Switch
                        id="living_with_spouse"
                        checked={profileForm.living_with_spouse || false}
                        onCheckedChange={(checked) => setProfileForm((prev: any) => ({ ...prev, living_with_spouse: checked }))}
                      />
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="disability_status" className={fieldLabel}>Disability status</Label>
                    <Select
                      name="disability_status"
                      value={profileForm.disability_status || ''}
                      onValueChange={(val) => handleSelectChange('disability_status', val)}
                    >
                      <SelectTrigger id="disability_status">
                        <SelectValue placeholder="Select disability status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="None">None</SelectItem>
                        <SelectItem value="Visual">Visual</SelectItem>
                        <SelectItem value="Hearing">Hearing</SelectItem>
                        <SelectItem value="Physical">Physical</SelectItem>
                        <SelectItem value="Cognitive">Cognitive</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="location_type" className={fieldLabel}>Location type</Label>
                    <Select
                      name="location_type"
                      value={profileForm.location_type || ''}
                      onValueChange={(val) => handleSelectChange('location_type', val)}
                    >
                      <SelectTrigger id="location_type">
                        <SelectValue placeholder="Select location type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Rural">Rural</SelectItem>
                        <SelectItem value="Urban">Urban</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="border-t border-[color:var(--sa-hairline)] pt-6">
                <h4 className="mb-4 text-sm font-medium text-[color:var(--sa-text)]">Housing and accommodation</h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="housing_status" className={fieldLabel}>Housing status</Label>
                    <Select
                      name="housing_status"
                      value={profileForm.housing_status || ''}
                      onValueChange={(val) => handleSelectChange('housing_status', val)}
                    >
                      <SelectTrigger id="housing_status">
                        <SelectValue placeholder="Select housing status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Government House">Government House</SelectItem>
                        <SelectItem value="Private Rental">Private Rental</SelectItem>
                        <SelectItem value="Own Home">Own Home</SelectItem>
                        <SelectItem value="Unknown">Unknown</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="accommodation_provided" className={fieldLabel}>Accommodation provided by school</Label>
                    <Select
                      name="accommodation_provided"
                      value={profileForm.accommodation_provided || ''}
                      onValueChange={(val) => handleSelectChange('accommodation_provided', val)}
                    >
                      <SelectTrigger id="accommodation_provided">
                        <SelectValue placeholder="Select option" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Yes">Yes</SelectItem>
                        <SelectItem value="No">No</SelectItem>
                        <SelectItem value="Partially">Partially</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="border-t border-[color:var(--sa-hairline)] pt-6">
                <h4 className="mb-4 text-sm font-medium text-[color:var(--sa-text)]">Government analytics and education</h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="highest_qualification" className={fieldLabel}>Highest qualification</Label>
                    <Select
                      name="highest_qualification"
                      value={profileForm.highest_qualification || ''}
                      onValueChange={(val) => handleSelectChange('highest_qualification', val)}
                    >
                      <SelectTrigger id="highest_qualification">
                        <SelectValue placeholder="Select qualification" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Certificate">Certificate</SelectItem>
                        <SelectItem value="Diploma">Diploma</SelectItem>
                        <SelectItem value="Bachelor's Degree">Bachelor's Degree</SelectItem>
                        <SelectItem value="Master's Degree">Master's Degree</SelectItem>
                        <SelectItem value="PhD">PhD</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="field_of_study" className={fieldLabel}>Field of study</Label>
                    <Input
                      id="field_of_study"
                      name="field_of_study"
                      placeholder="e.g. Mathematics, Education"
                      value={profileForm.field_of_study || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="institution_name" className={fieldLabel}>Institution name</Label>
                    <Input
                      id="institution_name"
                      name="institution_name"
                      placeholder="e.g. University of Zambia"
                      value={profileForm.institution_name || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="completion_year" className={fieldLabel}>Completion year</Label>
                    <Input
                      id="completion_year"
                      name="completion_year"
                      type="number"
                      placeholder="e.g. 2018"
                      value={profileForm.completion_year || ''}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="current_role" className={fieldLabel}>Current role</Label>
                      {!hasPromotionAuth() && (
                        <span className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-4 w-4" strokeWidth={1.5} /> Headteacher or deputy only
                        </span>
                      )}
                    </div>
                    <Input
                      id="current_role"
                      name="current_role"
                      placeholder="e.g. Senior teacher, head of science"
                      value={profileForm.current_role || ''}
                      onChange={handleInputChange}
                      disabled={!hasPromotionAuth()}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="department" className={fieldLabel}>Department</Label>
                  <div className="flex gap-2">
                    <Select name="department" value={profileForm.department} onValueChange={(val) => handleSelectChange('department', val)}>
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Select department" />
                      </SelectTrigger>
                      <SelectContent>
                        {departments.map((d: any) => (
                          <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      title="Create new department"
                      className={cn(outlineBtn, "h-10 w-10 shrink-0 px-0")}
                      onClick={async () => {
                        const name = window.prompt("Enter new department name:");
                        if (name && name.trim()) {
                          try {
                            const { data: { session } } = await supabase.auth.getSession();
                            const newDept = await syncFetch('/api/school/departments', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}`},
                              body: JSON.stringify({ name: name.trim() })
                            });
                            if (newDept.offline) {
                              toast({ title: "Offline Mode", description: "Department creation queued and will sync when online." });
                            } else {
                              setDepartments(prev => [...prev, newDept].sort((a,b) => a.name.localeCompare(b.name)));
                              setProfileForm((prev: any) => ({ ...prev, department: newDept.name }));
                              toast({ title: "Success", description: "Department created" });
                            }
                          } catch(e: any) {
                            toast({ title: "Error", description: "Failed to create department", variant: "destructive" });
                          }
                        }
                      }}
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="status" className={fieldLabel}>Status</Label>
                  <Select name="status" value={profileForm.status} onValueChange={(val) => handleSelectChange('status', val)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="On Leave">On Leave</SelectItem>
                      <SelectItem value="Terminated">Terminated</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="subjects" className={fieldLabel}>Subjects</Label>
                {availableSubjects.length > 0 ? (
                  <MultiSelect
                    options={availableSubjects}
                    selected={profileForm.subjects || []}
                    onChange={(selected) => setProfileForm((prev: any) => ({ ...prev, subjects: selected }))}
                    placeholder="Select subjects"
                  />
                ) : (
                  <div className="flex h-10 w-full items-center rounded-md border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 text-sm text-[color:var(--sa-text-3)]">
                    Loading allocation options...
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="qualifications" className={fieldLabel}>Qualifications (comma separated)</Label>
                <Textarea
                  id="qualifications"
                  name="qualifications"
                  value={profileForm.qualifications}
                  onChange={handleInputChange}
                  className="min-h-[100px]"
                  placeholder="e.g. B.Ed in Mathematics, M.A in Education"
                />
              </div>

              <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-medium text-[color:var(--sa-text)]">Work history</h3>
                    <p className="text-sm text-[color:var(--sa-text-3)]">Manage previous professional experience</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                    onClick={() => setProfileForm((prev: any) => ({
                      ...prev,
                      work_history: [
                        ...(prev.work_history || []),
                        { id: crypto.randomUUID(), position: '', employer: '', startDate: '', endDate: '', description: '' }
                      ]
                    }))}
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                    Add experience
                  </Button>
                </div>

                <div className="space-y-4">
                  {(profileForm.work_history || []).map((work: any, index: number) => (
                    <div key={work.id} className="space-y-4 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className={chip}>Experience entry #{index + 1}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className={cn(ghostIconBtn, "hover:bg-[color:var(--sa-card)]")}
                          onClick={() => setProfileForm((prev: any) => ({
                            ...prev,
                            work_history: prev.work_history.filter((w: any) => w.id !== work.id)
                          }))}
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Position</Label>
                          <Input
                            placeholder="e.g. Senior teacher"
                            value={work.position}
                            onChange={(e) => {
                              const newHistory = [...profileForm.work_history];
                              newHistory[index].position = e.target.value;
                              setProfileForm((prev: any) => ({ ...prev, work_history: newHistory }));
                            }}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Employer</Label>
                          <Input
                            placeholder="e.g. Hillcrest School"
                            value={work.employer}
                            onChange={(e) => {
                              const newHistory = [...profileForm.work_history];
                              newHistory[index].employer = e.target.value;
                              setProfileForm((prev: any) => ({ ...prev, work_history: newHistory }));
                            }}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Start date</Label>
                          <Input
                            placeholder="e.g. Jan 2020"
                            value={work.startDate}
                            onChange={(e) => {
                              const newHistory = [...profileForm.work_history];
                              newHistory[index].startDate = e.target.value;
                              setProfileForm((prev: any) => ({ ...prev, work_history: newHistory }));
                            }}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>End date</Label>
                          <Input
                            placeholder="e.g. Present or Dec 2023"
                            value={work.endDate}
                            onChange={(e) => {
                              const newHistory = [...profileForm.work_history];
                              newHistory[index].endDate = e.target.value;
                              setProfileForm((prev: any) => ({ ...prev, work_history: newHistory }));
                            }}
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className={fieldLabel}>Description or key responsibilities</Label>
                        <Textarea
                          placeholder="Briefly describe the role and achievements"
                          className="min-h-[100px]"
                          value={work.description}
                          onChange={(e) => {
                            const newHistory = [...profileForm.work_history];
                            newHistory[index].description = e.target.value;
                            setProfileForm((prev: any) => ({ ...prev, work_history: newHistory }));
                          }}
                        />
                      </div>
                    </div>
                  ))}
                  {(!profileForm.work_history || profileForm.work_history.length === 0) && (
                    <div className={emptyState}>
                      <Briefcase className="mx-auto mb-3 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      <p>No work history entries added yet.</p>
                      <Button
                        type="button"
                        variant="link"
                        className="mt-1 h-8 text-xs font-medium text-[color:var(--sa-accent-text)]"
                        onClick={() => setProfileForm((prev: any) => ({
                          ...prev,
                          work_history: [
                            { id: crypto.randomUUID(), position: '', employer: '', startDate: '', endDate: '', description: '' }
                          ]
                        }))}
                      >
                        Click to add first experience
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-[color:var(--sa-hairline)] pt-6">
                <Button type="button" variant="outline" onClick={() => setViewMode('view')} className={outlineBtn}>Cancel</Button>
                <SubmitButton loading={isFormSaving} loadingText="Saving..." className={cn(primaryBtn, "px-4")}>
                  Save changes
                </SubmitButton>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
      {/* Log CPD Dialog */}
      <Dialog open={isAddCpdOpen} onOpenChange={setIsAddCpdOpen}>
        <DialogContent className={cn(quietDialog, "sm:max-w-[500px]")}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Log CPD training record</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddCpd} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="course_name" className={fieldLabel}>Course or workshop name</Label>
              <Input
                id="course_name"
                value={cpdForm.course_name}
                onChange={(e) => setCpdForm(prev => ({ ...prev, course_name: e.target.value }))}
                placeholder="e.g. Modern pedagogical strategies"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="provider" className={fieldLabel}>Provider or facilitator</Label>
              <Input
                id="provider"
                value={cpdForm.provider}
                onChange={(e) => setCpdForm(prev => ({ ...prev, provider: e.target.value }))}
                placeholder="e.g. Ministry of Education"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="category" className={fieldLabel}>Category</Label>
                <Select
                  value={cpdForm.category}
                  onValueChange={(val) => setCpdForm(prev => ({ ...prev, category: val }))}
                >
                  <SelectTrigger id="category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Pedagogy">Pedagogy</SelectItem>
                    <SelectItem value="Subject Matter">Subject Matter</SelectItem>
                    <SelectItem value="Leadership">Leadership</SelectItem>
                    <SelectItem value="ICT">ICT</SelectItem>
                    <SelectItem value="Special Needs">Special Needs</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="hours" className={fieldLabel}>Training hours</Label>
                <Input
                  id="hours"
                  type="number"
                  value={cpdForm.hours}
                  onChange={(e) => setCpdForm(prev => ({ ...prev, hours: e.target.value }))}
                  placeholder="e.g. 10"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="completion_date" className={fieldLabel}>Completion date</Label>
              <Input
                id="completion_date"
                type="date"
                value={cpdForm.completion_date}
                onChange={(e) => setCpdForm(prev => ({ ...prev, completion_date: e.target.value }))}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="certificate_url" className={fieldLabel}>Certificate link (optional)</Label>
              <Input
                id="certificate_url"
                value={cpdForm.certificate_url}
                onChange={(e) => setCpdForm(prev => ({ ...prev, certificate_url: e.target.value }))}
                placeholder="https://example.com/certificate.pdf"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 sm:gap-0">
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsAddCpdOpen(false)}>Cancel</Button>
              <SubmitButton className={primaryBtn} loading={isCpdSubmitting} loadingText="Saving...">Log training</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Log Career progression Dialog */}
      <Dialog open={isAddCareerOpen} onOpenChange={setIsAddCareerOpen}>
        <DialogContent className={cn(quietDialog, "sm:max-w-[500px]")}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Log career progression event</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddCareer} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="previous_role" className={fieldLabel}>Previous role or position</Label>
                <Input
                  id="previous_role"
                  value={careerForm.previous_role}
                  onChange={(e) => setCareerForm(prev => ({ ...prev, previous_role: e.target.value }))}
                  placeholder="e.g. Junior teacher"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="new_role" className={fieldLabel}>New role or position</Label>
                <Input
                  id="new_role"
                  value={careerForm.new_role}
                  onChange={(e) => setCareerForm(prev => ({ ...prev, new_role: e.target.value }))}
                  placeholder="e.g. Senior teacher"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="type" className={fieldLabel}>Event type</Label>
                <Select
                  value={careerForm.type}
                  onValueChange={(val) => setCareerForm(prev => ({ ...prev, type: val }))}
                >
                  <SelectTrigger id="type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Promotion">Promotion</SelectItem>
                    <SelectItem value="Demotion">Demotion</SelectItem>
                    <SelectItem value="Transfer">Transfer</SelectItem>
                    <SelectItem value="Role Change">Role Change</SelectItem>
                    <SelectItem value="Onboarding">Onboarding</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="change_date" className={fieldLabel}>Effective date</Label>
                <Input
                  id="change_date"
                  type="date"
                  value={careerForm.change_date}
                  onChange={(e) => setCareerForm(prev => ({ ...prev, change_date: e.target.value }))}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes" className={fieldLabel}>Notes or observations</Label>
              <Textarea
                id="notes"
                value={careerForm.notes}
                onChange={(e) => setCareerForm(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Enter details about this career transition"
                className="min-h-[80px]"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 sm:gap-0">
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsAddCareerOpen(false)}>Cancel</Button>
              <SubmitButton className={primaryBtn} loading={isCareerSubmitting} loadingText="Saving...">Log career event</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
