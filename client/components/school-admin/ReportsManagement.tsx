import React, { useState, useEffect, useMemo } from 'react';
import ExportMasterSheetModal from './ExportMasterSheetModal';
import ExportResultsAnalysisModal, { computeResultsAnalysisTotals } from './ExportResultsAnalysisModal';
import ExportSupportListModal from './ExportSupportListModal';
import {
  FileText,
  Download,
  Plus,
  Trash2,
  Loader2,
  GraduationCap,
  DollarSign,
  Users,
  Building2,
  Filter,
  BarChart3,
  ClipboardCheck,
  PieChart as PieChartIcon,
  TrendingUp,
  RefreshCcw,
  ChevronRight,
  UserCheck,
  Wallet,
  ArrowUpCircle,
  ArrowDownCircle,
  Users2,
  Trophy,
  Medal,
  AlertCircle,
  TrendingDown,
  BookOpen,
  ShieldAlert
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { PaginationControls } from '@/components/ui/pagination-controls';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { getProfileSchoolId, schoolCacheKey } from '@/lib/schoolScope';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  AreaChart,
  Area
} from 'recharts';

import { cn } from "@/lib/utils";
import { useTheme } from 'next-themes';

const SECONDARY_EQUIVALENTS: Record<string, string> = {
  '1': 'ONE', 'ONE': '1',
  '2': 'TWO', 'TWO': '2',
  '3': 'THREE', 'THREE': '3',
  '4': 'FOUR', 'FOUR': '4',
  '5': 'FIVE', 'FIVE': '5',
  '6': 'SIX', 'SIX': '6',
  '7': 'SEVEN', 'SEVEN': '7',
  '8': 'EIGHT', 'EIGHT': '8',
  '9': 'NINE', 'NINE': '9',
};

const getGradeCounts = (row: any, grade: string) => {
  if (row.grades?.[grade]) return row.grades[grade];
  const upper = (grade || '').toUpperCase().trim();
  if (row.grades?.[upper]) return row.grades[upper];
  const alt = SECONDARY_EQUIVALENTS[upper];
  if (alt && row.grades?.[alt]) return row.grades[alt];
  for (const k of Object.keys(row.grades || {})) {
    if (k.toUpperCase().trim() === upper) return row.grades[k];
  }
  return { f: 0, m: 0, tot: 0 };
};

const getUniqueScales = (scales: any[]) => {
  const seen = new Set<string>();
  const res: any[] = [];
  for (const s of scales || []) {
    const raw = (s.grade || '').toUpperCase().trim();
    if (!raw) continue;
    const key = SECONDARY_EQUIVALENTS[raw] ? (raw.length === 1 ? raw : SECONDARY_EQUIVALENTS[raw]) : raw;
    if (!seen.has(key)) {
      seen.add(key);
      res.push(s);
    }
  }
  return res;
};

export default function ReportsManagement({ isTeacherPortal = false, defaultTab = "overview" }: { isTeacherPortal?: boolean, defaultTab?: string }) {
  const [liveStats, setLiveStats] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [schoolSettings, setSchoolSettings] = useState<any>(null);
  const [selectedTerm, setSelectedTerm] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [activeScreen, setActiveScreen] = useState(defaultTab);
  const [selectedTeacher, setSelectedTeacher] = useState<any>(null);
  const [masterSheetData, setMasterSheetData] = useState<{ subjects: any[], students: any[] } | null>(null);
  const [selectedExamType, setSelectedExamType] = useState<string>("");
  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [masterSheetLoading, setMasterSheetLoading] = useState(false);
  const [availableClasses, setAvailableClasses] = useState<any[]>([]);
  const [resultsAnalysis, setResultsAnalysis] = useState<any>(null);
  const displayScales = useMemo(() => getUniqueScales(resultsAnalysis?.scales || []), [resultsAnalysis?.scales]);
  const analysisSummary = useMemo(() => {
    if (!resultsAnalysis?.analysis || resultsAnalysis.analysis.length === 0) return null;
    return computeResultsAnalysisTotals(resultsAnalysis.analysis, displayScales);
  }, [resultsAnalysis?.analysis, displayScales]);
  
  const isBoysOnly = resultsAnalysis?.genderComposition === 'Boys only' ||
    schoolSettings?.gender_composition === 'Boys only' ||
    /\bboys\b/i.test(schoolSettings?.name || '') ||
    (resultsAnalysis?.analysis?.length > 0 && resultsAnalysis.analysis.every((r: any) => (r.reg?.f || 0) === 0 && (r.wrote?.f || 0) === 0 && ((r.reg?.m || 0) > 0 || (r.reg?.tot || 0) > 0)));

  const isGirlsOnly = resultsAnalysis?.genderComposition === 'Girls only' ||
    schoolSettings?.gender_composition === 'Girls only' ||
    /\bgirls\b/i.test(schoolSettings?.name || '') ||
    (resultsAnalysis?.analysis?.length > 0 && resultsAnalysis.analysis.every((r: any) => (r.reg?.m || 0) === 0 && (r.wrote?.m || 0) === 0 && ((r.reg?.f || 0) > 0 || (r.reg?.tot || 0) > 0)));

  const showFemale = !isBoysOnly;
  const showMale = !isGirlsOnly;
  const colSpanPerCategory = (showFemale ? 1 : 0) + (showMale ? 1 : 0) + 1;
  const [selectedGradeLevel, setSelectedGradeLevel] = useState<string>("all");
  const [selectedAnalysisClassId, setSelectedAnalysisClassId] = useState<string>("all");
  const [isAnalysisLoading, setIsAnalysisLoading] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("all");
  const [selectedMasterGradeLevel, setSelectedMasterGradeLevel] = useState<string>("all");
  const [selectedMasterSubjectId, setSelectedMasterSubjectId] = useState<string>("all");
  const [availableSubjects, setAvailableSubjects] = useState<any[]>([]);
  const [academicSupportData, setAcademicSupportData] = useState<any[]>([]);
  const [supportMetadata, setSupportMetadata] = useState<any>(null);
  const [isSupportLoading, setIsSupportLoading] = useState(false);
  const [supportPage, setSupportPage] = useState(1);
  
  // Pagination States
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const chartTheme = isDark
    ? { accent: '#3b82f6', neutral: '#7a8296', grid: 'rgba(238, 240, 245, 0.08)', card: '#11141c', raised: '#1a1e28', text: '#eef0f5', text2: '#a3a9b8', text3: '#7a8296' }
    : { accent: '#1d4ed8', neutral: '#94a3b8', grid: 'rgba(17, 24, 39, 0.08)', card: '#ffffff', raised: '#eceff4', text: '#111827', text2: '#4b5565', text3: '#6b7487' };
  const chartPalette = isDark
    ? ['#3b82f6', '#7a8296', '#60a5fa', '#a3a9b8', '#2563eb', '#4b5565', '#93c5fd', '#334155']
    : ['#1d4ed8', '#94a3b8', '#60a5fa', '#64748b', '#bfdbfe', '#cbd5e1', '#1e40af', '#334155'];
  const chartTooltipStyle = {
    backgroundColor: chartTheme.card,
    border: `1px solid ${chartTheme.grid}`,
    borderRadius: '8px',
    fontSize: '12px',
    color: chartTheme.text,
  };
  const axisTick = { fill: chartTheme.text3, fontSize: 12 };

  const getGradeInfo = (pct: number, className: string = "") => {
    const n = className.toLowerCase();
    const getGradeLevel = (name: string) => {
      const raw = name.toLowerCase().trim();
      if (raw.includes("form")) return 8; // Secondary
      const match = raw.match(/(\d{1,2})/);
      return match ? parseInt(match[1], 10) : null;
    };
    const gradeLevel = getGradeLevel(n);
    const isSecondary = n.includes("form") || (gradeLevel !== null && gradeLevel >= 8);
    const isG57 = !isSecondary && gradeLevel !== null && gradeLevel >= 5 && gradeLevel <= 7;
    
    // Percentage in database is already 0-100, so maxMark is 100
    const maxMark = 100;
    const normalizedPct = pct;

    if (normalizedPct >= 75) return { label: 'Distinction', color: 'bg-[color:var(--sa-positive)]', text: 'text-[color:var(--sa-positive)]', bg: 'bg-[color:var(--sa-positive)]/10' };
    if (normalizedPct >= 60) return { label: 'Merit', color: 'bg-[color:var(--sa-accent)]', text: 'text-[color:var(--sa-accent-text)]', bg: 'bg-[color:var(--sa-accent)]/10' };
    if (normalizedPct >= 50) return { label: 'Credit', color: 'bg-[color:var(--sa-accent)]', text: 'text-[color:var(--sa-accent-text)]', bg: 'bg-[color:var(--sa-accent)]/10' };
    if (normalizedPct >= 40) return { label: 'Pass', color: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' };
    return { label: 'Fail', color: 'bg-[color:var(--sa-negative)]', text: 'text-[color:var(--sa-negative)]', bg: 'bg-[color:var(--sa-negative)]/10' };
  };

  useEffect(() => {
    fetchInitialData();
  }, []);

  // Auto-select first class when available
  useEffect(() => {
    if (availableClasses.length > 0) {
      if (selectedClassId === 'all') setSelectedClassId(availableClasses[0].id);
      if (selectedAnalysisClassId === 'all') setSelectedAnalysisClassId(availableClasses[0].id);
    }
  }, [availableClasses]);

  // Auto-select first subject when available
  useEffect(() => {
    if (availableSubjects.length > 0) {
      if (selectedSubjectId === 'all') setSelectedSubjectId(availableSubjects[0].id);
      if (selectedMasterSubjectId === 'all') setSelectedMasterSubjectId(availableSubjects[0].id);
    }
  }, [availableSubjects]);

  useEffect(() => {
    if (selectedTerm || selectedYear || selectedExamType) {
      fetchLiveStats();
      fetchAcademicSupport(1);
    }
  }, [selectedTerm, selectedYear, selectedExamType]);

  const fetchInitialData = async () => {
    try {
      setIsLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };
      const schoolId = await getProfileSchoolId();

      const settings = await syncFetch('/api/school/settings', {
        headers,
        cacheKey: schoolCacheKey('school-settings', schoolId)
      });

      if (settings) {
        setSchoolSettings(settings);
        setSelectedTerm(settings.current_term || "Term 1");
        setSelectedYear(settings.academic_year || new Date().getFullYear().toString());
        
        // Dynamically set default exam type from school settings
        if (settings.simplified_assessment_mode) {
          setSelectedExamType("Term");
        } else if (settings.exam_types && settings.exam_types.length > 0) {
          // If 'End of Term' is available, prefer it as default, otherwise pick the first one
          const preferredDefault = "End of Term";
          const hasPreferred = settings.exam_types.some((t: string) => t === preferredDefault);
          setSelectedExamType(hasPreferred ? preferredDefault : settings.exam_types[0]);
        } else {
          setSelectedExamType("End of Term");
        }
      } else {
        setSelectedTerm("Term 1");
        setSelectedYear(new Date().getFullYear().toString());
        setSelectedExamType("End of Term");
      }
      
      // Fetch classes and subjects to populate filters in multiple tabs
      fetchClasses();
      fetchSubjects();
    } catch (error) {
      console.error('Error fetching initial data:', error);
    }
  };

  const fetchLiveStats = async () => {
    try {
      setIsRefreshing(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams();
      if (selectedTerm) queryParams.append('term', selectedTerm);
      if (selectedYear) queryParams.append('academic_year', selectedYear);
      if (selectedExamType) queryParams.append('examType', selectedExamType);

      const data = await syncFetch(`/api/school/reports/live-stats?${queryParams.toString()}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: `reports-live-stats-${selectedTerm}-${selectedYear}`
      });

      setLiveStats(data);
    } catch (error) {
      console.error('Error fetching stats:', error);
      toast({
        title: "Error",
        description: "Failed to fetch live statistics",
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
      setIsLoading(false);
    }
  };

  const fetchMasterSheet = async () => {
    if (!selectedTerm || !selectedYear || !selectedExamType) return;
    try {
      setMasterSheetLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams({
        term: selectedTerm,
        academic_year: selectedYear,
        examType: selectedExamType,
        classId: selectedClassId,
        gradeLevel: selectedMasterGradeLevel,
        subjectId: selectedMasterSubjectId,
        page: currentPage.toString(),
        limit: pageSize.toString()
      });

      const res = await syncFetch(`/api/school/reports/master-scoresheet?${queryParams.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `master-scoresheet-${selectedTerm}-${selectedYear}-${selectedExamType}-${selectedClassId}-${currentPage}-${pageSize}`
      });

      setMasterSheetData({ subjects: res.subjects, students: res.students });
      setTotalRecords(res.metadata.total);
      setTotalPages(res.metadata.totalPages);
    } catch (error: any) {
      console.error('Error fetching master sheet:', error);
      toast({
        title: "Error",
        description: "Failed to fetch master score sheet",
        variant: "destructive",
      });
    } finally {
      setMasterSheetLoading(false);
    }
  };

  const fetchAcademicSupport = async (page: number) => {
    if (!selectedTerm || !selectedYear) return;
    try {
      setIsSupportLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams({
        term: selectedTerm,
        academic_year: selectedYear,
        examType: selectedExamType,
        page: page.toString(),
        limit: "20"
      });

      const res = await syncFetch(`/api/school/reports/academic-support?${queryParams.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `academic-support-${selectedTerm}-${selectedYear}-${selectedExamType}-${page}`
      });

      setAcademicSupportData(res.data);
      setSupportMetadata(res.metadata);
      setSupportPage(page);
    } catch (error: any) {
      console.error('Error fetching support list:', error);
    } finally {
      setIsSupportLoading(false);
    }
  };

  const fetchClasses = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      
      const endpoint = isTeacherPortal ? '/api/teacher/classes' : '/api/school/classes?limit=500';
      const cacheKey = isTeacherPortal ? 'teacher-classes' : 'school-classes';

      const data = await syncFetch(endpoint, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: cacheKey
      });
      const classes = data?.data || data || [];
      setAvailableClasses(classes);
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  const fetchSubjects = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      
      const endpoint = isTeacherPortal ? '/api/teacher/subjects' : '/api/school/subjects?limit=500';
      const cacheKey = isTeacherPortal ? 'teacher-subjects-brief' : 'school-subjects-brief';

      const data = await syncFetch(endpoint, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: cacheKey
      });
      const subjects = data || [];
      setAvailableSubjects(subjects);
    } catch (error) {
      console.error('Error fetching subjects:', error);
    }
  };

  useEffect(() => {
    if (activeScreen === 'master-sheet') {
      fetchMasterSheet();
      if (availableClasses.length === 0) fetchClasses();
      if (availableSubjects.length === 0) fetchSubjects();
    }
    if (activeScreen === 'results-analysis') {
      if (availableClasses.length === 0) fetchClasses();
      if (availableSubjects.length === 0) fetchSubjects();
    }
  }, [activeScreen, selectedExamType, selectedClassId, selectedTerm, selectedYear, currentPage, pageSize, selectedMasterGradeLevel, selectedMasterSubjectId]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedExamType, selectedClassId, selectedTerm, selectedYear, selectedMasterGradeLevel, selectedMasterSubjectId]);

  const fetchResultsAnalysis = async () => {
    if (!selectedTerm || !selectedYear) return;
    try {
      setIsAnalysisLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams({
        term: selectedTerm,
        academic_year: selectedYear,
        examType: selectedExamType,
        gradeLevel: selectedGradeLevel,
        classId: selectedAnalysisClassId,
        subjectId: selectedSubjectId
      });

      const res = await syncFetch(`/api/school/reports/results-analysis?${queryParams.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `results-analysis-${selectedTerm}-${selectedYear}-${selectedExamType}-${selectedGradeLevel}-${selectedAnalysisClassId}-${selectedSubjectId}`
      });

      setResultsAnalysis(res);
    } catch (error: any) {
      console.error('Error fetching results analysis:', error);
      toast({
        title: "Error",
        description: "Failed to fetch results analysis",
        variant: "destructive",
      });
    } finally {
      setIsAnalysisLoading(false);
    }
  };

  useEffect(() => {
    if (activeScreen === 'results-analysis') {
      fetchResultsAnalysis();
    }
  }, [activeScreen, selectedExamType, selectedGradeLevel, selectedAnalysisClassId, selectedSubjectId, selectedTerm, selectedYear]);

  const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
  const cardTitle = "text-base font-medium text-[color:var(--sa-text)]";
  const cardDescription = "text-sm text-[color:var(--sa-text-3)]";
  const tabTrigger = "sa-ease flex-1 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none";
  const tdBase = "border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm tabular-nums text-[color:var(--sa-text-2)]";
  const tdTot = "border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-text)]";
  const tdFoot = "border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-text-2)]";
  const tdFootTot = "border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-text)]";

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-4">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
        <p className="text-sm text-[color:var(--sa-text-2)]">Gathering real-time school data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4 md:flex-row md:items-center">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Insights center</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Real-time analytical overview of school performance.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-2">
          <div className="flex items-center gap-1.5 pl-1">
            <Filter className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
            <Select value={selectedTerm} onValueChange={setSelectedTerm}>
              <SelectTrigger className="h-8 w-[110px] border-none bg-transparent px-2 text-sm shadow-none focus:ring-0 md:w-[130px]">
                <SelectValue placeholder="Term" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All terms</SelectItem>
                <SelectItem value="Term 1">Term 1</SelectItem>
                <SelectItem value="Term 2">Term 2</SelectItem>
                <SelectItem value="Term 3">Term 3</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="hidden h-4 w-px bg-[color:var(--sa-hairline)] md:block" />

          <Select value={selectedYear} onValueChange={setSelectedYear}>
            <SelectTrigger className="h-8 w-[90px] border-none bg-transparent px-2 text-sm shadow-none focus:ring-0 md:w-[110px]">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All years</SelectItem>
              {[2024, 2025, 2026, 2027].map(year => (
                <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="ghost"
            size="icon"
            className="sa-ease h-8 w-8 rounded-lg text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
            onClick={fetchLiveStats}
            disabled={isRefreshing}
          >
            <RefreshCcw className={cn("h-4 w-4", isRefreshing && "animate-spin")} strokeWidth={1.5} />
          </Button>
        </div>
      </div>

      <Tabs value={activeScreen} onValueChange={setActiveScreen} className="space-y-6">
        <div className="overflow-x-auto pb-1 scrollbar-none">
          <TabsList className="inline-flex h-10 w-full min-w-max rounded-lg bg-[color:var(--sa-raised)] p-1 md:grid md:min-w-0 md:grid-cols-8">
            <TabsTrigger value="overview" className={tabTrigger}>Overview</TabsTrigger>
            {!isTeacherPortal && <TabsTrigger value="academic" className={tabTrigger}>Academic</TabsTrigger>}
            <TabsTrigger value="master-sheet" className={tabTrigger}>Master sheet</TabsTrigger>
            <TabsTrigger value="results-analysis" className={tabTrigger}>Results analysis</TabsTrigger>
            {!isTeacherPortal && (
              <>
                <TabsTrigger value="top-students" className={tabTrigger}>Top students</TabsTrigger>
                <TabsTrigger value="support" className={tabTrigger}>Support needed</TabsTrigger>
                <TabsTrigger value="finance" className={tabTrigger}>Finance</TabsTrigger>
                <TabsTrigger value="demographics" className={tabTrigger}>Demographics</TabsTrigger>
              </>
            )}
          </TabsList>
        </div>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card className={quietCard}>
              <CardContent className="flex items-center gap-3 p-5">
                <Building2 className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <div>
                  <p className="text-sm text-[color:var(--sa-text-2)]">Active classes</p>
                  <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.performance?.byClass?.length || 0}</h3>
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="flex items-center gap-3 p-5">
                <ClipboardCheck className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <div>
                  <p className="text-sm text-[color:var(--sa-text-2)]">Attendance rate</p>
                  <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.summary?.attendanceRate || 0}%</h3>
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="flex items-center gap-3 p-5">
                <GraduationCap className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <div>
                  <p className="text-sm text-[color:var(--sa-text-2)]">Avg. performance</p>
                  <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.summary?.averageGrade || 0}%</h3>
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="flex items-center gap-3 p-5">
                {isTeacherPortal
                  ? <Users className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  : <UserCheck className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />}
                <div>
                  <p className="text-sm text-[color:var(--sa-text-2)]">{isTeacherPortal ? 'Assigned students' : 'Total staff'}</p>
                  <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">
                    {isTeacherPortal ? (liveStats?.summary?.totalStudents || 0) : (liveStats?.summary?.totalStaff || 0)}
                  </h3>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Performance by class</CardTitle>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={liveStats?.performance?.byClass}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                    <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={chartTooltipStyle} />
                    <Bar dataKey="average" fill={chartTheme.accent} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Attendance distribution</CardTitle>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={liveStats?.attendance} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={60} outerRadius={100} paddingAngle={5}>
                      {liveStats?.attendance?.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={chartPalette[index % chartPalette.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={chartTooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chartTheme.text2 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Academic Tab */}
        <TabsContent value="academic" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Top 10 subjects</CardTitle>
                <CardDescription className={cardDescription}>Average scores for the best performing subjects this term</CardDescription>
              </CardHeader>
              <CardContent className="h-[400px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={liveStats?.performance?.bySubject} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={chartTheme.grid} />
                    <XAxis type="number" domain={[0, 100]} tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis dataKey="name" type="category" width={120} tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={chartTooltipStyle} />
                    <Bar dataKey="average" fill={chartTheme.accent} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className={cn(quietCard, "h-[400px] overflow-y-auto")}>
              <CardHeader>
                <CardTitle className={cardTitle}>Grade distribution by gender</CardTitle>
                <CardDescription className={cardDescription}>Academic outcomes compared with population context</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  {liveStats?.performance?.genderPerformance?.filter((g: any) => g.count > 0).map((gender: any) => {
                    const totalInGender = liveStats?.demographics?.find((d: any) => d.name === gender.name)?.value || 0;
                    const participationRate = totalInGender > 0 ? Math.round((gender.count / totalInGender) * 100) : 0;

                    return (
                      <div key={gender.name} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-text)]">
                            <span className={`h-2 w-2 rounded-full ${gender.name === 'Male' ? 'bg-[color:var(--sa-accent)]' : 'bg-[color:var(--sa-text-3)]'}`} />
                            {gender.name} students
                          </h4>
                          <div className="text-right">
                            <div className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{gender.average}% average</div>
                            <div className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                              {gender.count} of {totalInGender} students ({participationRate}% participation)
                            </div>
                          </div>
                        </div>
                        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                          {Object.entries(gender.grades).map(([label, count]: any, idx) => {
                            const width = (count / gender.count) * 100;
                            return (
                              <div
                                key={label}
                                title={`${label}: ${count}`}
                                className="h-full"
                                style={{ width: `${width}%`, backgroundColor: chartPalette[idx % chartPalette.length] }}
                              />
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {Object.entries(gender.grades).map(([label, count]: any, idx) => (
                            <div key={label} className="flex items-center gap-1.5">
                              <div className="h-2 w-2 rounded-full" style={{ backgroundColor: chartPalette[idx % chartPalette.length] }} />
                              <span className="text-xs text-[color:var(--sa-text-2)]">{label}: {count}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {(!liveStats?.performance?.genderPerformance || liveStats.performance.genderPerformance.filter((g: any) => g.count > 0).length === 0) && (
                    <div className="py-10 text-center text-sm text-[color:var(--sa-text-3)]">No gendered performance data available.</div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className={quietCard}>
            <CardHeader>
              <CardTitle className={cardTitle}>School-wide grade distribution</CardTitle>
              <CardDescription className={cardDescription}>Number of students per grade category (Distinction, Merit, etc.)</CardDescription>
            </CardHeader>
            <CardContent className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={Object.entries(liveStats?.performance?.gradeDistribution?.school || {}).map(([name, value]) => ({ name, value }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={chartTooltipStyle} />
                  <Bar dataKey="value" fill={chartTheme.accent} radius={[4, 4, 0, 0]}>
                    {Object.entries(liveStats?.performance?.gradeDistribution?.school || {}).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={chartPalette[index % chartPalette.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Subject performance ranking</CardTitle>
                <CardDescription className={cardDescription}>Sorted by average score across all years</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {liveStats?.performance?.bySubject?.map((subj: any, idx: number) => (
                    <div key={subj.name} className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-3">
                      <div className="flex items-center gap-3">
                        <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">#{idx + 1}</span>
                        <span className="text-sm font-medium text-[color:var(--sa-text)]">{subj.name}</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="hidden h-1.5 w-24 rounded-full bg-[color:var(--sa-hairline)] md:block">
                          <div className="h-1.5 rounded-full bg-[color:var(--sa-accent)]" style={{ width: `${subj.average}%` }} />
                        </div>
                        <span className="text-sm font-medium tabular-nums text-[color:var(--sa-accent-text)]">{subj.average}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Class performance ranking</CardTitle>
                <CardDescription className={cardDescription}>Overall performance of classes for selected term</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {[...(liveStats?.performance?.byClass || [])].sort((a: any, b: any) => b.average - a.average).map((cls: any, idx: number) => (
                    <div key={cls.name} className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-3">
                      <div className="flex items-center gap-3">
                        <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">#{idx + 1}</span>
                        <span className="text-sm font-medium text-[color:var(--sa-text)]">{cls.name}</span>
                      </div>
                      <span className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{cls.average}%</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-sm text-[color:var(--sa-text-2)]">Highest class average</p>
                <div className="mt-2 flex items-end justify-between">
                  <h4 className="text-xl font-medium text-[color:var(--sa-text)]">{[...(liveStats?.performance?.byClass || [])].sort((a: any, b: any) => b.average - a.average)[0]?.name || 'N/A'}</h4>
                  <span className="text-lg font-medium tabular-nums text-[color:var(--sa-positive)]">{[...(liveStats?.performance?.byClass || [])].sort((a: any, b: any) => b.average - a.average)[0]?.average || 0}%</span>
                </div>
              </CardContent>
            </Card>
            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-sm text-[color:var(--sa-text-2)]">Top subject</p>
                <div className="mt-2 flex items-end justify-between">
                  <h4 className="text-xl font-medium text-[color:var(--sa-text)]">{liveStats?.performance?.bySubject?.[0]?.name || 'N/A'}</h4>
                  <span className="text-lg font-medium tabular-nums text-[color:var(--sa-positive)]">{liveStats?.performance?.bySubject?.[0]?.average || 0}%</span>
                </div>
              </CardContent>
            </Card>
            <Card className={cn(quietCard, "sa-ease cursor-pointer hover:bg-[color:var(--sa-raised)]")} onClick={() => { window.location.hash = '#data-audit'; }}>
              <CardContent className="p-5">
                <p className="flex items-center gap-1.5 text-sm text-[color:var(--sa-negative)]">
                  <ShieldAlert className="h-4 w-4" strokeWidth={1.5} />
                  Data integrity
                </p>
                <div className="mt-2 flex items-end justify-between">
                  <h4 className="text-xl font-medium text-[color:var(--sa-text)]">Grade anomalies</h4>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Master Score Sheet Tab */}
        <TabsContent value="master-sheet" className="space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-col justify-between gap-4 border-b border-[color:var(--sa-hairline)] p-5 pb-4 md:flex-row md:items-center">
              <div>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Master score sheet</CardTitle>
              </div>
              <div className="flex w-full flex-col gap-3 md:flex-row md:items-center">
                <div className="flex w-full flex-nowrap items-center gap-2 md:w-auto">
                  {!schoolSettings?.simplified_assessment_mode && (
                    <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                      <Select value={selectedExamType} onValueChange={setSelectedExamType}>
                        <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                          <SelectValue placeholder="Assessment" />
                        </SelectTrigger>
                        <SelectContent>
                          {(schoolSettings?.exam_types && schoolSettings.exam_types.length > 0) ? (
                            schoolSettings.exam_types.map((type: string) => (
                              <SelectItem key={type} value={type}>{type}</SelectItem>
                            ))
                          ) : (
                            <>
                              <SelectItem value="Mid Term">Mid Term</SelectItem>
                              <SelectItem value="End of Term">End of Term</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!isTeacherPortal && (
                    <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                      <Select value={selectedMasterGradeLevel} onValueChange={(v) => {
                        setSelectedMasterGradeLevel(v);
                        setSelectedClassId('all');
                      }}>
                        <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                          <SelectValue placeholder="Grade" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All grades</SelectItem>
                          {Array.from(new Set(
                            availableClasses
                              .map((c: any) => c.level || (c.name.includes('Grade') ? c.name.split(' ').slice(0, 2).join(' ') : c.name))
                              .filter(Boolean)
                          ))
                          .sort((a: any, b: any) => String(a).localeCompare(String(b), undefined, { numeric: true }))
                          .map(g => (
                            <SelectItem key={g as string} value={g as string}>{g as string}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                    <Select value={selectedClassId} onValueChange={setSelectedClassId}>
                      <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                        <SelectValue placeholder="Class" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Entire school</SelectItem>
                        {availableClasses
                          .filter(c => selectedMasterGradeLevel === 'all' || c.level === selectedMasterGradeLevel || c.name.startsWith(`Grade ${selectedMasterGradeLevel}`))
                          .map((cls: any) => (
                            <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                    <Select value={selectedMasterSubjectId} onValueChange={setSelectedMasterSubjectId}>
                      <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                        <SelectValue placeholder="Subject" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All subjects</SelectItem>
                        {availableSubjects.map((s: any) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                
                <div className="w-full md:w-auto">
                  <ExportMasterSheetModal 
                    term={selectedTerm}
                    year={selectedYear}
                    examType={selectedExamType}
                    classId={selectedClassId}
                    className={selectedClassId === 'all' ? 'Entire School' : availableClasses.find((c: any) => c.id === selectedClassId)?.name || 'Selected Class'}
                    gradeLevel={selectedMasterGradeLevel}
                    gradeName={selectedMasterGradeLevel === 'all' ? 'All Grades' : selectedMasterGradeLevel}
                    subjectId={selectedMasterSubjectId}
                    subjectName={availableSubjects.find(s => s.id === selectedMasterSubjectId)?.name}
                    schoolName={schoolSettings?.name || schoolSettings?.school_name || "School"}
                    disabled={!masterSheetData?.students.length}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {masterSheetLoading ? (
                <div className="flex flex-col items-center justify-center gap-4 py-20">
                  <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                  <p className="text-sm text-[color:var(--sa-text-2)]">Preparing master score sheet data...</p>
                </div>
              ) : masterSheetData?.students.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-20 text-[color:var(--sa-text-3)]">
                  <ClipboardCheck className="h-5 w-5" strokeWidth={1.5} />
                  <p className="text-sm">No results found for the selected criteria.</p>
                </div>
              ) : (
                <>
                  {/* Desktop View Table */}
                  <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                        <TableHead className="h-9 w-12 border-b border-[color:var(--sa-hairline)] px-3 text-xs font-medium text-[color:var(--sa-text-3)] md:w-16">Rank</TableHead>
                        <TableHead className="sticky left-0 z-10 h-9 min-w-[150px] border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 text-xs font-medium text-[color:var(--sa-text-3)] md:min-w-[200px]">Student name</TableHead>
                        <TableHead className="h-9 min-w-[80px] border-b border-[color:var(--sa-hairline)] px-3 text-xs font-medium text-[color:var(--sa-text-3)] md:min-w-[100px]">Class</TableHead>
                        {masterSheetData?.subjects.map(subject => (
                          <TableHead key={subject.id} className="h-9 min-w-[70px] border-b border-[color:var(--sa-hairline)] px-2 text-center text-xs font-medium text-[color:var(--sa-text-3)] md:min-w-[100px]">
                            {subject.name}
                          </TableHead>
                        ))}
                        <TableHead className="h-9 border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Total</TableHead>
                        <TableHead className="h-9 min-w-[70px] border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)] md:min-w-[100px]">Avg %</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {masterSheetData?.students.map((student) => (
                        <TableRow key={student.id} className="group border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]">
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-3 py-2 text-sm tabular-nums text-[color:var(--sa-text-3)]">#{student.rank}</TableCell>
                          <TableCell className="sa-ease sticky left-0 z-10 border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 py-2 group-hover:bg-[color:var(--sa-raised)]">
                            <div>
                              <div className="text-sm font-medium text-[color:var(--sa-text)]">{student.name}</div>
                              <div className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{student.studentNumber}</div>
                            </div>
                          </TableCell>
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-3 py-2">
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">{student.className}</span>
                          </TableCell>
                          {masterSheetData?.subjects.map(subject => {
                            const score = student.grades[subject.id];
                            const gradeInfo = score !== undefined ? getGradeInfo(score, student.className) : null;
                            return (
                              <TableCell key={subject.id} className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center">
                                {score !== undefined ? (
                                  <div className="flex flex-col items-center gap-0.5">
                                    <span className={cn("text-sm font-medium tabular-nums", gradeInfo?.text)}>
                                      {score}%
                                    </span>
                                    <span className={cn("text-xs", gradeInfo?.text)}>
                                      {gradeInfo?.label}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-[color:var(--sa-text-3)]">-</span>
                                )}
                              </TableCell>
                            );
                          })}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-3 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-text)]">
                            {student.total}
                          </TableCell>
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-3 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-accent-text)]">
                            {student.average}%
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile Card Layout */}
                <div className="space-y-4 px-4 py-6 md:hidden">
                  {masterSheetData?.students.map(student => (
                    <div key={student.id} className="relative overflow-hidden rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4">
                      <div className="mb-4 flex items-start justify-between">
                        <div>
                          <div className="mb-1 flex items-center gap-2">
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs tabular-nums text-[color:var(--sa-text-2)]">#{student.rank}</span>
                            <span className="text-xs text-[color:var(--sa-text-2)]">{student.className}</span>
                          </div>
                          <h4 className="text-base font-medium leading-tight text-[color:var(--sa-text)]">{student.name}</h4>
                          <p className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{student.studentNumber}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Average</p>
                          <p className="text-2xl font-medium leading-tight tabular-nums text-[color:var(--sa-accent-text)]">{student.average}%</p>
                        </div>
                      </div>

                      <div className="mb-4 grid grid-cols-2 gap-2">
                        {masterSheetData.subjects.map(subject => {
                          const score = student.grades[subject.id];
                          const gradeInfo = score !== undefined ? getGradeInfo(score) : null;
                          return (
                            <div key={subject.id} className="flex h-16 flex-col justify-between rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2">
                              <p className="truncate text-xs leading-none text-[color:var(--sa-text-3)]">{subject.name}</p>
                              <div className="mt-auto flex items-center justify-between">
                                <span className={cn("text-sm font-medium tabular-nums", gradeInfo?.text || "text-[color:var(--sa-text-3)]")}>
                                  {score !== undefined ? `${score}%` : '-'}
                                </span>
                                {gradeInfo && (
                                  <span className={cn("text-xs", gradeInfo.text)}>
                                    {gradeInfo.label}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between border-t border-[color:var(--sa-hairline)] pt-3">
                        <span className="text-xs text-[color:var(--sa-text-3)]">Total score</span>
                        <span className="text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{student.total}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            </CardContent>
            {masterSheetData?.students.length > 0 && !masterSheetLoading && (
              <div className="border-t border-[color:var(--sa-hairline)] px-6">
                <PaginationControls
                  currentPage={currentPage}
                  totalPages={totalPages}
                  pageSize={pageSize}
                  totalItems={totalRecords}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </Card>
        </TabsContent>

        {/* Results Analysis Tab */}
        <TabsContent value="results-analysis" className="space-y-6">
          <Card className={quietCard}>
            <CardHeader className="flex flex-col justify-between gap-4 border-b border-[color:var(--sa-hairline)] p-5 pb-4 md:flex-row md:items-center">
              <div>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Results analysis report</CardTitle>
              </div>
              <div className="flex w-full flex-col gap-3 md:flex-row md:items-center">
                <div className="flex w-full flex-nowrap items-center gap-2 md:w-auto">
                  {!schoolSettings?.simplified_assessment_mode && (
                    <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                      <Select value={selectedExamType} onValueChange={setSelectedExamType}>
                        <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                          <SelectValue placeholder="Assessment" />
                        </SelectTrigger>
                        <SelectContent>
                          {(schoolSettings?.exam_types && schoolSettings.exam_types.length > 0) ? (
                            schoolSettings.exam_types.map((type: string) => (
                              <SelectItem key={type} value={type}>{type}</SelectItem>
                            ))
                          ) : (
                            <>
                              <SelectItem value="Mid Term">Mid Term</SelectItem>
                              <SelectItem value="End of Term">End of Term</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!isTeacherPortal && (
                    <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                      <Select value={selectedGradeLevel} onValueChange={(v) => {
                        setSelectedGradeLevel(v);
                        setSelectedAnalysisClassId('all');
                      }}>
                        <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                          <SelectValue placeholder="Grade" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All grades</SelectItem>
                          {Array.from(new Set(
                            availableClasses
                              .map((c: any) => c.level || (c.name.includes('Grade') ? c.name.split(' ').slice(0, 2).join(' ') : c.name))
                              .filter(Boolean)
                          ))
                          .sort((a: any, b: any) => String(a).localeCompare(String(b), undefined, { numeric: true }))
                          .map(g => (
                            <SelectItem key={g as string} value={g as string}>{g as string}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                    <Select value={selectedAnalysisClassId} onValueChange={setSelectedAnalysisClassId}>
                      <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                        <SelectValue placeholder="Class" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All classes</SelectItem>
                        {availableClasses
                          .filter(c => selectedGradeLevel === 'all' || c.level === selectedGradeLevel || c.name.startsWith(`Grade ${selectedGradeLevel}`))
                          .map((cls: any) => (
                            <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="min-w-0 flex-1 md:w-[150px] md:flex-none">
                    <Select value={selectedSubjectId} onValueChange={setSelectedSubjectId}>
                      <SelectTrigger className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 text-sm shadow-none">
                        <SelectValue placeholder="Subject" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All subjects</SelectItem>
                        {availableSubjects.map((s: any) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="w-full md:w-auto">
                  <ExportResultsAnalysisModal 
                    term={selectedTerm}
                    year={selectedYear}
                    examType={selectedExamType}
                    gradeLevel={selectedGradeLevel}
                    classId={selectedAnalysisClassId}
                    className={availableClasses.find(c => c.id === selectedAnalysisClassId)?.name}
                    subjectId={selectedSubjectId}
                    subjectName={availableSubjects.find(s => s.id === selectedSubjectId)?.name}
                    schoolName={schoolSettings?.name || schoolSettings?.school_name || "School"}
                    genderComposition={resultsAnalysis?.genderComposition || schoolSettings?.gender_composition}
                    disabled={!selectedTerm || !selectedYear || !selectedExamType}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isAnalysisLoading ? (
                <div className="flex flex-col items-center justify-center gap-4 py-20">
                  <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                  <p className="text-sm text-[color:var(--sa-text-2)]">Computing results analysis...</p>
                </div>
              ) : !resultsAnalysis?.analysis || resultsAnalysis.analysis.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-20 text-[color:var(--sa-text-3)]">
                  <BarChart3 className="h-5 w-5" strokeWidth={1.5} />
                  <p className="text-sm">No analysis data available for the selected criteria.</p>
                </div>
              ) : (
                <>
                  {/* Grade Classification Summary Strip */}
                  {analysisSummary && analysisSummary.classifications.length > 0 && (
                    <div className="border-b border-[color:var(--sa-hairline)] p-4">
                      <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-medium text-[color:var(--sa-text)]">
                              Grade classification totals
                            </h4>
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                              {selectedSubjectId !== 'all' ? availableSubjects.find(s => s.id === selectedSubjectId)?.name || 'Subject' : 'Class / Grade Total'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[color:var(--sa-text-3)]">
                            Total students who achieved each performance grade classification in this class/grade
                          </p>
                        </div>
                        <div className="self-start rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-3)] sm:self-auto">
                          Total grades awarded: <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{analysisSummary.totals.totalGradesAwarded}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                        {analysisSummary.classifications.map((c) => {
                          const dotColors: Record<string, string> = {
                            Distinction: 'bg-[color:var(--sa-positive)]',
                            Merit: 'bg-[color:var(--sa-accent)]',
                            Credit: 'bg-[color:var(--sa-accent)]',
                            Pass: 'bg-amber-500',
                            Fail: 'bg-[color:var(--sa-negative)]'
                          };
                          const dot = dotColors[c.name] || 'bg-[color:var(--sa-text-3)]';

                          return (
                            <div key={c.name} className="flex flex-col justify-between rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                  <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                                  {c.name}
                                </span>
                                <span className="text-xs text-[color:var(--sa-text-3)]">({c.grades.join(', ')})</span>
                              </div>
                              <div className="mt-1 flex items-baseline justify-between">
                                <span className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">{c.tot}</span>
                                <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{c.percentage}%</span>
                              </div>
                              {showFemale && showMale && (
                                <div className="mt-1.5 flex gap-2 border-t border-[color:var(--sa-hairline)] pt-1.5 text-xs text-[color:var(--sa-text-3)]">
                                  <span>M: <span className="font-medium tabular-nums text-[color:var(--sa-text-2)]">{c.m}</span></span>
                                  <span>F: <span className="font-medium tabular-nums text-[color:var(--sa-text-2)]">{c.f}</span></span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Desktop View Table */}
                  <div className="hidden overflow-x-auto md:block">
                   <Table>
                    <TableHeader>
                      <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                        <TableHead rowSpan={2} className="sticky left-0 z-20 min-w-[120px] border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 text-xs font-medium text-[color:var(--sa-text-3)] md:min-w-[200px]">Subjects</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Reg</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Wrote</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Abs</TableHead>
                        {displayScales.map((s: any) => (
                           <TableHead key={s.id || s.grade} colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">
                             {s.grade}
                           </TableHead>
                        ))}
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Total passes</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">% pass</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">Total fails</TableHead>
                        <TableHead colSpan={colSpanPerCategory} className="border-b border-[color:var(--sa-hairline)] px-3 text-center text-xs font-medium text-[color:var(--sa-text-3)]">% fail</TableHead>
                      </TableRow>
                      <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                        {/* Subheaders for REG to % FAIL */}
                        {[...Array(7 + displayScales.length)].map((_, i) => (
                          <React.Fragment key={i}>
                            {showFemale && <TableHead className="h-8 border-b border-[color:var(--sa-hairline)] px-2 text-center text-xs font-medium text-[color:var(--sa-text-3)]">F</TableHead>}
                            {showMale && <TableHead className="h-8 border-b border-[color:var(--sa-hairline)] px-2 text-center text-xs font-medium text-[color:var(--sa-text-3)]">M</TableHead>}
                            <TableHead className="h-8 border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 text-center text-xs font-medium text-[color:var(--sa-text-2)]">TOT</TableHead>
                          </React.Fragment>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {resultsAnalysis.analysis.map((row: any) => (
                        <TableRow key={row.subjectName} className="group border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]">
                          <TableCell className="sa-ease sticky left-0 z-10 border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 py-2 text-sm font-medium text-[color:var(--sa-text)] group-hover:bg-[color:var(--sa-raised)]">
                            {row.subjectName}
                            <div className="text-xs font-normal text-[color:var(--sa-text-3)]">{row.subjectCode}</div>
                          </TableCell>
                          
                          {/* REG */}
                          {showFemale && <TableCell className={tdBase}>{row.reg.f}</TableCell>}
                          {showMale && <TableCell className={tdBase}>{row.reg.m}</TableCell>}
                          <TableCell className={tdTot}>{row.reg.tot}</TableCell>
                          
                          {/* WROTE */}
                          {showFemale && <TableCell className={tdBase}>{row.wrote.f}</TableCell>}
                          {showMale && <TableCell className={tdBase}>{row.wrote.m}</TableCell>}
                          <TableCell className={tdTot}>{row.wrote.tot}</TableCell>
                          
                          {/* ABS */}
                          {showFemale && <TableCell className={tdBase}>{row.abs.f}</TableCell>}
                          {showMale && <TableCell className={tdBase}>{row.abs.m}</TableCell>}
                          <TableCell className={tdTot}>{row.abs.tot}</TableCell>
                          
                          {/* Grade Columns */}
                          {displayScales.map((s: any) => {
                            const counts = getGradeCounts(row, s.grade);
                            return (
                              <React.Fragment key={s.id || s.grade}>
                                {showFemale && <TableCell className={tdBase}>{counts.f}</TableCell>}
                                {showMale && <TableCell className={tdBase}>{counts.m}</TableCell>}
                                <TableCell className={tdTot}>{counts.tot}</TableCell>
                              </React.Fragment>
                            );
                          })}
                          
                          {/* TOTAL PASSES */}
                          {showFemale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm tabular-nums text-[color:var(--sa-positive)]">{row.totalPasses.f}</TableCell>}
                          {showMale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm tabular-nums text-[color:var(--sa-positive)]">{row.totalPasses.m}</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-positive)]">{row.totalPasses.tot}</TableCell>
                          
                          {/* % PASS */}
                          {showFemale && <TableCell className={tdBase}>{row.percentagePass.f}%</TableCell>}
                          {showMale && <TableCell className={tdBase}>{row.percentagePass.m}%</TableCell>}
                          <TableCell className={tdTot}>{row.percentagePass.tot}%</TableCell>
                          
                          {/* TOTAL FAILS */}
                          {showFemale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm tabular-nums text-[color:var(--sa-negative)]">{row.totalFails?.f || 0}</TableCell>}
                          {showMale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm tabular-nums text-[color:var(--sa-negative)]">{row.totalFails?.m || 0}</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{row.totalFails?.tot || 0}</TableCell>
                          
                          {/* % FAIL */}
                          {showFemale && <TableCell className={tdBase}>{row.percentageFail?.f || 0}%</TableCell>}
                          {showMale && <TableCell className={tdBase}>{row.percentageFail?.m || 0}%</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{row.percentageFail?.tot || 0}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>

                    {/* Grand Total Row */}
                    {analysisSummary && (
                      <TableFooter className="bg-[color:var(--sa-raised)]">
                        <TableRow className="hover:bg-transparent">
                          <TableCell className="sticky left-0 z-10 border-r border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-2 text-sm font-medium text-[color:var(--sa-text)]">
                            Total
                          </TableCell>
                          
                          {/* REG */}
                          {showFemale && <TableCell className={tdFoot}>{analysisSummary.totals.reg.f}</TableCell>}
                          {showMale && <TableCell className={tdFoot}>{analysisSummary.totals.reg.m}</TableCell>}
                          <TableCell className={tdFootTot}>{analysisSummary.totals.reg.tot}</TableCell>
                          
                          {/* WROTE */}
                          {showFemale && <TableCell className={tdFoot}>{analysisSummary.totals.wrote.f}</TableCell>}
                          {showMale && <TableCell className={tdFoot}>{analysisSummary.totals.wrote.m}</TableCell>}
                          <TableCell className={tdFootTot}>{analysisSummary.totals.wrote.tot}</TableCell>
                          
                          {/* ABS */}
                          {showFemale && <TableCell className={tdFoot}>{analysisSummary.totals.abs.f}</TableCell>}
                          {showMale && <TableCell className={tdFoot}>{analysisSummary.totals.abs.m}</TableCell>}
                          <TableCell className={tdFootTot}>{analysisSummary.totals.abs.tot}</TableCell>
                          
                          {/* Grade Columns */}
                          {displayScales.map((s: any) => {
                            const counts = analysisSummary.totals.grades[s.grade] || { f: 0, m: 0, tot: 0 };
                            return (
                              <React.Fragment key={s.id || s.grade}>
                                {showFemale && <TableCell className={tdFoot}>{counts.f}</TableCell>}
                                {showMale && <TableCell className={tdFoot}>{counts.m}</TableCell>}
                                <TableCell className={tdFootTot}>{counts.tot}</TableCell>
                              </React.Fragment>
                            );
                          })}
                          
                          {/* TOTAL PASSES */}
                          {showFemale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-positive)]">{analysisSummary.totals.totalPasses.f}</TableCell>}
                          {showMale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-positive)]">{analysisSummary.totals.totalPasses.m}</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-positive)]">{analysisSummary.totals.totalPasses.tot}</TableCell>
                          
                          {/* % PASS */}
                          {showFemale && <TableCell className={tdFoot}>{analysisSummary.totals.percentagePass.f}%</TableCell>}
                          {showMale && <TableCell className={tdFoot}>{analysisSummary.totals.percentagePass.m}%</TableCell>}
                          <TableCell className={tdFootTot}>{analysisSummary.totals.percentagePass.tot}%</TableCell>
                          
                          {/* TOTAL FAILS */}
                          {showFemale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{analysisSummary.totals.totalFails.f}</TableCell>}
                          {showMale && <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{analysisSummary.totals.totalFails.m}</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{analysisSummary.totals.totalFails.tot}</TableCell>
                          
                          {/* % FAIL */}
                          {showFemale && <TableCell className={tdFoot}>{analysisSummary.totals.percentageFail.f}%</TableCell>}
                          {showMale && <TableCell className={tdFoot}>{analysisSummary.totals.percentageFail.m}%</TableCell>}
                          <TableCell className="border-b border-[color:var(--sa-hairline)] px-2 py-2 text-center text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{analysisSummary.totals.percentageFail.tot}%</TableCell>
                        </TableRow>
                      </TableFooter>
                    )}
                  </Table>
                </div>

                {/* Mobile Card Layout */}
                <div className="space-y-4 px-4 py-6 md:hidden">
                  {analysisSummary && (
                    <div className="space-y-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Overall class performance</h4>
                          <p className="text-xs text-[color:var(--sa-text-3)]">Total grades and student classifications</p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-positive)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                          {analysisSummary.totals.percentagePass.tot}% pass
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-[color:var(--sa-raised)] p-2">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Reg</p>
                          <p className="text-base font-medium tabular-nums text-[color:var(--sa-text)]">{analysisSummary.totals.reg.tot}</p>
                        </div>
                        <div className="rounded-lg bg-[color:var(--sa-raised)] p-2">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Wrote</p>
                          <p className="text-base font-medium tabular-nums text-[color:var(--sa-text)]">{analysisSummary.totals.wrote.tot}</p>
                        </div>
                        <div className="rounded-lg bg-[color:var(--sa-raised)] p-2">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Abs</p>
                          <p className="text-base font-medium tabular-nums text-[color:var(--sa-text)]">{analysisSummary.totals.abs.tot}</p>
                        </div>
                      </div>

                      <div className="border-t border-[color:var(--sa-hairline)] pt-2">
                        <p className="mb-1.5 text-xs text-[color:var(--sa-text-3)]">Classifications</p>
                        <div className="flex flex-wrap gap-1.5">
                          {analysisSummary.classifications.map((c) => (
                            <div key={c.name} className="flex items-center gap-1.5 rounded-md bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs">
                              <span className="text-[color:var(--sa-text-2)]">{c.name}:</span>
                              <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{c.tot}</span>
                              <span className="tabular-nums text-[color:var(--sa-text-3)]">({c.percentage}%)</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {resultsAnalysis.analysis.map((row: any) => (
                    <div key={row.subjectName} className="relative overflow-hidden rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4">
                      <div className="mb-4 flex items-start justify-between">
                        <div>
                          <h4 className="text-base font-medium leading-tight text-[color:var(--sa-text)]">{row.subjectName}</h4>
                          <p className="text-xs text-[color:var(--sa-text-3)]">{row.subjectCode}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Pass rate</p>
                          <p className="text-2xl font-medium leading-tight tabular-nums text-[color:var(--sa-positive)]">{row.percentagePass.tot}%</p>
                        </div>
                      </div>

                      <div className="mb-4 grid grid-cols-3 gap-2">
                        <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2 text-center">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Reg</p>
                          <p className="text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{row.reg.tot}</p>
                        </div>
                        <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2 text-center">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Wrote</p>
                          <p className="text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{row.wrote.tot}</p>
                        </div>
                        <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-2 text-center">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Abs</p>
                          <p className="text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{row.abs.tot}</p>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {showFemale && showMale ? (
                          <div>
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="text-[color:var(--sa-text-3)]">Gender distribution</span>
                              <div className="flex gap-2 tabular-nums">
                                <span className="text-[color:var(--sa-text-2)]">M: {row.wrote.m}</span>
                                <span className="text-[color:var(--sa-text-2)]">F: {row.wrote.f}</span>
                              </div>
                            </div>
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                              <div 
                                className="h-full bg-[color:var(--sa-accent)]" 
                                style={{ width: `${(row.wrote.m / (row.wrote.tot || 1)) * 100}%` }} 
                              />
                              <div 
                                className="h-full bg-[color:var(--sa-text-3)]" 
                                style={{ width: `${(row.wrote.f / (row.wrote.tot || 1)) * 100}%` }} 
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-2 text-xs">
                            <span className="text-[color:var(--sa-text-3)]">Enrollment type</span>
                            <span className="font-medium text-[color:var(--sa-text)]">{isBoysOnly ? 'Boys only' : 'Girls only'}</span>
                          </div>
                        )}

                        <div>
                          <p className="mb-2 text-xs text-[color:var(--sa-text-3)]">Grade breakdown</p>
                          <div className="flex flex-wrap gap-2">
                            {displayScales.map((s: any) => {
                              const counts = getGradeCounts(row, s.grade);
                              return (
                                <div key={s.id || s.grade} className="flex items-center gap-1.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-1">
                                  <span className="text-xs text-[color:var(--sa-text-3)]">{s.grade}:</span>
                                  <span className="text-xs font-medium tabular-nums text-[color:var(--sa-text)]">{counts.tot}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-[color:var(--sa-hairline)] pt-3">
                        <div className="flex items-center gap-4">
                           <div className="flex flex-col">
                             <span className="text-xs text-[color:var(--sa-text-3)]">Passes</span>
                             <span className="text-sm font-medium tabular-nums text-[color:var(--sa-positive)]">{row.totalPasses.tot}</span>
                           </div>
                           <div className="flex flex-col">
                             <span className="text-xs text-[color:var(--sa-text-3)]">Fails</span>
                             <span className="text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">{row.totalFails?.tot || 0}</span>
                           </div>
                        </div>
                        <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                          {row.percentageFail?.tot || 0}% fail
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Top Students Tab */}
        <TabsContent value="top-students" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card className={quietCard}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className={cardTitle}>Honor roll (70%+)</CardTitle>
                    <CardDescription className={cardDescription}>Top performing students with a minimum average of 70%</CardDescription>
                  </div>
                  <Trophy className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {liveStats?.performance?.topStudents?.map((student: any, index: number) => (
                      <div
                        key={student.id}
                        className="flex items-center justify-between rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-3 md:p-4"
                      >
                        <div className="flex items-center gap-3">
                          <span className="w-6 text-right text-sm font-medium tabular-nums text-[color:var(--sa-text-3)]">
                            {index + 1}
                          </span>
                          <div>
                            <h4 className="text-sm font-medium text-[color:var(--sa-text)]">{student.name}</h4>
                            <p className="text-xs text-[color:var(--sa-text-3)]">{student.class}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xl font-medium tabular-nums text-[color:var(--sa-accent-text)] md:text-2xl">{student.average}%</div>
                          <span className="text-xs text-[color:var(--sa-text-3)]">Average</span>
                        </div>
                      </div>
                    ))}
                    {(!liveStats?.performance?.topStudents || liveStats.performance.topStudents.length === 0) && (
                      <div className="rounded-xl border border-dashed border-[color:var(--sa-hairline)] py-16 text-center">
                        <Trophy className="mx-auto mb-3 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                        <h4 className="text-sm font-medium text-[color:var(--sa-text)]">No top performers yet</h4>
                        <p className="mx-auto mt-1 max-w-xs text-sm text-[color:var(--sa-text-3)]">Currently, no students have reached the 70% average threshold for this term.</p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card className={quietCard}>
                <CardHeader>
                  <CardTitle className={cardTitle}>Top performer</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {liveStats?.performance?.topStudents?.[0] ? (
                    <>
                      <div className="flex flex-col items-center py-4">
                        <Medal className="mb-3 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                        <h3 className="text-center text-lg font-medium text-[color:var(--sa-text)]">{liveStats.performance.topStudents[0].name}</h3>
                        <p className="text-sm text-[color:var(--sa-text-3)]">{liveStats.performance.topStudents[0].class}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg bg-[color:var(--sa-raised)] p-3 text-center">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Average</p>
                          <p className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats.performance.topStudents[0].average}%</p>
                        </div>
                        <div className="rounded-lg bg-[color:var(--sa-raised)] p-3 text-center">
                          <p className="text-xs text-[color:var(--sa-text-3)]">Rank</p>
                          <p className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">#1</p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="py-10 text-center text-sm text-[color:var(--sa-text-3)]">No data available</p>
                  )}
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader>
                  <CardTitle className={cardTitle}>Class performance leader</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {liveStats?.performance?.byClass?.slice(0, 3).map((cls: any, idx: number) => (
                    <div key={cls.name} className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-3">
                      <div className="flex items-center gap-3">
                        <div className="text-xs tabular-nums text-[color:var(--sa-text-3)]">0{idx + 1}</div>
                        <span className="text-sm font-medium text-[color:var(--sa-text)]">{cls.name}</span>
                      </div>
                      <span className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{cls.average}% avg</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Support Needed Tab */}
        <TabsContent value="support" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card className={quietCard}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className={cardTitle}>Academic support list</CardTitle>
                    <CardDescription className={cardDescription}>Full list of students performing below 50% across all classes</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <ExportSupportListModal 
                      term={selectedTerm}
                      year={selectedYear}
                      examType={selectedExamType}
                      schoolName={schoolSettings?.name || "School"}
                    />
                    <AlertCircle className="h-4 w-4 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {isSupportLoading ? (
                      <div className="flex flex-col items-center justify-center gap-3 py-20">
                        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                        <p className="text-sm text-[color:var(--sa-text-2)]">Retrieving full list of students...</p>
                      </div>
                    ) : academicSupportData.length > 0 ? (
                      <>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {academicSupportData.map((student: any) => (
                            <div
                              key={student.id}
                              className="flex items-center justify-between rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4"
                            >
                              <div className="flex items-center gap-3">
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--sa-negative)]" />
                                <div>
                                  <h4 className="line-clamp-1 text-sm font-medium text-[color:var(--sa-text)]">{student.name}</h4>
                                  <p className="text-xs text-[color:var(--sa-text-3)]">{student.class}</p>
                                </div>
                              </div>
                              <div className="ml-2 text-right">
                                <div className="text-xl font-medium tabular-nums text-[color:var(--sa-negative)]">{student.average}%</div>
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                                  {student.average < 40 ? 'Critical' : 'At risk'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                        
                        {supportMetadata && supportMetadata.totalPages > 1 && (
                          <div className="mt-8 border-t border-[color:var(--sa-hairline)] pt-6">
                            <PaginationControls
                              currentPage={supportPage}
                              totalPages={supportMetadata.totalPages}
                              pageSize={20}
                              onPageChange={fetchAcademicSupport}
                              onPageSizeChange={() => {}}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-20 text-center">
                        <TrendingUp className="mx-auto mb-3 h-5 w-5 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                        <h4 className="text-sm font-medium text-[color:var(--sa-text)]">All students are on track</h4>
                        <p className="mx-auto mt-1 max-w-xs text-sm text-[color:var(--sa-text-3)]">No students are currently recorded as performing below the 50% threshold for this term.</p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card className={quietCard}>
                <CardHeader>
                  <CardTitle className={cardTitle}>Intervention summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <p className="text-sm text-[color:var(--sa-text-2)]">Students at risk</p>
                    <div className="flex items-end gap-2">
                      <h3 className="text-3xl font-medium tabular-nums text-[color:var(--sa-negative)] md:text-4xl">
                        {liveStats?.performance?.lowStudents?.filter((s: any) => s.average < 50).length || 0}
                      </h3>
                      <p className="mb-1 text-xs text-[color:var(--sa-text-3)]">Total requiring help</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[color:var(--sa-text-3)]">
                      <TrendingDown className="h-4 w-4" strokeWidth={1.5} />
                      <span className="text-sm font-medium text-[color:var(--sa-text)]">Recommendation</span>
                    </div>
                    <p className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
                      Schedule parent-teacher conferences for students below 40% and assign mandatory after-school tutoring sessions.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <p className="text-sm text-[color:var(--sa-text-2)]">Subject weakness areas</p>
                    <div className="space-y-3">
                      {liveStats?.performance?.bySubject?.slice(-3).reverse().map((subj: any) => (
                        <div key={subj.name} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-[color:var(--sa-text)]">{subj.name}</span>
                            <span className="tabular-nums text-[color:var(--sa-negative)]">{subj.average}% avg</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[color:var(--sa-raised)]">
                            <div className="h-1.5 rounded-full bg-[color:var(--sa-negative)]" style={{ width: `${subj.average}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Finance Tab */}
        <TabsContent value="finance" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center gap-3">
                  <ArrowUpCircle className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                  <div>
                    <p className="text-sm text-[color:var(--sa-text-2)]">Total income</p>
                    <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">K{liveStats?.finance?.overview?.[0]?.amount?.toLocaleString() || 0}</h3>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center gap-3">
                  <ArrowDownCircle className="h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                  <div>
                    <p className="text-sm text-[color:var(--sa-text-2)]">Total expenses</p>
                    <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">K{liveStats?.finance?.overview?.[1]?.amount?.toLocaleString() || 0}</h3>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center gap-3">
                  <Wallet className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <div>
                    <p className="text-sm text-[color:var(--sa-text-2)]">Net balance</p>
                    <h3 className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">K{liveStats?.summary?.netBalance?.toLocaleString() || 0}</h3>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Income by category</CardTitle>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={liveStats?.finance?.incomeBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                    >
                      {liveStats?.finance?.incomeBreakdown?.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={chartPalette[index % chartPalette.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(val: any) => `K${val.toLocaleString()}`} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chartTheme.text2 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Expense by category</CardTitle>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={liveStats?.finance?.expenseBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                    >
                      {liveStats?.finance?.expenseBreakdown?.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={chartPalette[index % chartPalette.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={chartTooltipStyle} formatter={(val: any) => `K${val.toLocaleString()}`} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chartTheme.text2 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Demographics Tab */}
        <TabsContent value="demographics" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Student gender balance</CardTitle>
                <CardDescription className={cardDescription}>Breakdown of students by gender across the school</CardDescription>
              </CardHeader>
              <CardContent className="h-[350px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={liveStats?.demographics}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={70}
                      outerRadius={110}
                      paddingAngle={5}
                    >
                      {liveStats?.demographics?.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={index === 0 ? chartTheme.accent : index === 1 ? chartTheme.neutral : chartTheme.text3} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={chartTooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chartTheme.text2 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className={cardTitle}>Staff composition</CardTitle>
                <CardDescription className={cardDescription}>Distribution of staff by role and department</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4 text-center">
                    <p className="text-xs text-[color:var(--sa-text-3)]">Total staff</p>
                    <h4 className="mt-1 text-3xl font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.summary?.totalStaff || 0}</h4>
                  </div>
                  <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4 text-center">
                    <p className="text-xs text-[color:var(--sa-text-3)]">Ratio</p>
                    <h4 className="mt-1 text-3xl font-medium tabular-nums text-[color:var(--sa-text)]">
                      {liveStats?.summary?.totalTeachers > 0
                        ? (liveStats?.summary?.totalStudents / liveStats?.summary?.totalTeachers).toFixed(1)
                        : liveStats?.summary?.totalStudents}:1
                    </h4>
                  </div>
                </div>

                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={liveStats?.staff?.departments} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={chartTheme.grid} />
                      <XAxis type="number" hide />
                      <YAxis dataKey="name" type="category" width={100} tick={axisTick} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Bar dataKey="value" fill={chartTheme.accent} radius={[0, 4, 4, 0]} barSize={20} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-2">
                  <p className="text-sm text-[color:var(--sa-text-2)]">Staff breakdown</p>
                  <div className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-3 text-sm">
                    <span className="flex items-center gap-2 text-[color:var(--sa-text-2)]">
                      <span className="h-2 w-2 rounded-full bg-[color:var(--sa-accent)]" />
                      Teaching staff
                    </span>
                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.staff?.distribution?.[0]?.value || 0}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[color:var(--sa-raised)] p-3 text-sm">
                    <span className="flex items-center gap-2 text-[color:var(--sa-text-2)]">
                      <span className="h-2 w-2 rounded-full bg-[color:var(--sa-text-3)]" />
                      Non-teaching staff
                    </span>
                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{liveStats?.staff?.distribution?.[1]?.value || 0}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
