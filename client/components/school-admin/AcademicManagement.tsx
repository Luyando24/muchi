
import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { standardizeSubjectName, standardizeClassName, standardizeDepartmentName } from '@shared/name-standardization';
import { getPromotionSeasonTargetYear } from '@shared/promotion-season';
import { Plus, Trash2, Edit, Save, Search, Settings, BookOpen, Calculator, CheckCircle2, AlertTriangle, Loader2, ClipboardList, Send, ArrowRightLeft, Download, Layers, Building, Calendar, Printer, FileSpreadsheet, Lock, ShieldAlert, GraduationCap, UserMinus, UserPlus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncFetch } from '@/lib/syncService';
import { getProfileSchoolId, schoolCacheKey, filterBySchoolId } from '@/lib/schoolScope';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import BulkAcademicImport from './BulkAcademicImport';
import { Combobox } from "@/components/ui/combobox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const cardTitle = "text-base font-medium text-[color:var(--sa-text)]";
const cardDescription = "text-sm text-[color:var(--sa-text-3)]";
const dialogTitle = "text-lg font-medium text-[color:var(--sa-text)]";
const dialogDescription = "text-sm text-[color:var(--sa-text-2)]";
const tableHeadClass = "h-9 text-xs font-medium text-[color:var(--sa-text-3)]";
const tableRowClass = "border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]/60";
const tabTriggerClass = "sa-ease flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none";
const primaryButtonClass = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineButtonClass = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease";
const smallOutlineButtonClass = "h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease";
const dangerSmallButtonClass = "h-8 border-[color:var(--sa-hairline)] text-xs font-medium text-[color:var(--sa-negative)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease";
const ghostIconButtonClass = "h-8 w-8 px-0 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const dangerIconButtonClass = "h-8 w-8 px-0 text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease";
const chipClass = "inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)]";
const quietEmptyState = "rounded-lg border border-dashed border-[color:var(--sa-hairline)] py-12 text-center text-sm text-[color:var(--sa-text-3)]";

interface Teacher {
  id: string;
  fullName: string;
  department: string;
}

interface Subject {
  id: string;
  name: string;
  department: string;
  headTeacherId: string | null;
  headTeacherName: string;
  code: string;
}

interface ClassSubjectAllocation {
  classSubjectId: string;
  teacherId: string | null;
  teacherName: string | null;
}

interface ClassSubjectSummary {
  id: string;
  name: string;
  department: string | null;
  code: string | null;
  allocations?: ClassSubjectAllocation[];
  teachers?: Array<{ id: string; name: string | null }>;
  classSubjectId?: string;
  teacherId?: string | null;
  teacherName?: string | null;
}

function getClassSubjectAllocations(subject: ClassSubjectSummary): ClassSubjectAllocation[] {
  if (subject.allocations?.length) return subject.allocations;
  if (!subject.classSubjectId) return [];

  return [{
    classSubjectId: subject.classSubjectId,
    teacherId: subject.teacherId ?? null,
    teacherName: subject.teacherName ?? null,
  }];
}

interface Class {
  id: string;
  name: string;
  level: string;
  room: string;
  capacity: number;
  enrolledCount?: number;
  classTeacherId: string | null;
  classTeacherName: string;
}

interface GradingScale {
  id: string;
  school_id: string;
  grade: string;
  min_percentage: number;
  max_percentage: number;
  description: string;
  section?: string;
}

interface GradingWeight {
  id: string;
  assessment_type: string;
  weight_percentage: number;
}

interface Department {
  id: string;
  name: string;
  head_of_department_id?: string | null;
  head_of_department?: {
    id: string;
    full_name: string;
  } | null;
}

import TimetableManagement from './TimetableManagement';
import ResultPrinter from './ResultPrinter';


// Helper function to auto-generate subject codes
const generateSubjectCode = (name: string) => {
  if (!name) return '';
  const cleanName = name.replace(/[^a-zA-Z0-9\s]/g, '').trim();
  const words = cleanName.split(/\s+/);
  if (words.length === 1) return words[0].substring(0, 3).toUpperCase();
  return words.map(w => w[0]).join('').substring(0, 3).toUpperCase();
};

const ACADEMIC_TAB_IDS = [
  'classes',
  'departments',
  'subjects',
  'allocations',
  'timetable',
  'grading-scales',
  'grading-weights',
  'promotions',
  'grade-calculation',
  'printer',
];

export default function AcademicManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = searchParams.get('tab');
    return tab && ACADEMIC_TAB_IDS.includes(tab) ? tab : 'classes';
  });

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && ACADEMIC_TAB_IDS.includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  const handleActiveTabChange = (tab: string) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    if (tab === 'classes') next.delete('tab');
    else next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [gradingScales, setGradingScales] = useState<GradingScale[]>([]);
  const [currentSchoolId, setCurrentSchoolId] = useState<string | null>(null);
  const [gradingWeights, setGradingWeights] = useState<GradingWeight[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [activeGradingTab, setActiveGradingTab] = useState('primary-senior');
  const [schoolSettings, setSchoolSettings] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isImportOpen, setIsImportOpen] = useState<string | null>(null); // null | 'classes' | 'subjects' | 'departments'
  const [recommendations, setRecommendations] = useState<{ departments: string[]; subjects: any[] }>({ departments: [], subjects: [] });
  const { toast } = useToast();

  // Dialog States
  const [isAddSubjectOpen, setIsAddSubjectOpen] = useState(false);
  const [isEditSubjectOpen, setIsEditSubjectOpen] = useState(false);
  const [isAddClassOpen, setIsAddClassOpen] = useState(false);
  const [isEditClassOpen, setIsEditClassOpen] = useState(false);
  const [isAddDeptOpen, setIsAddDeptOpen] = useState(false);
  const [isEditDeptOpen, setIsEditDeptOpen] = useState(false);
  const [isAddScaleOpen, setIsAddScaleOpen] = useState(false);
  const [isEditScaleOpen, setIsEditScaleOpen] = useState(false);
  const [isAddWeightOpen, setIsAddWeightOpen] = useState(false);
  const [isEditWeightOpen, setIsEditWeightOpen] = useState(false);
  const [isManageSubjectsOpen, setIsManageSubjectsOpen] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [selectedClassSubjects, setSelectedClassSubjects] = useState<string[]>([]);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);

  // Form Data
  const [subjectForm, setSubjectForm] = useState({ id: '', name: '', department: '', headTeacherId: '', code: '' });
  const [classForm, setClassForm] = useState({ id: '', name: '', level: '', room: '', capacity: 40, classTeacherId: '' });
  const [deptForm, setDeptForm] = useState({ id: '', name: '', head_of_department_id: '' });
  const [scaleForm, setScaleForm] = useState({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: 'standard' });
  const [weightForm, setWeightForm] = useState({ id: '', assessment_type: '', weight_percentage: 0 });

  // Grade Calculation State
  const [calcForm, setCalcForm] = useState({ classId: 'all', subjectId: 'all', term: 'Term 1', examType: 'End of Term', academicYear: new Date().getFullYear().toString(), skipCalculation: true });
  const [availableExamTypes, setAvailableExamTypes] = useState<string[]>(['Mid Term', 'End of Term']);
  const [gradeStatus, setGradeStatus] = useState<{ id: string, name: string, status: string, teacher: string }[]>([]);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [isMigrateModalOpen, setIsMigrateModalOpen] = useState(false);
  const [targetExamType, setTargetExamType] = useState('');
  const [isMigrating, setIsMigrating] = useState(false);

  const allMigrationTargets = useMemo(() => {
    const list = new Set<string>();
    availableExamTypes.forEach(t => list.add(t));
    if (schoolSettings?.test_types && Array.isArray(schoolSettings.test_types)) {
      schoolSettings.test_types.forEach((t: string) => list.add(t));
    }
    if (schoolSettings?.exam_types && Array.isArray(schoolSettings.exam_types)) {
      schoolSettings.exam_types.forEach((t: string) => list.add(t));
    }
    ['Test 1', 'Test 2', 'Test 3', 'Mid Term', 'End of Term'].forEach(t => list.add(t));
    return Array.from(list).filter(t => t && t.trim() !== (calcForm.examType || '').trim());
  }, [availableExamTypes, schoolSettings, calcForm.examType]);

  // Promotions & Repetitions State
  const [promotionsSourceClassId, setPromotionsSourceClassId] = useState('');
  const [promotionsTargetYear, setPromotionsTargetYear] = useState('');
  const [promotionsStudents, setPromotionsStudents] = useState<any[]>([]);
  const [promotionsAllClasses, setPromotionsAllClasses] = useState<any[]>([]);
  const [promotionsNextLevelClasses, setPromotionsNextLevelClasses] = useState<any[]>([]);
  const [isPromotionsLoading, setIsPromotionsLoading] = useState(false);
  const [isPromotionsSaving, setIsPromotionsSaving] = useState(false);
  const [isPromotionsConfirmOpen, setIsPromotionsConfirmOpen] = useState(false);

  useEffect(() => {
    if (schoolSettings?.academic_year) {
      const currentYear = parseInt(schoolSettings.academic_year);
      if (!isNaN(currentYear)) {
        setPromotionsTargetYear((currentYear + 1).toString());
      }
    }
  }, [schoolSettings]);

  const handleLoadPromotionsStudents = async () => {
    if (!promotionsSourceClassId) {
      toast({ title: "Error", description: "Please select a source class first", variant: "destructive" });
      return;
    }
    setIsPromotionsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const headers = { 'Authorization': `Bearer ${session.access_token}` };
      const response = await syncFetch(`/api/school/promotions/class-students/${promotionsSourceClassId}`, { headers });
      if (response) {
        // Map student list with initial action and targetClassId
        const mapped = response.students.map((s: any) => ({
          ...s,
          action: 'promote',
          targetClassId: s.suggestedClassId
        }));
        setPromotionsStudents(mapped);
        setPromotionsAllClasses(response.allClasses || []);
        setPromotionsNextLevelClasses(response.nextLevelClasses || []);
        if (response.currentAcademicYear) {
          const year = parseInt(response.currentAcademicYear);
          if (!isNaN(year)) {
            setPromotionsTargetYear((year + 1).toString());
          }
        }
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to load students for promotions", variant: "destructive" });
    } finally {
      setIsPromotionsLoading(false);
    }
  };

  const handleStudentActionChange = (studentId: string, action: 'promote' | 'repeat') => {
    setPromotionsStudents(prev => prev.map(s => {
      if (s.studentId === studentId) {
        const targetClassId = action === 'repeat' 
          ? promotionsSourceClassId 
          : (s.suggestedClassId || (promotionsNextLevelClasses[0]?.id || null));
        return { ...s, action, targetClassId };
      }
      return s;
    }));
  };

  const handleStudentTargetClassChange = (studentId: string, targetClassId: string | null) => {
    setPromotionsStudents(prev => prev.map(s => {
      if (s.studentId === studentId) {
        return { ...s, targetClassId };
      }
      return s;
    }));
  };

  const handleProcessPromotions = async () => {
    if (promotionsStudents.length === 0) return;
    setIsPromotionsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const payload = {
        targetAcademicYear: promotionsTargetYear,
        promotions: promotionsStudents.map(s => ({
          studentId: s.studentId,
          action: s.action,
          targetClassId: s.action === 'promote' && s.suggestedAction === 'graduate' ? null : s.targetClassId
        }))
      };

      const result = await syncFetch('/api/school/promotions/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Promotion changes queued for sync." });
      } else {
        toast({ title: "Success", description: result.message || "Promotions processed successfully" });
      }
      setIsPromotionsConfirmOpen(false);
      setPromotionsStudents([]); // Clear list
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to process promotions", variant: "destructive" });
    } finally {
      setIsPromotionsSaving(false);
    }
  };


  // Bulk class upgrade state
  const [bulkUpgradeSourceClassId, setBulkUpgradeSourceClassId] = useState('');
  const [bulkUpgradeTargetYear, setBulkUpgradeTargetYear] = useState('');
  const [bulkUpgradePreview, setBulkUpgradePreview] = useState<any | null>(null);
  const [bulkUpgradeTargetClassId, setBulkUpgradeTargetClassId] = useState('');
  const [bulkUpgradeSelectedIds, setBulkUpgradeSelectedIds] = useState<string[]>([]);
  const [isBulkUpgradeLoading, setIsBulkUpgradeLoading] = useState(false);
  const [isBulkUpgradeSaving, setIsBulkUpgradeSaving] = useState(false);
  const [isBulkUpgradeConfirmOpen, setIsBulkUpgradeConfirmOpen] = useState(false);

  useEffect(() => {
    if (schoolSettings?.academic_year) {
      setBulkUpgradeTargetYear(getPromotionSeasonTargetYear(schoolSettings.academic_year));
    }
  }, [schoolSettings]);

  const bulkUpgradeStudents: any[] = useMemo(
    () => bulkUpgradePreview?.students || [],
    [bulkUpgradePreview]
  );

  const selectedBulkUpgradeStudents = useMemo(() => {
    const selected = new Set(bulkUpgradeSelectedIds);
    return bulkUpgradeStudents.filter((s: any) => selected.has(s.studentId));
  }, [bulkUpgradeStudents, bulkUpgradeSelectedIds]);

  const bulkUpgradeTargetClassName = useMemo(() => {
    const allClasses: any[] = bulkUpgradePreview?.allClasses || [];
    return allClasses.find((c: any) => c.id === bulkUpgradeTargetClassId)?.name || '';
  }, [bulkUpgradePreview, bulkUpgradeTargetClassId]);

  const bulkUpgradeExistingLimit: number = bulkUpgradePreview?.bulkMoveExistingLimit ?? 5;
  const bulkUpgradeBlockedTargetClassIds: string[] = useMemo(
    () => bulkUpgradePreview?.blockedTargetClassIds || [],
    [bulkUpgradePreview]
  );
  const bulkUpgradeTargetExistingCount: number =
    bulkUpgradePreview?.targetEnrollmentCounts?.[bulkUpgradeTargetClassId] ?? 0;
  const isBulkUpgradeTargetBlocked =
    !!bulkUpgradeTargetClassId && bulkUpgradeBlockedTargetClassIds.includes(bulkUpgradeTargetClassId);

  const allBulkUpgradeSelected =
    bulkUpgradeStudents.length > 0 &&
    selectedBulkUpgradeStudents.length === bulkUpgradeStudents.length;

  const fetchBulkUpgradePreview = async (
    sourceClassId: string,
    targetYear: string,
    preferredTargetClassId?: string
  ) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const params = new URLSearchParams({
      sourceClassId,
      targetAcademicYear: targetYear.trim(),
    });
    const response = await syncFetch(`/api/school/promotions/upgrade-preview?${params.toString()}`, {
      headers: { 'Authorization': `Bearer ${session.access_token}` },
      forceSync: true,
    });
    if (response) {
      setBulkUpgradePreview(response);
      const blocked = new Set<string>(response.blockedTargetClassIds || []);
      const suggested = response.suggestedTargetClassId || '';
      const firstOpenNextLevel = (response.nextLevelClasses || []).find(
        (c: any) => !blocked.has(c.id)
      )?.id;
      setBulkUpgradeTargetClassId(
        preferredTargetClassId ||
          (suggested && !blocked.has(suggested) ? suggested : firstOpenNextLevel || suggested || '')
      );
      setBulkUpgradeSelectedIds((response.students || []).map((s: any) => s.studentId));
    }
  };

  const handleBulkUpgradeSourceChange = (classId: string) => {
    setBulkUpgradeSourceClassId(classId);
    setBulkUpgradePreview(null);
    setBulkUpgradeTargetClassId('');
    setBulkUpgradeSelectedIds([]);
  };

  const handleBulkUpgradeYearChange = (year: string) => {
    setBulkUpgradeTargetYear(year);
    setBulkUpgradePreview(null);
    setBulkUpgradeTargetClassId('');
    setBulkUpgradeSelectedIds([]);
  };

  const handlePreviewBulkUpgrade = async () => {
    if (!bulkUpgradeSourceClassId) {
      toast({ title: "Error", description: "Please select a class to upgrade first", variant: "destructive" });
      return;
    }
    if (!bulkUpgradeTargetYear.trim()) {
      toast({ title: "Error", description: "Enter a target academic year", variant: "destructive" });
      return;
    }
    setIsBulkUpgradeLoading(true);
    try {
      await fetchBulkUpgradePreview(bulkUpgradeSourceClassId, bulkUpgradeTargetYear);
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to preview bulk upgrade", variant: "destructive" });
    } finally {
      setIsBulkUpgradeLoading(false);
    }
  };

  const toggleBulkUpgradeStudent = (studentId: string) => {
    setBulkUpgradeSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleAllBulkUpgradeStudents = () => {
    setBulkUpgradeSelectedIds(
      allBulkUpgradeSelected ? [] : bulkUpgradeStudents.map((s: any) => s.studentId)
    );
  };

  const handleBulkUpgradeConfirm = async () => {
    if (
      !bulkUpgradePreview ||
      !bulkUpgradeTargetClassId ||
      selectedBulkUpgradeStudents.length === 0 ||
      isBulkUpgradeTargetBlocked
    ) return;
    setIsBulkUpgradeSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const targetYear = (bulkUpgradeTargetYear || bulkUpgradePreview.targetAcademicYear || '').trim();
      const result = await syncFetch('/api/school/promotions/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          targetAcademicYear: targetYear,
          promotions: selectedBulkUpgradeStudents.map((s: any) => ({
            studentId: s.studentId,
            action: 'promote',
            targetClassId: bulkUpgradeTargetClassId,
          })),
        }),
      });

      if (result?.offline) {
        toast({ title: "Offline Mode", description: "Bulk upgrade queued for sync." });
      } else {
        toast({ title: "Students moved", description: result?.message || "Bulk upgrade processed successfully" });
      }

      setIsBulkUpgradeConfirmOpen(false);

      if (!result?.offline) {
        try {
          await fetchBulkUpgradePreview(bulkUpgradeSourceClassId, targetYear, bulkUpgradeTargetClassId);
        } catch (refreshErr) {
          console.warn('Failed to refresh bulk upgrade preview:', refreshErr);
        }
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to move students", variant: "destructive" });
    } finally {
      setIsBulkUpgradeSaving(false);
    }
  };

  // Allocation State
  const [allocationClassId, setAllocationClassId] = useState<string>('');
  const [classSubjects, setClassSubjects] = useState<ClassSubjectSummary[]>([]);
  const [isLoadingAllocations, setIsLoadingAllocations] = useState(false);
  const [isAddAllocationOpen, setIsAddAllocationOpen] = useState(false);
  const [allocationForm, setAllocationForm] = useState<{ subjectId: string; teacherId: string; classSubjectId?: string }>({ subjectId: '', teacherId: '' });
  const [removingTeacherAllocationId, setRemovingTeacherAllocationId] = useState<string | null>(null);
  const [addTeacherTarget, setAddTeacherTarget] = useState<ClassSubjectSummary | null>(null);
  const [addTeacherSelection, setAddTeacherSelection] = useState('');
  const [isAddingTeacher, setIsAddingTeacher] = useState(false);

  // Confirmation State
  const [confirmState, setConfirmState] = useState<{
    type: 'subject' | 'class' | 'scale' | 'weight' | 'publish' | 'department' | 'bulk-class' | 'bulk-subject' | 'bulk-department' | null;
    id?: string;
    message?: string;
    title?: string;
  }>({ type: null });
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Fetch Data
  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };
      const schoolId = await getProfileSchoolId();
      setCurrentSchoolId(schoolId);

      const [subjectsData, classesData, teachersData, scalesData, weightsData, settingsData, departmentsData, recsData] = await Promise.all([
        syncFetch('/api/school/subjects', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-subjects-list', schoolId) }),
        syncFetch('/api/school/classes?limit=500', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-classes-list-max', schoolId) }),
        syncFetch('/api/school/teachers?limit=500', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-teachers-list-max', schoolId) }),
        syncFetch('/api/school/grading-scales', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-grading-scales', schoolId) }),
        syncFetch('/api/school/grading-weights', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-grading-weights', schoolId) }),
        syncFetch('/api/school/settings', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-settings', schoolId) }),
        syncFetch('/api/school/departments', { headers, cacheTTL: 60000, cacheKey: schoolCacheKey('school-departments', schoolId) }),
        syncFetch('/api/school/recommendations/academic', { headers, cacheTTL: 60000 })
      ]);

      setSubjects(subjectsData);
      setClasses(classesData?.data || classesData);
      setTeachers(teachersData?.data || teachersData);
      setGradingScales(filterBySchoolId(scalesData, schoolId));
      setGradingWeights(weightsData);
      setDepartments(departmentsData || []);
      if (recsData) {
        setRecommendations(recsData);
      }

      if (settingsData) {
        setSchoolSettings(settingsData);
        if (settingsData.id) setCurrentSchoolId(settingsData.id);
        let examTypes = ['Mid Term', 'End of Term'];
        if (settingsData.test_types_enabled && settingsData.test_types && settingsData.test_types.length > 0) {
          examTypes = settingsData.test_types;
        } else if (settingsData.exam_types && settingsData.exam_types.length > 0) {
          examTypes = settingsData.exam_types;
        }
        setAvailableExamTypes(examTypes);

        setCalcForm(prev => ({
          ...prev,
          term: settingsData.current_term || 'Term 1',
          examType: examTypes.includes('End of Term') ? 'End of Term' : examTypes[0],
          academicYear: settingsData.academic_year || new Date().getFullYear().toString()
        }));
      }

    } catch (error) {
      console.error('Error fetching data:', error);
      toast({ title: "Error", description: "Failed to load academic data", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchAllocations = async (classId: string) => {
    if (!classId) return;
    setIsLoadingAllocations(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      
      const data = await syncFetch(`/api/school/classes/${classId}/subjects`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `class-subjects-${classId}`,
        forceSync: true
      });
      
      setClassSubjects(data || []);
    } catch (error: any) {
      console.error('Error fetching allocations:', error);
      toast({ title: "Error", description: error?.message || "Failed to load class subjects", variant: "destructive" });
    } finally {
      setIsLoadingAllocations(false);
    }
  };

  useEffect(() => {
    if (allocationClassId) {
      fetchAllocations(allocationClassId);
    }
  }, [allocationClassId]);

  const handleAllocationSubmit = async () => {
    if (!allocationClassId || !allocationForm.subjectId) return;
    
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const teacherIdToAssign = (!allocationForm.teacherId || allocationForm.teacherId === 'unassigned')
        ? null
        : allocationForm.teacherId;

      const result = await syncFetch(`/api/school/classes/${allocationClassId}/subjects/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          subjectId: allocationForm.subjectId,
          classSubjectId: (allocationForm as any).classSubjectId || null,
          teacherId: teacherIdToAssign
        })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Subject assignment queued for sync." });
      } else {
        toast({ title: "Success", description: "Subject assigned successfully" });
      }
      setIsAddAllocationOpen(false);
      setAllocationForm({ subjectId: '', teacherId: '' });
      fetchAllocations(allocationClassId);
    } catch (error: any) {
      console.error('Failed to assign subject:', error);
      toast({ title: "Error", description: error?.message || "Failed to assign subject", variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRemoveAllocation = async (subjectId: string) => {
    if (!allocationClassId) return;
    
    if (!confirm('Are you sure you want to remove this subject from the class?')) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/classes/${allocationClassId}/subjects/${subjectId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Subject removal queued for sync." });
      } else {
        toast({ title: "Success", description: "Subject removed successfully" });
      }
      fetchAllocations(allocationClassId);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handleRemoveTeacherAssignment = async (
    subject: ClassSubjectSummary,
    allocation: ClassSubjectAllocation,
  ) => {
    if (!allocationClassId || !allocation.teacherId) return;

    const teacherName = allocation.teacherName || teachers.find((teacher) => teacher.id === allocation.teacherId)?.fullName || 'this teacher';
    const assignedTeacherCount = getClassSubjectAllocations(subject)
      .filter((item) => item.teacherId)
      .length;
    const confirmationMessage = assignedTeacherCount <= 1
      ? `Remove ${teacherName} from ${subject.name}? The subject will remain in the class without an assigned teacher.`
      : `Remove ${teacherName} from ${subject.name}?`;

    if (!confirm(confirmationMessage)) return;

    setRemovingTeacherAllocationId(allocation.classSubjectId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(
        `/api/school/classes/${allocationClassId}/subjects/${subject.id}/assignments/${allocation.classSubjectId}`,
        {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${session.access_token}` },
        },
      );

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Teacher removal queued for sync." });
      } else {
        toast({ title: "Success", description: "Teacher removed from subject" });
      }
      fetchAllocations(allocationClassId);
    } catch (error: any) {
      console.error('Failed to remove teacher assignment:', error);
      toast({ title: "Error", description: error?.message || "Failed to remove teacher assignment", variant: "destructive" });
    } finally {
      setRemovingTeacherAllocationId(null);
    }
  };

  const handleAddTeacherToSubject = async () => {
    if (!allocationClassId || !addTeacherTarget || !addTeacherSelection) return;

    setIsAddingTeacher(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/classes/${allocationClassId}/subjects/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          subjectId: addTeacherTarget.id,
          teacherId: addTeacherSelection,
          addAllocation: true,
        })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Teacher assignment queued for sync." });
      } else {
        toast({ title: "Success", description: "Teacher added to subject" });
      }
      setAddTeacherTarget(null);
      setAddTeacherSelection('');
      fetchAllocations(allocationClassId);
    } catch (error: any) {
      console.error('Failed to add teacher to subject:', error);
      toast({ title: "Error", description: error?.message || "Failed to add teacher", variant: "destructive" });
    } finally {
      setIsAddingTeacher(false);
    }
  };

  // Subject Handlers
  const handleSubjectSubmit = async (e: React.FormEvent, isEdit: boolean) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = isEdit ? `/api/school/subjects/${subjectForm.id}` : '/api/school/subjects';
      const method = isEdit ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(subjectForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Subject changes queued for sync." });
      } else {
        toast({ title: "Success", description: `Subject ${isEdit ? 'updated' : 'created'} successfully` });
      }

      setIsAddSubjectOpen(false);
      setIsEditSubjectOpen(false);
      setSubjectForm({ id: '', name: '', department: '', headTeacherId: '', code: '' });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteSubject = async () => {
    if (!confirmState.id) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/subjects/${confirmState.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Subject deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Subject deleted successfully" });
      }
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Class Handlers
  const handleClassSubmit = async (e: React.FormEvent, isEdit: boolean) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = isEdit ? `/api/school/classes/${classForm.id}` : '/api/school/classes';
      const method = isEdit ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(classForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Class changes queued for sync." });
      } else {
        toast({ title: "Success", description: `Class ${isEdit ? 'updated' : 'created'} successfully` });
      }

      setIsAddClassOpen(false);
      setIsEditClassOpen(false);
      setClassForm({ id: '', name: '', level: '', room: '', capacity: 40, classTeacherId: '' });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteClass = async () => {
    if (!confirmState.id) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/classes/${confirmState.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Class deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Class deleted successfully" });
      }
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Department Handlers
  const handleDeptSubmit = async (e: React.FormEvent, isEdit: boolean) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = isEdit ? `/api/school/departments/${deptForm.id}` : '/api/school/departments';
      const method = isEdit ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(deptForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Department changes queued for sync." });
      } else {
        toast({ title: "Success", description: `Department ${isEdit ? 'updated' : 'created'} successfully` });
      }
      setIsAddDeptOpen(false);
      setIsEditDeptOpen(false);
      setDeptForm({ id: '', name: '', head_of_department_id: '' });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteDept = async () => {
    if (!confirmState.id) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/departments/${confirmState.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Department deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Department deleted successfully" });
      }
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBulkDelete = async (type: 'class' | 'subject' | 'department') => {
    let ids: string[] = [];
    if (type === 'class') ids = selectedClasses;
    else if (type === 'subject') ids = selectedSubjects;
    else if (type === 'department') ids = selectedDepartments;

    if (ids.length === 0) return;

    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const path = type === 'subject' ? 'subjects' : (type === 'class' ? 'classes' : type + 's');
      const promises = ids.map(id => syncFetch(`/api/school/${path}/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      }));

      const results = await Promise.all(promises);
      const failed = results.filter(r => !r || r.error);

      if (failed.length > 0) {
        toast({ 
          title: "Partial Success", 
          description: `Successfully processed ${ids.length - failed.length} items. ${failed.length} failed.`,
          variant: "destructive" 
        });
      } else {
        toast({ title: "Success", description: `${ids.length} items processed successfully` });
      }

      if (type === 'class') setSelectedClasses([]);
      else if (type === 'subject') setSelectedSubjects([]);
      else if (type === 'department') setSelectedDepartments([]);
      
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Grading Scale Handlers
  const handleScaleSubmit = async (e: React.FormEvent, isEdit: boolean) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const isUpdate = isEdit && !!scaleForm.id;
      const url = isUpdate ? `/api/school/grading-scales/${scaleForm.id}` : '/api/school/grading-scales';
      const method = isUpdate ? 'PUT' : 'POST';

      const payload = {
        grade: scaleForm.grade.trim(),
        min_percentage: Math.round(Number(scaleForm.min_percentage)),
        max_percentage: Math.round(Number(scaleForm.max_percentage)),
        description: scaleForm.description,
        section: scaleForm.section || activeGradingTab || 'standard',
      };

      if (!payload.grade) {
        throw new Error('Grade label is required.');
      }
      if (Number.isNaN(payload.min_percentage) || Number.isNaN(payload.max_percentage)) {
        throw new Error('Min and max values must be valid numbers.');
      }

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grading scale changes queued for sync." });
      } else {
        toast({ title: "Success", description: `Grading scale ${isEdit ? 'updated' : 'created'} successfully` });
      }
      setIsAddScaleOpen(false);
      setIsEditScaleOpen(false);
      setScaleForm({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: 'standard' });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteScale = async () => {
    if (!confirmState.id) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/grading-scales/${confirmState.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grading scale deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Grading scale deleted successfully" });
      }
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Grading Weight Handlers
  const handleWeightSubmit = async (e: React.FormEvent, isEdit: boolean) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = isEdit ? `/api/school/grading-weights/${weightForm.id}` : '/api/school/grading-weights';
      const method = isEdit ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(weightForm)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grading weight changes queued for sync." });
      } else {
        toast({ title: "Success", description: `Grading weight ${isEdit ? 'updated' : 'created'} successfully` });
      }
      setIsAddWeightOpen(false);
      setIsEditWeightOpen(false);
      setWeightForm({ id: '', assessment_type: '', weight_percentage: 0 });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteWeight = async () => {
    if (!confirmState.id) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/grading-weights/${confirmState.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Assessment weight deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Assessment weight deleted successfully" });
      }
      setConfirmState({ type: null });
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Class Subject Management
  const handleManageSubjects = async (cls: Class) => {
    setSelectedClassId(cls.id);
    setSelectedClassSubjects([]); // Clear first
    setIsManageSubjectsOpen(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const data = await syncFetch(`/api/school/classes/${cls.id}/subjects`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `class-subjects-${cls.id}`
      });
      if (data) {
        setSelectedClassSubjects(data.map((s: any) => s.id));
      }
    } catch (error) {
      console.error(error);
      toast({ title: "Error", description: "Failed to load class subjects", variant: "destructive" });
    }
  };

  const handleSaveClassSubjects = async () => {
    if (!selectedClassId) return;
    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const result = await syncFetch(`/api/school/classes/${selectedClassId}/subjects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ subjectIds: selectedClassSubjects })
      });
      
      if (result.offline) {
        toast({ title: "Offline Mode", description: "Class subjects update queued for sync." });
      } else {
        toast({ title: "Success", description: "Class subjects updated successfully" });
      }
      setIsManageSubjectsOpen(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    if (!calcForm.classId || !calcForm.term || !calcForm.academicYear || !calcForm.examType) {
      toast({ title: "Error", description: "Please select Class, Term, Exam Type and Year first", variant: "destructive" });
      return;
    }

    setGradeStatus([]);
    setIsCheckingStatus(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const subjectParam = calcForm.subjectId && calcForm.subjectId !== 'all' ? `&subjectId=${calcForm.subjectId}` : '';
      const data = await syncFetch(`/api/school/grades/status?classId=${calcForm.classId === 'all' ? '' : calcForm.classId}&term=${encodeURIComponent(calcForm.term)}&examType=${encodeURIComponent(calcForm.examType)}&academicYear=${encodeURIComponent(calcForm.academicYear)}${subjectParam}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        },
        forceSync: true,
        cacheTTL: 0,
        cacheKey: `grades-status-${calcForm.classId}-${calcForm.subjectId || 'all'}-${calcForm.term}-${calcForm.examType}-${calcForm.academicYear}`
      });

      setGradeStatus(data || []);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handlePublishResults = async () => {
    if (!calcForm.classId || !calcForm.term || !calcForm.academicYear || !calcForm.examType) return;

    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/results/publish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          classId: calcForm.classId === 'all' ? null : calcForm.classId,
          subjectId: calcForm.subjectId === 'all' ? null : calcForm.subjectId,
          term: calcForm.term,
          examType: calcForm.examType,
          academicYear: calcForm.academicYear
        })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Results publication queued for sync." });
      } else {
        toast({ title: "Success", description: result.message || "Results published successfully" });
      }
      setConfirmState({ type: null });
      handleCheckStatus();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleConfirm = () => {
    switch (confirmState.type) {
      case 'subject': handleDeleteSubject(); break;
      case 'class': handleDeleteClass(); break;
      case 'department': handleDeleteDept(); break;
      case 'scale': handleDeleteScale(); break;
      case 'weight': handleDeleteWeight(); break;
      case 'publish': handlePublishResults(); break;
      case 'bulk-class': handleBulkDelete('class'); break;
      case 'bulk-subject': handleBulkDelete('subject'); break;
      case 'bulk-department': handleBulkDelete('department'); break;
      default: setConfirmState({ type: null });
    }
  };
  const handleMigrateGrades = async () => {
    if (!calcForm.classId || !calcForm.term || !calcForm.examType || !calcForm.academicYear || !targetExamType) {
      toast({ title: "Error", description: "Please ensure Class, Term, Year, and Assessment Types are all selected.", variant: "destructive" });
      return;
    }
    
    if (calcForm.classId === 'all') {
      toast({ title: "Error", description: "Bulk migration must be done one class at a time to prevent accidental school-wide changes.", variant: "destructive" });
      return;
    }

    if (calcForm.examType === targetExamType) {
      toast({ title: "Error", description: "Source and destination assessment types must be different.", variant: "destructive" });
      return;
    }

    const isAllSubjects = !calcForm.subjectId || calcForm.subjectId === 'all';

    setIsMigrating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/grades/migrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          term: calcForm.term,
          fromExamType: calcForm.examType,
          toExamType: targetExamType,
          academicYear: calcForm.academicYear,
          classId: calcForm.classId,
          subjectId: isAllSubjects ? 'all' : calcForm.subjectId
        })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grade migration queued for sync." });
      } else {
        toast({ title: "Success", description: result.message || "Grades moved successfully" });
      }
      setIsMigrateModalOpen(false);
      setTargetExamType('');
      // Force refresh the readiness/status checks if they were open
      setCalcForm(prev => ({ ...prev, examType: targetExamType }));
      setGradeStatus([]);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleDownloadPDF = () => {
    if (gradeStatus.length === 0) {
      toast({ title: "Error", description: "No data available to download.", variant: "destructive" });
      return;
    }

    const doc = new jsPDF();
    const className = calcForm.classId === 'all' ? 'All Classes' : classes.find(c => c.id === calcForm.classId)?.name || 'Unknown Class';
    
    doc.setFontSize(16);
    doc.text(`Publish Readiness Status`, 14, 15);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Class: ${className} | Term: ${calcForm.term} | Type: ${calcForm.examType} | Year: ${calcForm.academicYear}`, 14, 22);

    const submittedList = gradeStatus.filter(s => s.status === 'Submitted' || s.status === 'Published');
    const pendingList = gradeStatus.filter(s => s.status !== 'Submitted' && s.status !== 'Published');
    
    const getUniqueTeachers = (list: any[]) => {
      const teachers = new Set<string>();
      list.forEach(s => {
        if (s.teacher && s.teacher !== 'Unassigned') {
          s.teacher.split(', ').forEach((t: string) => teachers.add(t));
        }
      });
      return teachers.size;
    };

    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text(`Submitted Subjects: ${submittedList.length} | Submitted Teachers: ${getUniqueTeachers(submittedList)}`, 14, 32);

    const submittedData = submittedList.map(s => [s.name, s.teacher || 'Unassigned', s.status]);

    autoTable(doc, {
      startY: 36,
      head: [['Subject', 'Teacher', 'Status']],
      body: submittedData,
      theme: 'grid',
      headStyles: { fillColor: [29, 78, 216] },
      styles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [248, 250, 252] }, // Slate-50
    });

    const finalY = (doc as any).lastAutoTable.finalY || 40;

    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text(`Pending Subjects: ${pendingList.length} | Pending Teachers: ${getUniqueTeachers(pendingList)}`, 14, finalY + 10);

    const pendingData = pendingList.map(s => [s.name, s.teacher || 'Unassigned', s.status]);

    autoTable(doc, {
      startY: finalY + 14,
      head: [['Subject', 'Teacher', 'Status']],
      body: pendingData,
      theme: 'grid',
      headStyles: { fillColor: [220, 38, 38] }, // Red-600
      styles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [254, 242, 242] }, // Red-50
    });

    const cleanClassName = className.replace(/\s+/g, '_');
    const cleanTerm = (calcForm.term || 'Term').replace(/\s+/g, '_');
    const cleanExamType = (calcForm.examType || 'Exam').replace(/\s+/g, '_');
    doc.save(`Readiness_Status_${cleanClassName}_${cleanTerm}_${cleanExamType}_${calcForm.academicYear}.pdf`);
  };

  const initiatePublish = () => {
    if (!calcForm.classId || !calcForm.term || !calcForm.academicYear) return;

    const unready = gradeStatus.filter(s => s.status === 'Draft');
    if (unready.length > 0) {
      setConfirmState({
        type: 'publish',
        title: 'Draft Results Warning',
        message: `Warning: ${unready.length} subjects are still in Draft. They will NOT be visible to students. Continue anyway?`
      });
    } else {
      setConfirmState({
        type: 'publish',
        title: 'Publish Results',
        message: 'Are you sure you want to publish ALL results to the Student Dashboard?'
      });
    }
  };

  if (isLoading) {
    return <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Academics & results</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage classes, subjects and the curriculum</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={handleActiveTabChange} className="w-full">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg bg-[color:var(--sa-raised)] p-1">
          <TabsTrigger value="classes" className={tabTriggerClass}>
            <Layers className="h-4 w-4" strokeWidth={1.5} /> Classes
          </TabsTrigger>
          <TabsTrigger value="departments" className={tabTriggerClass}>
            <Building className="h-4 w-4" strokeWidth={1.5} /> Departments
          </TabsTrigger>
          <TabsTrigger value="subjects" className={tabTriggerClass}>
            <BookOpen className="h-4 w-4" strokeWidth={1.5} /> Subjects
          </TabsTrigger>
          <TabsTrigger value="allocations" className={tabTriggerClass}>
            <Layers className="h-4 w-4" strokeWidth={1.5} /> Subject allocation
          </TabsTrigger>
          <TabsTrigger value="timetable" className={tabTriggerClass}>
            <Calendar className="h-4 w-4" strokeWidth={1.5} /> Timetable
          </TabsTrigger>
          <TabsTrigger value="grading-scales" className={tabTriggerClass}>
            <Layers className="h-4 w-4" strokeWidth={1.5} /> Scales
          </TabsTrigger>
          <TabsTrigger value="grading-weights" className={tabTriggerClass}>
            <Layers className="h-4 w-4" strokeWidth={1.5} /> Weights
          </TabsTrigger>
          <TabsTrigger value="promotions" className={tabTriggerClass}>
            <GraduationCap className="h-4 w-4" strokeWidth={1.5} /> Promotions
          </TabsTrigger>

          <div className="ml-auto flex items-center gap-2 border-l border-[color:var(--sa-hairline)] pl-2">
            <TabsTrigger
              value="grade-calculation"
              className={cn(tabTriggerClass, "text-[color:var(--sa-accent-text)] data-[state=active]:text-[color:var(--sa-accent-text)]")}
            >
              <ClipboardList className="h-4 w-4" strokeWidth={1.5} /> Check readiness
            </TabsTrigger>
            <TabsTrigger
              value="printer"
              className={cn(tabTriggerClass, "text-[color:var(--sa-accent-text)] data-[state=active]:text-[color:var(--sa-accent-text)]")}
            >
              <Printer className="h-4 w-4" strokeWidth={1.5} /> Print results
            </TabsTrigger>
          </div>
        </TabsList>

        {/* CLASSES TAB */}
        <TabsContent value="classes" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className={cardTitle}>Active classes</CardTitle>
                <CardDescription className={cardDescription}>Manage class sections and teacher assignments</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedClasses.length > 0 && (
                  <Button 
                    variant="outline" 
                    size="sm" 
                    disabled={isActionLoading}
                    className={dangerSmallButtonClass}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-class', 
                      title: 'Bulk delete classes', 
                      message: `Are you sure you want to delete ${selectedClasses.length} selected classes? This will remove all their associations.` 
                    })}
                  >
                    <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Delete ({selectedClasses.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" className={smallOutlineButtonClass} onClick={() => setIsImportOpen('classes')}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" strokeWidth={1.5} /> Import classes
                </Button>
                <Dialog open={isAddClassOpen} onOpenChange={setIsAddClassOpen}>
                <DialogTrigger asChild>
                  <Button className={primaryButtonClass} onClick={() => setClassForm({ id: '', name: '', level: '', room: '', capacity: 40, classTeacherId: '' })}>
                    <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add class
                  </Button>
                </DialogTrigger>
                <DialogContent className={quietDialog}>
                  <DialogHeader>
                    <DialogTitle className={dialogTitle}>Add new class</DialogTitle>
                    <DialogDescription className={dialogDescription}>Create a new class section</DialogDescription>
                  </DialogHeader>
                  <form onSubmit={(e) => handleClassSubmit(e, false)} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Class name</Label>
                        <Input required placeholder="e.g. Grade 10A" value={classForm.name} onChange={e => setClassForm({ ...classForm, name: e.target.value })} onBlur={e => setClassForm({ ...classForm, name: standardizeClassName(e.target.value) })} />
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Level</Label>
                        <Input required placeholder="e.g. 10" value={classForm.level} onChange={e => setClassForm({ ...classForm, level: e.target.value })} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Room</Label>
                        <Input placeholder="e.g. 301" value={classForm.room} onChange={e => setClassForm({ ...classForm, room: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Capacity</Label>
                        <Input type="number" required value={classForm.capacity} onChange={e => setClassForm({ ...classForm, capacity: parseInt(e.target.value) })} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Class teacher</Label>
                      <Combobox
                        options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                        value={classForm.classTeacherId}
                        onValueChange={v => setClassForm({ ...classForm, classTeacherId: v })}
                        placeholder="Select teacher"
                      />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading} loadingText="Creating..." className={primaryButtonClass}>Create class</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <Table>
                <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={cn(tableHeadClass, "w-[50px]")}>
                      <Checkbox 
                        checked={selectedClasses.length === classes.length && classes.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedClasses(classes.map(c => c.id));
                          else setSelectedClasses([]);
                        }}
                      />
                    </TableHead>
                    <TableHead className={tableHeadClass}>Class name</TableHead>
                    <TableHead className={tableHeadClass}>Level</TableHead>
                    <TableHead className={tableHeadClass}>Room</TableHead>
                    <TableHead className={tableHeadClass}>Students / capacity</TableHead>
                    <TableHead className={tableHeadClass}>Class teacher</TableHead>
                    <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.map((cls) => (
                    <TableRow key={cls.id} className={cn(tableRowClass, selectedClasses.includes(cls.id) && "sa-active-row")}>
                      <TableCell className="py-2.5">
                        <Checkbox 
                          checked={selectedClasses.includes(cls.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedClasses([...selectedClasses, cls.id]);
                            else setSelectedClasses(selectedClasses.filter(id => id !== cls.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{cls.name}</TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{cls.level}</TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{cls.room}</TableCell>
                      <TableCell className="py-2.5">
                        <div className="flex items-center gap-1.5 tabular-nums">
                          <span className={cn("font-medium", cls.enrolledCount && cls.enrolledCount > cls.capacity ? 'text-[color:var(--sa-negative)]' : 'text-[color:var(--sa-text)]')}>
                            {cls.enrolledCount || 0}
                          </span>
                          <span className="text-[color:var(--sa-text-3)]">/ {cls.capacity}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{cls.classTeacherName}</TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => handleManageSubjects(cls)} title="Manage subjects">
                            <BookOpen className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => {
                            setClassForm({
                              id: cls.id,
                              name: cls.name,
                              level: cls.level,
                              room: cls.room,
                              capacity: cls.capacity,
                              classTeacherId: cls.classTeacherId || ''
                            });
                            setIsEditClassOpen(true);
                          }}>
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="sm" className={dangerIconButtonClass} onClick={() => setConfirmState({ type: 'class', id: cls.id })}>
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {classes.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                        No classes found. Add your first class to get started.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* DEPARTMENTS TAB */}
        <TabsContent value="departments" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className={cardTitle}>School departments</CardTitle>
                <CardDescription className={cardDescription}>Organise subjects and staff into academic departments</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedDepartments.length > 0 && (
                  <Button 
                    variant="outline" 
                    size="sm" 
                    disabled={isActionLoading}
                    className={dangerSmallButtonClass}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-department', 
                      title: 'Bulk delete departments', 
                      message: `Are you sure you want to delete ${selectedDepartments.length} selected departments?` 
                    })}
                  >
                    <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Delete ({selectedDepartments.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" className={smallOutlineButtonClass} onClick={() => setIsImportOpen('departments')}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" strokeWidth={1.5} /> Import departments
                </Button>
                <Dialog open={isAddDeptOpen} onOpenChange={setIsAddDeptOpen}>
                  <DialogTrigger asChild>
                    <Button className={primaryButtonClass} onClick={() => setDeptForm({ id: '', name: '', head_of_department_id: '' })}>
                      <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add department
                    </Button>
                  </DialogTrigger>
                  <DialogContent className={quietDialog}>
                    <DialogHeader>
                      <DialogTitle className={dialogTitle}>Add new department</DialogTitle>
                      <DialogDescription className={dialogDescription}>Create a new academic department</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={(e) => handleDeptSubmit(e, false)} className="space-y-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Department name</Label>
                        <Input required placeholder="e.g. Science" value={deptForm.name} onChange={e => setDeptForm({ ...deptForm, name: e.target.value })} onBlur={e => setDeptForm({ ...deptForm, name: standardizeDepartmentName(e.target.value) })} />
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="block w-full text-xs font-medium text-[color:var(--sa-text-3)]">Popular departments</span>
                          {(recommendations.departments && recommendations.departments.length > 0 ? recommendations.departments : ['Science', 'Mathematics', 'Languages', 'Humanities', 'Business', 'ICT']).map(dept => (
                            <button
                              key={dept}
                              type="button"
                              onClick={() => setDeptForm({ ...deptForm, name: dept })}
                              className="sa-ease rounded-full border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-card)] hover:text-[color:var(--sa-text)]"
                            >
                              {dept}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Head of department (optional)</Label>
                        <Combobox
                          options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                          value={deptForm.head_of_department_id}
                          onValueChange={v => setDeptForm({ ...deptForm, head_of_department_id: v })}
                          placeholder="Select head of department"
                        />
                      </div>
                      <DialogFooter>
                        <SubmitButton loading={isActionLoading} loadingText="Creating..." className={primaryButtonClass}>Create department</SubmitButton>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <Table>
                <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={cn(tableHeadClass, "w-[50px]")}>
                      <Checkbox 
                        checked={selectedDepartments.length === departments.length && departments.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedDepartments(departments.map(d => d.id));
                          else setSelectedDepartments([]);
                        }}
                      />
                    </TableHead>
                    <TableHead className={tableHeadClass}>Department name</TableHead>
                    <TableHead className={tableHeadClass}>Head of department</TableHead>
                    <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {departments.map((dept) => (
                    <TableRow key={dept.id} className={cn(tableRowClass, selectedDepartments.includes(dept.id) && "sa-active-row")}>
                      <TableCell className="py-2.5">
                        <Checkbox 
                          checked={selectedDepartments.includes(dept.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedDepartments([...selectedDepartments, dept.id]);
                            else setSelectedDepartments(selectedDepartments.filter(id => id !== dept.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{dept.name}</TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">
                        {dept.head_of_department?.full_name || <span className="text-[color:var(--sa-text-3)]">Unassigned</span>}
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => {
                            setDeptForm({ id: dept.id, name: dept.name, head_of_department_id: dept.head_of_department_id || '' });
                            setIsEditDeptOpen(true);
                          }}>
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="sm" className={dangerIconButtonClass} onClick={() => setConfirmState({ type: 'department', id: dept.id })}>
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {departments.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                        No departments found. Add your first department to get started.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Dialog open={isEditDeptOpen} onOpenChange={setIsEditDeptOpen}>
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className={dialogTitle}>Edit department</DialogTitle>
                <DialogDescription className={dialogDescription}>Update department details</DialogDescription>
              </DialogHeader>
              <form onSubmit={(e) => handleDeptSubmit(e, true)} className="space-y-4">
                <div className="space-y-2">
                  <Label className={fieldLabel}>Department name</Label>
                  <Input required placeholder="e.g. Science" value={deptForm.name} onChange={e => setDeptForm({ ...deptForm, name: e.target.value })} onBlur={e => setDeptForm({ ...deptForm, name: standardizeDepartmentName(e.target.value) })} />
                </div>
                <div className="space-y-2">
                  <Label className={fieldLabel}>Head of department (optional)</Label>
                  <Combobox
                    options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                    value={deptForm.head_of_department_id}
                    onValueChange={v => setDeptForm({ ...deptForm, head_of_department_id: v })}
                    placeholder="Select head of department"
                  />
                </div>
                <DialogFooter>
                  <SubmitButton loading={isActionLoading} loadingText="Updating..." className={primaryButtonClass}>Update department</SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* SUBJECTS TAB */}
        <TabsContent value="subjects" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className={cardTitle}>Subjects curriculum</CardTitle>
                <CardDescription className={cardDescription}>Manage subjects and department heads</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedSubjects.length > 0 && (
                  <Button 
                    variant="outline" 
                    size="sm" 
                    disabled={isActionLoading}
                    className={dangerSmallButtonClass}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-subject', 
                      title: 'Bulk delete subjects', 
                      message: `Are you sure you want to delete ${selectedSubjects.length} selected subjects? This will remove all their associations.` 
                    })}
                  >
                    <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Delete ({selectedSubjects.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" className={smallOutlineButtonClass} onClick={() => setIsImportOpen('subjects')}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" strokeWidth={1.5} /> Import subjects
                </Button>
                <Dialog open={isAddSubjectOpen} onOpenChange={setIsAddSubjectOpen}>
                <DialogTrigger asChild>
                  <Button className={primaryButtonClass} onClick={() => setSubjectForm({ id: '', name: '', department: '', headTeacherId: '', code: '' })}>
                    <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add subject
                  </Button>
                </DialogTrigger>
                <DialogContent className={quietDialog}>
                  <DialogHeader>
                    <DialogTitle className={dialogTitle}>Add new subject</DialogTitle>
                    <DialogDescription className={dialogDescription}>Add a new subject to the curriculum</DialogDescription>
                  </DialogHeader>
                  <form onSubmit={(e) => handleSubjectSubmit(e, false)} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Subject name</Label>
                        <Input 
                          required 
                          placeholder="e.g. Mathematics" 
                          value={subjectForm.name} 
                          onChange={e => {
                            const newName = e.target.value;
                            const oldAutoCode = generateSubjectCode(subjectForm.name);
                            const newAutoCode = generateSubjectCode(newName);
                            
                            setSubjectForm({ 
                              ...subjectForm, 
                              name: newName,
                              code: (!subjectForm.code || subjectForm.code === oldAutoCode) ? newAutoCode : subjectForm.code
                            });
                          }}
                          onBlur={e => {
                             const stdName = standardizeSubjectName(e.target.value);
                             const oldAutoCode = generateSubjectCode(subjectForm.name);
                             const newAutoCode = generateSubjectCode(stdName);
                             setSubjectForm({
                               ...subjectForm,
                               name: stdName,
                               code: (!subjectForm.code || subjectForm.code === oldAutoCode) ? newAutoCode : subjectForm.code
                             });
                           }}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Code</Label>
                        <Input placeholder="e.g. MAT101" value={subjectForm.code} onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })} />
                      </div>
                    </div>

                    <div className="space-y-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <span className="block text-xs font-medium text-[color:var(--sa-text-3)]">Popular subjects (click to prefill)</span>
                      <div className="flex flex-wrap gap-1.5">
                        {(recommendations.subjects && recommendations.subjects.length > 0 ? recommendations.subjects : [
                          { name: 'Mathematics', code: 'MATH', dept: 'Mathematics' },
                          { name: 'English Language', code: 'ENG', dept: 'Languages' },
                          { name: 'Biology', code: 'BIO', dept: 'Science' },
                          { name: 'Chemistry', code: 'CHEM', dept: 'Science' },
                          { name: 'Physics', code: 'PHYS', dept: 'Science' },
                          { name: 'Geography', code: 'GEOG', dept: 'Humanities' },
                          { name: 'History', code: 'HIST', dept: 'Humanities' },
                          { name: 'Computer Studies', code: 'COMP', dept: 'ICT' },
                          { name: 'Business Studies', code: 'BUS', dept: 'Business' }
                        ]).map(sub => (
                          <button
                            key={sub.name}
                            type="button"
                            onClick={() => {
                              const targetDept = sub.department || sub.dept || '';
                              const deptName = departments.find(d => d.name.toLowerCase().includes(targetDept.toLowerCase()))?.name || targetDept;
                              const deptObj = departments.find(d => d.name === deptName);
                              setSubjectForm({
                                ...subjectForm,
                                name: sub.name,
                                code: sub.code || '',
                                department: deptName,
                                headTeacherId: deptObj?.head_of_department_id || ''
                              });
                            }}
                            className="sa-ease rounded-full border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
                          >
                            {sub.name}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Department</Label>
                      <div className="flex gap-2">
                        <Select 
                          value={subjectForm.department} 
                          onValueChange={v => {
                            const dept = departments.find(d => d.name === v);
                            setSubjectForm({ 
                              ...subjectForm, 
                              department: v,
                              headTeacherId: dept?.head_of_department_id || ''
                            });
                          }}
                        >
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
                          className="h-10 w-10 px-0 border-[color:var(--sa-hairline)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                          title="Create new department"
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
                                  toast({ title: "Offline Mode", description: "Department creation queued for sync." });
                                  const tempDept = { id: `temp-${Date.now()}`, name: name.trim() };
                                  setDepartments(prev => [...prev, tempDept].sort((a,b) => a.name.localeCompare(b.name)));
                                  setSubjectForm({ ...subjectForm, department: tempDept.name });
                                } else {
                                  setDepartments(prev => [...prev, newDept].sort((a,b) => a.name.localeCompare(b.name)));
                                  setSubjectForm({ ...subjectForm, department: newDept.name });
                                  toast({ title: "Success", description: "Department created" });
                                }
                              } catch(e: any) {
                                toast({ title: "Error", description: e.message || "Failed to create department", variant: "destructive" });
                              }
                            }
                          }}
                        >
                          <Plus className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Head of department</Label>
                      <Combobox
                        options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                        value={subjectForm.headTeacherId}
                        onValueChange={v => setSubjectForm({ ...subjectForm, headTeacherId: v })}
                        placeholder="Select teacher"
                      />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading} loadingText="Creating..." className={primaryButtonClass}>Create subject</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <Table>
                <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={cn(tableHeadClass, "w-[50px]")}>
                      <Checkbox 
                        checked={selectedSubjects.length === subjects.length && subjects.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedSubjects(subjects.map(s => s.id));
                          else setSelectedSubjects([]);
                        }}
                      />
                    </TableHead>
                    <TableHead className={tableHeadClass}>Code</TableHead>
                    <TableHead className={tableHeadClass}>Subject name</TableHead>
                    <TableHead className={tableHeadClass}>Department</TableHead>
                    <TableHead className={tableHeadClass}>Head of dept</TableHead>
                    <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subjects.map((sub) => (
                    <TableRow key={sub.id} className={cn(tableRowClass, selectedSubjects.includes(sub.id) && "sa-active-row")}>
                      <TableCell className="py-2.5">
                        <Checkbox 
                          checked={selectedSubjects.includes(sub.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedSubjects([...selectedSubjects, sub.id]);
                            else setSelectedSubjects(selectedSubjects.filter(id => id !== sub.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="py-2.5 font-mono text-xs text-[color:var(--sa-text-2)]">{sub.code}</TableCell>
                      <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{sub.name}</TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{sub.department}</TableCell>
                      <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{sub.headTeacherName}</TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => {
                            setSubjectForm({
                              id: sub.id,
                              name: sub.name,
                              department: sub.department,
                              headTeacherId: sub.headTeacherId || '',
                              code: sub.code
                            });
                            setIsEditSubjectOpen(true);
                          }}>
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="sm" className={dangerIconButtonClass} onClick={() => setConfirmState({ type: 'subject', id: sub.id })}>
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {subjects.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                        No subjects found. Add your first subject.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TIMETABLE TAB */}
        {/* ALLOCATIONS TAB */}
        <TabsContent value="allocations" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className={cardTitle}>Subject allocation</CardTitle>
                <CardDescription className={cardDescription}>Assign teachers to subjects for each class</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={allocationClassId} onValueChange={setAllocationClassId}>
                  <SelectTrigger className="w-[200px]">
                    <SelectValue placeholder="Select class" />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Dialog open={isAddAllocationOpen} onOpenChange={setIsAddAllocationOpen}>
                  <DialogTrigger asChild>
                    <Button className={primaryButtonClass} disabled={!allocationClassId}>
                      <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Assign subject
                    </Button>
                  </DialogTrigger>
                  <DialogContent className={quietDialog}>
                    <DialogHeader>
                      <DialogTitle className={dialogTitle}>Assign subject to class</DialogTitle>
                      <DialogDescription className={dialogDescription}>Select a subject and a teacher. To give a subject more than one teacher, use "Add teacher" on its row.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Subject</Label>
                        <Select 
                          value={allocationForm.subjectId} 
                          onValueChange={v => setAllocationForm({...allocationForm, subjectId: v})}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select subject" />
                          </SelectTrigger>
                          <SelectContent>
                            {subjects
                              .filter(s => !classSubjects.some(cs => cs.id === s.id))
                              .map(s => (
                                <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Teacher</Label>
                        <Combobox
                          options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                          value={allocationForm.teacherId}
                          onValueChange={v => setAllocationForm({...allocationForm, teacherId: v})}
                          placeholder="Select teacher"
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button onClick={handleAllocationSubmit} disabled={!allocationForm.subjectId || isActionLoading} className={primaryButtonClass}>
                        {isActionLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
                        {isActionLoading ? 'Assigning...' : 'Assign'}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              {!allocationClassId ? (
                <div className={quietEmptyState}>
                  Please select a class to view allocations.
                </div>
              ) : isLoadingAllocations ? (
                <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} /></div>
              ) : classSubjects.length === 0 ? (
                <div className={quietEmptyState}>
                  No subjects assigned to this class yet.
                </div>
              ) : (
                <Table>
                  <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                    <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                      <TableHead className={tableHeadClass}>Subject code</TableHead>
                      <TableHead className={tableHeadClass}>Subject name</TableHead>
                      <TableHead className={tableHeadClass}>Department</TableHead>
                      <TableHead className={tableHeadClass}>Assigned teachers</TableHead>
                      <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {classSubjects.map((cs) => (
                      <TableRow key={cs.id} className={tableRowClass}>
                        <TableCell className="py-2.5 font-mono text-xs text-[color:var(--sa-text-2)]">{cs.code}</TableCell>
                        <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{cs.name}</span>
                            {(cs.teachers?.length ?? 0) > 1 && (
                              <span className={chipClass}>
                                {cs.teachers?.length} teachers
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{cs.department}</TableCell>
                        <TableCell className="py-2.5">
                          <div className="flex min-w-[200px] flex-col gap-2">
                            {getClassSubjectAllocations(cs).map((allocation) => (
                              <div key={allocation.classSubjectId} className="flex items-center gap-1">
                                <Combobox
                                  className="h-8 w-[200px]"
                                  options={[
                                    { label: "Unassigned", value: "unassigned" },
                                    ...teachers.map(t => ({ label: t.fullName, value: t.id }))
                                  ]}
                                  value={allocation.teacherId || "unassigned"}
                                  onValueChange={async (newTeacherId) => {
                                    try {
                                      const { data: { session } } = await supabase.auth.getSession();
                                      if (!session) return;

                                      const teacherIdToAssign = (!newTeacherId || newTeacherId === "unassigned") ? null : newTeacherId;

                                      const result = await syncFetch(`/api/school/classes/${allocationClassId}/subjects/assign`, {
                                        method: 'POST',
                                        headers: {
                                          'Content-Type': 'application/json',
                                          'Authorization': `Bearer ${session.access_token}`
                                        },
                                        body: JSON.stringify({
                                          subjectId: cs.id,
                                          classSubjectId: allocation.classSubjectId,
                                          teacherId: teacherIdToAssign
                                        })
                                      });

                                      if (result.offline) {
                                        toast({ title: "Offline Mode", description: "Teacher update queued for sync." });
                                      } else {
                                        toast({ title: "Success", description: "Teacher updated" });
                                      }
                                      fetchAllocations(allocationClassId);
                                    } catch (e: any) {
                                      console.error("Failed to update teacher:", e);
                                      toast({
                                        title: "Error",
                                        description: e?.message || "Failed to update teacher",
                                        variant: "destructive"
                                      });
                                    }
                                  }}
                                />
                                {allocation.teacherId && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 shrink-0 text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease"
                                        aria-label={`Remove ${allocation.teacherName || 'teacher'} from ${cs.name}`}
                                        disabled={removingTeacherAllocationId === allocation.classSubjectId}
                                        onClick={() => handleRemoveTeacherAssignment(cs, allocation)}
                                      >
                                        {removingTeacherAllocationId === allocation.classSubjectId ? (
                                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                        ) : (
                                          <UserMinus className="h-4 w-4" strokeWidth={1.5} />
                                        )}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>Remove teacher assignment</TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                            ))}
                            {(() => {
                              const allocatedIds = new Set(
                                getClassSubjectAllocations(cs)
                                  .map((allocation) => allocation.teacherId)
                                  .filter((id): id is string => Boolean(id)),
                              );
                              const hasAvailableTeachers = teachers.some((t) => !allocatedIds.has(t.id));
                              return (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-fit px-2 text-xs font-medium text-[color:var(--sa-accent-text)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-accent-text)] sa-ease"
                                  disabled={!hasAvailableTeachers}
                                  title={hasAvailableTeachers ? undefined : 'All teachers are already assigned to this subject'}
                                  onClick={() => {
                                    setAddTeacherTarget(cs);
                                    setAddTeacherSelection('');
                                  }}
                                >
                                  <UserPlus className="mr-1 h-3.5 w-3.5" strokeWidth={1.5} /> Add teacher
                                </Button>
                              );
                            })()}
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 text-right">
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className={dangerIconButtonClass}
                            onClick={() => handleRemoveAllocation(cs.id)}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Dialog
            open={!!addTeacherTarget}
            onOpenChange={(open) => {
              if (!open) {
                setAddTeacherTarget(null);
                setAddTeacherSelection('');
              }
            }}
          >
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className={dialogTitle}>Add teacher to {addTeacherTarget?.name}</DialogTitle>
                <DialogDescription className={dialogDescription}>
                  Assign an additional teacher to this subject. Existing teachers are kept.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label className={fieldLabel}>Teacher</Label>
                <Combobox
                  options={addTeacherTarget
                    ? teachers
                        .filter((t) =>
                          !getClassSubjectAllocations(addTeacherTarget).some((a) => a.teacherId === t.id),
                        )
                        .map((t) => ({ label: t.fullName, value: t.id }))
                    : []}
                  value={addTeacherSelection}
                  onValueChange={setAddTeacherSelection}
                  placeholder="Select teacher"
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={handleAddTeacherToSubject}
                  disabled={!addTeacherSelection || isAddingTeacher}
                  className={primaryButtonClass}
                >
                  {isAddingTeacher && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
                  {isAddingTeacher ? 'Adding...' : 'Add teacher'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="timetable" className="mt-6 space-y-6">
          <TimetableManagement />
        </TabsContent>

        {/* GRADING SCALES TAB */}
        <TabsContent value="grading-scales" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <div className="flex flex-row flex-wrap items-start justify-between gap-4">
                <div>
                  <CardTitle className={cardTitle}>Grading scales</CardTitle>
                  <CardDescription className={cardDescription}>Manage grading schemes for different grade groups</CardDescription>
                </div>
                <Dialog open={isAddScaleOpen} onOpenChange={setIsAddScaleOpen}>
                  <DialogTrigger asChild>
                    <Button className={primaryButtonClass} onClick={() => setScaleForm({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: activeGradingTab })}>
                      <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add grade scale
                    </Button>
                  </DialogTrigger>
                  <DialogContent className={quietDialog}>
                    <DialogHeader>
                      <DialogTitle className={dialogTitle}>Add grading scale</DialogTitle>
                    </DialogHeader>
                    <form onSubmit={(e) => handleScaleSubmit(e, false)} className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Grade (e.g. A+ or 1)</Label>
                          <Input required value={scaleForm.grade} onChange={e => setScaleForm({ ...scaleForm, grade: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Min %</Label>
                          <Input type="number" required value={scaleForm.min_percentage} onChange={e => setScaleForm({ ...scaleForm, min_percentage: parseInt(e.target.value) })} />
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Max %</Label>
                          <Input type="number" required value={scaleForm.max_percentage} onChange={e => setScaleForm({ ...scaleForm, max_percentage: parseInt(e.target.value) })} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Description</Label>
                          <Input value={scaleForm.description} onChange={e => setScaleForm({ ...scaleForm, description: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                           <Label className={fieldLabel}>Section</Label>
                           <Select 
                             value={scaleForm.section || 'standard'} 
                             onValueChange={v => setScaleForm({ ...scaleForm, section: v })}
                           >
                             <SelectTrigger>
                               <SelectValue placeholder="Select section" />
                             </SelectTrigger>
                             <SelectContent>
                               <SelectItem value="preschool">Pre-School (Baby Class – KG)</SelectItem>
                               <SelectItem value="primary-junior">Grade 1 - 4 (Primary Junior)</SelectItem>
                               <SelectItem value="primary-senior">Grade 5 - 7 (Primary Senior)</SelectItem>
                               <SelectItem value="standard">Secondary (Form 1 - Grade 12)</SelectItem>
                             </SelectContent>
                           </Select>
                        </div>
                      </div>
                      <DialogFooter>
                        <SubmitButton loading={isActionLoading} className={primaryButtonClass}>Save</SubmitButton>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <Tabs value={activeGradingTab} onValueChange={setActiveGradingTab} className="w-full">
                <TabsList className="mb-6 grid h-auto w-full grid-cols-4 rounded-lg bg-[color:var(--sa-raised)] p-1">
                  <TabsTrigger value="preschool" className="sa-ease rounded-md text-xs font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Pre-School</TabsTrigger>
                  <TabsTrigger value="primary-junior" className="sa-ease rounded-md text-xs font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Grade 1 - 4</TabsTrigger>
                  <TabsTrigger value="primary-senior" className="sa-ease rounded-md text-xs font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Grade 5 - 7</TabsTrigger>
                  <TabsTrigger value="standard" className="sa-ease rounded-md text-xs font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Secondary (Form 1 - Grade 12)</TabsTrigger>
                </TabsList>

                {['preschool', 'primary-junior', 'primary-senior', 'standard'].map((group) => {
                  const filteredScales = gradingScales.filter(scale => {
                    // Use explicit section if available
                    if (scale.section) return (scale.section === 'secondary' ? 'standard' : scale.section) === group;
                    
                    // Fallback to name-based logic for legacy data
                    const g = scale.grade.toUpperCase();
                    if (group === 'primary-senior') return ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F'].includes(g);
                    if (group === 'primary-junior') return ['A RED', 'B ORANGE', 'C YELLOW', 'D BLUE'].some(prefix => g.includes(prefix));
                    if (group === 'standard') return !isNaN(parseInt(g)) || ['D', 'E', 'U', 'MERIT', 'PASS', 'FAIL', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'].includes(g);
                    return false;
                  });

                  const getGroupDefaults = (group: string) => {
                    if (group === 'preschool') return [
                      { grade: "Excelling", min_percentage: 75, max_percentage: 100, description: "Consistently exceeds expectations" },
                      { grade: "Achieving", min_percentage: 50, max_percentage: 74, description: "Meets expectations" },
                      { grade: "Developing", min_percentage: 25, max_percentage: 49, description: "Working towards expectations" },
                      { grade: "Emerging", min_percentage: 0, max_percentage: 24, description: "Beginning to show understanding" },
                    ];
                    if (group === 'primary-senior') return [
                      { grade: "A+", min_percentage: 86, max_percentage: 100, description: "Distinction" },
                      { grade: "A", min_percentage: 76, max_percentage: 85, description: "Distinction" },
                      { grade: "B+", min_percentage: 66, max_percentage: 75, description: "Merit" },
                      { grade: "B", min_percentage: 56, max_percentage: 65, description: "Credit" },
                      { grade: "C+", min_percentage: 46, max_percentage: 55, description: "Definite Pass" },
                      { grade: "C", min_percentage: 40, max_percentage: 45, description: "Pass" },
                      { grade: "F", min_percentage: 0, max_percentage: 39, description: "Fail" },
                    ];
                    if (group === 'primary-junior') return [
                      { grade: "A Red", min_percentage: 75, max_percentage: 100, description: "Excellent" },
                      { grade: "B Orange", min_percentage: 60, max_percentage: 74, description: "Very Good" },
                      { grade: "C Yellow", min_percentage: 50, max_percentage: 59, description: "Good" },
                      { grade: "D Blue", min_percentage: 0, max_percentage: 49, description: "Average Below" },
                    ];
                    return [
                      { grade: "One", min_percentage: 75, max_percentage: 100, description: "Distinction" },
                      { grade: "Two", min_percentage: 70, max_percentage: 74, description: "Distinction" },
                      { grade: "Three", min_percentage: 65, max_percentage: 69, description: "Merit" },
                      { grade: "Four", min_percentage: 60, max_percentage: 64, description: "Merit" },
                      { grade: "Five", min_percentage: 55, max_percentage: 59, description: "Credit" },
                      { grade: "Six", min_percentage: 50, max_percentage: 54, description: "Credit" },
                      { grade: "Seven", min_percentage: 45, max_percentage: 49, description: "Satisfactory" },
                      { grade: "Eight", min_percentage: 40, max_percentage: 44, description: "Satisfactory" },
                      { grade: "Nine", min_percentage: 0, max_percentage: 39, description: "Unsatisfactory" },
                    ];
                  };

                  const displayScales = filteredScales.length > 0 ? filteredScales : getGroupDefaults(group);

                  return (
                    <TabsContent key={group} value={group} className="space-y-4">
                      <Table>
                        <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                          <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                            <TableHead className={tableHeadClass}>Grade</TableHead>
                            <TableHead className={tableHeadClass}>Range</TableHead>
                            <TableHead className={tableHeadClass}>Description</TableHead>
                            <TableHead className={cn(tableHeadClass, "text-right")}>Status</TableHead>
                            <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {displayScales.map((scale: any, sIdx: number) => (
                            <TableRow key={scale.id || `default-${sIdx}`} className={tableRowClass}>
                              <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">
                                <div className="flex items-center gap-2">
                                  {scale.grade}
                                  {!scale.id && <span className={chipClass}>Default</span>}
                                </div>
                              </TableCell>
                              <TableCell className="py-2.5 tabular-nums text-[color:var(--sa-text-2)]">
                                {group === 'primary-senior' && scale.max_percentage > 100
                                  ? `${scale.min_percentage} - ${scale.max_percentage} (out of 150 marks)`
                                  : `${scale.min_percentage}% - ${scale.max_percentage}%`}
                              </TableCell>
                              <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{scale.description}</TableCell>
                              <TableCell className="py-2.5 text-right">
                                {!scale.id ? (
                                  <span className="inline-flex items-center gap-1.5 text-xs text-[color:var(--sa-text-3)]">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-text-3)]" />
                                    System active
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-xs text-[color:var(--sa-positive)]">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                                    Custom override
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="py-2.5 text-right">
                                <div className="flex justify-end gap-1">
                                  <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => {
                                    setScaleForm({
                                      ...scale,
                                      section: scale.section === 'secondary' ? 'standard' : (scale.section || group)
                                    });
                                    setIsEditScaleOpen(true);
                                  }}>
                                    <Edit className="h-4 w-4" strokeWidth={1.5} />
                                  </Button>
                                  {scale.id && scale.school_id === currentSchoolId && (
                                    <Button variant="ghost" size="sm" className={dangerIconButtonClass} onClick={() => setConfirmState({ type: 'scale', id: scale.id })}>
                                      <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TabsContent>
                  );
                })}
              </Tabs>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="grading-weights" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className={cardTitle}>Assessment weights</CardTitle>
                <CardDescription className={cardDescription}>Define weightage for different assessment types</CardDescription>
              </div>
              <Dialog open={isAddWeightOpen} onOpenChange={setIsAddWeightOpen}>
                <DialogTrigger asChild>
                  <Button className={primaryButtonClass} onClick={() => setWeightForm({ id: '', assessment_type: '', weight_percentage: 0 })}>
                    <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add weight
                  </Button>
                </DialogTrigger>
                <DialogContent className={quietDialog}>
                  <DialogHeader>
                    <DialogTitle className={dialogTitle}>Add assessment weight</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={(e) => handleWeightSubmit(e, false)} className="space-y-4">
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Assessment type</Label>
                      <Select value={weightForm.assessment_type} onValueChange={v => setWeightForm({ ...weightForm, assessment_type: v })}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Exam">Exam</SelectItem>
                          <SelectItem value="Quiz">Quiz</SelectItem>
                          <SelectItem value="Assignment">Assignment</SelectItem>
                          <SelectItem value="Project">Project</SelectItem>
                          <SelectItem value="Participation">Participation</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Weight percentage (%)</Label>
                      <Input type="number" required value={weightForm.weight_percentage} onChange={e => setWeightForm({ ...weightForm, weight_percentage: parseInt(e.target.value) })} />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading} className={primaryButtonClass}>Save</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent className="pt-5">
              <Table>
                <TableHeader className="[&_tr]:border-[color:var(--sa-hairline)]">
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={tableHeadClass}>Assessment type</TableHead>
                    <TableHead className={cn(tableHeadClass, "text-right")}>Weight</TableHead>
                    <TableHead className={cn(tableHeadClass, "text-right")}>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {gradingWeights.map((weight) => (
                    <TableRow key={weight.id} className={tableRowClass}>
                      <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{weight.assessment_type}</TableCell>
                      <TableCell className="py-2.5 text-right tabular-nums text-[color:var(--sa-text-2)]">{weight.weight_percentage}%</TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" className={ghostIconButtonClass} onClick={() => {
                            setWeightForm(weight);
                            setIsEditWeightOpen(true);
                          }}>
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="sm" className={dangerIconButtonClass} onClick={() => setConfirmState({ type: 'weight', id: weight.id })}>
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {gradingWeights.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                        No weights defined.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="grade-calculation" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <CardTitle className={cardTitle}>Calculate term grades</CardTitle>
              <CardDescription className={cardDescription}>
                Automatically calculate student grades based on assessment weights and grading scales.
                This will process all assignments and submissions for the selected class/subject.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className={fieldLabel}>Class</Label>
                    <Select value={calcForm.classId} onValueChange={v => { setCalcForm(prev => ({ ...prev, classId: v })); setGradeStatus([]); }}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select class" />
                      </SelectTrigger>
                      <SelectContent>
                        <div className="grid grid-cols-2 gap-2 p-2 md:grid-cols-3">
                          <SelectItem value="all" className="w-full justify-center">All classes</SelectItem>
                          {classes.map(c => (
                            <SelectItem key={c.id} value={c.id} className="w-full justify-center">{c.name}</SelectItem>
                          ))}
                        </div>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className={fieldLabel}>Subject (optional)</Label>
                    <Select value={calcForm.subjectId} onValueChange={v => { setCalcForm(prev => ({ ...prev, subjectId: v })); setGradeStatus([]); }}>
                      <SelectTrigger>
                        <SelectValue placeholder="All subjects" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All subjects</SelectItem>
                        {subjects.map(s => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Term</Label>
                      <Select
                        value={calcForm.term}
                        onValueChange={v => {
                          setCalcForm(prev => ({ ...prev, term: v }));
                          setGradeStatus([]);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select term" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Term 1">Term 1</SelectItem>
                          <SelectItem value="Term 2">Term 2</SelectItem>
                          <SelectItem value="Term 3">Term 3</SelectItem>
                          {calcForm.term && !['Term 1', 'Term 2', 'Term 3'].includes(calcForm.term) && (
                            <SelectItem value={calcForm.term}>{calcForm.term}</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Test type</Label>
                      <Select value={calcForm.examType} onValueChange={v => { setCalcForm(prev => ({ ...prev, examType: v })); setGradeStatus([]); }}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableExamTypes.map(type => (
                            <SelectItem key={type} value={type}>{type}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className={fieldLabel}>Academic year</Label>
                      <Input value={calcForm.academicYear} onChange={e => { setCalcForm(prev => ({ ...prev, academicYear: e.target.value })); setGradeStatus([]); }} placeholder="e.g. 2024" className="tabular-nums" />
                    </div>
                  </div>

                  <div className="flex items-start gap-3 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                    <Checkbox 
                      id="skip-calc" 
                      checked={calcForm.skipCalculation} 
                      onCheckedChange={(checked) => setCalcForm({ ...calcForm, skipCalculation: !!checked })} 
                    />
                    <div className="grid gap-1.5 leading-none">
                      <label
                        htmlFor="skip-calc"
                        className="cursor-pointer text-sm font-medium leading-none text-[color:var(--sa-text)] peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                      >
                        Use direct mark entry (from gradebook)
                      </label>
                      <p className="text-xs text-[color:var(--sa-text-3)]">
                        Tick this to skip calculating from assignments and use the final percentages entered by teachers.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                    <Dialog open={isPublishModalOpen} onOpenChange={(open) => {
                      setIsPublishModalOpen(open);
                      if (open) {
                        setGradeStatus([]);
                      }
                    }}>
                      <DialogTrigger asChild>
                        <Button
                          className={cn(primaryButtonClass, "w-full")}
                          disabled={!calcForm.term || !calcForm.academicYear || !calcForm.examType}
                          onClick={() => setGradeStatus([])}
                        >
                          <ClipboardList className="mr-2 h-4 w-4" strokeWidth={1.5} />
                          Check readiness
                        </Button>
                      </DialogTrigger>
                      <DialogContent className={cn(quietDialog, "sm:max-w-[700px] max-h-[85vh] overflow-y-auto")}>
                        <DialogHeader>
                          <DialogTitle className={dialogTitle}>Check readiness</DialogTitle>
                          <DialogDescription className={dialogDescription}>
                            Check if all subjects are submitted before viewing or printing results.
                          </DialogDescription>
                        </DialogHeader>

                        <div className="space-y-4 py-4">
                          {gradeStatus.length === 0 && !isCheckingStatus && (
                            <div className="space-y-4 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-8 text-center">
                              <p className="text-sm font-medium text-[color:var(--sa-text)]">
                                Click <strong className="font-medium">Check status</strong> below to check submission readiness for:
                              </p>
                              <div>
                                <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 py-1.5 text-xs tabular-nums text-[color:var(--sa-text-2)]">
                                  <span>Class: {calcForm.classId === 'all' ? 'All Classes' : classes.find(c => c.id === calcForm.classId)?.name || 'Selected Class'}</span>
                                  <span>•</span>
                                  <span>Term: {calcForm.term}</span>
                                  <span>•</span>
                                  <span>Type: {calcForm.examType}</span>
                                  <span>•</span>
                                  <span>Year: {calcForm.academicYear}</span>
                                </div>
                              </div>
                              <div className="pt-1">
                                <Button
                                  onClick={handleCheckStatus}
                                  disabled={isCheckingStatus}
                                  className={cn(primaryButtonClass, "px-6")}
                                >
                                  {isCheckingStatus ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : null}
                                  Check status
                                </Button>
                              </div>
                            </div>
                          )}

                          {isCheckingStatus && gradeStatus.length === 0 && (
                            <div className="flex flex-col items-center justify-center space-y-3 p-12">
                              <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                              <p className="text-sm text-[color:var(--sa-text-3)]">Checking submission status...</p>
                            </div>
                          )}
                          {gradeStatus.length > 0 && (() => {
                            const submittedList = gradeStatus.filter(s => s.status === 'Submitted' || s.status === 'Published');
                            const pendingList = gradeStatus.filter(s => s.status !== 'Submitted' && s.status !== 'Published');
                            
                            const getUniqueTeachers = (list: any[]) => {
                              const teachers = new Set<string>();
                              list.forEach(s => {
                                if (s.teacher && s.teacher !== 'Unassigned') {
                                  s.teacher.split(', ').forEach((t: string) => teachers.add(t));
                                }
                              });
                              return teachers.size;
                            };

                            const submittedTeachersCount = getUniqueTeachers(submittedList);
                            const pendingTeachersCount = getUniqueTeachers(pendingList);

                            return (
                              <Tabs defaultValue="submitted" className="w-full">
                                <div className="mb-4 flex flex-col items-center justify-between gap-2 border-b border-[color:var(--sa-hairline)] pb-2 sm:flex-row">
                                  <TabsList className="rounded-lg bg-[color:var(--sa-raised)] p-1">
                                    <TabsTrigger value="submitted" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Submitted</TabsTrigger>
                                    <TabsTrigger value="pending" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Not submitted</TabsTrigger>
                                  </TabsList>
                                  <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={handleCheckStatus} disabled={isCheckingStatus} className={smallOutlineButtonClass}>
                                      {isCheckingStatus ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" strokeWidth={1.5} /> : null}
                                      Check status
                                    </Button>
                                    <Button variant="ghost" size="sm" onClick={handleDownloadPDF} className="h-8 px-2 text-xs font-medium text-[color:var(--sa-accent-text)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-accent-text)] sa-ease">
                                      <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />
                                      Download PDF
                                    </Button>
                                  </div>
                                </div>

                                <TabsContent value="submitted" className="mt-0 space-y-4">
                                  <div className="flex flex-wrap gap-3">
                                    <div className={cn(chipClass, "tabular-nums")}>
                                      Submitted subjects: {submittedList.length}
                                    </div>
                                    <div className={cn(chipClass, "tabular-nums")}>
                                      Submitted teachers: {submittedTeachersCount}
                                    </div>
                                  </div>
                                  <div className="max-h-[50vh] overflow-y-auto rounded-md border border-[color:var(--sa-hairline)]">
                                    <Table>
                                      <TableHeader className="sticky top-0 z-10 bg-[color:var(--sa-card)] [&_tr]:border-[color:var(--sa-hairline)]">
                                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                          <TableHead className={tableHeadClass}>Subject</TableHead>
                                          <TableHead className={tableHeadClass}>Teacher</TableHead>
                                          <TableHead className={tableHeadClass}>Status</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {submittedList.map(s => (
                                          <TableRow key={s.id} className={tableRowClass}>
                                            <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{s.name}</TableCell>
                                            <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{s.teacher}</TableCell>
                                            <TableCell className="py-2.5">
                                              <span className={cn(
                                                "inline-flex items-center gap-1.5 text-xs font-medium",
                                                s.status === 'Published' ? 'text-[color:var(--sa-positive)]' : 'text-[color:var(--sa-accent-text)]'
                                              )}>
                                                <span className={cn(
                                                  "h-1.5 w-1.5 rounded-full",
                                                  s.status === 'Published' ? 'bg-[color:var(--sa-positive)]' : 'bg-[color:var(--sa-accent)]'
                                                )} />
                                                {s.status}
                                              </span>
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                        {submittedList.length === 0 && (
                                          <TableRow>
                                            <TableCell colSpan={3} className="py-4 text-center text-sm text-[color:var(--sa-text-3)]">
                                              No submitted subjects found.
                                            </TableCell>
                                          </TableRow>
                                        )}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </TabsContent>

                                <TabsContent value="pending" className="mt-0 space-y-4">
                                  <div className="flex flex-wrap gap-3">
                                    <div className={cn(chipClass, "tabular-nums")}>
                                      Pending subjects: {pendingList.length}
                                    </div>
                                    <div className={cn(chipClass, "tabular-nums")}>
                                      Pending teachers: {pendingTeachersCount}
                                    </div>
                                  </div>
                                  <div className="max-h-[50vh] overflow-y-auto rounded-md border border-[color:var(--sa-hairline)]">
                                    <Table>
                                      <TableHeader className="sticky top-0 z-10 bg-[color:var(--sa-card)] [&_tr]:border-[color:var(--sa-hairline)]">
                                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                          <TableHead className={tableHeadClass}>Subject</TableHead>
                                          <TableHead className={tableHeadClass}>Teacher</TableHead>
                                          <TableHead className={tableHeadClass}>Status</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {pendingList.map(s => (
                                          <TableRow key={s.id} className={tableRowClass}>
                                            <TableCell className="py-2.5 font-medium text-[color:var(--sa-text)]">{s.name}</TableCell>
                                            <TableCell className="py-2.5 text-[color:var(--sa-text-2)]">{s.teacher}</TableCell>
                                            <TableCell className="py-2.5">
                                              <span className={cn(
                                                "inline-flex items-center gap-1.5 text-xs font-medium",
                                                s.status === 'Draft' ? 'text-amber-600 dark:text-amber-400' : 'text-[color:var(--sa-text-3)]'
                                              )}>
                                                <span className={cn(
                                                  "h-1.5 w-1.5 rounded-full",
                                                  s.status === 'Draft' ? 'bg-amber-500' : 'bg-[color:var(--sa-text-3)]'
                                                )} />
                                                {s.status}
                                              </span>
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                        {pendingList.length === 0 && (
                                          <TableRow>
                                            <TableCell colSpan={3} className="py-4 text-center text-sm text-[color:var(--sa-text-3)]">
                                              All subjects have been submitted.
                                            </TableCell>
                                          </TableRow>
                                        )}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </TabsContent>
                              </Tabs>
                            );
                          })()}
                        </div>
                      </DialogContent>
                    </Dialog>

                    <Dialog open={isMigrateModalOpen} onOpenChange={setIsMigrateModalOpen}>
                      <DialogTrigger asChild>
                        <Button
                          variant="outline"
                          className={cn(outlineButtonClass, "w-full")}
                          disabled={!calcForm.classId || calcForm.classId === 'all' || !calcForm.term || !calcForm.examType || !calcForm.academicYear}
                        >
                          <ArrowRightLeft className="mr-2 h-4 w-4" strokeWidth={1.5} /> Move grades
                        </Button>
                      </DialogTrigger>
                      <DialogContent className={quietDialog}>
                        <DialogHeader>
                          <DialogTitle className={dialogTitle}>Bulk move grades</DialogTitle>
                          <DialogDescription className={cn(dialogDescription, "[&_strong]:font-medium [&_strong]:text-[color:var(--sa-text)]")}>
                            Moving grades for <strong>{calcForm.examType}</strong> ({calcForm.term}, {calcForm.academicYear}) to a different assessment type for{' '}
                            <strong>
                              {calcForm.subjectId && calcForm.subjectId !== 'all'
                                ? subjects.find(s => s.id === calcForm.subjectId)?.name || 'selected subject'
                                : 'all subjects in this class'}
                            </strong>.
                          </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Destination assessment type</Label>
                            <Select value={targetExamType} onValueChange={setTargetExamType}>
                              <SelectTrigger>
                                <SelectValue placeholder="Select destination..." />
                              </SelectTrigger>
                              <SelectContent>
                                {allMigrationTargets.map(type => (
                                  <SelectItem key={type} value={type}>{type}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <DialogFooter>
                          <Button variant="outline" onClick={() => setIsMigrateModalOpen(false)} className={outlineButtonClass}>Cancel</Button>
                          <Button onClick={handleMigrateGrades} disabled={isMigrating || !targetExamType} className={primaryButtonClass}>
                            {isMigrating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <ArrowRightLeft className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                            Confirm move
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>

                <div className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-6">
                  <h3 className="mb-4 text-base font-medium text-[color:var(--sa-text)]">How calculation works</h3>
                  <ul className="list-inside list-disc space-y-2 text-sm text-[color:var(--sa-text-2)] [&_strong]:font-medium [&_strong]:text-[color:var(--sa-text)]">
                    <li>Ensure <strong>Grading Scales</strong> are defined (e.g., A = 90-100%).</li>
                    <li>Ensure <strong>Assessment Weights</strong> are set (e.g., Exam = 40%).</li>
                    <li>The system aggregates all graded submissions for each student.</li>
                    <li>Scores are weighted according to assessment types.</li>
                    <li>Final percentage is matched against grading scales to assign a letter grade.</li>
                    <li>Results are stored in student records and appear on report cards.</li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="printer" className="mt-6 space-y-6">
          <ResultPrinter />
        </TabsContent>

        <TabsContent value="promotions" className="mt-6 space-y-6">
          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <CardTitle className={cardTitle}>Bulk class upgrade</CardTitle>
              <CardDescription className={cardDescription}>
                Move every student in a class to the next grade level for a new academic year. Students already enrolled in the target year are skipped, and you can exclude individual students before confirming.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-5">
              <div className="flex flex-col gap-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4 md:flex-row md:items-end">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="bulk-upgrade-source-class" className={fieldLabel}>Class to upgrade</Label>
                  <Select value={bulkUpgradeSourceClassId} onValueChange={handleBulkUpgradeSourceChange}>
                    <SelectTrigger id="bulk-upgrade-source-class">
                      <SelectValue placeholder="Select current class" />
                    </SelectTrigger>
                    <SelectContent>
                      {classes.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-full space-y-2 md:w-[200px]">
                  <Label htmlFor="bulk-upgrade-target-year" className={fieldLabel}>Target academic year</Label>
                  <Input
                    id="bulk-upgrade-target-year"
                    value={bulkUpgradeTargetYear}
                    onChange={(e) => handleBulkUpgradeYearChange(e.target.value)}
                    placeholder="e.g. 2027"
                    className="tabular-nums"
                  />
                </div>
                <Button
                  onClick={handlePreviewBulkUpgrade}
                  disabled={isBulkUpgradeLoading || !bulkUpgradeSourceClassId || !bulkUpgradeTargetYear.trim()}
                  className={primaryButtonClass}
                >
                  {isBulkUpgradeLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />
                      Checking...
                    </>
                  ) : (
                    "Preview students"
                  )}
                </Button>
              </div>

              {bulkUpgradePreview && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={chipClass}>
                      Eligible
                      <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                        {bulkUpgradePreview.eligibleCount ?? bulkUpgradeStudents.length}
                      </span>
                    </span>
                    <span className={chipClass}>
                      Already moved
                      <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                        {bulkUpgradePreview.alreadyMovedCount ?? 0}
                      </span>
                    </span>
                    <span className={chipClass}>
                      Target year
                      <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                        {bulkUpgradePreview.targetAcademicYear}
                      </span>
                    </span>
                  </div>

                  {(bulkUpgradePreview.nextLevelClasses?.length ?? 0) === 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-2.5 text-sm text-[color:var(--sa-text-2)]">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.5} />
                      <p>
                        No class exists at the next grade level. Create the next class first, or pick a target class manually. To graduate the final class, use academic promotions and repetitions below.
                      </p>
                    </div>
                  )}

                  {bulkUpgradeStudents.length === 0 ? (
                    <div className={quietEmptyState}>
                      No students in {bulkUpgradePreview.sourceClass?.name || 'this class'} still need to be moved to {bulkUpgradePreview.targetAcademicYear}.
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-4 md:grid-cols-[280px_1fr]">
                        <div className="space-y-2">
                          <Label htmlFor="bulk-upgrade-target-class" className={fieldLabel}>Move selected students to</Label>
                          <Select value={bulkUpgradeTargetClassId} onValueChange={setBulkUpgradeTargetClassId}>
                            <SelectTrigger id="bulk-upgrade-target-class">
                              <SelectValue placeholder="Select target class" />
                            </SelectTrigger>
                            <SelectContent>
                              {(bulkUpgradePreview.allClasses || []).map((c: any) => {
                                const existingCount = bulkUpgradePreview.targetEnrollmentCounts?.[c.id] ?? 0;
                                const blocked = bulkUpgradeBlockedTargetClassIds.includes(c.id);
                                return (
                                  <SelectItem key={c.id} value={c.id} disabled={blocked}>
                                    {c.name}{existingCount > 0 ? ` · ${existingCount} already` : ''}{blocked ? ' (blocked)' : ''}
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-4 py-3 text-sm text-[color:var(--sa-text-2)]">
                          <p>
                            <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{selectedBulkUpgradeStudents.length}</span> of{' '}
                            <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{bulkUpgradeStudents.length}</span> students selected.
                            {bulkUpgradeTargetClassId
                              ? ` They will be enrolled in ${bulkUpgradeTargetClassName || 'the target class'} for ${bulkUpgradePreview.targetAcademicYear}.`
                              : ' Choose a target class to continue.'}
                          </p>
                        </div>
                      </div>

                      {isBulkUpgradeTargetBlocked && (
                        <div className="flex items-start gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-2.5 text-sm text-[color:var(--sa-text-2)]">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.5} />
                          <p>
                            {bulkUpgradeTargetClassName || 'The target class'} already has {bulkUpgradeTargetExistingCount} students for {bulkUpgradePreview.targetAcademicYear} (limit {bulkUpgradeExistingLimit}). Bulk movement into this class is blocked. Choose another target class.
                          </p>
                        </div>
                      )}

                      <div className="max-h-80 overflow-y-auto rounded-xl border border-[color:var(--sa-hairline)]">
                        <Table>
                          <TableHeader className="sticky top-0 z-10 bg-[color:var(--sa-raised)] [&_tr]:border-[color:var(--sa-hairline)]">
                            <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                              <TableHead className={cn(tableHeadClass, "w-[44px]")}>
                                <Checkbox
                                  checked={allBulkUpgradeSelected}
                                  onCheckedChange={toggleAllBulkUpgradeStudents}
                                  aria-label="Select all students"
                                />
                              </TableHead>
                              <TableHead className={tableHeadClass}>Student name & ID</TableHead>
                              <TableHead className={tableHeadClass}>Current grade</TableHead>
                              <TableHead className={tableHeadClass}>Target year</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {bulkUpgradeStudents.map((s: any) => (
                              <TableRow
                                key={s.studentId}
                                className={cn(
                                  tableRowClass,
                                  bulkUpgradeSelectedIds.includes(s.studentId) && "sa-active-row"
                                )}
                              >
                                <TableCell className="py-2.5">
                                  <Checkbox
                                    checked={bulkUpgradeSelectedIds.includes(s.studentId)}
                                    onCheckedChange={() => toggleBulkUpgradeStudent(s.studentId)}
                                    aria-label={`Select ${s.fullName}`}
                                  />
                                </TableCell>
                                <TableCell className="py-2.5">
                                  <p className="font-medium text-[color:var(--sa-text)]">{s.fullName}</p>
                                  <p className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                                    {s.studentNumber || 'No Student ID'}
                                  </p>
                                </TableCell>
                                <TableCell className="py-2.5">
                                  <span className={chipClass}>{s.currentClassName}</span>
                                </TableCell>
                                <TableCell className="py-2.5 tabular-nums text-[color:var(--sa-text-2)]">
                                  {bulkUpgradePreview.targetAcademicYear}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4 sm:flex-row sm:items-center">
                        <p className="text-sm text-[color:var(--sa-text-2)]">
                          Past enrollments and results stay unchanged. Only the {bulkUpgradePreview.targetAcademicYear} enrollment is created or updated.
                        </p>
                        <Button
                          onClick={() => setIsBulkUpgradeConfirmOpen(true)}
                          disabled={selectedBulkUpgradeStudents.length === 0 || !bulkUpgradeTargetClassId || isBulkUpgradeTargetBlocked}
                          className={primaryButtonClass}
                        >
                          Move {selectedBulkUpgradeStudents.length} to {bulkUpgradeTargetClassName || 'target class'}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <ConfirmDialog
            open={isBulkUpgradeConfirmOpen}
            onOpenChange={setIsBulkUpgradeConfirmOpen}
            title="Move students to the next class?"
            description={`You are about to move ${selectedBulkUpgradeStudents.length} students from ${bulkUpgradePreview?.sourceClass?.name || 'the selected class'} to ${bulkUpgradeTargetClassName || 'the target class'} for the ${bulkUpgradePreview?.targetAcademicYear || bulkUpgradeTargetYear} academic year. Past enrollment and results are preserved.`}
            confirmLabel="Move students"
            variant="warning"
            loading={isBulkUpgradeSaving}
            onConfirm={handleBulkUpgradeConfirm}
          />

          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <CardTitle className={cardTitle}>Academic promotions & repetitions</CardTitle>
              <CardDescription className={cardDescription}>
                Promote or repeat students from one grade/class level to the next. Auto-matching will suggest classes intelligently.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-5">
              <div className="flex flex-col gap-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4 md:flex-row md:items-end">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="promo-source-class" className={fieldLabel}>Source class</Label>
                  <Select value={promotionsSourceClassId} onValueChange={setPromotionsSourceClassId}>
                    <SelectTrigger id="promo-source-class"><SelectValue placeholder="Select class to promote" /></SelectTrigger>
                    <SelectContent>
                      {classes.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-full space-y-2 md:w-[200px]">
                  <Label htmlFor="promo-target-year" className={fieldLabel}>Target academic year</Label>
                  <Input 
                    id="promo-target-year"
                    value={promotionsTargetYear} 
                    onChange={e => setPromotionsTargetYear(e.target.value)} 
                    placeholder="e.g. 2027"
                    className="tabular-nums"
                  />
                </div>
                <Button 
                  onClick={handleLoadPromotionsStudents} 
                  disabled={isPromotionsLoading || !promotionsSourceClassId}
                  className={primaryButtonClass}
                >
                  {isPromotionsLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />
                      Loading...
                    </>
                  ) : (
                    "Load students"
                  )}
                </Button>
              </div>

              {promotionsStudents.length > 0 && (
                <div className="space-y-6">
                  <div className="overflow-hidden rounded-xl border border-[color:var(--sa-hairline)]">
                    <Table>
                      <TableHeader className="bg-[color:var(--sa-raised)] [&_tr]:border-[color:var(--sa-hairline)]">
                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                          <TableHead className={tableHeadClass}>Student name & ID</TableHead>
                          <TableHead className={tableHeadClass}>Current grade</TableHead>
                          <TableHead className={tableHeadClass}>Action</TableHead>
                          <TableHead className={tableHeadClass}>Target class / grade</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {promotionsStudents.map((s) => {
                          const isGraduating = s.action === 'promote' && s.suggestedAction === 'graduate';
                          return (
                            <TableRow key={s.studentId} className={tableRowClass}>
                              <TableCell className="py-2.5 font-medium">
                                <div>
                                  <p className="font-medium text-[color:var(--sa-text)]">{s.fullName}</p>
                                  <p className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{s.studentNumber || 'No Student ID'}</p>
                                </div>
                              </TableCell>
                              <TableCell className="py-2.5">
                                <span className={chipClass}>{s.currentClassName}</span>
                              </TableCell>
                              <TableCell className="py-2.5">
                                <Select 
                                  value={s.action} 
                                  onValueChange={(val: 'promote' | 'repeat') => handleStudentActionChange(s.studentId, val)}
                                >
                                  <SelectTrigger className="w-[180px]">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="promote">
                                      {s.suggestedAction === 'graduate' ? 'Graduate student' : 'Promote to next grade'}
                                    </SelectItem>
                                    <SelectItem value="repeat">Repeat grade</SelectItem>
                                  </SelectContent>
                                </Select>
                              </TableCell>
                              <TableCell className="py-2.5">
                                {isGraduating ? (
                                  <span className={cn(chipClass, "text-[color:var(--sa-accent-text)]")}>
                                    <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-accent)]" />
                                    Alumni
                                  </span>
                                ) : (
                                  <Select 
                                    value={s.targetClassId || ''} 
                                    onValueChange={(val) => handleStudentTargetClassChange(s.studentId, val)}
                                    disabled={s.action === 'repeat'}
                                  >
                                    <SelectTrigger className="w-[220px]">
                                      <SelectValue placeholder="Select target class" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {promotionsAllClasses.map((c: any) => (
                                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="flex flex-col items-center justify-between gap-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-6 md:flex-row">
                    <div className="flex flex-wrap gap-4 text-sm font-medium text-[color:var(--sa-text-2)]">
                      <div>Total students: <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{promotionsStudents.length}</span></div>
                      <div className="text-[color:var(--sa-text-3)]">•</div>
                      <div>Promoting: <span className="font-medium tabular-nums text-[color:var(--sa-accent-text)]">{promotionsStudents.filter(s => s.action === 'promote' && s.suggestedAction !== 'graduate').length}</span></div>
                      <div className="text-[color:var(--sa-text-3)]">•</div>
                      <div>Repeating: <span className="font-medium tabular-nums text-amber-600 dark:text-amber-400">{promotionsStudents.filter(s => s.action === 'repeat').length}</span></div>
                      <div className="text-[color:var(--sa-text-3)]">•</div>
                      <div>Graduating: <span className="font-medium tabular-nums text-[color:var(--sa-positive)]">{promotionsStudents.filter(s => s.action === 'promote' && s.suggestedAction === 'graduate').length}</span></div>
                    </div>
                    <Button 
                      onClick={() => setIsPromotionsConfirmOpen(true)}
                      className={cn(primaryButtonClass, "px-6")}
                    >
                      Process promotions & repetitions
                    </Button>
                  </div>
                </div>
              )}

              {promotionsStudents.length === 0 && !isPromotionsLoading && (
                <div className="rounded-xl border border-dashed border-[color:var(--sa-hairline)] py-12 text-center">
                  <GraduationCap className="mx-auto mb-3 h-6 w-6 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <h3 className="mb-1 text-base font-medium text-[color:var(--sa-text)]">No student data loaded</h3>
                  <p className="mx-auto max-w-sm text-sm text-[color:var(--sa-text-3)]">
                    Select a class and click "Load Students" to view, customize, and approve grade promotions or retention.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <ConfirmDialog
            open={isPromotionsConfirmOpen}
            onOpenChange={setIsPromotionsConfirmOpen}
            title="Approve class promotions?"
            description={`You are about to process year-end promotions/repetitions for ${promotionsStudents.length} students into the Target Academic Year ${promotionsTargetYear}. Past academic data is completely preserved. Click confirm to process.`}
            confirmLabel="Confirm & apply"
            loading={isPromotionsSaving}
            onConfirm={handleProcessPromotions}
          />
        </TabsContent>
      </Tabs>

      {/* Edit Dialogs */}
      <Dialog open={isEditScaleOpen} onOpenChange={setIsEditScaleOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Edit grading scale</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleScaleSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Grade</Label>
                <Input required value={scaleForm.grade} onChange={e => setScaleForm({ ...scaleForm, grade: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Min %</Label>
                <Input type="number" required value={scaleForm.min_percentage} onChange={e => setScaleForm({ ...scaleForm, min_percentage: parseInt(e.target.value) })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Max %</Label>
                <Input type="number" required value={scaleForm.max_percentage} onChange={e => setScaleForm({ ...scaleForm, max_percentage: parseInt(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Description</Label>
                <Input value={scaleForm.description} onChange={e => setScaleForm({ ...scaleForm, description: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Section</Label>
              <Select
                value={scaleForm.section === 'secondary' ? 'standard' : (scaleForm.section || activeGradingTab || 'standard')}
                onValueChange={v => setScaleForm({ ...scaleForm, section: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="preschool">Pre-School (Baby Class – KG)</SelectItem>
                  <SelectItem value="primary-junior">Grade 1 - 4 (Primary Junior)</SelectItem>
                  <SelectItem value="primary-senior">Grade 5 - 7 (Primary Senior)</SelectItem>
                  <SelectItem value="standard">Secondary (Form 1 - Grade 12)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText={scaleForm.id ? 'Updating...' : 'Creating...'} className={primaryButtonClass}>
                {scaleForm.id ? 'Update' : 'Create'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditWeightOpen} onOpenChange={setIsEditWeightOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Edit assessment weight</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleWeightSubmit(e, true)} className="space-y-4">
            <div className="space-y-2">
              <Label className={fieldLabel}>Assessment type</Label>
              <Select value={weightForm.assessment_type} onValueChange={v => setWeightForm({ ...weightForm, assessment_type: v })}>
                <SelectTrigger>
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Exam">Exam</SelectItem>
                  <SelectItem value="Quiz">Quiz</SelectItem>
                  <SelectItem value="Assignment">Assignment</SelectItem>
                  <SelectItem value="Project">Project</SelectItem>
                  <SelectItem value="Participation">Participation</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Weight percentage (%)</Label>
              <Input type="number" required value={weightForm.weight_percentage} onChange={e => setWeightForm({ ...weightForm, weight_percentage: parseInt(e.target.value) })} />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating..." className={primaryButtonClass}>Update</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditClassOpen} onOpenChange={setIsEditClassOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Edit class</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleClassSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Class name</Label>
                <Input required value={classForm.name} onChange={e => setClassForm({ ...classForm, name: e.target.value })} onBlur={e => setClassForm({ ...classForm, name: standardizeClassName(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Level</Label>
                <Input required value={classForm.level} onChange={e => setClassForm({ ...classForm, level: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Room</Label>
                <Input value={classForm.room} onChange={e => setClassForm({ ...classForm, room: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Capacity</Label>
                <Input type="number" required value={classForm.capacity} onChange={e => setClassForm({ ...classForm, capacity: parseInt(e.target.value) })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Class teacher</Label>
              <Combobox
                options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                value={classForm.classTeacherId}
                onValueChange={v => setClassForm({ ...classForm, classTeacherId: v })}
                placeholder="Select teacher"
              />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating..." className={primaryButtonClass}>Update class</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditSubjectOpen} onOpenChange={setIsEditSubjectOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Edit subject</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleSubjectSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={fieldLabel}>Subject name</Label>
                <Input 
                  required 
                  value={subjectForm.name} 
                  onChange={e => {
                    const newName = e.target.value;
                    const oldAutoCode = generateSubjectCode(subjectForm.name);
                    const newAutoCode = generateSubjectCode(newName);
                    
                    setSubjectForm({ 
                      ...subjectForm, 
                      name: newName,
                      code: (!subjectForm.code || subjectForm.code === oldAutoCode) ? newAutoCode : subjectForm.code
                    });
                  }} 
                  onBlur={e => {
                    const stdName = standardizeSubjectName(e.target.value);
                    const oldAutoCode = generateSubjectCode(subjectForm.name);
                    const newAutoCode = generateSubjectCode(stdName);
                    setSubjectForm({
                      ...subjectForm,
                      name: stdName,
                      code: (!subjectForm.code || subjectForm.code === oldAutoCode) ? newAutoCode : subjectForm.code
                    });
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label className={fieldLabel}>Code</Label>
                <Input value={subjectForm.code} onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label className={fieldLabel}>Department</Label>
              <div className="flex gap-2">
                <Select 
                  value={subjectForm.department} 
                  onValueChange={v => {
                    const dept = departments.find(d => d.name === v);
                    setSubjectForm({ 
                      ...subjectForm, 
                      department: v,
                      headTeacherId: dept?.head_of_department_id || ''
                    });
                  }}
                >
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
                  className="h-10 w-10 px-0 border-[color:var(--sa-hairline)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                  title="Create new department"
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
                          toast({ title: "Offline Mode", description: "Department creation queued for sync." });
                          const tempDept = { id: `temp-${Date.now()}`, name: name.trim() };
                          setDepartments(prev => [...prev, tempDept].sort((a,b) => a.name.localeCompare(b.name)));
                          setSubjectForm({ ...subjectForm, department: tempDept.name });
                        } else {
                          setDepartments(prev => [...prev, newDept].sort((a,b) => a.name.localeCompare(b.name)));
                          setSubjectForm({ ...subjectForm, department: newDept.name });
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
              <Label className={fieldLabel}>Head of department</Label>
              <Combobox
                options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                value={subjectForm.headTeacherId}
                onValueChange={v => setSubjectForm({ ...subjectForm, headTeacherId: v })}
                placeholder="Select teacher"
              />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating..." className={primaryButtonClass}>Update subject</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isManageSubjectsOpen} onOpenChange={setIsManageSubjectsOpen}>
        <DialogContent className={quietDialog}>
          <DialogHeader>
            <DialogTitle className={dialogTitle}>Manage class subjects</DialogTitle>
            <DialogDescription className={dialogDescription}>Select subjects for this class</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-2">
              <Checkbox
                id="select-all"
                checked={selectedClassSubjects.length === subjects.length && subjects.length > 0}
                onCheckedChange={(checked) => {
                  if (checked) {
                    setSelectedClassSubjects(subjects.map(s => s.id));
                  } else {
                    setSelectedClassSubjects([]);
                  }
                }}
              />
              <label htmlFor="select-all" className="text-sm font-medium leading-none text-[color:var(--sa-text)] peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                Select all
              </label>
            </div>
            <div className="grid max-h-[300px] grid-cols-2 gap-4 overflow-y-auto">
              {subjects.map((subject) => (
                <div key={subject.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`subject-${subject.id}`}
                    checked={selectedClassSubjects.includes(subject.id)}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setSelectedClassSubjects([...selectedClassSubjects, subject.id]);
                      } else {
                        setSelectedClassSubjects(selectedClassSubjects.filter(id => id !== subject.id));
                      }
                    }}
                  />
                  <label
                    htmlFor={`subject-${subject.id}`}
                    className="text-sm font-normal leading-none text-[color:var(--sa-text-2)] peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    {subject.name} ({subject.code})
                  </label>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsManageSubjectsOpen(false)} className={outlineButtonClass}>Cancel</Button>
            <Button onClick={handleSaveClassSubjects} disabled={isActionLoading} className={primaryButtonClass}>
              {isActionLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
              {isActionLoading ? 'Saving...' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!isImportOpen} onOpenChange={(open) => !open && setIsImportOpen(null)}>
        <DialogContent className={cn(quietDialog, "sm:max-w-[750px]")}>
          <BulkAcademicImport 
            defaultTab={isImportOpen === 'classes' ? 'classes' : isImportOpen === 'subjects' ? 'subjects' : 'departments'}
            onImportSuccess={() => {
              setIsImportOpen(null);
              fetchData();
            }} 
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!confirmState.type}
        onOpenChange={(open) => !open && setConfirmState({ type: null })}
        title={confirmState.title || `Delete ${confirmState.type}?`}
        description={confirmState.message || `Are you sure you want to delete this ${confirmState.type}? This action cannot be undone.`}
        confirmLabel={confirmState.type === 'publish' ? 'Publish Results' : `Delete ${confirmState.type}`}
        variant={confirmState.type === 'publish' ? 'warning' : 'danger'}
        loading={isActionLoading}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
