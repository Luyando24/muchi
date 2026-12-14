import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    Printer,
    Download,
    Search,
    Filter,
    Loader2,
    FileCheck,
    CheckCircle2,
    AlertCircle,
    Eye,
    Settings,
    PlusCircle,
    CheckCheck,
    Zap,
    Clock,
    Hourglass,
    ArrowRight,
    Gauge,
    RefreshCw,
    Layers,
    Sparkles,
    Activity,
    Lock,
    FileText,
    Check,
    Archive,
    FolderArchive
} from 'lucide-react';
import ActiveCalculationModal from '@/components/school-admin/ActiveCalculationModal';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow
} from '@/components/ui/table';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { ReportCardContent } from '@/components/shared/ReportCardContent';
import { cn } from '@/lib/utils';

interface Class {
    id: string;
    name: string;
}

interface Student {
    id: string;
    full_name: string;
    student_number: string;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const smallPrimaryBtn = "h-8 text-xs bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const smallOutlineBtn = "h-8 text-xs border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const th = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const td = "px-4 py-2.5 text-sm";
const statusText = "inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]";
const quietChip = "inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]";

export default function ResultPrinter() {
    const navigate = useNavigate();
    const [classes, setClasses] = useState<Class[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [availableExamTypes, setAvailableExamTypes] = useState<string[]>(['Mid Term', 'End of Term']);
    const [isLoading, setIsLoading] = useState(true);
    const [previewData, setPreviewData] = useState<any | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [simplifiedAssessmentMode, setSimplifiedAssessmentMode] = useState<boolean>(false);
    const [isBlockerOpen, setIsBlockerOpen] = useState(false);
    const [blockerMessage, setBlockerMessage] = useState("");

    // Cache for pre-warmed school images (base64), loaded during fetchInitialData
    const preWarmedSchoolRef = useRef<any>(null);

    const [filters, setFilters] = useState({
        classId: '',
        term: '',
        examType: 'End of Term',
        academicYear: new Date().getFullYear().toString()
    });

    const [isCacheWarm, setIsCacheWarm] = useState<boolean>(false);
    const [viewMode, setViewMode] = useState<'progress' | 'printer'>('progress');
    const [precomputeStatus, setPrecomputeStatus] = useState<any | null>(null);
    const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(true);
    const [statusFetchError, setStatusFetchError] = useState<string | null>(null);
    const [isPrioritizing, setIsPrioritizing] = useState<boolean>(false);
    const [isActiveModalOpen, setIsActiveModalOpen] = useState<boolean>(false);
    const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
    const [schoolTestTypes, setSchoolTestTypes] = useState<string[]>(['Test 1', 'Test 2', 'Test 3']);
    const [selectedTestType, setSelectedTestType] = useState<string>('all');
    const [visibleTestTypes, setVisibleTestTypes] = useState<string[]>(['Test 1', 'Test 2', 'Test 3']);

    const { toast } = useToast();

    const fetchPrecomputeStatus = async (isInitial = false) => {
        if (isInitial && !precomputeStatus) {
            setIsLoadingStatus(true);
        }
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            const res = await fetch('/api/school/results/precompute-status', {
                headers: { 'Authorization': `Bearer ${session.access_token}` }
            });
            if (res.ok) {
                const data = await res.json();
                setPrecomputeStatus(data);
                setStatusFetchError(null);
            } else {
                if (!precomputeStatus) {
                    setStatusFetchError('Unable to load calculation data from server.');
                }
            }
        } catch (err: any) {
            console.error('Error fetching precompute status:', err);
            if (!precomputeStatus) {
                setStatusFetchError(err?.message || 'Error connecting to calculation service.');
            }
        } finally {
            setIsLoadingStatus(false);
        }
    };

    // Poll calculation status every 10s; skip silently when tab is hidden
    useEffect(() => {
        fetchPrecomputeStatus(true);
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') fetchPrecomputeStatus(false);
        }, 10000);
        return () => clearInterval(interval);
    }, []);

    const handlePrioritize = async () => {
        setIsPrioritizing(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            const res = await fetch('/api/school/results/prioritize-precompute', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({})
            });
            if (res.ok) {
                const data = await res.json();
                setPrecomputeStatus(data);
                toast({
                    title: "Next priority set",
                    description: "Your school has been moved to #1 next in line and will be calculated and compiled next.",
                });
            }
        } catch (err) {
            toast({
                title: "Priority request failed",
                description: "Unable to prioritize at this moment.",
                variant: "destructive"
            });
        } finally {
            setIsPrioritizing(false);
        }
    };

    useEffect(() => {
        fetchInitialData();
    }, []);

    const [directClassPdfReady, setDirectClassPdfReady] = useState<boolean>(false);

    // Helper to resolve the best examType for a class in a term (prefers full 'Term'/'End of Term' over interim 'Mid Term')
    const resolveClassExamType = (termGroup: any, classId: string, currentExamType?: string): string => {
        const classMatches = termGroup?.classes?.filter((c: any) => c.classId === classId) || [];
        if (classMatches.length === 0) return currentExamType || 'End of Term';

        // 1. If currentExamType matches one of the entries, retain it
        if (currentExamType) {
            const exact = classMatches.find((c: any) => c.examType === currentExamType);
            if (exact) return exact.examType;
        }

        // 2. Prefer terminal/full assessments ('Term', 'End of Term') over interim ('Mid Term')
        const terminal = classMatches.find((c: any) => ['Term', 'End of Term'].includes(c.examType));
        if (terminal) return terminal.examType;

        return classMatches[0].examType;
    };

    // Auto-resolve examType when class or term changes if present in precomputeStatus
    useEffect(() => {
        if (!filters.classId || !precomputeStatus?.terms) return;
        for (const termGroup of precomputeStatus.terms) {
            if ((!filters.term || termGroup.term === filters.term) && termGroup.academicYear === filters.academicYear) {
                const targetExamType = resolveClassExamType(termGroup, filters.classId, filters.examType);
                if (targetExamType && targetExamType !== filters.examType) {
                    setFilters(prev => ({ ...prev, examType: targetExamType }));
                    break;
                }
            }
        }
    }, [filters.classId, filters.term, filters.academicYear, precomputeStatus, filters.examType]);

    // Check if selected class pre-built PDF is ready on disk
    useEffect(() => {
        if (!filters.classId || filters.classId === 'ALL_CLASSES' || !filters.term || !filters.academicYear) {
            setDirectClassPdfReady(false);
            return;
        }
        let cancelled = false;
        const checkPdf = async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (!session) return;

                let examTypeToUse = filters.examType || 'End of Term';
                if (precomputeStatus?.terms) {
                    for (const termGroup of precomputeStatus.terms) {
                        if (termGroup.term === filters.term && termGroup.academicYear === filters.academicYear) {
                            examTypeToUse = resolveClassExamType(termGroup, filters.classId, filters.examType);
                            break;
                        }
                    }
                }

                const query = new URLSearchParams({
                    classId: filters.classId,
                    term: filters.term,
                    examType: examTypeToUse,
                    academicYear: filters.academicYear,
                });
                if (selectedTestType && selectedTestType !== 'all') {
                    query.set('testType', selectedTestType);
                }
                const res = await fetch(`/api/school/results/class-pdf-status?${query.toString()}`, {
                    headers: { 'Authorization': `Bearer ${session.access_token}` }
                });
                if (res.ok && !cancelled) {
                    const data = await res.json();
                    setDirectClassPdfReady(!!data?.ready);
                }
            } catch {
                if (!cancelled) setDirectClassPdfReady(false);
            }
        };
        checkPdf();
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') checkPdf();
        }, 10000);
        return () => { cancelled = true; clearInterval(interval); };
    }, [filters.classId, filters.term, filters.examType, filters.academicYear, precomputeStatus, selectedTestType]);

    const termClasses = useMemo(() => {
        const termGroup = precomputeStatus?.terms?.find(
            (t: any) => t.term === filters.term && String(t.academicYear) === String(filters.academicYear)
        );
        const computedClasses = termGroup?.classes || [];
        const computedMap = new Map<string, any>();
        computedClasses.forEach((c: any) => computedMap.set(c.classId, c));

        if (classes && classes.length > 0) {
            return classes.map(c => {
                const existing = computedMap.get(c.id);
                return {
                    classId: c.id,
                    className: c.name,
                    studentCount: existing?.studentCount ?? 0,
                    examType: existing?.examType || filters.examType || 'End of Term',
                    isCalculated: existing?.isCalculated ?? false,
                    isPdfReady: existing?.isPdfReady ?? false,
                };
            });
        }
        return computedClasses;
    }, [precomputeStatus, filters.term, filters.academicYear, filters.examType, classes]);

    const readyClassesInTerm = useMemo(() => {
        return termClasses.filter((c: any) => c.isPdfReady);
    }, [termClasses]);

    const isCurrentClassPdfReady = useMemo(() => {
        if (!filters.classId) return false;
        if (filters.classId === 'ALL_CLASSES') {
            return readyClassesInTerm.length > 0;
        }
        if (directClassPdfReady) return true;
        if (!precomputeStatus?.terms) return false;
        for (const termGroup of precomputeStatus.terms) {
            if (termGroup.term === filters.term && termGroup.academicYear === filters.academicYear) {
                const examTypeToLookFor = resolveClassExamType(termGroup, filters.classId, filters.examType);
                const match = termGroup.classes?.find(
                    (c: any) => c.classId === filters.classId && c.examType === examTypeToLookFor
                );
                if (match?.isPdfReady) return true;
            }
        }
        return false;
    }, [filters.classId, filters.term, filters.examType, filters.academicYear, precomputeStatus, directClassPdfReady, readyClassesInTerm]);

    const isAllPdfsReady = useMemo(() => {
        return !!precomputeStatus?.isCompleted &&
            !!precomputeStatus?.isPdfCompleted &&
            (precomputeStatus?.totalPdfs ?? 0) > 0 &&
            (precomputeStatus?.builtPdfs ?? 0) >= (precomputeStatus?.totalPdfs ?? 0);
    }, [precomputeStatus]);

    const isPdfsBuilding = useMemo(() => {
        return !!precomputeStatus?.isCompleted && !isAllPdfsReady;
    }, [precomputeStatus, isAllPdfsReady]);
    const isPdfWorkerActive = isPdfsBuilding && (
        !!precomputeStatus?.isCurrentlyBuildingPdf || !!precomputeStatus?.isPdfWorkerActive
    );
    const hasPdfStorageError = isPdfsBuilding && !!precomputeStatus?.pdfStorageError;

    /**
     * Converts an image URL to a base64 data URI.
     * Returns null on failure so missing images degrade gracefully.
     */
    const urlToBase64 = async (url: string): Promise<string | null> => {
        try {
            const res = await fetch(url);
            if (!res.ok) return null;
            const blob = await res.blob();
            return new Promise((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            });
        } catch {
            return null;
        }
    };

    /**
     * Given a school object, fetches all its image URLs in parallel and
     * returns a copy of the school with URLs replaced by base64 data URIs.
     * Already-embedded data URIs and missing fields are left untouched.
     */
    const preloadSchoolImages = async (school: any): Promise<any> => {
        if (!school) return school;
        const IMAGE_FIELDS = ['logo_url', 'seal_url', 'signature_url', 'coat_of_arms_url'] as const;
        const entries = await Promise.all(
            IMAGE_FIELDS.map(async (field) => {
                const url: string | undefined = school[field];
                if (!url || url.startsWith('data:')) return [field, url];
                const b64 = await urlToBase64(url);
                return [field, b64 ?? url];
            })
        );
        return { ...school, ...Object.fromEntries(entries) };
    };

    useEffect(() => {
        if (filters.classId && filters.classId !== 'ALL_CLASSES' && filters.academicYear) {
            fetchStudents();
        } else if (filters.classId === 'ALL_CLASSES') {
            setStudents([]);
        }
    }, [filters.classId, filters.academicYear]);

    const fetchInitialData = async () => {
        setIsLoading(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            // 1. Fetch Classes
            const { data: classData } = await supabase
                .from('classes')
                .select('id, name')
                .order('name');

            if (classData) setClasses(classData);

            // 2. Fetch Settings for Term/Year
            const settingsRes = await fetch('/api/school/settings', {
                headers: { 'Authorization': `Bearer ${session.access_token}` }
            });
            const settings = settingsRes.ok ? await settingsRes.json() : null;
            if (settings) {
                const isSimplified = !!settings.simplified_assessment_mode;
                setSimplifiedAssessmentMode(isSimplified);

                let examTypes = ['Mid Term', 'End of Term'];
                if (settings.exam_types && settings.exam_types.length > 0) {
                    examTypes = settings.exam_types;
                }
                setAvailableExamTypes(examTypes);

                const defaultExamType = isSimplified
                    ? 'Term'
                    : (examTypes.includes('End of Term') ? 'End of Term' : examTypes[0]);

                if (settings.school?.test_types && settings.school.test_types.length > 0) {
                    setSchoolTestTypes(settings.school.test_types);
                    setVisibleTestTypes(settings.school.test_types);
                } else if (settings.test_types && settings.test_types.length > 0) {
                    setSchoolTestTypes(settings.test_types);
                    setVisibleTestTypes(settings.test_types);
                }

                setFilters(prev => ({
                    ...prev,
                    term: settings.current_term,
                    examType: defaultExamType,
                    academicYear: settings.academic_year
                }));

                // 3. Pre-warm school images NOW (not at print time) so base64 cache is ready
                if (settings.school) {
                    preloadSchoolImages(settings.school).then(warmed => {
                        preWarmedSchoolRef.current = warmed;
                    });
                } else {
                    // Fetch school details separately for image pre-warming
                    fetch('/api/school/details', {
                        headers: { 'Authorization': `Bearer ${session.access_token}` }
                    }).then(r => r.ok ? r.json() : null).then(school => {
                        if (school) {
                            preloadSchoolImages(school).then(warmed => {
                                preWarmedSchoolRef.current = warmed;
                            });
                        }
                    }).catch(() => {});
                }
            }
        } catch (error) {
            console.error('Error fetching initial data:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const fetchStudents = async () => {
        try {
            const { data: enrollmentData } = await supabase
                .from('enrollments')
                .select('student_id, profiles(id, full_name, student_number)')
                .eq('class_id', filters.classId)
                .eq('academic_year', filters.academicYear);

            if (enrollmentData) {
                const studentList = enrollmentData.map((e: any) => ({
                    id: e.profiles.id,
                    full_name: e.profiles.full_name,
                    student_number: e.profiles.student_number
                }));
                setStudents(studentList);
            }
        } catch (error) {
            console.error('Error fetching students:', error);
        }
    };

    const handleDownloadCompiledPdf = async () => {
        if (!filters.classId || !filters.term || !filters.academicYear) {
            toast({ title: "Incomplete selection", description: "Please select class, term and year.", variant: "destructive" });
            return;
        }

        setIsDownloadingPdf(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            let examTypeToUse = filters.examType || 'End of Term';
            if (precomputeStatus?.terms) {
                for (const termGroup of precomputeStatus.terms) {
                    if (termGroup.term === filters.term && termGroup.academicYear === filters.academicYear) {
                        examTypeToUse = resolveClassExamType(termGroup, filters.classId, filters.examType);
                        break;
                    }
                }
            }

            const query = new URLSearchParams({
                classId: filters.classId,
                term: filters.term,
                examType: examTypeToUse,
                academicYear: filters.academicYear,
            });
            if (selectedTestType && selectedTestType !== 'all') {
                query.set('testType', selectedTestType);
            }

            const res = await fetch(`/api/school/results/download-class-pdf?${query.toString()}`, {
                headers: { 'Authorization': `Bearer ${session.access_token}` }
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({ message: 'Download failed' }));
                throw new Error(err.message || 'Failed to download pre-built PDF');
            }

            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const currentClassName = classes.find(c => c.id === filters.classId)?.name || 'Class';
            const safeTerm = filters.term.replace(/\s+/g, '_');
            const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
            a.download = `${currentClassName}_${safeTerm}${testSuffix}_${filters.academicYear}_ReportCards.pdf`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            toast({
                title: "PDF ready and downloaded",
                description: "Pre-compiled report card PDF downloaded successfully with zero browser preview delays.",
            });
        } catch (err: any) {
            toast({
                title: "PDF download error",
                description: err.message || "Failed to download pre-built PDF.",
                variant: "destructive"
            });
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    const handleDownloadAllClassesZip = async () => {
        if (!filters.term || !filters.academicYear) {
            toast({ title: "Incomplete selection", description: "Please select term and year.", variant: "destructive" });
            return;
        }

        if (readyClassesInTerm.length === 0) {
            toast({ title: "No PDFs ready", description: "PDFs for this term are still being compiled.", variant: "destructive" });
            return;
        }

        setIsDownloadingPdf(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            const query = new URLSearchParams({
                term: filters.term,
                academicYear: filters.academicYear,
            });
            if (selectedTestType && selectedTestType !== 'all') {
                query.set('testType', selectedTestType);
            }

            const res = await fetch(`/api/school/results/download-all-classes-zip?${query.toString()}`, {
                headers: { 'Authorization': `Bearer ${session.access_token}` }
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({ message: 'Download failed' }));
                throw new Error(err.message || 'Failed to download zipped classes');
            }

            const blob = await res.blob();
            const safeTerm = filters.term.replace(/\s+/g, '_');
            const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
            const filename = `Report_Cards_All_Classes_${safeTerm}${testSuffix}_${filters.academicYear}.zip`;

            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            toast({
                title: "Zipped folder downloaded",
                description: `Successfully downloaded ZIP containing ${readyClassesInTerm.length} class report card PDFs.`,
            });
        } catch (err: any) {
            toast({
                title: "ZIP download error",
                description: err.message || "Failed to download zipped folder.",
                variant: "destructive"
            });
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    const handleDownloadSingleClassFromList = async (cls: any) => {
        setIsDownloadingPdf(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            const query = new URLSearchParams({
                classId: cls.classId,
                term: filters.term,
                examType: cls.examType || 'End of Term',
                academicYear: filters.academicYear,
            });
            if (selectedTestType && selectedTestType !== 'all') {
                query.set('testType', selectedTestType);
            }

            const res = await fetch(`/api/school/results/download-class-pdf?${query.toString()}`, {
                headers: { 'Authorization': `Bearer ${session.access_token}` }
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({ message: 'Download failed' }));
                throw new Error(err.message || 'Failed to download PDF');
            }

            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const currentClassName = cls.className || 'Class';
            const safeTerm = filters.term.replace(/\s+/g, '_');
            const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
            a.download = `${currentClassName}_${safeTerm}${testSuffix}_${filters.academicYear}_ReportCards.pdf`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (err: any) {
            toast({
                title: "PDF download error",
                description: err.message || "Failed to download class PDF.",
                variant: "destructive"
            });
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    const handlePreview = async (studentId: string) => {
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;

            const dataRes = await fetch(
                `/api/school/results/report-card/${studentId}?term=${encodeURIComponent(filters.term)}&examType=${encodeURIComponent(filters.examType)}&academicYear=${encodeURIComponent(filters.academicYear)}`,
                { headers: { 'Authorization': `Bearer ${session.access_token}` } }
            );
            if (!dataRes.ok) throw new Error('Failed to load report card');
            const data = await dataRes.json();

            setPreviewData(data);
            setIsPreviewOpen(true);
        } catch (error: any) {
            toast({ title: "Error", description: error.message, variant: "destructive" });
        }
    };

    const selectedClassName = classes.find(c => c.id === filters.classId)?.name || '';
    const isWaitingForCalculationData = isLoading || isLoadingStatus || !precomputeStatus || isPrioritizing;

    return (
        <div className="space-y-6 relative min-h-[500px]">

            {/* Loading Blocker Layer: Does not give user a chance to click any button while waiting for calculation data to display */}
            {isWaitingForCalculationData && (
                <div
                    className="absolute inset-0 z-50 flex select-none cursor-wait flex-col items-center justify-center rounded-xl bg-[color:var(--sa-page)]/85 p-6 pointer-events-auto"
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}
                    onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                    onTouchStart={(e) => { e.stopPropagation(); e.preventDefault(); }}
                    aria-busy="true"
                    aria-live="polite"
                >
                    <div className="mx-auto flex w-full max-w-md flex-col items-center space-y-5 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-8 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                            {isPrioritizing ? (
                                <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                            ) : (
                                <Gauge className="h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                            )}
                        </div>

                        <div className="space-y-1.5 text-center">
                            <h3 className="text-lg font-medium text-[color:var(--sa-text)]">
                                {isPrioritizing
                                    ? "Prioritizing school calculation"
                                    : "Loading calculation data"}
                            </h3>
                            <p className="mx-auto max-w-xs text-xs leading-relaxed text-[color:var(--sa-text-3)]">
                                {isPrioritizing
                                    ? "Setting school as #1 priority and recalculating schedule metrics. Please wait."
                                    : "Retrieving real-time pre-computation status, subject scores, and queue metrics across all classes."}
                            </p>
                        </div>

                        {statusFetchError ? (
                            <div className="w-full space-y-3">
                                <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 text-xs text-[color:var(--sa-negative)]">
                                    <AlertCircle className="h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                                    <span>{statusFetchError}</span>
                                </div>
                                <Button
                                    size="sm"
                                    onClick={() => fetchPrecomputeStatus(true)}
                                    className={cn(primaryBtn, "w-full")}
                                >
                                    <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                                    Retry connection
                                </Button>
                            </div>
                        ) : (
                            <>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                                    <div className="h-full w-2/3 rounded-full bg-[color:var(--sa-accent)]" />
                                </div>

                                <div className="inline-flex items-center gap-2 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-1.5 text-xs text-[color:var(--sa-text-2)]">
                                    <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                    <span>Preparing calculations</span>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* VIEW MODE 1: Report Card Calculation Progress Screen */}
            {viewMode === 'progress' && (
                <div className="space-y-6 print:hidden">
                    {/* Hero Header */}
                    <div className="flex flex-col justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4 lg:flex-row lg:items-center">
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">
                                    Report card calculation progress
                                </h2>
                                {precomputeStatus?.comboError ? (
                                    <span className={cn(statusText, "text-[color:var(--sa-negative)]")}>
                                        <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                                        Calculation error
                                    </span>
                                ) : precomputeStatus?.isCompleted ? (
                                    <span className={cn(statusText, "text-[color:var(--sa-positive)]")}>
                                        <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                                        All classes ready
                                    </span>
                                ) : precomputeStatus?.isCurrentlyCalculating ? (
                                    <span className={cn(statusText, "text-[color:var(--sa-accent-text)]")}>
                                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                        Calculating now
                                    </span>
                                ) : (
                                    <span className={statusText}>
                                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                        In queue
                                    </span>
                                )}
                            </div>
                            <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">
                                Background pre-computation across all terms for <span className="font-medium text-[color:var(--sa-text)]">{precomputeStatus?.schoolName || 'your school'}</span>
                            </p>
                            {precomputeStatus?.comboError && (
                                <p className="mt-1 max-w-xl text-xs text-[color:var(--sa-negative)]">
                                    Unable to read submitted grades: {precomputeStatus.comboError}
                                </p>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
                            {/* Button to review real-time progress & PDF build progress of the active school */}
                            {(() => {
                                const active = precomputeStatus?.activeSchoolMetrics;
                                const isCalculating = precomputeStatus?.isCurrentlyCalculating || !!precomputeStatus?.currentRunningSchoolName;
                                const activeName = active?.schoolName || precomputeStatus?.currentRunningSchoolName;
                                const calcPct = active?.calcPercentage ?? (precomputeStatus?.isCurrentlyCalculating ? precomputeStatus?.progressPercentage : 0) ?? 0;
                                const pdfBuilt = active?.builtPdfs ?? (precomputeStatus?.builtPdfs ?? 0);
                                const pdfTotal = active?.totalPdfs ?? (precomputeStatus?.totalPdfs ?? 0);
                                const pdfPct = active?.pdfPercentage ?? (precomputeStatus?.pdfProgressPercentage ?? (pdfTotal > 0 ? Math.round((pdfBuilt / pdfTotal) * 100) : 0));
                                const isBuildingPdf = active?.isCurrentlyBuildingPdf || precomputeStatus?.isCurrentlyBuildingPdf;
                                const isPdfDone = active?.isPdfCompleted || (pdfTotal > 0 && pdfBuilt >= pdfTotal);

                                return (
                                    <Button
                                        variant="outline"
                                        onClick={() => setIsActiveModalOpen(true)}
                                        disabled={isWaitingForCalculationData}
                                        className={cn(outlineBtn, "h-auto gap-2 px-3 py-1.5")}
                                        title="Click to review live calculation and PDF build progress"
                                    >
                                        <Activity className={cn("h-4 w-4 shrink-0", isCalculating || isBuildingPdf ? "text-[color:var(--sa-accent-text)]" : "text-[color:var(--sa-text-3)]")} strokeWidth={1.5} />
                                        <div className="flex flex-wrap items-center gap-2 text-left">
                                            <span className="text-xs font-medium text-[color:var(--sa-text)]">
                                                {activeName ? `Active: ${activeName}` : 'Review active school progress'}
                                            </span>

                                            {isCalculating && (
                                                <span className="inline-flex items-center gap-1 rounded-md bg-[color:var(--sa-raised)] px-1.5 py-0.5 text-xs font-medium tabular-nums text-[color:var(--sa-accent-text)]">
                                                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" strokeWidth={1.5} />
                                                    Calc: {calcPct}%
                                                </span>
                                            )}

                                            {(pdfTotal > 0 || isBuildingPdf) && (
                                                <span className={cn(
                                                    "inline-flex items-center gap-1 rounded-md bg-[color:var(--sa-raised)] px-1.5 py-0.5 text-xs font-medium tabular-nums",
                                                    isBuildingPdf
                                                        ? 'text-[color:var(--sa-accent-text)]'
                                                        : isPdfDone
                                                        ? 'text-[color:var(--sa-positive)]'
                                                        : 'text-[color:var(--sa-text-2)]'
                                                )}>
                                                    {isBuildingPdf ? (
                                                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" strokeWidth={1.5} />
                                                    ) : isPdfDone ? (
                                                        <Check className="h-3 w-3 shrink-0" strokeWidth={1.5} />
                                                    ) : (
                                                        <FileText className="h-3 w-3 shrink-0" strokeWidth={1.5} />
                                                    )}
                                                    PDF: {pdfBuilt}/{pdfTotal} ({pdfPct}%)
                                                </span>
                                            )}
                                        </div>
                                    </Button>
                                );
                            })()}

                            {/* Option to Set Next Priority for this School */}
                            {precomputeStatus?.isPriorityQueued || precomputeStatus?.isNextPriority ? (
                                <div className="flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 py-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                    <Zap className="h-4 w-4 text-amber-500" strokeWidth={1.5} />
                                    Next in line (#1 priority)
                                </div>
                            ) : (
                                <Button
                                    onClick={handlePrioritize}
                                    disabled={isWaitingForCalculationData || isPrioritizing || precomputeStatus?.isCurrentlyCalculating || isAllPdfsReady}
                                    className={cn(outlineBtn, "gap-1.5")}
                                    title="Set your school as #1 Next in the calculation and PDF build queue"
                                >
                                    {isPrioritizing ? (
                                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                    ) : (
                                        <Zap className="h-4 w-4 text-amber-500" strokeWidth={1.5} />
                                    )}
                                    Set next priority
                                </Button>
                            )}

                            {/* Print button ONLY APPEARS IF ALL PDFS ARE READY */}
                            {isAllPdfsReady && (
                                <Button
                                    variant="default"
                                    onClick={() => setViewMode('printer')}
                                    disabled={isWaitingForCalculationData}
                                    className={cn(primaryBtn, "gap-1.5 px-4")}
                                >
                                    Continue to print
                                    <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* 4 KPI Cards */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {/* 1: Calculated Classes */}
                        <Card className={quietCard}>
                            <CardContent className="p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Classes calculated</p>
                                    <CheckCheck className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                </div>
                                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                                    {precomputeStatus?.calculatedClasses ?? 0} <span className="text-sm font-normal text-[color:var(--sa-text-3)]">/ {precomputeStatus?.totalClasses ?? 0}</span>
                                </p>
                                <p className="mt-3 text-xs tabular-nums text-[color:var(--sa-positive)]">
                                    {precomputeStatus?.progressPercentage ?? 0}% pre-computed
                                </p>
                            </CardContent>
                        </Card>

                        {/* 2: Classes Remaining */}
                        <Card className={quietCard}>
                            <CardContent className="p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Classes remaining</p>
                                    <Clock className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                </div>
                                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                                    {precomputeStatus?.remainingClasses ?? 0}
                                </p>
                                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">
                                    {(precomputeStatus?.remainingClasses ?? 0) === 0 ? "Zero classes pending" : "Pending calculation"}
                                </p>
                            </CardContent>
                        </Card>

                        {/* 3: Est. Completion Time */}
                        <Card className={quietCard}>
                            <CardContent className="p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Est. completion time</p>
                                    <Hourglass className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                </div>
                                <p className="mt-2 text-2xl font-medium leading-tight tabular-nums text-[color:var(--sa-text)]">
                                    {precomputeStatus?.estimatedTimeText || "Calculating…"}
                                </p>
                                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">
                                    {precomputeStatus?.isCompleted ? "Instant export ready" : "Automated background calculation"}
                                </p>
                            </CardContent>
                        </Card>

                        {/* 4: Queue Status */}
                        <Card className={quietCard}>
                            <CardContent className="p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Queue status</p>
                                    {precomputeStatus?.isCurrentlyCalculating ? (
                                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                    ) : precomputeStatus?.isCompleted ? (
                                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                                    ) : (
                                        <Zap className="h-4 w-4 shrink-0 text-amber-500" strokeWidth={1.5} />
                                    )}
                                </div>
                                <p className="mt-2 truncate text-base font-medium leading-tight text-[color:var(--sa-text)]">
                                    {precomputeStatus?.isCompleted
                                        ? "Completed"
                                        : precomputeStatus?.isCurrentlyCalculating
                                        ? "Calculating now"
                                        : `Position ${precomputeStatus?.queuePosition || 1}`}
                                </p>
                                <p className="mt-3 truncate text-xs text-[color:var(--sa-text-3)]" title={precomputeStatus?.waitStatusText}>
                                    {precomputeStatus?.waitStatusText || "Ready"}
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Progress Bar & Live Activity */}
                    <Card className={quietCard}>
                        <CardContent className="space-y-3 p-6">
                            <div className="flex items-center justify-between gap-4">
                                <div className="flex items-center gap-2">
                                    {precomputeStatus?.isCurrentlyCalculating && (
                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--sa-accent)]" />
                                    )}
                                    <span className="text-sm font-medium text-[color:var(--sa-text)]">
                                        {precomputeStatus?.isCompleted
                                            ? "Calculation complete, instant export ready"
                                            : precomputeStatus?.isCurrentlyCalculating
                                            ? precomputeStatus.currentClassLabel
                                                ? `Currently calculating: ${precomputeStatus.currentClassLabel}`
                                                : "Pre-computing report cards for this school…"
                                            : precomputeStatus?.waitStatusText || "Waiting in queue…"}
                                    </span>
                                </div>
                                <span className="text-base font-medium tabular-nums text-[color:var(--sa-text)]">
                                    {precomputeStatus?.progressPercentage ?? 0}%
                                </span>
                            </div>

                            <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                                <div
                                    className={cn(
                                        "h-full rounded-full sa-ease",
                                        precomputeStatus?.isCompleted ? "bg-[color:var(--sa-positive)]" : "bg-[color:var(--sa-accent)]"
                                    )}
                                    style={{ width: `${precomputeStatus?.progressPercentage ?? 0}%` }}
                                />
                            </div>

                            <div className="flex items-center justify-between pt-1 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                                <span>{precomputeStatus?.calculatedClasses ?? 0} of {precomputeStatus?.totalClasses ?? 0} classes pre-computed</span>
                                <span>{precomputeStatus?.remainingClasses ?? 0} classes left</span>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Stage 2: Pre-Built PDF Compilation Progress Card */}
                    <Card className={quietCard}>
                        <CardContent className="space-y-3 p-6">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    {precomputeStatus?.isCurrentlyBuildingPdf ? (
                                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                    ) : (
                                        <FileCheck className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                    )}
                                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[color:var(--sa-text)]">
                                        <span>Pre-built PDF compilation:</span>
                                        <span className="font-normal text-[color:var(--sa-text-2)]">
                                            {precomputeStatus?.isPdfCompleted
                                                ? "All class PDFs compiled and ready for instant download"
                                                : precomputeStatus?.pdfStorageError
                                                ? `Storage unavailable: ${precomputeStatus.pdfStorageError}`
                                                : isPdfWorkerActive
                                                ? precomputeStatus.activePdfLabel
                                                    ? `Compiling PDF: ${precomputeStatus.activePdfLabel}`
                                                    : "Processing queued PDF batch"
                                                : precomputeStatus?.isCompleted
                                                ? "Queued for the next background worker run"
                                                : "Starts automatically after each class is calculated"}
                                        </span>
                                    </span>
                                </div>
                                <div className="flex items-center gap-2.5">
                                    <span className={cn(quietChip, "tabular-nums")}>
                                        {precomputeStatus?.builtPdfs ?? 0} / {precomputeStatus?.totalPdfs ?? 0} PDFs ready
                                    </span>
                                    <span className="text-base font-medium tabular-nums text-[color:var(--sa-text)]">
                                        {precomputeStatus?.pdfProgressPercentage ?? 0}%
                                    </span>
                                </div>
                            </div>

                            <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                                <div
                                    className={cn(
                                        "h-full rounded-full sa-ease",
                                        precomputeStatus?.isPdfCompleted ? "bg-[color:var(--sa-positive)]" : "bg-[color:var(--sa-accent)]"
                                    )}
                                    style={{ width: `${precomputeStatus?.pdfProgressPercentage ?? 0}%` }}
                                />
                            </div>

                            <div className="flex items-center justify-between pt-1 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                                <span>
                                    {precomputeStatus?.remainingPdfs === 0
                                        ? "All classes have private PDFs stored in Supabase."
                                        : `${precomputeStatus?.remainingPdfs ?? 0} class PDFs remaining to compile`}
                                </span>
                                <span>
                                    {precomputeStatus?.isPdfCompleted
                                        ? "Instant download ready"
                                        : `Adaptive batching, up to ${precomputeStatus?.pdfBatchSize ?? 8} jobs per run`}
                                </span>
                            </div>
                        </CardContent>
                    </Card>

                    {/* All Terms Breakdown */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                                    <Layers className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                    Submitted classes across all terms
                                </h3>
                                <p className={cn("mt-1", caption)}>
                                    All terms and classes with submitted subject grades in this school
                                </p>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => fetchPrecomputeStatus(true)} disabled={isWaitingForCalculationData} className={smallOutlineBtn}>
                                <RefreshCw className="h-4 w-4" strokeWidth={1.5} /> Refresh status
                            </Button>
                        </div>

                        {(!precomputeStatus?.terms || precomputeStatus.terms.length === 0) ? (
                            <Card className={cn(quietCard, "p-8 text-center")}>
                                <p className="text-sm font-medium text-[color:var(--sa-text)]">No submitted grades found yet for this school</p>
                                <p className={cn("mt-1", caption)}>When teachers submit grades from the gradebook, background calculation for each class will start automatically.</p>
                            </Card>
                        ) : (
                            <div className="space-y-4">
                                {precomputeStatus.terms.map((termGroup: any) => (
                                    <Card key={`${termGroup.term}-${termGroup.academicYear}`} className={cn(quietCard, "overflow-hidden")}>
                                        <CardHeader className="flex flex-row items-center justify-between border-b border-[color:var(--sa-hairline)] px-5 py-3.5">
                                            <div className="flex items-center gap-2.5">
                                                <span className="text-base font-medium text-[color:var(--sa-text)]">{termGroup.term}</span>
                                                <span className={cn(quietChip, "tabular-nums")}>
                                                    {termGroup.academicYear}
                                                </span>
                                            </div>
                                            <div className="text-xs font-medium">
                                                {termGroup.calculatedClasses === termGroup.totalClasses ? (
                                                    <span className="flex items-center gap-1.5 text-[color:var(--sa-positive)]">
                                                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} /> All {termGroup.totalClasses} classes ready
                                                    </span>
                                                ) : (
                                                    <span className="tabular-nums text-[color:var(--sa-text-3)]">
                                                        {termGroup.calculatedClasses} of {termGroup.totalClasses} classes calculated
                                                    </span>
                                                )}
                                            </div>
                                        </CardHeader>
                                        <CardContent className="p-4">
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                                                {termGroup.classes.map((c: any) => (
                                                    <div
                                                        key={`${c.classId}-${c.examType}`}
                                                        className={cn(
                                                            "rounded-lg border border-[color:var(--sa-hairline)] p-3 sa-ease",
                                                            c.isCalculated
                                                                ? "bg-[color:var(--sa-card)]"
                                                                : "bg-[color:var(--sa-raised)]"
                                                        )}
                                                    >
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div>
                                                                <p className="text-sm font-medium text-[color:var(--sa-text)]">{c.className}</p>
                                                                <p className={cn("mt-0.5", caption)}>{c.examType}</p>
                                                            </div>
                                                            {c.isCalculated ? (
                                                                <span className={cn(statusText, "text-[color:var(--sa-positive)]")}>
                                                                    <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" /> Ready
                                                                </span>
                                                            ) : (
                                                                <span className={cn(statusText, "text-[color:var(--sa-text-3)]")}>
                                                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Pending
                                                                </span>
                                                            )}
                                                        </div>
                                                        {c.isCalculated && c.studentCount > 0 && (
                                                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                                <p className="text-xs tabular-nums text-[color:var(--sa-text-2)]">
                                                                    {c.studentCount} student cards cached
                                                                </p>
                                                                {c.isPdfReady && (
                                                                    <span className={quietChip}>
                                                                        PDF ready
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Bottom Action Bar */}
                    <div className="sticky bottom-4 z-20 flex flex-col items-center justify-between gap-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-5 shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:flex-row">
                        <div>
                            <p className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                                {isAllPdfsReady ? (
                                    <>
                                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                                        <span>All report cards and pre-built PDFs are ready</span>
                                    </>
                                ) : hasPdfStorageError ? (
                                    <>
                                        <AlertCircle className="h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                                        <span>PDF storage is unavailable</span>
                                    </>
                                ) : isPdfWorkerActive ? (
                                    <>
                                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                        <span className="tabular-nums">Calculations complete, pre-building PDFs ({precomputeStatus?.builtPdfs ?? 0} of {precomputeStatus?.totalPdfs ?? 0} ready, {precomputeStatus?.pdfProgressPercentage ?? 0}%)</span>
                                    </>
                                ) : isPdfsBuilding ? (
                                    <>
                                        <Clock className="h-4 w-4 shrink-0 text-amber-500" strokeWidth={1.5} />
                                        <span className="tabular-nums">Calculations complete, PDFs queued ({precomputeStatus?.builtPdfs ?? 0} of {precomputeStatus?.totalPdfs ?? 0} ready)</span>
                                    </>
                                ) : (
                                    <>
                                        <Clock className="h-4 w-4 shrink-0 text-amber-500" strokeWidth={1.5} />
                                        <span className="tabular-nums">Background calculation in progress ({precomputeStatus?.calculatedClasses ?? 0} of {precomputeStatus?.totalClasses ?? 0} classes ready)</span>
                                    </>
                                )}
                            </p>
                            <p className="mt-0.5 text-xs text-[color:var(--sa-text-3)]">
                                {isAllPdfsReady
                                    ? "All submitted classes and high-speed vector PDFs are ready. You can now proceed to export."
                                    : hasPdfStorageError
                                    ? precomputeStatus.pdfStorageError
                                    : isPdfWorkerActive
                                    ? "The worker is compiling and uploading a private PDF to Supabase Storage."
                                    : isPdfsBuilding
                                    ? "The next worker run will continue compiling private PDFs in Supabase Storage."
                                    : "PDF export is locked until all submitted classes and subjects have been calculated and compiled."}
                            </p>
                        </div>

                        <div className="flex w-full items-center justify-end gap-3 sm:w-auto">
                            {isPdfsBuilding && !hasPdfStorageError && (
                                <div className={cn(quietChip, "gap-1.5 px-3 py-1.5 tabular-nums")}>
                                    {isPdfWorkerActive
                                        ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                        : <Clock className="h-4 w-4 shrink-0 text-amber-500" strokeWidth={1.5} />}
                                    <span>{isPdfWorkerActive ? "Compiling" : "Queued"} ({precomputeStatus?.builtPdfs ?? 0}/{precomputeStatus?.totalPdfs ?? 0})</span>
                                </div>
                            )}

                            {isAllPdfsReady && (
                                <Button
                                    onClick={() => setViewMode('printer')}
                                    disabled={isWaitingForCalculationData}
                                    className={cn(primaryBtn, "w-full gap-1.5 px-6 sm:w-auto")}
                                >
                                    Continue to print
                                    <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* VIEW MODE 2: Pre-Built PDF Export & Preview Screen */}
            {viewMode === 'printer' && (
                <div className="space-y-6">
                    <div className="flex flex-col justify-between gap-4 print:hidden sm:flex-row sm:items-center">
                        <div>
                            <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">
                                Export report cards
                            </h2>
                            <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Download pre-compiled high-speed vector PDF report cards.</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                variant="outline"
                                onClick={() => setViewMode('progress')}
                                disabled={isWaitingForCalculationData}
                                className={outlineBtn}
                            >
                                <Gauge className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                Calculation status ({precomputeStatus?.progressPercentage ?? 100}%)
                            </Button>

                            {/* The print button must not appear if PDFs are not ready */}
                            {filters.classId && isCurrentClassPdfReady ? (
                                filters.classId === 'ALL_CLASSES' ? (
                                    <Button
                                        onClick={handleDownloadAllClassesZip}
                                        disabled={isDownloadingPdf}
                                        className={cn(primaryBtn, "gap-1.5")}
                                    >
                                        {isDownloadingPdf ? (
                                            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                        ) : (
                                            <FolderArchive className="h-4 w-4" strokeWidth={1.5} />
                                        )}
                                        Download all classes (ZIP)
                                    </Button>
                                ) : (
                                    <Button
                                        onClick={handleDownloadCompiledPdf}
                                        disabled={isDownloadingPdf}
                                        className={cn(primaryBtn, "gap-1.5")}
                                    >
                                        {isDownloadingPdf ? (
                                            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                        ) : (
                                            <Download className="h-4 w-4" strokeWidth={1.5} />
                                        )}
                                        Download pre-built PDF
                                    </Button>
                                )
                            ) : filters.classId ? (
                                <div className={cn(quietChip, "gap-1.5 px-3 py-1.5")}>
                                    <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                    <span>
                                        {filters.classId === 'ALL_CLASSES'
                                            ? `Compiling class PDFs in background (0 of ${termClasses.length} ready)…`
                                            : "PDF compiling in background…"}
                                    </span>
                                </div>
                            ) : null}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                        <Card className={cn(quietCard, "md:col-span-2")}>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                                    <Filter className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                    Select parameters
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                        <label className={cn(fieldLabel, "mb-1.5 block")}>Class</label>
                                        <Select
                                            value={filters.classId}
                                            onValueChange={(val) => setFilters(prev => ({ ...prev, classId: val }))}
                                        >
                                            <SelectTrigger className="h-9 text-sm">
                                                <SelectValue placeholder="Select class" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="ALL_CLASSES" className="text-sm font-medium">
                                                    All classes (zipped folder)
                                                </SelectItem>
                                                {classes.map(c => (
                                                    <SelectItem key={c.id} value={c.id} className="text-sm">{c.name}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <div>
                                        <label className={cn(fieldLabel, "mb-1.5 block")}>Term</label>
                                        <Select
                                            value={filters.term}
                                            onValueChange={(val) => setFilters(prev => ({ ...prev, term: val }))}
                                        >
                                            <SelectTrigger className="h-9 text-sm">
                                                <SelectValue placeholder="Select term" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="Term 1" className="text-sm">Term 1</SelectItem>
                                                <SelectItem value="Term 2" className="text-sm">Term 2</SelectItem>
                                                <SelectItem value="Term 3" className="text-sm">Term 3</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <div>
                                        <label className={cn(fieldLabel, "mb-1.5 block")}>Academic year</label>
                                        <Input
                                            value={filters.academicYear}
                                            onChange={(e) => setFilters(prev => ({ ...prev, academicYear: e.target.value }))}
                                            className="h-9 text-sm"
                                        />
                                    </div>

                                    <div>
                                        <label className={cn(fieldLabel, "mb-1.5 block")}>Test type to display</label>
                                        <Select
                                            value={selectedTestType}
                                            onValueChange={(val) => setSelectedTestType(val)}
                                        >
                                            <SelectTrigger className="h-9 text-sm">
                                                <SelectValue placeholder="All tests (combined)" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all" className="text-sm font-medium">
                                                    All tests (combined / term)
                                                </SelectItem>
                                                {schoolTestTypes.map(t => (
                                                    <SelectItem key={t} value={t} className="text-sm">{t}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>

                                {selectedTestType === 'all' && schoolTestTypes.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-4 border-t border-[color:var(--sa-hairline)] pt-4">
                                        <span className={fieldLabel}>Include test columns</span>
                                        {schoolTestTypes.map(t => (
                                            <label key={t} className="flex cursor-pointer items-center gap-1.5 text-sm text-[color:var(--sa-text-2)]">
                                                <input
                                                    type="checkbox"
                                                    checked={visibleTestTypes.includes(t)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setVisibleTestTypes(prev => [...prev, t]);
                                                        } else {
                                                            setVisibleTestTypes(prev => prev.filter(item => item !== t));
                                                        }
                                                    }}
                                                    className="h-3.5 w-3.5 rounded border-[color:var(--sa-hairline)] accent-[color:var(--sa-accent)]"
                                                />
                                                <span>{t}</span>
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* Pre-Built PDF Export Info Card */}
                        <Card className={quietCard}>
                            <CardHeader className="pb-3">
                                <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                                    {filters.classId === 'ALL_CLASSES' ? (
                                        <FolderArchive className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                    ) : (
                                        <FileText className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                    )}
                                    {filters.classId === 'ALL_CLASSES' ? 'Zipped class PDFs export' : 'Pre-built PDF export'}
                                </CardTitle>
                                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                                    {filters.classId === 'ALL_CLASSES'
                                        ? 'Bundles all ready class report cards into a single downloadable .zip archive.'
                                        : 'Ultra-fast vector report cards generated directly on server.'}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                {filters.classId ? (
                                    filters.classId === 'ALL_CLASSES' ? (
                                        isCurrentClassPdfReady ? (
                                            <div className="space-y-2.5">
                                                <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2.5 text-xs text-[color:var(--sa-text-2)]">
                                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                                                    <span className="tabular-nums">{readyClassesInTerm.length} of {termClasses.length} classes ready in package</span>
                                                </div>
                                                <Button
                                                    onClick={handleDownloadAllClassesZip}
                                                    disabled={isDownloadingPdf}
                                                    className={cn(primaryBtn, "w-full gap-1.5")}
                                                >
                                                    {isDownloadingPdf ? (
                                                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                                    ) : (
                                                        <FolderArchive className="h-4 w-4" strokeWidth={1.5} />
                                                    )}
                                                    Download all classes (ZIP)
                                                </Button>
                                            </div>
                                        ) : (
                                            <div className="space-y-1.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 text-xs">
                                                <div className="flex items-center gap-2 font-medium text-[color:var(--sa-text-2)]">
                                                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                                    <span>Compiling class PDFs in background</span>
                                                </div>
                                                <p className={caption}>
                                                    The ZIP download button will appear as soon as classes complete compiling.
                                                </p>
                                            </div>
                                        )
                                    ) : isCurrentClassPdfReady ? (
                                        <div className="space-y-2.5">
                                            <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2.5 text-xs text-[color:var(--sa-text-2)]">
                                                <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                                                <span>Pre-compiled A4 PDF ready for download</span>
                                            </div>
                                            <Button
                                                onClick={handleDownloadCompiledPdf}
                                                disabled={isDownloadingPdf}
                                                className={cn(primaryBtn, "w-full gap-1.5")}
                                            >
                                                {isDownloadingPdf ? (
                                                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                                                ) : (
                                                    <Download className="h-4 w-4" strokeWidth={1.5} />
                                                )}
                                                Download class PDF
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="space-y-1.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 text-xs">
                                            <div className="flex items-center gap-2 font-medium text-[color:var(--sa-text-2)]">
                                                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                                <span>Compiling pre-built PDF</span>
                                            </div>
                                            <p className={caption}>
                                                The download button will appear as soon as compilation completes.
                                            </p>
                                        </div>
                                    )
                                ) : (
                                    <p className={caption}>
                                        Select a class to view its pre-built PDF status.
                                    </p>
                                )}
                                <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2.5 text-xs">
                                    <p className="mb-0.5 font-medium text-[color:var(--sa-text-2)]">Need paper copies?</p>
                                    <p className="text-[color:var(--sa-text-3)]">Open the downloaded vector PDF and print directly from your browser or PDF viewer.</p>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {filters.classId === 'ALL_CLASSES' ? (
                        <Card className={cn(quietCard, "print:hidden")}>
                            <CardHeader className="flex flex-row items-center justify-between border-b border-[color:var(--sa-hairline)] py-4">
                                <div>
                                    <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                                        <FolderArchive className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                        <span className="tabular-nums">All classes status ({readyClassesInTerm.length} of {termClasses.length} ready for download)</span>
                                    </CardTitle>
                                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                                        You can download the entire package as a ZIP archive, or download individual class PDFs below.
                                    </CardDescription>
                                </div>
                                {readyClassesInTerm.length > 0 && (
                                    <Button
                                        size="sm"
                                        onClick={handleDownloadAllClassesZip}
                                        disabled={isDownloadingPdf}
                                        className={cn(smallPrimaryBtn, "gap-1.5")}
                                    >
                                        <FolderArchive className="h-4 w-4" strokeWidth={1.5} />
                                        <span className="tabular-nums">Download ready ({readyClassesInTerm.length}) as ZIP</span>
                                    </Button>
                                )}
                            </CardHeader>
                            <CardContent className="p-0">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                            <TableHead className={th}>Class name</TableHead>
                                            <TableHead className={th}>Students</TableHead>
                                            <TableHead className={th}>PDF status</TableHead>
                                            <TableHead className={cn(th, "text-right")}>Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {termClasses.length === 0 ? (
                                            <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                                <TableCell colSpan={4} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                                                    No classes found for this term.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            termClasses.map((cls: any) => (
                                                <TableRow key={cls.classId} className="border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]">
                                                    <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>
                                                        {cls.className}
                                                    </TableCell>
                                                    <TableCell className={cn(td, "text-xs tabular-nums text-[color:var(--sa-text-2)]")}>
                                                        {cls.studentCount > 0 ? `${cls.studentCount} students` : '—'}
                                                    </TableCell>
                                                    <TableCell className={td}>
                                                        {cls.isPdfReady ? (
                                                            <span className={cn(statusText, "text-[color:var(--sa-positive)]")}>
                                                                <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                                                                Ready for print
                                                            </span>
                                                        ) : (
                                                            <span className={statusText}>
                                                                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                                                Compiling…
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className={cn(td, "text-right")}>
                                                        {cls.isPdfReady ? (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => handleDownloadSingleClassFromList(cls)}
                                                                disabled={isDownloadingPdf}
                                                                className={cn(smallOutlineBtn, "gap-1.5")}
                                                            >
                                                                <Download className="h-4 w-4" strokeWidth={1.5} />
                                                                Download PDF
                                                            </Button>
                                                        ) : (
                                                            <span className="text-xs text-[color:var(--sa-text-3)]">In progress</span>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                        )}
                                    </TableBody>
                                </Table>
                            </CardContent>
                        </Card>
                    ) : (
                        <Card className={cn(quietCard, "print:hidden")}>
                            <CardContent className="p-0">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                            <TableHead className={th}>Student name</TableHead>
                                            <TableHead className={th}>Student ID</TableHead>
                                            <TableHead className={cn(th, "text-right")}>Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {students.length === 0 ? (
                                            <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                                                <TableCell colSpan={3} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                                                    {filters.classId ? "No students found in this class." : "Please select a class to see students."}
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            students.map(student => (
                                                <TableRow key={student.id} className="border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]">
                                                    <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>{student.full_name}</TableCell>
                                                    <TableCell className={cn(td, "font-mono text-xs text-[color:var(--sa-text-3)]")}>{student.student_number}</TableCell>
                                                    <TableCell className={cn(td, "text-right")}>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => handlePreview(student.id)}
                                                            className={cn(smallOutlineBtn, "gap-1.5")}
                                                        >
                                                            <Eye className="h-4 w-4" strokeWidth={1.5} />
                                                            Preview report card
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                        )}
                                    </TableBody>
                                </Table>
                            </CardContent>
                        </Card>
                    )}
                </div>
            )}

            {/* Preview Dialog */}
            <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
                <DialogContent className={cn(quietDialog, "max-h-[90vh] max-w-5xl overflow-y-auto")}>
                    <DialogHeader>
                        <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Report card preview</DialogTitle>
                        <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                            Review student report card before exporting.
                        </DialogDescription>
                    </DialogHeader>
                    {previewData && (
                        <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                            <ReportCardContent
                                data={previewData}
                                term={filters.term}
                                examType={filters.examType}
                                academicYear={filters.academicYear}
                                selectedTestType={selectedTestType}
                                visibleTestTypes={visibleTestTypes}
                            />
                        </div>
                    )}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--sa-hairline)] pt-4">
                        <div className="flex items-center gap-2">
                            <span className={fieldLabel}>Test type to display</span>
                            <Select value={selectedTestType} onValueChange={setSelectedTestType}>
                                <SelectTrigger className="h-9 w-52 bg-[color:var(--sa-card)] text-sm">
                                    <SelectValue placeholder="All tests (combined)" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all" className="text-sm font-medium">All tests (combined / term)</SelectItem>
                                    {schoolTestTypes.map(t => (
                                        <SelectItem key={t} value={t} className="text-sm">{t}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" onClick={() => setIsPreviewOpen(false)} className={outlineBtn}>Close</Button>
                            <Button
                                onClick={() => window.print()}
                                className={cn(primaryBtn, "gap-1.5")}
                            >
                                <Printer className="h-4 w-4" strokeWidth={1.5} />
                                Print report card
                            </Button>
                            {isCurrentClassPdfReady && (
                                <Button
                                    onClick={() => {
                                        setIsPreviewOpen(false);
                                        handleDownloadCompiledPdf();
                                    }}
                                    className={cn(outlineBtn, "gap-1.5")}
                                >
                                    <Download className="h-4 w-4" strokeWidth={1.5} />
                                    Download class PDF
                                </Button>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Print Blocker Dialog */}
            <AlertDialog open={isBlockerOpen} onOpenChange={setIsBlockerOpen}>
                <AlertDialogContent className={quietDialog}>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2 text-lg font-medium text-[color:var(--sa-text)]">
                            <AlertCircle className="h-4 w-4 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                            Printing blocked
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                            {blockerMessage}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => setIsBlockerOpen(false)} className={outlineBtn}>Close</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setIsBlockerOpen(false);
                                navigate('/school-admin/data-audit');
                            }}
                            className={cn(primaryBtn, "bg-[color:var(--sa-negative)] hover:bg-[color:var(--sa-negative)]/90")}
                        >
                            Go to data audit
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Modal to review real-time calculation progress of the currently active school */}
            <ActiveCalculationModal
                isOpen={isActiveModalOpen}
                onClose={() => setIsActiveModalOpen(false)}
                onPrioritized={() => {
                    fetchPrecomputeStatus();
                }}
            />
        </div>
    );
}
