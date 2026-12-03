
import React, { useState, useEffect, useMemo } from 'react';
import { standardizeSubjectName, standardizeClassName, standardizeDepartmentName } from '@shared/name-standardization';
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

export default function AcademicManagement() {
  const [activeTab, setActiveTab] = useState('classes');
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
  const [scaleForm, setScaleForm] = useState({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: 'secondary' });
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
        toast({ title: "Success", description: result.message || "Promotions processed successfully!" });
      }
      setIsPromotionsConfirmOpen(false);
      setPromotionsStudents([]); // Clear list
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to process promotions", variant: "destructive" });
    } finally {
      setIsPromotionsSaving(false);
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
        section: scaleForm.section || activeGradingTab || 'secondary',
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
      setScaleForm({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: 'secondary' });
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
      headStyles: { fillColor: [59, 130, 246] }, // Blue-600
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
      headStyles: { fillColor: [239, 68, 68] }, // Red-500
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
    return <div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Academics & Results</h2>
          <p className="text-slate-600 dark:text-slate-400">Manage classes, subjects, and curriculum.</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full justify-start h-auto p-1 bg-slate-100/50 dark:bg-slate-800/50">
          <TabsTrigger value="classes" className="flex items-center gap-2 px-4 py-2">
            <Layers className="h-4 w-4" /> Classes
          </TabsTrigger>
          <TabsTrigger value="departments" className="flex items-center gap-2 px-4 py-2">
            <Building className="h-4 w-4" /> Departments
          </TabsTrigger>
          <TabsTrigger value="subjects" className="flex items-center gap-2 px-4 py-2">
            <BookOpen className="h-4 w-4" /> Subjects
          </TabsTrigger>
          <TabsTrigger value="allocations" className="flex items-center gap-2 px-4 py-2">
            <Layers className="h-4 w-4" /> Subject Allocation
          </TabsTrigger>
          <TabsTrigger value="timetable" className="flex items-center gap-2 px-4 py-2">
            <Calendar className="h-4 w-4" /> Timetable
          </TabsTrigger>
          <TabsTrigger value="grading-scales" className="flex items-center gap-2 px-4 py-2">
            <Layers className="h-4 w-4" /> Scales
          </TabsTrigger>
          <TabsTrigger value="grading-weights" className="flex items-center gap-2 px-4 py-2">
            <Layers className="h-4 w-4" /> Weights
          </TabsTrigger>
          <TabsTrigger value="promotions" className="flex items-center gap-2 px-4 py-2">
            <GraduationCap className="h-4 w-4" /> Promotions
          </TabsTrigger>

          <div className="ml-auto flex items-center gap-2 px-1 border-l border-slate-200 dark:border-slate-700 ml-4">
            <TabsTrigger
              value="grade-calculation"
              className="flex items-center gap-2 px-4 py-2 data-[state=active]:bg-blue-600 data-[state=active]:text-white transition-all duration-200"
            >
              <ClipboardList className="h-4 w-4" /> Check Readiness
            </TabsTrigger>
            <TabsTrigger
              value="printer"
              className="flex items-center gap-2 px-4 py-2 data-[state=active]:bg-indigo-600 data-[state=active]:text-white transition-all duration-200"
            >
              <Printer className="h-4 w-4" /> Print Results
            </TabsTrigger>
          </div>
        </TabsList>

        {/* CLASSES TAB */}
        <TabsContent value="classes" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Active Classes</CardTitle>
                <CardDescription>Manage class sections and teacher assignments</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {selectedClasses.length > 0 && (
                  <Button 
                    variant="destructive" 
                    size="sm" 
                    disabled={isActionLoading}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-class', 
                      title: 'Bulk Delete Classes', 
                      message: `Are you sure you want to delete ${selectedClasses.length} selected classes? This will remove all their associations.` 
                    })}
                  >
                    <Trash2 className="h-4 w-4 mr-2" /> Delete ({selectedClasses.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setIsImportOpen('classes')}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" /> Import Classes
                </Button>
                <Dialog open={isAddClassOpen} onOpenChange={setIsAddClassOpen}>
                <DialogTrigger asChild>
                  <Button onClick={() => setClassForm({ id: '', name: '', level: '', room: '', capacity: 40, classTeacherId: '' })}>
                    <Plus className="h-4 w-4 mr-2" /> Add Class
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add New Class</DialogTitle>
                    <DialogDescription>Create a new class section.</DialogDescription>
                  </DialogHeader>
                  <form onSubmit={(e) => handleClassSubmit(e, false)} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Class Name</Label>
                        <Input required placeholder="e.g. Grade 10A" value={classForm.name} onChange={e => setClassForm({ ...classForm, name: e.target.value })} onBlur={e => setClassForm({ ...classForm, name: standardizeClassName(e.target.value) })} />
                      </div>
                      <div className="space-y-2">
                        <Label>Level</Label>
                        <Input required placeholder="e.g. 10" value={classForm.level} onChange={e => setClassForm({ ...classForm, level: e.target.value })} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Room</Label>
                        <Input placeholder="e.g. 301" value={classForm.room} onChange={e => setClassForm({ ...classForm, room: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label>Capacity</Label>
                        <Input type="number" required value={classForm.capacity} onChange={e => setClassForm({ ...classForm, capacity: parseInt(e.target.value) })} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Class Teacher</Label>
                      <Combobox
                        options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                        value={classForm.classTeacherId}
                        onValueChange={v => setClassForm({ ...classForm, classTeacherId: v })}
                        placeholder="Select teacher"
                      />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading} loadingText="Creating...">Create Class</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[50px]">
                      <Checkbox 
                        checked={selectedClasses.length === classes.length && classes.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedClasses(classes.map(c => c.id));
                          else setSelectedClasses([]);
                        }}
                      />
                    </TableHead>
                    <TableHead>Class Name</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Room</TableHead>
                    <TableHead>Students / Capacity</TableHead>
                    <TableHead>Class Teacher</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.map((cls) => (
                    <TableRow key={cls.id} className={selectedClasses.includes(cls.id) ? "bg-slate-50 dark:bg-slate-800/50" : ""}>
                      <TableCell>
                        <Checkbox 
                          checked={selectedClasses.includes(cls.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedClasses([...selectedClasses, cls.id]);
                            else setSelectedClasses(selectedClasses.filter(id => id !== cls.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{cls.name}</TableCell>
                      <TableCell>{cls.level}</TableCell>
                      <TableCell>{cls.room}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className={`font-semibold ${cls.enrolledCount && cls.enrolledCount > cls.capacity ? 'text-red-600' : 'text-slate-900 dark:text-slate-100'}`}>
                            {cls.enrolledCount || 0}
                          </span>
                          <span className="text-slate-400">/ {cls.capacity}</span>
                        </div>
                      </TableCell>
                      <TableCell>{cls.classTeacherName}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => handleManageSubjects(cls)} title="Manage Subjects">
                            <BookOpen className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => {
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
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setConfirmState({ type: 'class', id: cls.id })}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {classes.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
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
        <TabsContent value="departments" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>School Departments</CardTitle>
                <CardDescription>Organize subjects and staff into academic departments</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {selectedDepartments.length > 0 && (
                  <Button 
                    variant="destructive" 
                    size="sm" 
                    disabled={isActionLoading}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-department', 
                      title: 'Bulk Delete Departments', 
                      message: `Are you sure you want to delete ${selectedDepartments.length} selected departments?` 
                    })}
                  >
                    <Trash2 className="h-4 w-4 mr-2" /> Delete ({selectedDepartments.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setIsImportOpen('departments')}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" /> Import Departments
                </Button>
                <Dialog open={isAddDeptOpen} onOpenChange={setIsAddDeptOpen}>
                  <DialogTrigger asChild>
                    <Button onClick={() => setDeptForm({ id: '', name: '', head_of_department_id: '' })}>
                      <Plus className="h-4 w-4 mr-2" /> Add Department
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add New Department</DialogTitle>
                      <DialogDescription>Create a new academic department.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={(e) => handleDeptSubmit(e, false)} className="space-y-4">
                      <div className="space-y-2">
                        <Label>Department Name</Label>
                        <Input required placeholder="e.g. Science" value={deptForm.name} onChange={e => setDeptForm({ ...deptForm, name: e.target.value })} onBlur={e => setDeptForm({ ...deptForm, name: standardizeDepartmentName(e.target.value) })} />
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block w-full">💡 Popular Departments:</span>
                          {(recommendations.departments && recommendations.departments.length > 0 ? recommendations.departments : ['Science', 'Mathematics', 'Languages', 'Humanities', 'Business', 'ICT']).map(dept => (
                            <button
                              key={dept}
                              type="button"
                              onClick={() => setDeptForm({ ...deptForm, name: dept })}
                              className="text-[10px] font-semibold bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 transition-colors border border-slate-200 px-2 py-0.5 rounded-full"
                            >
                              {dept}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Head of Department (Optional)</Label>
                        <Combobox
                          options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                          value={deptForm.head_of_department_id}
                          onValueChange={v => setDeptForm({ ...deptForm, head_of_department_id: v })}
                          placeholder="Select Head of Department"
                        />
                      </div>
                      <DialogFooter>
                        <SubmitButton loading={isActionLoading} loadingText="Creating...">Create Department</SubmitButton>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[50px]">
                      <Checkbox 
                        checked={selectedDepartments.length === departments.length && departments.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedDepartments(departments.map(d => d.id));
                          else setSelectedDepartments([]);
                        }}
                      />
                    </TableHead>
                    <TableHead>Department Name</TableHead>
                    <TableHead>Head of Department</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {departments.map((dept) => (
                    <TableRow key={dept.id} className={selectedDepartments.includes(dept.id) ? "bg-slate-50 dark:bg-slate-800/50" : ""}>
                      <TableCell>
                        <Checkbox 
                          checked={selectedDepartments.includes(dept.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedDepartments([...selectedDepartments, dept.id]);
                            else setSelectedDepartments(selectedDepartments.filter(id => id !== dept.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{dept.name}</TableCell>
                      <TableCell>
                        {dept.head_of_department?.full_name || <span className="text-muted-foreground italic">Unassigned</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => {
                            setDeptForm({ id: dept.id, name: dept.name, head_of_department_id: dept.head_of_department_id || '' });
                            setIsEditDeptOpen(true);
                          }}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setConfirmState({ type: 'department', id: dept.id })}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {departments.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center py-8 text-slate-500">
                        No departments found. Add your first department to get started.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Dialog open={isEditDeptOpen} onOpenChange={setIsEditDeptOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit Department</DialogTitle>
                <DialogDescription>Update department details.</DialogDescription>
              </DialogHeader>
              <form onSubmit={(e) => handleDeptSubmit(e, true)} className="space-y-4">
                <div className="space-y-2">
                  <Label>Department Name</Label>
                  <Input required placeholder="e.g. Science" value={deptForm.name} onChange={e => setDeptForm({ ...deptForm, name: e.target.value })} onBlur={e => setDeptForm({ ...deptForm, name: standardizeDepartmentName(e.target.value) })} />
                </div>
                <div className="space-y-2">
                  <Label>Head of Department (Optional)</Label>
                  <Combobox
                    options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                    value={deptForm.head_of_department_id}
                    onValueChange={v => setDeptForm({ ...deptForm, head_of_department_id: v })}
                    placeholder="Select Head of Department"
                  />
                </div>
                <DialogFooter>
                  <SubmitButton loading={isActionLoading} loadingText="Updating...">Update Department</SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* SUBJECTS TAB */}
        <TabsContent value="subjects" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Subjects Curriculum</CardTitle>
                <CardDescription>Manage subjects and department heads</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {selectedSubjects.length > 0 && (
                  <Button 
                    variant="destructive" 
                    size="sm" 
                    disabled={isActionLoading}
                    onClick={() => setConfirmState({ 
                      type: 'bulk-subject', 
                      title: 'Bulk Delete Subjects', 
                      message: `Are you sure you want to delete ${selectedSubjects.length} selected subjects? This will remove all their associations.` 
                    })}
                  >
                    <Trash2 className="h-4 w-4 mr-2" /> Delete ({selectedSubjects.length})
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setIsImportOpen('subjects')}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" /> Import Subjects
                </Button>
                <Dialog open={isAddSubjectOpen} onOpenChange={setIsAddSubjectOpen}>
                <DialogTrigger asChild>
                  <Button onClick={() => setSubjectForm({ id: '', name: '', department: '', headTeacherId: '', code: '' })}>
                    <Plus className="h-4 w-4 mr-2" /> Add Subject
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add New Subject</DialogTitle>
                    <DialogDescription>Add a new subject to the curriculum.</DialogDescription>
                  </DialogHeader>
                  <form onSubmit={(e) => handleSubjectSubmit(e, false)} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Subject Name</Label>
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
                        <Label>Code</Label>
                        <Input placeholder="e.g. MAT101" value={subjectForm.code} onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })} />
                      </div>
                    </div>

                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-2">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">💡 Popular Subjects (click to prefill):</span>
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
                            className="text-[10px] font-semibold bg-white hover:bg-indigo-50 hover:text-indigo-600 transition-colors border border-slate-200 px-2 py-0.5 rounded-full"
                          >
                            {sub.name}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Department</Label>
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
                          title="Create New Department"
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
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Head of Department</Label>
                      <Combobox
                        options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                        value={subjectForm.headTeacherId}
                        onValueChange={v => setSubjectForm({ ...subjectForm, headTeacherId: v })}
                        placeholder="Select teacher"
                      />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading} loadingText="Creating...">Create Subject</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[50px]">
                      <Checkbox 
                        checked={selectedSubjects.length === subjects.length && subjects.length > 0}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedSubjects(subjects.map(s => s.id));
                          else setSelectedSubjects([]);
                        }}
                      />
                    </TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Subject Name</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Head of Dept</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subjects.map((sub) => (
                    <TableRow key={sub.id} className={selectedSubjects.includes(sub.id) ? "bg-slate-50 dark:bg-slate-800/50" : ""}>
                      <TableCell>
                        <Checkbox 
                          checked={selectedSubjects.includes(sub.id)}
                          onCheckedChange={(checked) => {
                            if (checked) setSelectedSubjects([...selectedSubjects, sub.id]);
                            else setSelectedSubjects(selectedSubjects.filter(id => id !== sub.id));
                          }}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{sub.code}</TableCell>
                      <TableCell className="font-medium">{sub.name}</TableCell>
                      <TableCell>{sub.department}</TableCell>
                      <TableCell>{sub.headTeacherName}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => {
                            setSubjectForm({
                              id: sub.id,
                              name: sub.name,
                              department: sub.department,
                              headTeacherId: sub.headTeacherId || '',
                              code: sub.code
                            });
                            setIsEditSubjectOpen(true);
                          }}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setConfirmState({ type: 'subject', id: sub.id })}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {subjects.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-slate-500">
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
        <TabsContent value="allocations" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Subject Allocation</CardTitle>
                <CardDescription>Assign teachers to subjects for each class.</CardDescription>
              </div>
              <div className="flex gap-4 items-center">
                <Select value={allocationClassId} onValueChange={setAllocationClassId}>
                  <SelectTrigger className="w-[200px]">
                    <SelectValue placeholder="Select Class" />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Dialog open={isAddAllocationOpen} onOpenChange={setIsAddAllocationOpen}>
                  <DialogTrigger asChild>
                    <Button disabled={!allocationClassId}>
                      <Plus className="h-4 w-4 mr-2" /> Assign Subject
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Assign Subject to Class</DialogTitle>
                      <DialogDescription>Select a subject and a teacher. To give a subject more than one teacher, use "Add teacher" on its row.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>Subject</Label>
                        <Select 
                          value={allocationForm.subjectId} 
                          onValueChange={v => setAllocationForm({...allocationForm, subjectId: v})}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select Subject" />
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
                        <Label>Teacher</Label>
                        <Combobox
                          options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                          value={allocationForm.teacherId}
                          onValueChange={v => setAllocationForm({...allocationForm, teacherId: v})}
                          placeholder="Select Teacher"
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button onClick={handleAllocationSubmit} disabled={!allocationForm.subjectId || isActionLoading}>
                        {isActionLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {isActionLoading ? 'Assigning...' : 'Assign'}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              {!allocationClassId ? (
                <div className="text-center py-12 text-muted-foreground border-2 border-dashed rounded-lg">
                  Please select a class to view allocations.
                </div>
              ) : isLoadingAllocations ? (
                <div className="flex justify-center py-8"><Loader2 className="h-8 w-8 animate-spin" /></div>
              ) : classSubjects.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  No subjects assigned to this class yet.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Subject Code</TableHead>
                      <TableHead>Subject Name</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>Assigned Teachers</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {classSubjects.map((cs) => (
                      <TableRow key={cs.id}>
                        <TableCell>{cs.code}</TableCell>
                        <TableCell className="font-medium">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{cs.name}</span>
                            {(cs.teachers?.length ?? 0) > 1 && (
                              <Badge variant="secondary">
                                {cs.teachers?.length} teachers
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{cs.department}</TableCell>
                        <TableCell>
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
                                        className="h-8 w-8 shrink-0 text-red-500 hover:text-red-700"
                                        aria-label={`Remove ${allocation.teacherName || 'teacher'} from ${cs.name}`}
                                        disabled={removingTeacherAllocationId === allocation.classSubjectId}
                                        onClick={() => handleRemoveTeacherAssignment(cs, allocation)}
                                      >
                                        {removingTeacherAllocationId === allocation.classSubjectId ? (
                                          <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                          <UserMinus className="h-4 w-4" />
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
                                  className="h-8 w-fit text-xs"
                                  disabled={!hasAvailableTeachers}
                                  title={hasAvailableTeachers ? undefined : 'All teachers are already assigned to this subject'}
                                  onClick={() => {
                                    setAddTeacherTarget(cs);
                                    setAddTeacherSelection('');
                                  }}
                                >
                                  <UserPlus className="mr-1 h-3.5 w-3.5" /> Add teacher
                                </Button>
                              );
                            })()}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="text-red-500 hover:text-red-700"
                            onClick={() => handleRemoveAllocation(cs.id)}
                          >
                            <Trash2 className="h-4 w-4" />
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
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Teacher to {addTeacherTarget?.name}</DialogTitle>
                <DialogDescription>
                  Assign an additional teacher to this subject. Existing teachers are kept.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label>Teacher</Label>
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
                  placeholder="Select Teacher"
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={handleAddTeacherToSubject}
                  disabled={!addTeacherSelection || isAddingTeacher}
                >
                  {isAddingTeacher && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {isAddingTeacher ? 'Adding...' : 'Add Teacher'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="timetable" className="space-y-4 mt-4">
          <TimetableManagement />
        </TabsContent>

        {/* GRADING SCALES TAB */}
        <TabsContent value="grading-scales" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <div className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Grading Scales</CardTitle>
                  <CardDescription>Manage grading schemes for different grade groups.</CardDescription>
                </div>
                <Dialog open={isAddScaleOpen} onOpenChange={setIsAddScaleOpen}>
                  <DialogTrigger asChild>
                    <Button onClick={() => setScaleForm({ id: '', grade: '', min_percentage: 0, max_percentage: 100, description: '', section: activeGradingTab })}>
                      <Plus className="h-4 w-4 mr-2" /> Add Grade Scale
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add Grading Scale</DialogTitle>
                    </DialogHeader>
                    <form onSubmit={(e) => handleScaleSubmit(e, false)} className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Grade (e.g., A+ or 1)</Label>
                          <Input required value={scaleForm.grade} onChange={e => setScaleForm({ ...scaleForm, grade: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                          <Label>Min %</Label>
                          <Input type="number" required value={scaleForm.min_percentage} onChange={e => setScaleForm({ ...scaleForm, min_percentage: parseInt(e.target.value) })} />
                        </div>
                        <div className="space-y-2">
                          <Label>Max %</Label>
                          <Input type="number" required value={scaleForm.max_percentage} onChange={e => setScaleForm({ ...scaleForm, max_percentage: parseInt(e.target.value) })} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Description</Label>
                          <Input value={scaleForm.description} onChange={e => setScaleForm({ ...scaleForm, description: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                           <Label>Section</Label>
                           <Select 
                             value={scaleForm.section || 'secondary'} 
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
                        <SubmitButton loading={isActionLoading}>Save</SubmitButton>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              <Tabs value={activeGradingTab} onValueChange={setActiveGradingTab} className="w-full">
                <TabsList className="grid w-full grid-cols-4 mb-6">
                  <TabsTrigger value="preschool" className="text-xs font-bold">Pre-School</TabsTrigger>
                  <TabsTrigger value="primary-junior" className="text-xs font-bold">Grade 1 - 4</TabsTrigger>
                  <TabsTrigger value="primary-senior" className="text-xs font-bold">Grade 5 - 7</TabsTrigger>
                  <TabsTrigger value="standard" className="text-xs font-bold">Secondary (Form 1 - Grade 12)</TabsTrigger>
                </TabsList>

                {['preschool', 'primary-junior', 'primary-senior', 'standard'].map((group) => {
                  const filteredScales = gradingScales.filter(scale => {
                    // Use explicit section if available
                    if (scale.section) return scale.section === group;
                    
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
                        <TableHeader>
                          <TableRow>
                            <TableHead>Grade</TableHead>
                            <TableHead>Range</TableHead>
                            <TableHead>Description</TableHead>
                            <TableHead className="text-right">Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {displayScales.map((scale: any, sIdx: number) => (
                            <TableRow key={scale.id || `default-${sIdx}`}>
                              <TableCell className="font-bold">
                                <div className="flex items-center gap-2">
                                  {scale.grade}
                                  {!scale.id && <Badge variant="outline" className="text-[10px] uppercase font-black bg-blue-50 text-blue-600 border-blue-100">Default</Badge>}
                                </div>
                              </TableCell>
                              <TableCell>
                                {group === 'primary-senior' && scale.max_percentage > 100
                                  ? `${scale.min_percentage} - ${scale.max_percentage} (out of 150 marks)`
                                  : `${scale.min_percentage}% - ${scale.max_percentage}%`}
                              </TableCell>
                              <TableCell>{scale.description}</TableCell>
                              <TableCell className="text-right">
                                {!scale.id ? (
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">System Active</span>
                                ) : (
                                  <span className="text-[10px] font-bold text-green-600 uppercase">Custom Override</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-2">
                                  <Button variant="ghost" size="sm" onClick={() => {
                                    setScaleForm({
                                      ...scale,
                                      section: scale.section || group
                                    });
                                    setIsEditScaleOpen(true);
                                  }}>
                                    <Edit className="h-4 w-4" />
                                  </Button>
                                  {scale.id && scale.school_id === currentSchoolId && (
                                    <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setConfirmState({ type: 'scale', id: scale.id })}>
                                      <Trash2 className="h-4 w-4" />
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

        <TabsContent value="grading-weights" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Assessment Weights</CardTitle>
                <CardDescription>Define weightage for different assessment types.</CardDescription>
              </div>
              <Dialog open={isAddWeightOpen} onOpenChange={setIsAddWeightOpen}>
                <DialogTrigger asChild>
                  <Button onClick={() => setWeightForm({ id: '', assessment_type: '', weight_percentage: 0 })}>
                    <Plus className="h-4 w-4 mr-2" /> Add Weight
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Assessment Weight</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={(e) => handleWeightSubmit(e, false)} className="space-y-4">
                    <div className="space-y-2">
                      <Label>Assessment Type</Label>
                      <Select value={weightForm.assessment_type} onValueChange={v => setWeightForm({ ...weightForm, assessment_type: v })}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select Type" />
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
                      <Label>Weight Percentage (%)</Label>
                      <Input type="number" required value={weightForm.weight_percentage} onChange={e => setWeightForm({ ...weightForm, weight_percentage: parseInt(e.target.value) })} />
                    </div>
                    <DialogFooter>
                      <SubmitButton loading={isActionLoading}>Save</SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Assessment Type</TableHead>
                    <TableHead>Weight</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {gradingWeights.map((weight) => (
                    <TableRow key={weight.id}>
                      <TableCell className="font-medium">{weight.assessment_type}</TableCell>
                      <TableCell>{weight.weight_percentage}%</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => {
                            setWeightForm(weight);
                            setIsEditWeightOpen(true);
                          }}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setConfirmState({ type: 'weight', id: weight.id })}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {gradingWeights.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center py-8 text-slate-500">
                        No weights defined.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="grade-calculation" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Calculate Term Grades</CardTitle>
              <CardDescription>
                Automatically calculate student grades based on assessment weights and grading scales.
                This will process all assignments and submissions for the selected class/subject.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Class</Label>
                    <Select value={calcForm.classId} onValueChange={v => { setCalcForm(prev => ({ ...prev, classId: v })); setGradeStatus([]); }}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select Class" />
                      </SelectTrigger>
                      <SelectContent>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 p-2">
                          <SelectItem value="all" className="w-full justify-center">All Classes</SelectItem>
                          {classes.map(c => (
                            <SelectItem key={c.id} value={c.id} className="w-full justify-center">{c.name}</SelectItem>
                          ))}
                        </div>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>Subject (Optional)</Label>
                    <Select value={calcForm.subjectId} onValueChange={v => { setCalcForm(prev => ({ ...prev, subjectId: v })); setGradeStatus([]); }}>
                      <SelectTrigger>
                        <SelectValue placeholder="All Subjects" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Subjects</SelectItem>
                        {subjects.map(s => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label>Term</Label>
                      <Select
                        value={calcForm.term}
                        onValueChange={v => {
                          setCalcForm(prev => ({ ...prev, term: v }));
                          setGradeStatus([]);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select Term" />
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
                      <Label>Test Type</Label>
                      <Select value={calcForm.examType} onValueChange={v => { setCalcForm(prev => ({ ...prev, examType: v })); setGradeStatus([]); }}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select Type" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableExamTypes.map(type => (
                            <SelectItem key={type} value={type}>{type}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Academic Year</Label>
                      <Input value={calcForm.academicYear} onChange={e => { setCalcForm(prev => ({ ...prev, academicYear: e.target.value })); setGradeStatus([]); }} placeholder="e.g. 2024" />
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 p-2 bg-slate-50 dark:bg-slate-900/50 rounded-md border border-slate-200 dark:border-slate-800">
                    <Checkbox 
                      id="skip-calc" 
                      checked={calcForm.skipCalculation} 
                      onCheckedChange={(checked) => setCalcForm({ ...calcForm, skipCalculation: !!checked })} 
                    />
                    <div className="grid gap-1.5 leading-none">
                      <label
                        htmlFor="skip-calc"
                        className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
                      >
                        Use Direct Mark Entry (from Gradebook)
                      </label>
                      <p className="text-[10px] text-muted-foreground">
                        Tick this to skip calculating from assignments and use the final percentages entered by teachers.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <Dialog open={isPublishModalOpen} onOpenChange={(open) => {
                      setIsPublishModalOpen(open);
                      if (open) {
                        setGradeStatus([]);
                      }
                    }}>
                      <DialogTrigger asChild>
                        <Button
                          className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                          disabled={!calcForm.term || !calcForm.academicYear || !calcForm.examType}
                          onClick={() => setGradeStatus([])}
                        >
                          <ClipboardList className="mr-2 h-4 w-4" />
                          Check Readiness
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="sm:max-w-[700px] max-h-[85vh] overflow-y-auto">
                        <DialogHeader>
                          <DialogTitle>Check Readiness</DialogTitle>
                          <DialogDescription>
                            Check if all subjects are submitted before viewing or printing results.
                          </DialogDescription>
                        </DialogHeader>

                        <div className="py-4 space-y-4">
                          {gradeStatus.length === 0 && !isCheckingStatus && (
                            <div className="p-8 text-center border rounded-lg bg-slate-50 dark:bg-slate-900/50 space-y-4">
                              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                Click <strong>Check Status</strong> below to check submission readiness for:
                              </p>
                              <div>
                                <div className="inline-flex flex-wrap justify-center items-center gap-2 text-xs font-semibold px-3 py-1.5 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 rounded-full border border-blue-200 dark:border-blue-800">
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
                                  className="bg-blue-600 hover:bg-blue-700 text-white shadow-sm px-6"
                                >
                                  {isCheckingStatus ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                                  Check Status
                                </Button>
                              </div>
                            </div>
                          )}

                          {isCheckingStatus && gradeStatus.length === 0 && (
                            <div className="flex flex-col items-center justify-center p-12 space-y-3">
                              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                              <p className="text-sm text-muted-foreground">Checking submission status...</p>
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
                                <div className="flex flex-col sm:flex-row justify-between items-center mb-4 gap-2 border-b pb-2 dark:border-slate-800">
                                  <TabsList>
                                    <TabsTrigger value="submitted">Submitted</TabsTrigger>
                                    <TabsTrigger value="pending">Not Submitted</TabsTrigger>
                                  </TabsList>
                                  <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={handleCheckStatus} disabled={isCheckingStatus} className="text-blue-600 border-blue-200 hover:bg-blue-50 dark:border-blue-900">
                                      {isCheckingStatus ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                                      Check Status
                                    </Button>
                                    <Button variant="ghost" size="sm" onClick={handleDownloadPDF} className="text-blue-600">
                                      <Download className="h-4 w-4 mr-2" />
                                      Download PDF
                                    </Button>
                                  </div>
                                </div>

                                <TabsContent value="submitted" className="space-y-4 mt-0">
                                  <div className="flex flex-wrap gap-3">
                                    <div className="text-sm font-semibold bg-green-50 text-green-700 px-3 py-1.5 rounded-md dark:bg-green-950 dark:text-green-400">
                                      Submitted Subjects: {submittedList.length}
                                    </div>
                                    <div className="text-sm font-semibold bg-blue-50 text-blue-700 px-3 py-1.5 rounded-md dark:bg-blue-950 dark:text-blue-400">
                                      Submitted Teachers: {submittedTeachersCount}
                                    </div>
                                  </div>
                                  <div className="border rounded-md max-h-[50vh] overflow-y-auto">
                                    <Table>
                                      <TableHeader className="sticky top-0 bg-white dark:bg-slate-900 shadow-sm z-10">
                                        <TableRow>
                                          <TableHead>Subject</TableHead>
                                          <TableHead>Teacher</TableHead>
                                          <TableHead>Status</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {submittedList.map(s => (
                                          <TableRow key={s.id}>
                                            <TableCell>{s.name}</TableCell>
                                            <TableCell className="text-muted-foreground">{s.teacher}</TableCell>
                                            <TableCell>
                                              <span className={`px-2 py-1 rounded text-xs font-medium ${s.status === 'Published' ? 'bg-green-100 text-green-800' : 'bg-blue-100 text-blue-800'}`}>
                                                {s.status}
                                              </span>
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                        {submittedList.length === 0 && (
                                          <TableRow>
                                            <TableCell colSpan={3} className="text-center py-4 text-muted-foreground">
                                              No submitted subjects found.
                                            </TableCell>
                                          </TableRow>
                                        )}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </TabsContent>

                                <TabsContent value="pending" className="space-y-4 mt-0">
                                  <div className="flex flex-wrap gap-3">
                                    <div className="text-sm font-semibold bg-red-50 text-red-700 px-3 py-1.5 rounded-md dark:bg-red-950 dark:text-red-400">
                                      Pending Subjects: {pendingList.length}
                                    </div>
                                    <div className="text-sm font-semibold bg-orange-50 text-orange-700 px-3 py-1.5 rounded-md dark:bg-orange-950 dark:text-orange-400">
                                      Pending Teachers: {pendingTeachersCount}
                                    </div>
                                  </div>
                                  <div className="border rounded-md max-h-[50vh] overflow-y-auto">
                                    <Table>
                                      <TableHeader className="sticky top-0 bg-white dark:bg-slate-900 shadow-sm z-10">
                                        <TableRow>
                                          <TableHead>Subject</TableHead>
                                          <TableHead>Teacher</TableHead>
                                          <TableHead>Status</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {pendingList.map(s => (
                                          <TableRow key={s.id}>
                                            <TableCell>{s.name}</TableCell>
                                            <TableCell className="text-muted-foreground">{s.teacher}</TableCell>
                                            <TableCell>
                                              <span className={`px-2 py-1 rounded text-xs font-medium ${s.status === 'Draft' ? 'bg-yellow-100 text-yellow-800' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'}`}>
                                                {s.status}
                                              </span>
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                        {pendingList.length === 0 && (
                                          <TableRow>
                                            <TableCell colSpan={3} className="text-center py-4 text-muted-foreground">
                                              All subjects have been submitted!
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
                          className="w-full text-blue-600 border-blue-200 hover:bg-blue-50 dark:border-blue-900 dark:hover:bg-blue-950"
                          disabled={!calcForm.classId || calcForm.classId === 'all' || !calcForm.term || !calcForm.examType || !calcForm.academicYear}
                        >
                          <ArrowRightLeft className="mr-2 h-4 w-4" /> Move Grades
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Bulk Move Grades</DialogTitle>
                          <DialogDescription>
                            Moving grades for <strong>{calcForm.examType}</strong> ({calcForm.term}, {calcForm.academicYear}) to a different assessment type for{' '}
                            <strong>
                              {calcForm.subjectId && calcForm.subjectId !== 'all'
                                ? subjects.find(s => s.id === calcForm.subjectId)?.name || 'selected subject'
                                : 'ALL SUBJECTS in this class'}
                            </strong>.
                          </DialogDescription>
                        </DialogHeader>
                        <div className="py-4 space-y-4">
                          <div className="space-y-2">
                            <Label>Destination Assessment Type</Label>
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
                          <Button variant="outline" onClick={() => setIsMigrateModalOpen(false)}>Cancel</Button>
                          <Button onClick={handleMigrateGrades} disabled={isMigrating || !targetExamType} className="bg-blue-600 hover:bg-blue-700">
                            {isMigrating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRightLeft className="mr-2 h-4 w-4" />}
                            Confirm Move
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900 p-6 rounded-lg border border-slate-200 dark:border-slate-800">
                  <h3 className="font-semibold mb-4">How Calculation Works</h3>
                  <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400 list-disc list-inside">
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

        <TabsContent value="printer" className="space-y-4 mt-4">
          <ResultPrinter />
        </TabsContent>

        <TabsContent value="promotions" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Academic Promotions & Repetitions</CardTitle>
              <CardDescription>
                Promote or repeat students from one grade/class level to the next. Auto-matching will suggest classes intelligently.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-end gap-4 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="promo-source-class">Source Class</Label>
                  <Select value={promotionsSourceClassId} onValueChange={setPromotionsSourceClassId}>
                    <SelectTrigger id="promo-source-class"><SelectValue placeholder="Select class to promote" /></SelectTrigger>
                    <SelectContent>
                      {classes.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 w-full md:w-[200px]">
                  <Label htmlFor="promo-target-year">Target Academic Year</Label>
                  <Input 
                    id="promo-target-year"
                    value={promotionsTargetYear} 
                    onChange={e => setPromotionsTargetYear(e.target.value)} 
                    placeholder="e.g. 2027"
                  />
                </div>
                <Button 
                  onClick={handleLoadPromotionsStudents} 
                  disabled={isPromotionsLoading || !promotionsSourceClassId}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-all shadow-sm"
                >
                  {isPromotionsLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    "Load Students"
                  )}
                </Button>
              </div>

              {promotionsStudents.length > 0 && (
                <div className="space-y-6 animate-in fade-in duration-300">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
                    <Table>
                      <TableHeader className="bg-slate-50 dark:bg-slate-800/50">
                        <TableRow>
                          <TableHead className="font-bold">Student Name & ID</TableHead>
                          <TableHead className="font-bold">Current Grade</TableHead>
                          <TableHead className="font-bold">Action</TableHead>
                          <TableHead className="font-bold">Target Class / Grade</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {promotionsStudents.map((s) => {
                          const isGraduating = s.action === 'promote' && s.suggestedAction === 'graduate';
                          return (
                            <TableRow key={s.studentId}>
                              <TableCell className="font-medium">
                                <div>
                                  <p className="text-slate-900 dark:text-slate-100 font-bold">{s.fullName}</p>
                                  <p className="text-slate-400 text-xs">{s.studentNumber || 'No Student ID'}</p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="font-semibold">{s.currentClassName}</Badge>
                              </TableCell>
                              <TableCell>
                                <Select 
                                  value={s.action} 
                                  onValueChange={(val: 'promote' | 'repeat') => handleStudentActionChange(s.studentId, val)}
                                >
                                  <SelectTrigger className="w-[180px]">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="promote">
                                      {s.suggestedAction === 'graduate' ? 'Graduate Student' : 'Promote to Next Grade'}
                                    </SelectItem>
                                    <SelectItem value="repeat">Repeat Grade</SelectItem>
                                  </SelectContent>
                                </Select>
                              </TableCell>
                              <TableCell>
                                {isGraduating ? (
                                  <Badge className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-1 px-3">
                                    Graduated
                                  </Badge>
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

                  <div className="flex flex-col md:flex-row justify-between items-center bg-slate-50 dark:bg-slate-800/40 p-6 rounded-xl border border-slate-100 dark:border-slate-800 gap-4">
                    <div className="flex flex-wrap gap-4 text-sm text-slate-600 dark:text-slate-400 font-medium">
                      <div>Total Students: <span className="font-bold text-slate-900 dark:text-slate-100">{promotionsStudents.length}</span></div>
                      <div>•</div>
                      <div>Promoting: <span className="font-bold text-blue-600">{promotionsStudents.filter(s => s.action === 'promote' && s.suggestedAction !== 'graduate').length}</span></div>
                      <div>•</div>
                      <div>Repeating: <span className="font-bold text-amber-600">{promotionsStudents.filter(s => s.action === 'repeat').length}</span></div>
                      <div>•</div>
                      <div>Graduating: <span className="font-bold text-emerald-600">{promotionsStudents.filter(s => s.action === 'promote' && s.suggestedAction === 'graduate').length}</span></div>
                    </div>
                    <Button 
                      onClick={() => setIsPromotionsConfirmOpen(true)}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition-all px-6 py-2 shadow-md"
                    >
                      Process Promotions & Repetitions
                    </Button>
                  </div>
                </div>
              )}

              {promotionsStudents.length === 0 && !isPromotionsLoading && (
                <div className="text-center py-12 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  <GraduationCap className="mx-auto h-12 w-12 text-slate-300 dark:text-slate-700 mb-3" />
                  <h3 className="font-bold text-slate-700 dark:text-slate-300 mb-1">No Student Data Loaded</h3>
                  <p className="text-sm text-slate-500 max-w-sm mx-auto">
                    Select a class and click "Load Students" to view, customize, and approve grade promotions or retention.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <ConfirmDialog
            open={isPromotionsConfirmOpen}
            onOpenChange={setIsPromotionsConfirmOpen}
            title="Approve Class Promotions?"
            description={`You are about to process year-end promotions/repetitions for ${promotionsStudents.length} students into the Target Academic Year ${promotionsTargetYear}. Past academic data is completely preserved. Click confirm to process.`}
            confirmLabel="Confirm & Apply"
            loading={isPromotionsSaving}
            onConfirm={handleProcessPromotions}
          />
        </TabsContent>
      </Tabs>

      {/* Edit Dialogs */}
      <Dialog open={isEditScaleOpen} onOpenChange={setIsEditScaleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Grading Scale</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleScaleSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Grade</Label>
                <Input required value={scaleForm.grade} onChange={e => setScaleForm({ ...scaleForm, grade: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Min %</Label>
                <Input type="number" required value={scaleForm.min_percentage} onChange={e => setScaleForm({ ...scaleForm, min_percentage: parseInt(e.target.value) })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Max %</Label>
                <Input type="number" required value={scaleForm.max_percentage} onChange={e => setScaleForm({ ...scaleForm, max_percentage: parseInt(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Input value={scaleForm.description} onChange={e => setScaleForm({ ...scaleForm, description: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Section</Label>
              <Select
                value={scaleForm.section || activeGradingTab || 'secondary'}
                onValueChange={v => setScaleForm({ ...scaleForm, section: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="primary-junior">Grade 1 - 4</SelectItem>
                  <SelectItem value="primary-senior">Grade 5 - 7</SelectItem>
                  <SelectItem value="secondary">Secondary</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText={scaleForm.id ? 'Updating...' : 'Creating...'}>
                {scaleForm.id ? 'Update' : 'Create'}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditWeightOpen} onOpenChange={setIsEditWeightOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Assessment Weight</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleWeightSubmit(e, true)} className="space-y-4">
            <div className="space-y-2">
              <Label>Assessment Type</Label>
              <Select value={weightForm.assessment_type} onValueChange={v => setWeightForm({ ...weightForm, assessment_type: v })}>
                <SelectTrigger>
                  <SelectValue placeholder="Select Type" />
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
              <Label>Weight Percentage (%)</Label>
              <Input type="number" required value={weightForm.weight_percentage} onChange={e => setWeightForm({ ...weightForm, weight_percentage: parseInt(e.target.value) })} />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating...">Update</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditClassOpen} onOpenChange={setIsEditClassOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Class</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleClassSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Class Name</Label>
                <Input required value={classForm.name} onChange={e => setClassForm({ ...classForm, name: e.target.value })} onBlur={e => setClassForm({ ...classForm, name: standardizeClassName(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label>Level</Label>
                <Input required value={classForm.level} onChange={e => setClassForm({ ...classForm, level: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Room</Label>
                <Input value={classForm.room} onChange={e => setClassForm({ ...classForm, room: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Capacity</Label>
                <Input type="number" required value={classForm.capacity} onChange={e => setClassForm({ ...classForm, capacity: parseInt(e.target.value) })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Class Teacher</Label>
              <Combobox
                options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                value={classForm.classTeacherId}
                onValueChange={v => setClassForm({ ...classForm, classTeacherId: v })}
                placeholder="Select teacher"
              />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating...">Update Class</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditSubjectOpen} onOpenChange={setIsEditSubjectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Subject</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => handleSubjectSubmit(e, true)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Subject Name</Label>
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
                <Label>Code</Label>
                <Input value={subjectForm.code} onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Department</Label>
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
                  title="Create New Department"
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
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Head of Department</Label>
              <Combobox
                options={teachers.map(t => ({ label: t.fullName, value: t.id }))}
                value={subjectForm.headTeacherId}
                onValueChange={v => setSubjectForm({ ...subjectForm, headTeacherId: v })}
                placeholder="Select teacher"
              />
            </div>
            <DialogFooter>
              <SubmitButton loading={isActionLoading} loadingText="Updating...">Update Subject</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isManageSubjectsOpen} onOpenChange={setIsManageSubjectsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manage Class Subjects</DialogTitle>
            <DialogDescription>Select subjects for this class.</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="flex items-center space-x-2">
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
              <label htmlFor="select-all" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                Select All
              </label>
            </div>
            <div className="grid grid-cols-2 gap-4 max-h-[300px] overflow-y-auto">
              {subjects.map((subject) => (
                <div key={subject.id} className="flex items-center space-x-2">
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
                    className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    {subject.name} ({subject.code})
                  </label>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsManageSubjectsOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveClassSubjects} disabled={isActionLoading}>
              {isActionLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isActionLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!isImportOpen} onOpenChange={(open) => !open && setIsImportOpen(null)}>
        <DialogContent className="sm:max-w-[750px]">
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
