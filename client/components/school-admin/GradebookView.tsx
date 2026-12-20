
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Save,
  Send,
  Download,
  Loader2,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Eye,
  Users,
  ArrowRightLeft,
  Trash2,
  Clock,
  Layers
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { getProfileSchoolId, schoolCacheKey, filterBySchoolId } from '@/lib/schoolScope';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useLocation } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import ReportCardPreview from './ReportCardPreview';
import {
  resolveGradingScale,
  rawMarkToStoredPercentage,
  storedPercentageToRawMark,
  isPreschoolClass,
  type GradingScaleEntry,
} from '@shared/gradingScale';

interface Student {
  id: string;
  fullName: string;
  studentNumber: string;
}

interface GradeEntry {
  studentId: string;
  percentage: number | '';
  grade: string;
  comments: string;
  status: 'Draft' | 'Submitted' | 'Published' | 'Absent';
  isDirty?: boolean;
  updatedAt?: string | null;
}

function formatLastUpdated(isoString?: string | null): string {
  if (!isoString) return '-';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '-';
    const now = new Date();
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) {
      return `Today, ${timeStr}`;
    }
    const yesterday = new Date();
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return `Yesterday, ${timeStr}`;
    }
    const sameYear = d.getFullYear() === now.getFullYear();
    const dateStr = d.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' })
    });
    return `${dateStr}, ${timeStr}`;
  } catch {
    return '-';
  }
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

type GradingScale = GradingScaleEntry;

// ─── Class-Level Detection Utility ────────────────────────────────────────────
// Returns 'preschool', 'lower_primary' (Grades 1-4), 'upper_primary' (Grades 5-7),
// or 'secondary' (Form / Grades 8-12) from any class name a school may use.
// Handles: "Baby Class", "Nursery", "Form 1", "FORM ONE", "Grade 9", "G9", etc.
function detectClassSection(className: string): 'preschool' | 'lower_primary' | 'upper_primary' | 'secondary' {
  const raw = className.toLowerCase().trim();

  // ── Pre-school first (before digit extraction) ──
  if (isPreschoolClass(raw)) return 'preschool';

  // Word-number map for written-out ordinals/cardinals
  const wordToNum: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12,
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
    sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  };

  // ----- Step 1: detect explicit "form" keyword → always secondary -----
  if (raw.includes('form')) return 'secondary';

  // ----- Step 2: extract numeric level -----
  let level: number | null = null;

  // Try digit first (e.g. "Grade 9", "grade9", "G9", "Std 5", "Class 12", "5A")
  const digitMatch = raw.match(/(\d{1,2})/);
  if (digitMatch) {
    level = parseInt(digitMatch[1], 10);
  } else {
    // If no digit found, try written-out number
    for (const [word, num] of Object.entries(wordToNum)) {
      if (new RegExp(`\\b${word}\\b`).test(raw)) {
        level = num;
        break;
      }
    }
  }

  // ----- Step 3: map level to section -----
  if (level !== null) {
    if (level === 0) return 'preschool';        // Grade 0
    if (level >= 8) return 'secondary';         // Grades 8-12
    if (level >= 5) return 'upper_primary';     // Grades 5-7
    if (level >= 1) return 'lower_primary';     // Grades 1-4
  }

  // Default: treat as secondary if we can't determine
  return 'secondary';
}

/** Radix Select forbids SelectItem values of "" — filter bad options at the source. */
function sanitizeSelectStrings(items: string[]): string[] {
  return items.filter((item) => typeof item === 'string' && item.trim() !== '');
}

export default function GradebookView() {
  const { toast } = useToast();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [gradingScales, setGradingScales] = useState<GradingScale[]>([]);
  const [schoolType, setSchoolType] = useState<string>('');
  const [errorStudentId, setErrorStudentId] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const lastRoundingToastTime = useRef<number>(0);

  const [pendingStudentIds, setPendingStudentIds] = useState<Set<string>>(new Set());
  const [showTestTypeWarning, setShowTestTypeWarning] = useState(false);
  const [isMissingStudentModalOpen, setIsMissingStudentModalOpen] = useState(false);
  const [ictContact, setIctContact] = useState<{ name: string; phone: string; email: string } | null>(null);
  const hasShownTestTypeWarning = useRef(false);

  const defaultState = location.state as {
    defaultClassId?: string;
    defaultSubjectId?: string;
    defaultExamType?: string;
    defaultTerm?: string;
    defaultYear?: string;
  } || {};

  // Selection State
  const [selectedClass, setSelectedClass] = useState<string>(defaultState.defaultClassId || '');
  const [selectedSubject, setSelectedSubject] = useState<string>(defaultState.defaultSubjectId || '');
  const [selectedTerm, setSelectedTerm] = useState<string>(defaultState.defaultTerm || '');
  const [selectedExamType, setSelectedExamType] = useState<string>(defaultState.defaultExamType || 'End of Term');
  const [selectedTestType, setSelectedTestType] = useState<string>(() => {
    const month = new Date().getMonth(); // 0 = Jan, 11 = Dec
    if (month >= 0 && month <= 4) return 'Test 1';
    if (month >= 5 && month <= 7) return 'Test 2';
    return 'Test 3';
  });
  const [selectedYear, setSelectedYear] = useState<string>(defaultState.defaultYear || '');
  const [availableExamTypes, setAvailableExamTypes] = useState<string[]>(['Mid Term', 'End of Term']);
  const [schoolTestTypes, setSchoolTestTypes] = useState<string[]>([]);
  const [testTypesEnabled, setTestTypesEnabled] = useState<boolean>(false);
  const [configuredActiveTestType, setConfiguredActiveTestType] = useState<string>('');
  const [simplifiedAssessmentMode, setSimplifiedAssessmentMode] = useState<boolean>(false);

  const validExamTypes = useMemo(
    () => sanitizeSelectStrings(availableExamTypes),
    [availableExamTypes],
  );
  const validTestTypes = useMemo(
    () => sanitizeSelectStrings(schoolTestTypes),
    [schoolTestTypes],
  );
  const validClasses = useMemo(
    () => classes.filter((c) => c.id?.trim()),
    [classes],
  );
  const validSubjects = useMemo(
    () => subjects.filter((s) => s.id?.trim()),
    [subjects],
  );

  const currentActiveAssessment = (testTypesEnabled || simplifiedAssessmentMode) && selectedTestType && selectedTestType !== 'none'
    ? selectedTestType
    : selectedExamType;

  const allGradebookMigrationTargets = useMemo(() => {
    const list = new Set<string>();
    validExamTypes.forEach(t => list.add(t));
    validTestTypes.forEach(t => list.add(t));
    ['Test 1', 'Test 2', 'Test 3', 'Mid Term', 'End of Term'].forEach(t => list.add(t));
    return Array.from(list).filter(t => t && t.trim() !== (currentActiveAssessment || '').trim());
  }, [validExamTypes, validTestTypes, currentActiveAssessment]);

  const allAssessmentOptions = useMemo(() => {
    const list = new Set<string>();
    validExamTypes.forEach(t => list.add(t));
    validTestTypes.forEach(t => list.add(t));
    ['Test 1', 'Test 2', 'Test 3', 'Mid Term', 'End of Term'].forEach(t => list.add(t));
    return Array.from(list).filter(t => t && t.trim() !== '');
  }, [validExamTypes, validTestTypes]);

  // Determine class section using intelligent detection based on school settings + class name
  const currentClassObj = classes.find(c => c.id === selectedClass);
  const type = (schoolType || "").toLowerCase();

  // School-type overrides: if explicitly set to a single-level type, trust it
  const isExplicitlyPreschool    = type === "preschool" || type === "pre-school" || type === "early childhood" || type === "ecd" || type === "nursery school";
  const isExplicitlyLowerPrimary = type === "lower primary";
  const isExplicitlyUpperPrimary = type === "upper primary";
  const isExplicitlySecondary    = type === "secondary school" || type === "secondary";

  // Detect section from class name (handles any naming convention)
  const detectedSection = currentClassObj ? detectClassSection(currentClassObj.name) : 'secondary';

  // Final section resolution:
  // 1. Explicit school-type overrides win outright (single-section schools)
  // 2. For multi-section schools (combined/basic), use per-class detection
  // 3. Default: class-name detection
  const classSection: 'preschool' | 'lower_primary' | 'upper_primary' | 'secondary' =
    isExplicitlyPreschool    ? 'preschool' :
    isExplicitlyLowerPrimary ? 'lower_primary' :
    isExplicitlyUpperPrimary ? 'upper_primary' :
    isExplicitlySecondary    ? 'secondary' :
    detectedSection;  // covers combined, basic, and unknown types

  // Max marks: upper_primary G5-7 = 150, everything else = 100
  const maxAllowed = classSection === 'upper_primary' ? 150 : 100;

  // Data State
  const [students, setStudents] = useState<Student[]>([]);
  const [grades, setGrades] = useState<Record<string, GradeEntry>>({});
  const [fetchingStudents, setFetchingStudents] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isInputFocused, setIsInputFocused] = useState(false);

  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);

  // Automated popup warning once a day
  useEffect(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const key = `missing_student_warning_shown_${todayStr}`;
    const wasShownToday = localStorage.getItem(key);
    
    if (!wasShownToday) {
      setIsMissingStudentModalOpen(true);
      localStorage.setItem(key, 'true');
      
      // Clean up older daily keys to keep localStorage clean
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('missing_student_warning_shown_') && k !== key) {
            localStorage.removeItem(k);
          }
        }
      } catch (e) {
        console.error('Error cleaning up localStorage keys:', e);
      }
    }
  }, []);

  // Load initial metadata
  useEffect(() => {
    const loadMetadata = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const headers = { 'Authorization': `Bearer ${session.access_token}` };
        const schoolId = await getProfileSchoolId();

        // Fetch school settings first for defaults
        const settings = await syncFetch('/api/school/settings', { 
          headers,
          cacheKey: schoolCacheKey('school-settings', schoolId)
        });
        
        if (settings) {
          setSchoolType(settings.school_type || '');
          setIctContact({
            name: settings.ict_name || 'the ICT Department',
            phone: settings.ict_phone || '',
            email: settings.ict_email || ''
          });
          const testTypes = sanitizeSelectStrings(settings.test_types || []);
          setSchoolTestTypes(testTypes);
          setTestTypesEnabled(!!settings.test_types_enabled);
          const activeTest = settings.active_test_type || '';
          setConfiguredActiveTestType(activeTest);
          const isSimplified = !!settings.simplified_assessment_mode;
          setSimplifiedAssessmentMode(isSimplified);

          if (activeTest && (testTypes.length === 0 || testTypes.includes(activeTest))) {
            setSelectedTestType(activeTest);
          } else if (testTypes.length > 0) {
            const month = new Date().getMonth();
            let initialTest = testTypes[0];
            if (month >= 0 && month <= 4) {
              initialTest = testTypes[0];
            } else if (month >= 5 && month <= 7) {
              initialTest = testTypes[1] || testTypes[0];
            } else {
              initialTest = testTypes[2] || testTypes[1] || testTypes[0];
            }
            setSelectedTestType(initialTest);
          }

          if (!defaultState.defaultTerm) setSelectedTerm(settings.current_term || 'Term 1');
          if (!defaultState.defaultYear) setSelectedYear(settings.academic_year || new Date().getFullYear().toString());
          
          if (isSimplified) {
            setSelectedExamType('Term');
          } else {
            const examTypes = sanitizeSelectStrings(settings.exam_types || []);
            if (examTypes.length > 0) {
              setAvailableExamTypes(examTypes);
              if (!defaultState.defaultExamType) {
                setSelectedExamType(
                  examTypes.includes('End of Term') ? 'End of Term' : examTypes[0],
                );
              }
            }
          }
        } else {
          // Fallback
          setSchoolType('');
          setSchoolTestTypes([]);
          setTestTypesEnabled(false);
          setIctContact(null);
          if (!defaultState.defaultTerm) setSelectedTerm('Term 1');
          if (!defaultState.defaultYear) setSelectedYear(new Date().getFullYear().toString());
        }

        const [classesData, subjectsData, scalesData] = await Promise.all([
          syncFetch('/api/school/classes', { headers, cacheKey: schoolCacheKey('school-classes-list', schoolId) }),
          syncFetch('/api/school/subjects', { headers, cacheKey: schoolCacheKey('school-subjects-list', schoolId) }),
          syncFetch('/api/school/grading-scales', { headers, cacheKey: schoolCacheKey('school-grading-scales', schoolId) })
        ]);

        if (classesData) setClasses(classesData?.data || classesData);
        if (subjectsData) setSubjects(subjectsData);
        if (scalesData) setGradingScales(filterBySchoolId(scalesData, schoolId ?? settings?.id));

      } catch (error) {
        console.error('Error loading metadata:', error);
        toast({ title: "Error", description: "Failed to load metadata", variant: "destructive" });
      }
    };
    loadMetadata();
  }, []);

  // Intelligent auto-selection of test type (respecting active_test_type setting) + warning popup
  useEffect(() => {
    if (!simplifiedAssessmentMode && !testTypesEnabled) return;
    
    const testTypesList = schoolTestTypes.length > 0 ? schoolTestTypes : ['Test 1', 'Test 2', 'Test 3'];
    let targetTest = testTypesList[0];

    if (configuredActiveTestType && (testTypesList.includes(configuredActiveTestType) || schoolTestTypes.length === 0)) {
      targetTest = configuredActiveTestType;
    } else {
      const month = new Date().getMonth(); // 0 = Jan, 11 = Dec
      if (month >= 0 && month <= 4) { // Jan to May
        targetTest = testTypesList[0];
      } else if (month >= 5 && month <= 7) { // Jun to Aug
        targetTest = testTypesList[1] || testTypesList[0];
      } else { // Sep to Dec
        targetTest = testTypesList[2] || testTypesList[1] || testTypesList[0];
      }
    }
    
    if (targetTest && selectedTestType !== targetTest) {
      setSelectedTestType(targetTest);
    }

    if (targetTest && !hasShownTestTypeWarning.current && schoolTestTypes.length > 0) {
      hasShownTestTypeWarning.current = true;
      setShowTestTypeWarning(true);
    }
  }, [simplifiedAssessmentMode, testTypesEnabled, schoolTestTypes, configuredActiveTestType]);

  // Update pendingStudentIds when switching to the pending tab
  useEffect(() => {
    if (activeTab === 'pending') {
      const pending = new Set<string>();
      students.forEach(s => {
        const entry = grades[s.id];
        if (!entry || entry.percentage === '') {
          pending.add(s.id);
        }
      });
      setPendingStudentIds(pending);
    }
  }, [activeTab]);

  // Load students and existing grades when selection changes
  useEffect(() => {
    if (selectedClass && selectedSubject && selectedTerm && selectedExamType && selectedYear) {
      loadGradebookData();
    }
  }, [selectedClass, selectedSubject, selectedTerm, selectedExamType, selectedTestType, selectedYear]);



  const handleSaveAll = async (autoSave = false) => {
    const dirtyGrades = Object.values(grades).filter(g => g.isDirty);
    if (dirtyGrades.length === 0) {
      if (!autoSave) toast({ title: "No changes", description: "No grades have been modified." });
      return;
    }

    // Block saving if any grade is invalid (> maxAllowed)
    const hasInvalidGrades = Object.values(grades).some(g => g.percentage !== '' && Number(g.percentage) > maxAllowed);
    if (hasInvalidGrades) {
      if (!autoSave) {
        toast({
          title: "Cannot save grades",
          description: `Please correct the marks. For this class, marks cannot exceed ${maxAllowed}.`,
          variant: "destructive"
        });
      }
      return;
    }

    if (autoSave) setSaving(true);
    else setLoading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const payload = {
        className: currentClassObj?.name || '',
        schoolType: schoolType || '',
        grades: dirtyGrades.map(g => {
          const rawVal = g.percentage === '' ? null : Number(g.percentage);
          const pctVal = rawVal !== null
            ? rawMarkToStoredPercentage(rawVal, classSection)
            : null;
          return {
            studentId: g.studentId,
            subjectId: selectedSubject,
            term: selectedTerm,
            examType: selectedExamType,
            testType: (testTypesEnabled || simplifiedAssessmentMode) ? (selectedTestType === 'none' ? '' : selectedTestType) : '',
            academicYear: selectedYear,
            percentage: pctVal,
            comments: g.comments || (g.percentage === '' ? 'Absent' : ''),
          };
        }),
      };

      const result = await syncFetch('/api/school/grades/batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (result.offline) {
        if (!autoSave) {
          toast({ 
            title: "Offline Mode", 
            description: "Changes queued and will sync when online." 
          });
        }
      } else if (!autoSave) {
        toast({ title: "Success", description: "Grades saved successfully" });
      }

      const nowIso = new Date().toISOString();
      setLastSaved(new Date());

      // Mark as clean
      setGrades(prev => {
        const next = { ...prev };
        dirtyGrades.forEach(g => {
          if (next[g.studentId]) {
            next[g.studentId] = {
              ...next[g.studentId],
              isDirty: false,
              updatedAt: nowIso,
            };
            // Ensure status isn't reverted to Draft immediately if they were just saving existing records
          }
        });
        return next;
      });

    } catch (error: any) {
      console.error('Save error:', error);
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      if (autoSave) setSaving(false);
      else setLoading(false);
    }
  };

  // Auto-save effect
  useEffect(() => {
    const dirtyGrades = Object.values(grades).filter(g => g.isDirty);
    if (dirtyGrades.length === 0) return;

    const timeoutId = setTimeout(() => {
      handleSaveAll(true); // true = autoSave
    }, 1500); // 1.5 second debounce

    return () => clearTimeout(timeoutId);
  }, [grades, handleSaveAll]);

  // Warn user of unsaved changes before page reload
  useEffect(() => {
    const hasUnsavedChanges = Object.values(grades).some(g => g.isDirty);
    if (!hasUnsavedChanges) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [grades]);

  const handleClearGrades = async () => {
    if (!selectedClass || !selectedSubject || !selectedTerm || !selectedExamType || !selectedYear) return;
    
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/grades/clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          term: selectedTerm,
          examType: selectedExamType,
          academicYear: selectedYear,
          classId: selectedClass,
          subjectId: selectedSubject
        })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Grade clearing queued for sync." });
      } else {
        toast({ title: "Success", description: result.message || "Grades cleared successfully" });
      }
      setIsClearModalOpen(false);
      // Reload gradebook
      loadGradebookData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const loadGradebookData = async () => {
    setFetchingStudents(true);
    setStudents([]);
    setGrades({});

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const headers = { 'Authorization': `Bearer ${session.access_token}` };

      // 1. Fetch Students in Class via API
      const loadedStudents = await syncFetch(`/api/school/classes/${selectedClass}/students?year=${selectedYear}`, { 
        headers,
        cacheKey: `school-class-students-${selectedClass}-${selectedYear}`
      });

      if (!loadedStudents) throw new Error('Failed to fetch students');
      setStudents(loadedStudents);

      // 2. Fetch Existing Grades via new API endpoint for better offline support
      const studentIdsStr = loadedStudents.map((s: any) => s.id).join(',');
      const finalTestType = (testTypesEnabled || simplifiedAssessmentMode) ? (selectedTestType === 'none' ? '' : selectedTestType) : '';
      const gradesData = await syncFetch(`/api/school/grades/batch?subjectId=${selectedSubject}&term=${encodeURIComponent(selectedTerm)}&examType=${encodeURIComponent(selectedExamType)}&testType=${encodeURIComponent(finalTestType)}&academicYear=${selectedYear}&studentIds=${studentIdsStr}`, {
        headers,
        cacheKey: `school-gradebook-${selectedClass}-${selectedSubject}-${selectedTerm}-${selectedExamType}-${finalTestType}-${selectedYear}`,
        forceSync: true
      });

      const gradesMap: Record<string, GradeEntry> = {};
      
      // Initialize with empty entries for all students
      loadedStudents.forEach((s: any) => {
        gradesMap[s.id] = {
          studentId: s.id,
          percentage: '',
          grade: '-',
          comments: '',
          status: 'Draft',
          isDirty: false,
          updatedAt: null
        };
      });

      // Fill in actual grades if they exist
      if (gradesData && Array.isArray(gradesData)) {
        gradesData.forEach((g: any) => {
          let displayPercentage: number | '' = '';
          if (g.grade !== 'ABSENT' && g.percentage !== null && g.percentage !== undefined && g.percentage !== '') {
            const pctVal = Number(g.percentage);
            displayPercentage = storedPercentageToRawMark(pctVal, classSection);
          }
          gradesMap[g.student_id] = {
            studentId: g.student_id,
            percentage: displayPercentage,
            grade: g.grade,
            comments: g.comments || '',
            status: g.status || 'Draft',
            isDirty: false,
            updatedAt: g.updated_at || g.created_at || null
          };
        });
      }
      
      setGrades(gradesMap);

      if (activeTab === 'pending') {
        const pending = new Set<string>();
        loadedStudents.forEach((s: any) => {
          const entry = gradesMap[s.id];
          if (!entry || entry.percentage === '') {
            pending.add(s.id);
          }
        });
        setPendingStudentIds(pending);
      }

    } catch (error: any) {
      console.error('Error loading gradebook data:', error);
      
      if (error.message?.includes('No connection and no cached data available')) {
        toast({ 
          title: "Offline Mode", 
          description: "No cached data for this selection. Please connect to load.",
          variant: "destructive" 
        });
      } else {
        toast({ title: "Error", description: error.message, variant: "destructive" });
      }
    } finally {
      setFetchingStudents(false);
    }
  };

  const getScale = (rawMark: number) =>
    resolveGradingScale(gradingScales, classSection, { rawMark });

  const calculateGrade = (rawMark: number) => {
    const scale = getScale(rawMark);
    return scale ? scale.grade : '-';
  };

  const handleGradeChange = (studentId: string, field: keyof GradeEntry, value: any) => {
    if (field === 'percentage' && value !== '') {
      const floatVal = parseFloat(value);
      if (!isNaN(floatVal) && floatVal % 1 !== 0) {
        const now = Date.now();
        if (now - lastRoundingToastTime.current > 4000) {
          toast({
            title: "Mark rounded",
            description: "Decimal scores are automatically rounded to the nearest integer.",
          });
          lastRoundingToastTime.current = now;
        }
      }
    }

    setGrades(prev => {
      const entry = { ...prev[studentId] };

      if (field === 'percentage') {
        if (value === '') {
          entry.percentage = '';
          entry.grade = '-';
          entry.comments = '';
        } else {
          // Dynamic validation based on grade group (maxAllowed defined in scope)
          let pct = Math.round(parseFloat(value));
          
          if (isNaN(pct)) pct = 0;
          if (pct < 0) pct = 0;

          if (pct > maxAllowed) {
            setErrorStudentId(studentId);
            toast({ 
              title: "Double check mark", 
              description: `Marks above ${maxAllowed} are not accepted. Please verify the input.`, 
              variant: "destructive" 
            });
            // Focus back immediately
            setTimeout(() => {
              inputRefs.current[studentId]?.focus();
              inputRefs.current[studentId]?.select();
            }, 0);
          } else if (studentId === errorStudentId) {
            setErrorStudentId(null);
          }
          
          entry.percentage = pct;
          const scale = getScale(pct);
          entry.grade = scale ? scale.grade : '-';
          entry.comments = scale?.description || '';
        }
      } else {
        (entry as any)[field] = value;
      }

      entry.isDirty = true;
      return { ...prev, [studentId]: entry };
    });
  };



  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isMigrateModalOpen, setIsMigrateModalOpen] = useState(false);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [targetExamType, setTargetExamType] = useState<string>('');

  const [isBulkMoveModalOpen, setIsBulkMoveModalOpen] = useState(false);
  const [isBulkMoving, setIsBulkMoving] = useState(false);
  const [bulkMoveClassIds, setBulkMoveClassIds] = useState<string[]>([]);
  const [bulkMoveSubject, setBulkMoveSubject] = useState<string>('all');
  const [bulkMoveFromTerm, setBulkMoveFromTerm] = useState<string>('Term 1');
  const [bulkMoveFromYear, setBulkMoveFromYear] = useState<string>('');
  const [bulkMoveFromAssessment, setBulkMoveFromAssessment] = useState<string>('');
  const [bulkMoveToTerm, setBulkMoveToTerm] = useState<string>('Term 1');
  const [bulkMoveToYear, setBulkMoveToYear] = useState<string>('');
  const [bulkMoveToAssessment, setBulkMoveToAssessment] = useState<string>('');

  const bulkMoveYearOptions = useMemo(() => {
    const year = new Date().getFullYear();
    const set = new Set<string>([
      (year - 1).toString(),
      year.toString(),
      (year + 1).toString(),
    ]);
    [selectedYear, bulkMoveFromYear, bulkMoveToYear].forEach((y) => {
      if (y && y.trim() !== '') set.add(y);
    });
    return Array.from(set).sort();
  }, [selectedYear, bulkMoveFromYear, bulkMoveToYear]);

  const openBulkMoveModal = () => {
    const fallbackYear = selectedYear || new Date().getFullYear().toString();
    const fallbackTerm = selectedTerm || 'Term 1';
    setBulkMoveClassIds(selectedClass ? [selectedClass] : []);
    setBulkMoveSubject(selectedSubject || 'all');
    setBulkMoveFromTerm(fallbackTerm);
    setBulkMoveFromYear(fallbackYear);
    setBulkMoveFromAssessment(currentActiveAssessment || allAssessmentOptions[0] || '');
    setBulkMoveToTerm(fallbackTerm);
    setBulkMoveToYear(fallbackYear);
    setBulkMoveToAssessment('');
    setIsBulkMoveModalOpen(true);
  };

  const handleBulkMove = async () => {
    if (
      bulkMoveClassIds.length === 0 ||
      !bulkMoveFromTerm || !bulkMoveFromYear || !bulkMoveFromAssessment ||
      !bulkMoveToTerm || !bulkMoveToYear || !bulkMoveToAssessment
    ) {
      toast({
        title: 'Missing details',
        description: 'Select at least one class, a source and a destination.',
        variant: 'destructive',
      });
      return;
    }
    if (
      bulkMoveFromTerm === bulkMoveToTerm &&
      bulkMoveFromYear === bulkMoveToYear &&
      bulkMoveFromAssessment.trim().toLowerCase() === bulkMoveToAssessment.trim().toLowerCase()
    ) {
      toast({
        title: 'Nothing to move',
        description: 'Source and destination must differ in term, year or assessment type.',
        variant: 'destructive',
      });
      return;
    }

    setIsBulkMoving(true);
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
          classIds: bulkMoveClassIds,
          subjectId: bulkMoveSubject || 'all',
          fromTerm: bulkMoveFromTerm,
          fromAcademicYear: bulkMoveFromYear,
          fromExamType: bulkMoveFromAssessment,
          toTerm: bulkMoveToTerm,
          toAcademicYear: bulkMoveToYear,
          toExamType: bulkMoveToAssessment,
        })
      });

      if (result?.offline) {
        toast({ title: 'Offline Mode', description: 'Bulk move queued and will sync when online.' });
      } else {
        toast({ title: 'Success', description: result?.message || 'Grades moved successfully' });
      }
      setIsBulkMoveModalOpen(false);
      loadGradebookData();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setIsBulkMoving(false);
    }
  };

  const handleSubmit = async () => {
    // Block submission if any grade is invalid (> maxAllowed)
    const hasInvalidGrades = Object.values(grades).some(g => g.percentage !== '' && Number(g.percentage) > maxAllowed);
    if (hasInvalidGrades) {
      toast({
        title: "Cannot submit grades",
        description: `Please correct the marks. For this class, marks cannot exceed ${maxAllowed}.`,
        variant: "destructive"
      });
      setIsSubmitModalOpen(false);
      return;
    }

    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/results/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          classId: selectedClass,
          subjectId: selectedSubject,
          term: selectedTerm,
          examType: selectedExamType,
          academicYear: selectedYear
        })
      });

      if (result.offline) {
        toast({ 
          title: "Offline Mode", 
          description: "Submission queued and will sync when online." 
        });
      } else {
        toast({ title: "Success", description: `Submitted ${result.count} grades successfully` });
      }

      setIsSubmitModalOpen(false);
      loadGradebookData(); // Reload to update status

    } catch (error: any) {
      console.error('Submit error:', error);
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleMigrate = async () => {
    if (!selectedClass || !selectedSubject || !selectedTerm || !selectedYear || !targetExamType) return;
    if (currentActiveAssessment === targetExamType) {
      toast({ title: "Error", description: "Source and destination assessment types must be different", variant: "destructive" });
      return;
    }

    setLoading(true);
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
          term: selectedTerm,
          fromExamType: currentActiveAssessment,
          toExamType: targetExamType,
          academicYear: selectedYear,
          classId: selectedClass,
          subjectId: selectedSubject
        })
      });

      toast({ title: "Success", description: result?.message || `Grades moved to ${targetExamType} successfully` });
      setIsMigrateModalOpen(false);
      setTargetExamType('');
      // Switch the view to the new target assessment to show them
      if (schoolTestTypes.includes(targetExamType) || ['Test 1', 'Test 2', 'Test 3'].includes(targetExamType)) {
        setSelectedTestType(targetExamType);
      } else {
        setSelectedExamType(targetExamType);
      }
      loadGradebookData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const showAssessmentFilter = !simplifiedAssessmentMode;
  const showTestTypeFilter = validTestTypes.length > 0 && (testTypesEnabled || simplifiedAssessmentMode) && (selectedExamType === 'Mid Term' || selectedExamType === 'End of Term' || selectedExamType === 'Term');
  
  let gridColsClass = "md:grid-cols-5";
  const activeCols = 4 + (showAssessmentFilter ? 1 : 0) + (showTestTypeFilter ? 1 : 0);
  if (activeCols === 6) {
    gridColsClass = "md:grid-cols-3 lg:grid-cols-6";
  } else if (activeCols === 5) {
    gridColsClass = "md:grid-cols-5";
  } else if (activeCols === 4) {
    gridColsClass = "md:grid-cols-4";
  }

  return (
    <div className="space-y-6 pb-20 sm:pb-0">
      <div className="sticky top-0 z-30 -mx-4 mb-2 border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-page)] px-4 py-3 sm:mx-0 sm:mb-4 sm:px-0 sm:py-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="hidden sm:block">
              <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Gradebook</h2>
              <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Enter and manage student grades</p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <div className="mb-1 flex w-full items-center justify-between sm:hidden">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                  <span className="text-xs font-medium text-[color:var(--sa-text-3)]">Active session</span>
                </div>
                <div className="flex items-center gap-2">
                  {saving && <span className="text-xs text-[color:var(--sa-text-3)]">Saving...</span>}
                  {!saving && lastSaved && <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{lastSaved.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                </div>
              </div>
              <div className="hidden items-center justify-end gap-2 px-1 sm:flex">
                {saving && <span className="text-xs text-[color:var(--sa-text-3)]">Saving...</span>}
                {!saving && lastSaved && <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">Saved {lastSaved.toLocaleTimeString()}</span>}
              </div>
              <div className="flex flex-row flex-wrap gap-2 sm:flex-nowrap">
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setIsMigrateModalOpen(true)}
                  disabled={!selectedClass || !selectedSubject || !selectedTerm || students.length === 0}
                  className="h-9 flex-1 gap-1.5 border-[color:var(--sa-hairline)] px-3 text-xs font-medium shadow-none sa-ease sm:flex-none"
                >
                  <ArrowRightLeft className="h-4 w-4" strokeWidth={1.5} />
                  Move
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openBulkMoveModal}
                  disabled={validClasses.length === 0}
                  className="h-9 flex-1 gap-1.5 border-[color:var(--sa-hairline)] px-3 text-xs font-medium shadow-none sa-ease sm:flex-none"
                >
                  <Layers className="h-4 w-4" strokeWidth={1.5} />
                  Bulk move
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setIsClearModalOpen(true)}
                  disabled={!selectedClass || !selectedSubject || !selectedTerm || students.length === 0}
                  className="h-9 flex-1 gap-1.5 border-[color:var(--sa-hairline)] px-3 text-xs font-medium text-[color:var(--sa-negative)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease sm:flex-none"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                  Clear
                </Button>
                <div className="flex flex-1 gap-2 sm:flex-none">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => handleSaveAll(false)} 
                    disabled={loading || saving} 
                    className="h-9 flex-1 gap-1.5 border-[color:var(--sa-hairline)] px-3 text-xs font-medium shadow-none sa-ease sm:flex-none"
                  >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Save className="h-4 w-4" strokeWidth={1.5} />}
                    Save
                  </Button>
                  <Button 
                    size="sm" 
                    onClick={() => setIsSubmitModalOpen(true)} 
                    disabled={loading || !selectedClass || !selectedSubject} 
                    className="h-9 flex-1 gap-1.5 bg-[color:var(--sa-accent)] px-3 text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease sm:flex-none"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.5} />
                    Submit
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Tabs and Search */}
          {selectedClass && selectedSubject && (
            <div className="flex flex-col justify-between gap-3 border-t border-[color:var(--sa-hairline)] pt-3 sm:border-t-0 sm:pt-0 md:flex-row md:items-center">
              <div className="flex w-full flex-col items-start gap-3 sm:flex-row sm:items-center md:w-auto">
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full sm:w-auto">
                  <TabsList className="grid h-9 w-full max-w-[400px] grid-cols-2 rounded-lg bg-[color:var(--sa-raised)] p-1 sm:w-[220px]">
                    <TabsTrigger value="all" className="rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none sa-ease">
                      All ({students.length})
                    </TabsTrigger>
                    <TabsTrigger value="pending" className="rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none sa-ease">
                      Pending ({students.filter(s => !grades[s.id] || grades[s.id].percentage === '').length})
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
              <div className="relative w-full md:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <Input
                  placeholder="Search student"
                  className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] pl-9 text-sm"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <Card className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
        <CardHeader className="border-b border-[color:var(--sa-hairline)] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Filters</CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Select a class and subject to enter grades.</CardDescription>
            </div>
            <span className="rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-1 text-xs tabular-nums text-[color:var(--sa-text-2)] sm:hidden">
              {selectedYear} {selectedTerm}
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-5">
          <div className={cn("grid grid-cols-2 gap-3 sm:gap-4", gridColsClass)}>
            <div className="space-y-2">
              <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Year</Label>
              <Select value={selectedYear} onValueChange={setSelectedYear}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Year" />
                </SelectTrigger>
                <SelectContent>
                  {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(year => (
                    <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Term</Label>
              <Select value={selectedTerm} onValueChange={setSelectedTerm}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Term 1">Term 1</SelectItem>
                  <SelectItem value="Term 2">Term 2</SelectItem>
                  <SelectItem value="Term 3">Term 3</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {!simplifiedAssessmentMode && (
              <div className="space-y-2">
                <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Assessment</Label>
                <Select value={selectedExamType} onValueChange={(val) => {
                  setSelectedExamType(val);
                  const list = schoolTestTypes.length > 0 ? schoolTestTypes : ['Test 1', 'Test 2', 'Test 3'];
                  let targetTest = list[0];
                  if (configuredActiveTestType && (list.includes(configuredActiveTestType) || schoolTestTypes.length === 0)) {
                    targetTest = configuredActiveTestType;
                  } else {
                    const month = new Date().getMonth();
                    if (month >= 0 && month <= 4) targetTest = list[0];
                    else if (month >= 5 && month <= 7) targetTest = list[1] || list[0];
                    else targetTest = list[2] || list[1] || list[0];
                  }
                  setSelectedTestType(targetTest);
                }}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Type" />
                  </SelectTrigger>
                  <SelectContent>
                    {validExamTypes.map(type => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {validTestTypes.length > 0 && (testTypesEnabled || simplifiedAssessmentMode) && (selectedExamType === 'Mid Term' || selectedExamType === 'End of Term' || selectedExamType === 'Term') && (
              <div className="space-y-2">
                <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Test type</Label>
                <Select value={selectedTestType} onValueChange={setSelectedTestType}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Select test type" />
                  </SelectTrigger>
                  <SelectContent>
                    {validTestTypes.map(type => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Class</Label>
              <Select value={selectedClass} onValueChange={setSelectedClass}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Class" />
                </SelectTrigger>
                <SelectContent>
                  {validClasses.map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-2 md:col-span-1">
              <Label className="hidden text-xs font-medium text-[color:var(--sa-text-3)] sm:block">Subject</Label>
              <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Subject" />
                </SelectTrigger>
                <SelectContent>
                  {validSubjects.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Dialog for Submitting Results */}
      <Dialog open={isSubmitModalOpen} onOpenChange={setIsSubmitModalOpen}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[425px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Submit results?</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              Are you sure you want to submit these grades? This will send them to the school administration for review and calculation.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button variant="outline" onClick={() => setIsSubmitModalOpen(false)} className="h-9 w-full border-[color:var(--sa-hairline)] text-sm font-medium shadow-none sm:w-auto">Cancel</Button>
            <Button onClick={handleSubmit} disabled={loading} className="h-9 w-full gap-1.5 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease sm:w-auto">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />}
              Confirm submission
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Migration Dialog */}
      <Dialog open={isMigrateModalOpen} onOpenChange={setIsMigrateModalOpen}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[425px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Move grades?</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              Move all grades currently visible under <span className="font-medium text-[color:var(--sa-text)]">{currentActiveAssessment}</span> to a different assessment type.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-sm font-normal text-[color:var(--sa-text-2)]">Destination assessment type</Label>
            <Select value={targetExamType} onValueChange={setTargetExamType}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Select destination" />
              </SelectTrigger>
              <SelectContent>
                {allGradebookMigrationTargets.map(type => (
                  <SelectItem key={type} value={type}>{type}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button variant="outline" onClick={() => setIsMigrateModalOpen(false)} className="h-9 w-full border-[color:var(--sa-hairline)] text-sm font-medium shadow-none sm:w-auto">Cancel</Button>
            <Button onClick={handleMigrate} disabled={loading || !targetExamType} className="h-9 w-full gap-1.5 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease sm:w-auto">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <ArrowRightLeft className="h-4 w-4" strokeWidth={1.5} />}
              Confirm move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Move Dialog */}
      <Dialog open={isBulkMoveModalOpen} onOpenChange={setIsBulkMoveModalOpen}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[560px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Bulk move grades</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              Move grade records from multiple classes to a different term, academic year or assessment type.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-5 overflow-y-auto py-1 pr-1">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <Label className="text-sm font-medium text-[color:var(--sa-text-2)]">Source classes</Label>
                <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                  {bulkMoveClassIds.length} of {validClasses.length} selected
                </span>
              </div>
              <div className="overflow-hidden rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                <div className="flex items-center justify-between border-b border-[color:var(--sa-hairline)] px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[color:var(--sa-text-2)]">
                    <Checkbox
                      checked={validClasses.length > 0 && bulkMoveClassIds.length === validClasses.length}
                      onCheckedChange={() =>
                        setBulkMoveClassIds((prev) =>
                          prev.length === validClasses.length ? [] : validClasses.map((c) => c.id)
                        )
                      }
                      aria-label="Select all classes"
                    />
                    Select all
                  </label>
                </div>
                <div className="max-h-40 divide-y divide-[color:var(--sa-hairline)] overflow-y-auto">
                  {validClasses.map((c) => (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-[color:var(--sa-text)] hover:bg-[color:var(--sa-card)]"
                    >
                      <Checkbox
                        checked={bulkMoveClassIds.includes(c.id)}
                        onCheckedChange={() =>
                          setBulkMoveClassIds((prev) =>
                            prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        aria-label={`Select ${c.name}`}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium text-[color:var(--sa-text-2)]">From</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Academic year</Label>
                  <Select value={bulkMoveFromYear} onValueChange={setBulkMoveFromYear}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Year" />
                    </SelectTrigger>
                    <SelectContent>
                      {bulkMoveYearOptions.map((year) => (
                        <SelectItem key={year} value={year}>{year}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Term</Label>
                  <Select value={bulkMoveFromTerm} onValueChange={setBulkMoveFromTerm}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Term" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Term 1">Term 1</SelectItem>
                      <SelectItem value="Term 2">Term 2</SelectItem>
                      <SelectItem value="Term 3">Term 3</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Assessment</Label>
                  <Select value={bulkMoveFromAssessment} onValueChange={setBulkMoveFromAssessment}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {allAssessmentOptions.map((type) => (
                        <SelectItem key={type} value={type}>{type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Subject</Label>
                  <Select value={bulkMoveSubject} onValueChange={setBulkMoveSubject}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All subjects</SelectItem>
                      {validSubjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-[color:var(--sa-hairline)] pt-4">
              <p className="text-sm font-medium text-[color:var(--sa-text-2)]">To</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Academic year</Label>
                  <Select value={bulkMoveToYear} onValueChange={setBulkMoveToYear}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Year" />
                    </SelectTrigger>
                    <SelectContent>
                      {bulkMoveYearOptions.map((year) => (
                        <SelectItem key={year} value={year}>{year}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Term</Label>
                  <Select value={bulkMoveToTerm} onValueChange={setBulkMoveToTerm}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Term" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Term 1">Term 1</SelectItem>
                      <SelectItem value="Term 2">Term 2</SelectItem>
                      <SelectItem value="Term 3">Term 3</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Assessment</Label>
                  <Select value={bulkMoveToAssessment} onValueChange={setBulkMoveToAssessment}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {allAssessmentOptions.map((type) => (
                        <SelectItem key={type} value={type}>{type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[color:var(--sa-text-3)]">
              Source grades are moved, not copied. Existing destination grades for the same students, subjects and assessment are overwritten.
            </p>
          </div>

          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button
              variant="outline"
              onClick={() => setIsBulkMoveModalOpen(false)}
              disabled={isBulkMoving}
              className="h-9 w-full border-[color:var(--sa-hairline)] text-sm font-medium shadow-none sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleBulkMove()}
              disabled={isBulkMoving || bulkMoveClassIds.length === 0 || !bulkMoveFromAssessment || !bulkMoveToAssessment}
              className="h-9 w-full gap-1.5 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease sm:w-auto"
            >
              {isBulkMoving ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Layers className="h-4 w-4" strokeWidth={1.5} />}
              Move grades
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear Grades Dialog */}
      <Dialog open={isClearModalOpen} onOpenChange={setIsClearModalOpen}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[425px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Clear grades?</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              Are you sure you want to permanently delete all grades for <span className="font-medium text-[color:var(--sa-text)]">{selectedExamType}</span> in this subject? 
              This action cannot be undone, and it will also reverse any "Submitted" or "Published" statuses.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button variant="outline" onClick={() => setIsClearModalOpen(false)} className="h-9 w-full border-[color:var(--sa-hairline)] text-sm font-medium shadow-none sm:w-auto">Cancel</Button>
            <Button onClick={handleClearGrades} disabled={loading} className="h-9 w-full gap-1.5 bg-[color:var(--sa-negative)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-negative)]/90 sa-ease sm:w-auto">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Trash2 className="h-4 w-4" strokeWidth={1.5} />}
              Clear grades
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Test Type Warning Dialog */}
      <Dialog open={showTestTypeWarning} onOpenChange={setShowTestTypeWarning}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[450px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Default assessment type</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              The gradebook has automatically selected <span className="font-medium text-[color:var(--sa-accent-text)]">{selectedTestType}</span> as the active test type based on the current term and month.
            </p>
            <div className="flex items-start gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
              <p className="text-xs leading-relaxed text-[color:var(--sa-text-2)]">
                Please leave this setting as is unless explicitly advised by {ictContact?.name || 'the ICT personnel'}.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button onClick={() => setShowTestTypeWarning(false)} className="h-9 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease">
              Understood
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Missing Student Dialog */}
      <Dialog open={isMissingStudentModalOpen} onOpenChange={setIsMissingStudentModalOpen}>
        <DialogContent className="border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[450px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">Missing student?</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              If a student is enrolled in your class but is missing from this gradebook roster, please notify the school's ICT personnel. Only the ICT administrator can register and enroll new students.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
              <div className="text-xs font-medium text-[color:var(--sa-text-3)]">ICT contact details</div>
              {ictContact ? (
                <div className="space-y-1 text-sm text-[color:var(--sa-text)]">
                  <div><span className="text-[color:var(--sa-text-3)]">Name:</span> {ictContact.name}</div>
                  {ictContact.phone && <div><span className="text-[color:var(--sa-text-3)]">Phone:</span> {ictContact.phone}</div>}
                  {ictContact.email && <div><span className="text-[color:var(--sa-text-3)]">Email:</span> {ictContact.email}</div>}
                </div>
              ) : (
                <div className="text-sm text-[color:var(--sa-text-3)]">No contact details loaded. Please contact school admin.</div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button onClick={() => setIsMissingStudentModalOpen(false)} className="h-9 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedClass && selectedSubject ? (
        <Card className="overflow-hidden rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardContent className="p-0">
            {fetchingStudents ? (
              <div className="flex flex-col items-center justify-center gap-3 p-12">
                <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                <p className="text-sm text-[color:var(--sa-text-3)]">Loading roster...</p>
              </div>
            ) : students.length > 0 ? (
              <>
                {/* Desktop View Table */}
                <div className="hidden overflow-x-auto sm:block">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-[color:var(--sa-card)] [&_tr]:border-b [&_tr]:border-[color:var(--sa-hairline)]">
                      <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                        <TableHead className="w-[200px] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text-3)]">Student</TableHead>
                        <TableHead className="w-[120px] bg-[color:var(--sa-card)] text-right text-xs font-medium text-[color:var(--sa-text-3)]">Percentage (%)</TableHead>
                        <TableHead className="w-[80px] bg-[color:var(--sa-card)] text-center text-xs font-medium text-[color:var(--sa-text-3)]">Grade</TableHead>
                        <TableHead className="bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text-3)]">Grade description</TableHead>
                        <TableHead className="w-[120px] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text-3)]">Status</TableHead>
                        <TableHead className="w-[140px] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text-3)]">Last edited</TableHead>
                        <TableHead className="w-[60px] bg-[color:var(--sa-card)] text-right text-xs font-medium text-[color:var(--sa-text-3)]">View</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {students
                        .filter(student => {
                          const matchesSearch = student.fullName.toLowerCase().includes(searchQuery.toLowerCase()) || 
                                              student.studentNumber.toLowerCase().includes(searchQuery.toLowerCase());
                          
                          if (!matchesSearch) return false;

                          if (activeTab === 'pending') {
                            return pendingStudentIds.has(student.id);
                          }
                          return true;
                        })
                        .map(student => {
                          const entry: GradeEntry = grades[student.id] || {
                            studentId: student.id,
                            percentage: '',
                            grade: '-',
                            comments: '',
                            status: 'Draft',
                            isDirty: false,
                            updatedAt: null,
                          };
                          const isBlocked = errorStudentId !== null && errorStudentId !== student.id;
                          return (
                            <TableRow key={student.id} className="border-b border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]/60 sa-ease">
                              <TableCell className="py-3">
                                <div className="text-sm font-medium text-[color:var(--sa-text)]">{student.fullName}</div>
                                <div className="font-mono text-xs text-[color:var(--sa-text-3)]">{student.studentNumber}</div>
                              </TableCell>
                              <TableCell className="py-3">
                                <div className="flex flex-col items-end gap-1">
                                  <Input
                                    type="number"
                                    min="0"
                                    max={maxAllowed}
                                    disabled={isBlocked}
                                    ref={el => { inputRefs.current[student.id] = el; }}
                                    onBlur={(e) => {
                                      if (errorStudentId === student.id) {
                                        e.preventDefault();
                                        setTimeout(() => {
                                          inputRefs.current[student.id]?.focus();
                                          inputRefs.current[student.id]?.select();
                                        }, 0);
                                      }
                                    }}
                                    className={cn(
                                      "h-9 w-20 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] pr-2 text-right text-sm font-medium tabular-nums focus-visible:ring-2",
                                      entry.percentage !== '' && Number(entry.percentage) > maxAllowed 
                                        ? "border-[color:var(--sa-negative)] bg-[color:var(--sa-negative)]/5 text-[color:var(--sa-negative)] focus-visible:ring-[color:var(--sa-negative)]/20"
                                        : "focus-visible:ring-[color:var(--sa-accent)]/20"
                                    )}
                                    value={entry.percentage}
                                    onChange={(e) => handleGradeChange(student.id, 'percentage', e.target.value)}
                                  />
                                  {entry.percentage !== '' && Number(entry.percentage) > maxAllowed && (
                                    <span className="text-xs font-medium text-[color:var(--sa-negative)]">Max {maxAllowed}%</span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="py-3 text-center">
                                <span
                                  className={cn(
                                    "inline-flex h-6 min-w-[32px] items-center justify-center rounded-md border px-2 text-sm font-medium tabular-nums",
                                    entry.grade === 'F' || entry.grade === '9'
                                      ? "border-[color:var(--sa-negative)]/30 bg-[color:var(--sa-negative)]/5 text-[color:var(--sa-negative)]"
                                      : "border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text)]"
                                  )}
                                >
                                  {entry.grade}
                                </span>
                              </TableCell>
                              <TableCell className="py-3 text-sm">
                                {entry.comments ? (
                                  <span className={cn(
                                    "sa-ease",
                                    entry.grade === 'F' || entry.grade === '9' ? "font-medium text-[color:var(--sa-negative)]" : "text-[color:var(--sa-text-2)]"
                                  )}>
                                    {entry.comments}
                                  </span>
                                ) : (
                                  <span className="text-[color:var(--sa-text-3)]">
                                    Grade description
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="py-3">
                                <div className="flex flex-col items-start gap-1">
                                  {(() => {
                                    let displayStatus = entry.status;
                                    if (entry.isDirty) displayStatus = 'Draft';
                                    else if (displayStatus !== 'Published' && displayStatus !== 'Submitted' && entry.percentage === '') displayStatus = 'Absent';

                                    switch (displayStatus) {
                                      case 'Published':
                                        return (
                                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                                            Published
                                          </span>
                                        );
                                      case 'Submitted':
                                        return (
                                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-accent)]" />
                                            Submitted
                                          </span>
                                        );
                                      case 'Absent':
                                        return (
                                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                                            Absent
                                          </span>
                                        );
                                      default:
                                        return (
                                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-text-3)]" />
                                            Draft
                                          </span>
                                        );
                                    }
                                  })()}
                                  {entry.isDirty && <span className="text-xs text-amber-600 dark:text-amber-400">Unsaved changes</span>}
                                </div>
                              </TableCell>
                              <TableCell className="py-3">
                                <div className="flex flex-col justify-center">
                                  {entry.isDirty ? (
                                    <span className="whitespace-nowrap text-xs text-amber-600 dark:text-amber-400">
                                      Editing now
                                    </span>
                                  ) : entry.updatedAt ? (
                                    <span 
                                      className="whitespace-nowrap text-xs tabular-nums text-[color:var(--sa-text-2)]"
                                      title={new Date(entry.updatedAt).toLocaleString()}
                                    >
                                      {formatLastUpdated(entry.updatedAt)}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[color:var(--sa-text-3)]">-</span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="py-3 text-right">
                                <Dialog>
                                  <DialogTrigger asChild>
                                    <Button variant="ghost" size="icon" disabled={isBlocked} className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]">
                                      <Eye className="h-4 w-4" strokeWidth={1.5} />
                                    </Button>
                                  </DialogTrigger>
                                  <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-0 sm:p-6">
                                    <ReportCardPreview
                                      studentId={student.id}
                                      term={selectedTerm}
                                      examType={selectedExamType}
                                      academicYear={selectedYear}
                                    />
                                  </DialogContent>
                                </Dialog>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile View Cards */}
                <div className="space-y-4 border-t border-[color:var(--sa-hairline)] p-4 sm:hidden">
                  {students
                    .filter(student => {
                      const matchesSearch = student.fullName.toLowerCase().includes(searchQuery.toLowerCase()) || 
                                          student.studentNumber.toLowerCase().includes(searchQuery.toLowerCase());
                      
                      if (!matchesSearch) return false;

                      if (activeTab === 'pending') {
                        return pendingStudentIds.has(student.id);
                      }
                      return true;
                    })
                    .map(student => {
                      const entry: GradeEntry = grades[student.id] || {
                        studentId: student.id,
                        percentage: '',
                        grade: '-',
                        comments: '',
                        status: 'Draft',
                        isDirty: false,
                        updatedAt: null,
                      };
                      const isBlocked = errorStudentId !== null && errorStudentId !== student.id;
                      return (
                        <div key={student.id} className="space-y-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="truncate text-base font-medium leading-tight text-[color:var(--sa-text)]">{student.fullName}</div>
                              <div className="mt-1 font-mono text-xs text-[color:var(--sa-text-3)]">{student.studentNumber}</div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex h-8 min-w-[40px] items-center justify-center rounded-md border px-2 text-base font-medium tabular-nums",
                                  entry.grade === 'F' || entry.grade === '9'
                                    ? "border-[color:var(--sa-negative)]/30 bg-[color:var(--sa-negative)]/5 text-[color:var(--sa-negative)]"
                                    : "border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text)]"
                                )}
                              >
                                {entry.grade}
                              </span>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button variant="ghost" size="icon" disabled={isBlocked} className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]">
                                    <Eye className="h-4 w-4" strokeWidth={1.5} />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent className="max-h-[90vh] overflow-y-auto border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-0">
                                  <ReportCardPreview
                                    studentId={student.id}
                                    term={selectedTerm}
                                    examType={selectedExamType}
                                    academicYear={selectedYear}
                                  />
                                </DialogContent>
                              </Dialog>
                            </div>
                          </div>

                          <div className="grid grid-cols-12 items-center gap-3">
                            <div className="col-span-5 space-y-2">
                              <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Score (%)</Label>
                              <Input
                                type="number"
                                min="0"
                                max={maxAllowed}
                                disabled={isBlocked}
                                ref={el => { inputRefs.current[student.id] = el; }}
                                onBlur={(e) => {
                                  if (errorStudentId === student.id) {
                                    e.preventDefault();
                                    setTimeout(() => {
                                      inputRefs.current[student.id]?.focus();
                                      inputRefs.current[student.id]?.select();
                                    }, 0);
                                  }
                                }}
                                className={cn(
                                  "h-12 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-center text-xl font-medium tabular-nums focus-visible:ring-2",
                                  entry.percentage !== '' && Number(entry.percentage) > maxAllowed 
                                    ? "border-[color:var(--sa-negative)] bg-[color:var(--sa-negative)]/5 text-[color:var(--sa-negative)] focus-visible:ring-[color:var(--sa-negative)]/20"
                                    : "focus-visible:ring-[color:var(--sa-accent)]/20"
                                )}
                                value={entry.percentage}
                                onChange={(e) => handleGradeChange(student.id, 'percentage', e.target.value)}
                                onFocus={() => setIsInputFocused(true)}
                              />
                            </div>
                            <div className="col-span-7 space-y-2">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs font-medium text-[color:var(--sa-text-3)]">Status</Label>
                                {entry.isDirty && <span className="text-xs text-amber-600 dark:text-amber-400">Unsaved</span>}
                              </div>
                              <div className="flex h-12 items-center rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3">
                                {(() => {
                                  let displayStatus = entry.status;
                                  if (entry.isDirty) displayStatus = 'Draft';
                                  else if (displayStatus !== 'Published' && displayStatus !== 'Submitted' && entry.percentage === '') displayStatus = 'Absent';

                                  switch (displayStatus) {
                                    case 'Published':
                                      return <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-positive)]"><span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" /> Published</div>;
                                    case 'Submitted':
                                      return <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-text)]"><span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-accent)]" /> Submitted</div>;
                                    case 'Absent':
                                      return <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-negative)]"><span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" /> Absent</div>;
                                    default:
                                      return <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-text-2)]"><span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-text-3)]" /> Draft</div>;
                                  }
                                })()}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between border-t border-[color:var(--sa-hairline)] pt-3 text-xs">
                            <span className="flex items-center gap-1.5 text-xs text-[color:var(--sa-text-3)]">
                              <Clock className="h-3.5 w-3.5" strokeWidth={1.5} /> Last edited
                            </span>
                            <span className="font-medium text-[color:var(--sa-text-2)]">
                              {entry.isDirty ? (
                                <span className="text-xs text-amber-600 dark:text-amber-400">Editing now</span>
                              ) : entry.updatedAt ? (
                                <span title={new Date(entry.updatedAt).toLocaleString()}>
                                  {formatLastUpdated(entry.updatedAt)}
                                </span>
                              ) : (
                                <span className="text-[color:var(--sa-text-3)]">-</span>
                              )}
                            </span>
                          </div>

                        </div>
                      );
                    })}
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-3 p-12 text-center">
                <Users className="h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <div>
                  <h3 className="text-sm font-medium text-[color:var(--sa-text)]">Empty roster</h3>
                  <p className="mx-auto mb-4 mt-1 max-w-sm text-sm text-[color:var(--sa-text-3)]">No students are currently enrolled in this class for the selected year.</p>
                  <Button 
                    variant="outline"
                    onClick={() => setIsMissingStudentModalOpen(true)}
                    className="h-9 border-dashed border-[color:var(--sa-hairline)] text-sm font-medium text-[color:var(--sa-accent-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                  >
                    What to do if students are missing?
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-12 text-center sm:p-20">
          <Filter className="h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
          <h3 className="mt-4 text-lg font-medium text-[color:var(--sa-text)]">Select class and subject</h3>
          <p className="mt-1 max-w-[280px] text-center text-sm text-[color:var(--sa-text-3)]">Select a class and subject from the filters above to start entering grades.</p>
        </div>
      )}
    </div>
  );
}
