import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Calendar,
  User,
  BookOpen,
  MoreHorizontal,
  Download,
  Edit,
  Plus,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle,
  AlertCircle,
  BrainCircuit,
  Lightbulb,
  Loader2
} from 'lucide-react';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from '@/lib/utils';

import ReportCardPreview from './ReportCardPreview';

interface StudentDetailsViewProps {
  studentId: string;
  onBack: () => void;
  userRole?: 'school_admin' | 'teacher' | 'student';
}

interface StudentDetails {
  profile: {
    id: string;
    full_name: string;
    email: string;
    phone_number: string;
    address: string;
    date_of_birth: string;
    gender: string;
    student_number: string;
    guardian_name: string;
    guardian_contact: string;
    avatar_url: string;
    className: string;
    academicYear: string;
    enrollment_status: string;
    fees_status: string;
    temp_password?: string;
    is_temp_password?: boolean;
  };
  academics: {
    enrollment: any;
    grades: Array<{
      id: string;
      subject_id: string;
      term: string;
      academic_year: string;
      grade: string;
      percentage: number;
      comments: string;
      subjects: {
        name: string;
        code: string;
        department: string;
      };
    }>;
    subjects: string[];
  };
  attendance: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    total: number;
    rate: number;
  };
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
const primaryBtnSm = "h-8 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const tabTrigger = "sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none";
const emptyState = "rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] py-8 text-center text-sm text-[color:var(--sa-text-3)]";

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

export default function StudentDetailsView({ studentId, onBack, userRole = 'school_admin' }: StudentDetailsViewProps) {
  const [student, setStudent] = useState<StudentDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const { toast } = useToast();

  // Dialog States
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [isGradeOpen, setIsGradeOpen] = useState(false);
  const [isAttendanceOpen, setIsAttendanceOpen] = useState(false);
  const [isReportCardOpen, setIsReportCardOpen] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState("Term 1");
  const [currentAcademicYear, setCurrentAcademicYear] = useState(new Date().getFullYear().toString());

  // Form States
  const [profileForm, setProfileForm] = useState<any>({});
  const [enrollForm, setEnrollForm] = useState({ classId: '', academicYear: '' });
  const [gradeForm, setGradeForm] = useState({ subjectId: '', term: '', academicYear: '', grade: '', percentage: '', comments: '' });
  const lastRoundingToastTime = React.useRef<number>(0);
  const [attendanceForm, setAttendanceForm] = useState({ date: new Date().toISOString().split('T')[0], status: 'present', remarks: '', term: '', academicYear: '' });
  const [isFinanceOpen, setIsFinanceOpen] = useState(false);
  const [isFormSaving, setIsFormSaving] = useState(false);
  const [financeForm, setFinanceForm] = useState({ status: 'Pending' });

  useEffect(() => {
    const fetchStudentDetails = async () => {
      setIsLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        const headers = { 'Authorization': `Bearer ${session.access_token}` };

        // Fetch settings first
        const settings = await syncFetch('/api/school/settings', { headers });
        let settingsObj = { academic_year: new Date().getFullYear().toString(), current_term: 'Term 1' };

        if (settings) {
            settingsObj = {
                academic_year: settings.academic_year || settingsObj.academic_year,
                current_term: settings.current_term || settingsObj.current_term
            };
        }

        setSelectedTerm(settingsObj.current_term);
        setCurrentAcademicYear(settingsObj.academic_year);
        setEnrollForm(prev => ({ ...prev, academicYear: settingsObj.academic_year }));
        setGradeForm(prev => ({ ...prev, term: settingsObj.current_term, academicYear: settingsObj.academic_year }));
        setAttendanceForm(prev => ({ ...prev, term: settingsObj.current_term, academicYear: settingsObj.academic_year }));

        const [studentData, classesData, subjectsData] = await Promise.all([
          syncFetch(`/api/school/students/${studentId}/details`, { headers }),
          syncFetch('/api/school/classes', { headers }),
          syncFetch('/api/school/subjects', { headers })
        ]);

        if (!studentData) throw new Error('Failed to fetch student details');

        setStudent(studentData);

        // Initialize profile form
        setProfileForm({
          firstName: studentData.profile.full_name.split(' ')[0],
          lastName: studentData.profile.full_name.split(' ').slice(1).join(' '),
          email: studentData.profile.email,
          phone_number: studentData.profile.phone_number,
          address: studentData.profile.address,
          date_of_birth: studentData.profile.date_of_birth,
          gender: studentData.profile.gender,
          guardian: studentData.profile.guardian_name,
          guardian_contact: studentData.profile.guardian_contact,
          status: studentData.profile.enrollment_status,
          fees: studentData.profile.fees_status
        });

        if (classesData) {
          setClasses(classesData?.data || classesData);
        }
        if (subjectsData) setSubjects(subjectsData);

      } catch (error: any) {
        console.error('Error fetching data:', error);
        toast({
          title: "Error",
          description: "Failed to load student data.",
          variant: "destructive"
        });
      } finally {
        setIsLoading(false);
      }
    };

    if (studentId) {
      fetchStudentDetails();
    }
  }, [studentId, toast]);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/students/${student.profile.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(profileForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Profile update queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "Profile updated successfully" });
        window.location.reload();
      }
      setIsEditProfileOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/students/${studentId}/enroll`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(enrollForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Enrollment updated offline." });
      } else {
        toast({ title: "Success", description: "Enrollment updated successfully" });
      }
      setIsEnrollOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleAddGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/students/${studentId}/grades`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ ...gradeForm, percentage: gradeForm.percentage ? Math.round(parseFloat(gradeForm.percentage)) : 0 })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grade submission queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "Grade added successfully" });
      }
      setIsGradeOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleAddAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/students/${studentId}/attendance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(attendanceForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Attendance recorded offline." });
      } else {
        toast({ title: "Success", description: "Attendance recorded successfully" });
      }
      setIsAttendanceOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleFinanceUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/students/${studentId}/finance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(financeForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Finance status update queued offline." });
      } else {
        toast({ title: "Success", description: "Finance status updated successfully" });
        window.location.reload();
      }
      setIsFinanceOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsFormSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  if (!student) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-4">
        <h3 className="text-xl font-medium text-[color:var(--sa-text)]">Student not found</h3>
        <Button onClick={onBack} className={primaryBtn}>Go back</Button>
      </div>
    );
  }

  const { profile, academics, attendance } = student;

  // Intelligent Analysis Logic
  const grades = academics.grades || [];
  const averagePercentage = grades.length > 0
    ? Math.round(grades.reduce((acc, g) => acc + (g.percentage || 0), 0) / grades.length)
    : 0;

  // Performance Trend
  const terms = Array.from(new Set(grades.map(g => g.term))).sort();
  const latestTerm = terms[terms.length - 1];
  const prevTerm = terms[terms.length - 2];

  const latestAvg = latestTerm ? Math.round(grades.filter(g => g.term === latestTerm).reduce((acc, g) => acc + (g.percentage || 0), 0) / grades.filter(g => g.term === latestTerm).length) : 0;
  const prevAvg = prevTerm ? Math.round(grades.filter(g => g.term === prevTerm).reduce((acc, g) => acc + (g.percentage || 0), 0) / grades.filter(g => g.term === prevTerm).length) : 0;

  const trendValue = prevAvg ? latestAvg - prevAvg : 0;
  const trend = trendValue > 0 ? 'Improving' : trendValue < 0 ? 'Declining' : 'Stable';

  // Strengths and Weaknesses
  const sortedGrades = [...grades].sort((a, b) => (b.percentage || 0) - (a.percentage || 0));
  const strengths = sortedGrades.filter(g => g.percentage >= 75).slice(0, 3);
  const weaknesses = sortedGrades.filter(g => g.percentage < 50).slice(0, 3);

  // Recommendations Logic
  const recommendations = [];
  if (attendance.rate < 85) {
    recommendations.push({
      type: 'Attendance',
      message: 'Improve attendance to ensure consistent learning. Missing classes impacts overall performance.',
      priority: 'High'
    });
  }
  if (weaknesses.length > 0) {
    recommendations.push({
      type: 'Academic',
      message: `Consider extra tutoring or practice in ${weaknesses.map(w => w.subjects?.name).join(', ')}.`,
      priority: 'Medium'
    });
  }
  if (trend === 'Declining') {
    recommendations.push({
      type: 'Performance',
      message: 'Recent grades show a downward trend. Schedule a meeting with parents to discuss academic support.',
      priority: 'High'
    });
  }
  if (strengths.length > 0 && averagePercentage > 80) {
    recommendations.push({
      type: 'Encouragement',
      message: 'Excellent overall performance. Encourage participation in advanced academic clubs or competitions.',
      priority: 'Low'
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      type: 'General',
      message: 'Maintain current study habits and continue participating actively in all subjects.',
      priority: 'Low'
    });
  }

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
              <span className={cn(chip, "tabular-nums")}>{profile.student_number || 'No ID'}</span>
              <span className="text-[color:var(--sa-text-3)]">·</span>
              <span>{profile.className}</span>
              <span className="text-[color:var(--sa-text-3)]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    profile.enrollment_status === 'Active' ? "bg-[color:var(--sa-positive)]" :
                    profile.enrollment_status === 'Suspended' ? "bg-amber-500" :
                    profile.enrollment_status === 'Alumni' || profile.enrollment_status === 'Graduated' ? "bg-[color:var(--sa-accent)]" : "bg-[color:var(--sa-text-3)]"
                  )}
                />
                {profile.enrollment_status === 'Graduated' ? 'Alumni' : (profile.enrollment_status || 'Unknown')}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {userRole !== 'student' && (
            <Button variant="outline" onClick={() => setIsEditProfileOpen(true)} className={outlineBtn}>
              <Edit className="h-4 w-4" strokeWidth={1.5} />
              Edit profile
            </Button>
          )}
          <Button variant="outline" onClick={() => setIsReportCardOpen(true)} className={outlineBtn}>
            <Download className="h-4 w-4" strokeWidth={1.5} />
            View report card
          </Button>
          <Button variant="outline" size="icon" onClick={() => {
            if (profile.temp_password) {
              navigator.clipboard.writeText(profile.temp_password);
              toast({ title: "Copied", description: "Password copied to clipboard" });
            }
          }} title="Copy temp password" className={cn(outlineBtn, "w-9 px-0")}>
            <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} />
          </Button>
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
                <DetailBlock label="Gender" icon={User} value={profile.gender || 'Not specified'} />
              </div>

              {profile.is_temp_password && profile.temp_password && (
                <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Temporary password</p>
                      <p className="truncate font-mono text-sm font-medium text-[color:var(--sa-text)]">{profile.temp_password}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-card)] hover:text-[color:var(--sa-positive)] sa-ease"
                      onClick={() => {
                        navigator.clipboard.writeText(profile.temp_password!);
                        toast({ title: "Copied", description: "Password copied to clipboard" });
                      }}
                    >
                      <CheckCircle className="h-4 w-4" strokeWidth={1.5} />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className={quietCard}>
            <CardHeader className={cardHeader}>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Guardian details</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <div className="divide-y divide-[color:var(--sa-hairline)]">
                <div className="space-y-1 pb-3">
                  <p className={caption}>Name</p>
                  <p className="text-sm text-[color:var(--sa-text)]">{profile.guardian_name || 'Not listed'}</p>
                </div>
                <div className="space-y-1 pt-3">
                  <p className={caption}>Contact</p>
                  <p className="text-sm tabular-nums text-[color:var(--sa-text)]">{profile.guardian_contact || 'Not listed'}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column - Tabs */}
        <div className="md:col-span-2">
          <Tabs defaultValue="academics" className="w-full">
            <TabsList className="grid h-10 w-full grid-cols-4 rounded-lg bg-[color:var(--sa-raised)] p-1">
              <TabsTrigger value="academics" className={tabTrigger}>Academics</TabsTrigger>
              <TabsTrigger value="attendance" className={tabTrigger}>Attendance</TabsTrigger>
              <TabsTrigger value="finance" className={tabTrigger}>Finance</TabsTrigger>
              <TabsTrigger value="analysis" className={cn(tabTrigger, "flex items-center gap-1.5")}>
                <BrainCircuit className="h-4 w-4" strokeWidth={1.5} />
                Analysis
              </TabsTrigger>
            </TabsList>

            {/* Academics Tab */}
            <TabsContent value="academics" className="mt-6 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Current class</p>
                      {userRole !== 'student' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setIsEnrollOpen(true)}
                          className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
                        >
                          <Edit className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                      )}
                    </div>
                    <p className="mt-2 text-2xl font-medium leading-none text-[color:var(--sa-text)]">{profile.className}</p>
                    <p className="mt-1.5 text-xs tabular-nums text-[color:var(--sa-text-3)]">Academic year {profile.academicYear}</p>
                  </CardContent>
                </Card>
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Subjects taken</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{academics.subjects.length}</p>
                    <p className="mt-1.5 text-xs text-[color:var(--sa-text-3)]">Active subjects</p>
                  </CardContent>
                </Card>
              </div>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Subjects and performance</CardTitle>
                    <Button size="sm" onClick={() => setIsGradeOpen(true)} className={primaryBtnSm}>
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                      Add grade
                    </Button>
                  </div>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Recent grades and subjects</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 p-5">
                  {academics.subjects.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {academics.subjects.map((subject, i) => (
                        <span key={i} className={chip}>
                          <BookOpen className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                          {subject}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className={caption}>No subjects assigned yet.</p>
                  )}

                  <div>
                    <h4 className="mb-3 text-sm font-medium text-[color:var(--sa-text)]">Recent grades</h4>
                    {academics.grades.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow className={headRowClass}>
                            <TableHead className={th}>Subject</TableHead>
                            <TableHead className={th}>Grade</TableHead>
                            <TableHead className={cn(th, "text-right")}>Score</TableHead>
                            <TableHead className={th}>Term</TableHead>
                            <TableHead className={cn(th, "text-right")}>Year</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {academics.grades.map((grade) => (
                            <TableRow key={grade.id} className={rowClass}>
                              <TableCell className={cn(td, "font-medium")}>{grade.subjects?.name || 'Unknown'}</TableCell>
                              <TableCell className={td}>
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                  <span
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      ['A', 'A+', 'D1', 'D2'].includes(grade.grade) ? "bg-[color:var(--sa-positive)]" :
                                      ['F', '9'].includes(grade.grade) ? "bg-[color:var(--sa-negative)]" : "bg-[color:var(--sa-text-3)]"
                                    )}
                                  />
                                  {grade.grade}
                                </span>
                              </TableCell>
                              <TableCell className={cn(td, "text-right tabular-nums")}>{grade.percentage}%</TableCell>
                              <TableCell className={td}>{grade.term}</TableCell>
                              <TableCell className={cn(td, "text-right tabular-nums")}>{grade.academic_year}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <div className={emptyState}>
                        No grades recorded yet.
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Attendance Tab */}
            <TabsContent value="attendance" className="mt-6 space-y-6">
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Attendance rate</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{attendance.rate}%</p>
                  </CardContent>
                </Card>
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Present</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-positive)]">{attendance.present}</p>
                  </CardContent>
                </Card>
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Absent</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-negative)]">{attendance.absent}</p>
                  </CardContent>
                </Card>
                <Card className={quietCard}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Late</p>
                    <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-amber-600 dark:text-amber-400">{attendance.late}</p>
                  </CardContent>
                </Card>
              </div>

              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Attendance history</CardTitle>
                    <Button size="sm" onClick={() => setIsAttendanceOpen(true)} className={primaryBtnSm}>
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                      Mark attendance
                    </Button>
                  </div>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Recent attendance records would appear here.</CardDescription>
                </CardHeader>
                <CardContent className="p-5">
                  <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                    <p className="text-sm text-[color:var(--sa-text-3)]">Detailed attendance history chart coming soon.</p>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Finance Tab */}
            <TabsContent value="finance" className="mt-6 space-y-6">
              <Card className={quietCard}>
                <CardHeader className={cardHeader}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Financial status</CardTitle>
                    {userRole === 'school_admin' && (
                      <Button size="sm" onClick={() => setIsFinanceOpen(true)} className={primaryBtnSm}>
                        <Edit className="h-4 w-4" strokeWidth={1.5} />
                        Update status
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 p-5">
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                    <span className="text-sm text-[color:var(--sa-text-2)]">Current status</span>
                    <span className="inline-flex items-center gap-2 text-sm font-medium text-[color:var(--sa-text)]">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          profile.fees_status === 'Paid' || profile.fees_status === 'Paid/Free Education' ? "bg-[color:var(--sa-positive)]" :
                          !profile.fees_status || profile.fees_status === 'Pending' ? "bg-amber-500" :
                          profile.fees_status === 'Partial' ? "bg-[color:var(--sa-accent)]" : "bg-[color:var(--sa-negative)]"
                        )}
                      />
                      {profile.fees_status || 'Pending'}
                    </span>
                  </div>
                  <p className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                    Detailed transaction history is not yet available.
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Analysis Tab */}
            <TabsContent value="analysis" className="mt-6 space-y-6">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <Card className={quietCard}>
                  <CardHeader className={cardHeader}>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                      <TrendingUp className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      Performance overview
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className={caption}>Overall average</p>
                        <p className="mt-1 text-4xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{averagePercentage}%</p>
                      </div>
                      <div className="text-right">
                        <p className={caption}>Trend</p>
                        <div
                          className={cn(
                            "mt-1 flex items-center justify-end gap-1.5 text-sm font-medium",
                            trend === 'Improving' ? "text-[color:var(--sa-positive)]" :
                            trend === 'Declining' ? "text-[color:var(--sa-negative)]" : "text-[color:var(--sa-text-2)]"
                          )}
                        >
                          {trend === 'Improving' ? <TrendingUp className="h-4 w-4" strokeWidth={1.5} /> :
                           trend === 'Declining' ? <TrendingDown className="h-4 w-4" strokeWidth={1.5} /> :
                           <Minus className="h-4 w-4" strokeWidth={1.5} />}
                          {trend}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <p className="mb-2 text-xs font-medium text-[color:var(--sa-text-3)]">Academic strengths</p>
                        <div className="flex flex-wrap gap-2">
                          {strengths.length > 0 ? strengths.map((s, i) => (
                            <span key={i} className={chip}>
                              <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                              <span className="tabular-nums">{s.subjects?.name} ({s.percentage}%)</span>
                            </span>
                          )) : <p className={caption}>None identified yet.</p>}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-medium text-[color:var(--sa-text-3)]">Needs improvement</p>
                        <div className="flex flex-wrap gap-2">
                          {weaknesses.length > 0 ? weaknesses.map((w, i) => (
                            <span key={i} className={chip}>
                              <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                              <span className="tabular-nums">{w.subjects?.name} ({w.percentage}%)</span>
                            </span>
                          )) : <p className={caption}>None identified yet.</p>}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className={quietCard}>
                  <CardHeader className={cardHeader}>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                      <Lightbulb className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      Smart recommendations
                    </CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                      AI-generated insights based on academic performance and attendance.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 p-5">
                    {recommendations.map((rec, i) => (
                      <div key={i} className="flex gap-3 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                        {rec.priority === 'High' ? (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                        ) : rec.priority === 'Medium' ? (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                        ) : (
                          <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                        )}
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-[color:var(--sa-text)]">{rec.type} advice</p>
                          <p className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">{rec.message}</p>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Edit Profile Dialog */}
      <Dialog open={isEditProfileOpen} onOpenChange={setIsEditProfileOpen}>
        <DialogContent className={cn(quietDialog, "max-h-[90vh] max-w-3xl overflow-y-auto")}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Edit student profile</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Update student personal and guardian information.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleProfileUpdate} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className={fieldLabel}>First name</Label>
                <Input value={profileForm.firstName || ''} onChange={e => setProfileForm({...profileForm, firstName: e.target.value})} required />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Last name</Label>
                <Input value={profileForm.lastName || ''} onChange={e => setProfileForm({...profileForm, lastName: e.target.value})} required />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Email</Label>
                <Input value={profileForm.email || ''} onChange={e => setProfileForm({...profileForm, email: e.target.value})} type="email" />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Phone</Label>
                <Input value={profileForm.phone_number || ''} onChange={e => setProfileForm({...profileForm, phone_number: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Date of birth</Label>
                <Input value={profileForm.date_of_birth || ''} onChange={e => setProfileForm({...profileForm, date_of_birth: e.target.value})} type="date" />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Gender</Label>
                <Select value={profileForm.gender} onValueChange={v => setProfileForm({...profileForm, gender: v})}>
                  <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label className={fieldLabel}>Address</Label>
                <Textarea value={profileForm.address || ''} onChange={e => setProfileForm({...profileForm, address: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Guardian name</Label>
                <Input value={profileForm.guardian || ''} onChange={e => setProfileForm({...profileForm, guardian: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Guardian contact</Label>
                <Input value={profileForm.guardian_contact || ''} onChange={e => setProfileForm({...profileForm, guardian_contact: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Status</Label>
                <Select value={profileForm.status || 'Active'} onValueChange={v => setProfileForm({...profileForm, status: v})}>
                  <SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Suspended">Suspended</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                    <SelectItem value="Leaver">Leaver</SelectItem>
                    <SelectItem value="Alumni">Alumni</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 self-end">
                <p className={caption}>Leaver marks a student who left before finishing. Alumni marks a graduate.</p>
              </div>
            </div>
            <DialogFooter className="gap-2">
              <SubmitButton className={primaryBtn} loading={isFormSaving} loadingText="Saving...">Save changes</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enroll Dialog */}
      <Dialog open={isEnrollOpen} onOpenChange={setIsEnrollOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Update enrollment</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEnroll} className="space-y-4">
            <div className="space-y-2">
              <Label className={fieldLabel}>Class</Label>
              <Select value={enrollForm.classId} onValueChange={v => setEnrollForm({...enrollForm, classId: v})}>
                <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>
                  {classes.map((cls: any) => (
                    <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Academic year</Label>
              <Input value={enrollForm.academicYear} onChange={e => setEnrollForm({...enrollForm, academicYear: e.target.value})} />
            </div>
            <DialogFooter className="gap-2">
              <SubmitButton className={primaryBtn} loading={isFormSaving} loadingText="Saving...">Update enrollment</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Grade Dialog */}
      <Dialog open={isGradeOpen} onOpenChange={setIsGradeOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Add grade</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddGrade} className="space-y-4">
            <div className="space-y-2">
              <Label className={fieldLabel}>Subject</Label>
              <Select value={gradeForm.subjectId} onValueChange={v => setGradeForm({...gradeForm, subjectId: v})}>
                <SelectTrigger><SelectValue placeholder="Select subject" /></SelectTrigger>
                <SelectContent>
                  {subjects.map((sub: any) => (
                    <SelectItem key={sub.id} value={sub.id}>{sub.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Grade (e.g. A, B)</Label>
                <Input value={gradeForm.grade} onChange={e => setGradeForm({...gradeForm, grade: e.target.value})} required />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Percentage</Label>
                <Input
                  type="number"
                  value={gradeForm.percentage}
                  onChange={e => {
                    const val = e.target.value;
                    const floatVal = parseFloat(val);
                    if (!isNaN(floatVal) && floatVal % 1 !== 0) {
                      const now = Date.now();
                      if (now - lastRoundingToastTime.current > 4000) {
                        toast({
                          title: "Mark Rounded",
                          description: "Decimal scores are automatically rounded to the nearest integer.",
                        });
                        lastRoundingToastTime.current = now;
                      }
                      setGradeForm({
                        ...gradeForm,
                        percentage: Math.round(floatVal).toString()
                      });
                    } else {
                      setGradeForm({ ...gradeForm, percentage: val });
                    }
                  }}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Term</Label>
                <Select value={gradeForm.term} onValueChange={v => setGradeForm({...gradeForm, term: v})}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Term 1">Term 1</SelectItem>
                    <SelectItem value="Term 2">Term 2</SelectItem>
                    <SelectItem value="Term 3">Term 3</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Year</Label>
                <Input value={gradeForm.academicYear} onChange={e => setGradeForm({...gradeForm, academicYear: e.target.value})} />
              </div>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Comments</Label>
              <Textarea value={gradeForm.comments} onChange={e => setGradeForm({...gradeForm, comments: e.target.value})} />
            </div>
            <DialogFooter className="gap-2">
              <SubmitButton className={primaryBtn} loading={isFormSaving} loadingText="Saving...">Save grade</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Attendance Dialog */}
      <Dialog open={isAttendanceOpen} onOpenChange={setIsAttendanceOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Mark attendance</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddAttendance} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Term (auto-set)</Label>
                <Input value={attendanceForm.term} readOnly className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text-3)]" />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Year (auto-set)</Label>
                <Input value={attendanceForm.academicYear} readOnly className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text-3)]" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Date</Label>
              <Input type="date" value={attendanceForm.date} onChange={e => setAttendanceForm({...attendanceForm, date: e.target.value})} required />
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Status</Label>
              <Select value={attendanceForm.status} onValueChange={v => setAttendanceForm({...attendanceForm, status: v})}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="present">Present</SelectItem>
                  <SelectItem value="absent">Absent</SelectItem>
                  <SelectItem value="late">Late</SelectItem>
                  <SelectItem value="excused">Excused</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Remarks</Label>
              <Textarea value={attendanceForm.remarks} onChange={e => setAttendanceForm({...attendanceForm, remarks: e.target.value})} />
            </div>
            <DialogFooter className="gap-2">
              <SubmitButton className={primaryBtn} loading={isFormSaving} loadingText="Saving...">Record attendance</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Finance Dialog */}
      <Dialog open={isFinanceOpen} onOpenChange={setIsFinanceOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Update finance status</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleFinanceUpdate} className="space-y-4">
            <div className="space-y-2">
              <Label className={fieldLabel}>Status</Label>
              <Select value={financeForm.status} onValueChange={v => setFinanceForm({...financeForm, status: v})}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Paid">Paid</SelectItem>
                  <SelectItem value="Pending">Pending</SelectItem>
                  <SelectItem value="Partial">Partial</SelectItem>
                  <SelectItem value="Overdue">Overdue</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter className="gap-2">
              <SubmitButton className={primaryBtn} loading={isFormSaving} loadingText="Saving...">Update status</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Report Card Dialog */}
      <Dialog open={isReportCardOpen} onOpenChange={setIsReportCardOpen}>
        <DialogContent className={cn(quietDialog, "max-h-[90vh] max-w-4xl overflow-y-auto")}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Report card preview</DialogTitle>
            <div className="flex gap-2">
              <Select value={currentAcademicYear} onValueChange={setCurrentAcademicYear}>
                <SelectTrigger className="h-9 w-[120px]">
                  <SelectValue placeholder="Year" />
                </SelectTrigger>
                <SelectContent>
                  {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(year => (
                    <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedTerm} onValueChange={setSelectedTerm}>
                <SelectTrigger className="h-9 w-[180px]">
                  <SelectValue placeholder="Select term" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Term 1">Term 1</SelectItem>
                  <SelectItem value="Term 2">Term 2</SelectItem>
                  <SelectItem value="Term 3">Term 3</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <ReportCardPreview
            studentId={studentId}
            term={selectedTerm}
            examType="End of Term"
            academicYear={currentAcademicYear}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
