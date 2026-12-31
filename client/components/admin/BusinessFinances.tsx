import React, { useState, useEffect } from 'react';
import { Plus, Edit, Copy, Check, Loader2, RefreshCw, Trash2, FileText } from 'lucide-react';import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { DEFAULT_FIXED_OVERHEADS, FIXED_OVERHEADS_SETTING_KEY, type OverheadItem, overheadTotals, parseFixedOverheads } from '@shared/overheads';

function StatCard({ label, value, meta, valueClassName }: { label: string; value: React.ReactNode; meta?: React.ReactNode; valueClassName?: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        <p className={cn('mt-2 text-2xl font-medium leading-none tabular-nums text-foreground', valueClassName)}>{value}</p>
        {meta ? <div className="mt-3 text-[13px] text-muted-foreground">{meta}</div> : null}
      </CardContent>
    </Card>
  );
}

interface Plan {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  billing_cycle: string;
  is_active: boolean;
  min_students: number;
  max_students: number | null;
  duration_value?: number;
  duration_unit?: 'months' | 'days';
}

interface LicenseData {
  id: string;
  schoolName: string;
  schoolSlug: string;
  plan: string;
  status: string;
  startDate: string;
  endDate: string;
  price: number;
  totalCost: number;
  currency: string;
  licenseKey: string;
}

interface FinanceStats {
  summary: {
    totalRevenue: number;
    mrr: number;
    activeSubscriptions: number;
    arpu: number;
    totalSchools: number;
  };
  licenses: LicenseData[];
  planDistribution: { name: string; value: number }[];
  revenueTrends: { month: string; revenue: number }[];
}

interface Transaction {
  id: string;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  currency: string;
  description: string;
  date: string;
  created_at: string;
}

interface Prospect {
  id: string;
  school_name: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  status: 'New' | 'Contacted' | 'Demo Scheduled' | 'Negotiation' | 'Closed Won' | 'Closed Lost';
  notes?: string;
  created_at: string;
  updated_at: string;
}

interface SchoolStudentCount {
  school_id: string;
  student_count: number;
  teacher_count: number;
}

interface RegisteredSchool {
  id: string;
  name: string;
  plan: string;
  created_at: string;
}

const renderMarkdown = (text: string) => {
  return text.split('\n').map((line, idx) => {
    let trimmed = line.trim();
    if (trimmed.startsWith('###')) {
      return <h4 key={idx} className="text-base font-medium text-foreground mt-4 mb-2 flex items-center gap-1.5">{trimmed.replace('###', '').trim()}</h4>;
    }
    if (trimmed.startsWith('##')) {
      return <h3 key={idx} className="text-lg font-medium text-foreground mt-5 mb-3">{trimmed.replace('##', '').trim()}</h3>;
    }
    if (trimmed.startsWith('#')) {
      return <h2 key={idx} className="text-xl font-medium text-foreground mt-6 mb-4">{trimmed.replace('#', '').trim()}</h2>;
    }
    if (trimmed.startsWith('*') || trimmed.startsWith('-')) {
      const rawText = trimmed.substring(1).trim();
      const parts = rawText.split('**');
      return (
        <li key={idx} className="ml-4 list-disc text-sm text-foreground my-1.5 leading-relaxed">
          {parts.map((part, pidx) => pidx % 2 === 1 ? <strong key={pidx} className="font-medium text-foreground">{part}</strong> : part)}
        </li>
      );
    }
    if (trimmed.startsWith('---')) {
      return <hr key={idx} className="my-4 border-border" />;
    }
    if (trimmed.startsWith('•')) {
      const rawText = trimmed.substring(1).trim();
      const parts = rawText.split('**');
      return (
        <li key={idx} className="ml-4 list-disc text-sm text-foreground my-1.5 leading-relaxed">
          {parts.map((part, pidx) => pidx % 2 === 1 ? <strong key={pidx} className="font-medium text-foreground">{part}</strong> : part)}
        </li>
      );
    }
    if (trimmed.length === 0) return <div key={idx} className="h-2" />;
    
    const parts = line.split('**');
    return (
      <p key={idx} className="text-sm text-foreground my-1.5 leading-relaxed">
        {parts.map((part, pidx) => pidx % 2 === 1 ? <strong key={pidx} className="font-medium text-foreground">{part}</strong> : part)}
      </p>
    );
  });
};

export default function BusinessFinances({ sharedData }: { sharedData?: any }) {
  const [stats, setStats] = useState<FinanceStats | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const { toast } = useToast();

  // Dialog states
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [planForm, setPlanForm] = useState({
    name: '',
    description: '',
    price: 0,
    currency: 'ZMW',
    billing_cycle: 'monthly',
    is_active: true,
    min_students: 0,
    max_students: '' as string | number,
    duration_value: 1,
    duration_unit: 'months'
  });
  const [savingPlan, setSavingPlan] = useState(false);

  // Transaction form states
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [txForm, setTxForm] = useState({
    type: 'expense' as 'income' | 'expense',
    category: 'Server Hosting',
    amount: 0,
    currency: 'ZMW',
    description: '',
    date: new Date().toISOString().split('T')[0]
  });
  const [savingTx, setSavingTx] = useState(false);
  const [periodFilter, setPeriodFilter] = useState<'all' | '30days' | 'thisMonth' | 'lastMonth' | 'thisYear'>('all');

  // Export Modal states
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportPeriod, setExportPeriod] = useState<'all' | '30days' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom'>('all');
  const [exportStartDate, setExportStartDate] = useState('');
  const [exportEndDate, setExportEndDate] = useState('');

  // Analytics & Prospects states
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [schoolStudentCounts, setSchoolStudentCounts] = useState<SchoolStudentCount[]>([]);
  const [registeredSchools, setRegisteredSchools] = useState<RegisteredSchool[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [aiInsights, setAiInsights] = useState<string>('');
  const [loadingAi, setLoadingAi] = useState(false);
  const [fixedOverheads, setFixedOverheads] = useState<OverheadItem[]>(DEFAULT_FIXED_OVERHEADS);

  // Pricing & Marketing simulation states
  const [simPriceChange, setSimPriceChange] = useState<number>(0); // percent
  const [simConversionChange, setSimConversionChange] = useState<number>(0); // percent
  const [simMarketingChange, setSimMarketingChange] = useState<number>(0); // percent

  const fetchFinanceData = async () => {
    try {
      setLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session found");

      const response = await fetch('/api/admin/finances/stats', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to fetch finance statistics');

      const result = await response.json();
      setStats(result);
    } catch (err: any) {
      console.error('Error fetching finance stats:', err);
      toast({
        title: "Error",
        description: err.message || "Failed to load finance data",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchFixedOverheads = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch('/api/admin/settings', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });
      if (!response.ok) return;

      const data = await response.json();
      setFixedOverheads(parseFixedOverheads(data?.[FIXED_OVERHEADS_SETTING_KEY]));
    } catch (err: any) {
      console.error('Error fetching overhead settings:', err);
    }
  };

  const fetchPlans = async () => {
    try {
      setLoadingPlans(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch('/api/admin/configurations/plans', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setPlans(data);
      }
    } catch (err: any) {
      console.error('Error fetching plans:', err);
    } finally {
      setLoadingPlans(false);
    }
  };

  const fetchTransactions = async () => {
    try {
      setLoadingTransactions(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch('/api/admin/finances/transactions', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setTransactions(data);
      }
    } catch (err: any) {
      console.error('Error fetching transactions:', err);
    } finally {
      setLoadingTransactions(false);
    }
  };

  const fetchAnalyticsData = async () => {
    try {
      setLoadingAnalytics(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      // 1. Fetch prospects
      const prospectsResponse = await fetch('/api/admin/prospects', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });
      if (prospectsResponse.ok) {
        const prospectsData = await prospectsResponse.json();
        setProspects(prospectsData);
      }

      // 2. Fetch school profile counts
      if (sharedData?.schoolsWithStats) {
        const counts = sharedData.schoolsWithStats.map((s: any) => ({
          school_id: s.id,
          student_count: s.student_count || 0,
          teacher_count: s.teacher_count || 0
        }));
        setSchoolStudentCounts(counts);
      } else {
        const { data: countsData, error: countsError } = await supabase
          .from('school_profile_counts')
          .select('*');
        if (countsError) {
          console.error('Error fetching profile counts:', countsError);
        } else if (countsData) {
          setSchoolStudentCounts(countsData);
        }
      }

      // 3. Fetch registered schools
      if (sharedData?.schoolsWithStats) {
        const schools = sharedData.schoolsWithStats.map((s: any) => ({
          id: s.id,
          name: s.name,
          plan: s.plan || 'Free',
          created_at: s.created_at
        }));
        setRegisteredSchools(schools);
      } else {
        const { data: schoolsData, error: schoolsError } = await supabase
          .from('schools')
          .select('id, name, plan, created_at');
        if (schoolsError) {
          console.error('Error fetching schools:', schoolsError);
        } else if (schoolsData) {
          setRegisteredSchools(schoolsData);
        }
      }
    } catch (err) {
      console.error('Error fetching analytics data:', err);
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const fetchAiInsights = async (payload: any) => {
    try {
      setLoadingAi(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No active session");

      const response = await fetch('/api/admin/finances/ai-insights', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.message || 'Failed to fetch AI insights');
      }

      const result = await response.json();
      setAiInsights(result.insights);
      toast({
        title: "AI Analysis Complete",
        description: "Pricing and marketing recommendations loaded successfully."
      });
    } catch (err: any) {
      console.error('AI Insights Error:', err);
      toast({
        title: "AI Analysis Failed",
        description: err.message || "Failed to generate AI insights",
        variant: "destructive"
      });
    } finally {
      setLoadingAi(false);
    }
  };

  useEffect(() => {
    fetchFinanceData();
    fetchFixedOverheads();
    fetchPlans();
    fetchTransactions();
    fetchAnalyticsData();
  }, [sharedData]);

  const refreshAll = () => {
    fetchFinanceData();
    fetchFixedOverheads();
    fetchPlans();
    fetchTransactions();
    fetchAnalyticsData();
    toast({ title: "Refreshing", description: "Updating ledger registry, analytics data, and subscription details." });
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKeyId(id);
    toast({
      title: "Key Copied",
      description: "License key copied to clipboard."
    });
    setTimeout(() => setCopiedKeyId(null), 2000);
  };

  const handleOpenPlanModal = (plan?: Plan) => {
    if (plan) {
      setSelectedPlan(plan);
      setPlanForm({
        name: plan.name,
        description: plan.description || '',
        price: plan.price,
        currency: plan.currency || 'ZMW',
        billing_cycle: plan.billing_cycle || 'monthly',
        is_active: plan.is_active,
        min_students: plan.min_students || 0,
        max_students: plan.max_students !== null ? plan.max_students : '',
        duration_value: plan.duration_value || 1,
        duration_unit: plan.duration_unit || 'months'
      });
    } else {
      setSelectedPlan(null);
      setPlanForm({
        name: '',
        description: '',
        price: 0,
        currency: 'ZMW',
        billing_cycle: 'monthly',
        is_active: true,
        min_students: 0,
        max_students: '',
        duration_value: 1,
        duration_unit: 'months'
      });
    }
    setIsPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No active session");

      const bodyData = {
        ...planForm,
        max_students: planForm.max_students === '' ? null : Number(planForm.max_students)
      };

      const url = selectedPlan 
        ? `/api/admin/configurations/plans/${selectedPlan.id}` 
        : `/api/admin/configurations/plans`;
      
      const method = selectedPlan ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(bodyData)
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to save plan');
      }

      toast({
        title: "Success",
        description: `Subscription plan ${selectedPlan ? 'updated' : 'created'} successfully.`
      });
      setIsPlanModalOpen(false);
      fetchPlans();
      fetchFinanceData();
    } catch (err: any) {
      console.error('Error saving plan:', err);
      toast({
        title: "Error",
        description: err.message || "Failed to save subscription plan",
        variant: "destructive"
      });
    } finally {
      setSavingPlan(false);
    }
  };

  // Transaction Actions
  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTx(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No active session");

      const response = await fetch('/api/admin/finances/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(txForm)
      });

      if (!response.ok) throw new Error('Failed to record transaction');

      toast({
        title: "Success",
        description: "Transaction recorded successfully."
      });
      setIsTxModalOpen(false);
      setTxForm({
        type: 'expense',
        category: 'Server Hosting',
        amount: 0,
        currency: 'ZMW',
        description: '',
        date: new Date().toISOString().split('T')[0]
      });
      fetchTransactions();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Failed to record transaction",
        variant: "destructive"
      });
    } finally {
      setSavingTx(false);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!confirm('Are you sure you want to delete this transaction record?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch(`/api/admin/finances/transactions/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        toast({ title: "Deleted", description: "Transaction removed successfully." });
        fetchTransactions();
        fetchFinanceData();
      } else {
        throw new Error('Failed to delete transaction');
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleDeletePlan = async (id: string) => {
    if (!confirm('Are you sure you want to delete this subscription plan? Existing schools on this plan will remain mapped to it, but it will no longer be available for new selections.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch(`/api/admin/configurations/plans/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        toast({ title: "Deleted", description: "Subscription plan removed successfully" });
        fetchPlans();
        fetchFinanceData();
      } else {
        throw new Error('Failed to delete subscription plan');
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleDeleteLicense = async (id: string) => {
    if (!confirm('Are you sure you want to delete this school subscription license? This will permanently remove the license and any auto-recorded transaction from the LIFETIME REVENUE calculations.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch(`/api/admin/licenses/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        toast({ title: "Deleted", description: "Subscription license and associated revenue transaction removed successfully." });
        fetchFinanceData();
        fetchTransactions();
      } else {
        throw new Error('Failed to delete subscription license');
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const formatCurrency = (amount: number, currency: string = 'ZMW') => {
    return new Intl.NumberFormat('en-ZM', { style: 'currency', currency }).format(amount);
  };

  const handleExportPDF = () => {
    if (!stats) {
      toast({
        title: "Export Failed",
        description: "Financial statistics are still loading. Please try again in a moment.",
        variant: "destructive"
      });
      return;
    }

    try {
      // 1. Calculate Date Boundaries
      let startDateBoundary: Date | null = null;
      let endDateBoundary: Date | null = null;

      const now = new Date();
      const startOfDay = (d: Date | string | number): Date => {
        const res = new Date(d);
        res.setHours(0, 0, 0, 0);
        return res;
      };
      const endOfDay = (d: Date | string | number): Date => {
        const res = new Date(d);
        res.setHours(23, 59, 59, 999);
        return res;
      };

      let filterLabel = "All Time";

      if (exportPeriod === '30days') {
        const d = new Date();
        d.setDate(now.getDate() - 30);
        startDateBoundary = startOfDay(d);
        endDateBoundary = endOfDay(now);
        filterLabel = "Last 30 Days";
      } else if (exportPeriod === 'thisMonth') {
        startDateBoundary = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
        endDateBoundary = endOfDay(now);
        filterLabel = "This Month";
      } else if (exportPeriod === 'lastMonth') {
        startDateBoundary = startOfDay(new Date(now.getFullYear(), now.getMonth() - 1, 1));
        endDateBoundary = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
        filterLabel = "Last Month";
      } else if (exportPeriod === 'thisYear') {
        startDateBoundary = startOfDay(new Date(now.getFullYear(), 0, 1));
        endDateBoundary = endOfDay(now);
        filterLabel = "This Year";
      } else if (exportPeriod === 'custom') {
        if (!exportStartDate || !exportEndDate) {
          toast({
            title: "Export Failed",
            description: "Please select both start and end dates for custom date range.",
            variant: "destructive"
          });
          return;
        }
        startDateBoundary = startOfDay(new Date(exportStartDate));
        endDateBoundary = endOfDay(new Date(exportEndDate));
        filterLabel = `${new Date(exportStartDate).toLocaleDateString()} - ${new Date(exportEndDate).toLocaleDateString()}`;
      }

      // Helper to match dates within boundaries
      const isWithinBoundaries = (dateStr: string): boolean => {
        if (!dateStr) return false;
        const d = new Date(dateStr);
        if (startDateBoundary && d < startDateBoundary) return false;
        if (endDateBoundary && d > endDateBoundary) return false;
        return true;
      };

      // 2. Filter data
      const filteredLicenses = stats.licenses.filter(l => isWithinBoundaries(l.startDate));
      const filteredLedger = transactions.filter(t => isWithinBoundaries(t.date));

      // 3. Recalculate metrics for the selected period
      const periodSubscriptionRevenue = filteredLicenses.reduce((sum, l) => sum + Number(l.totalCost), 0);
      const periodOpIncome = filteredLedger.filter(t => t.type === 'income').reduce((sum, t) => sum + Number(t.amount), 0);
      const periodOpExpense = filteredLedger.filter(t => t.type === 'expense').reduce((sum, t) => sum + Number(t.amount), 0);
      const periodNetBalance = periodOpIncome - periodOpExpense;

      // Count active licenses in the period
      const periodActiveLicensesCount = filteredLicenses.filter(l => l.status === 'active').length;

      // PDF Generation
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;
      const margin = 14;

      // Branded Header Block
      doc.setFillColor(15, 23, 42); // Slate 900
      doc.rect(0, 0, pageWidth, 42, 'F');

      // Muchi logo
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.text("MUCHI", margin, 18);

      // Subtitle
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(59, 130, 246); // Accent blue
      doc.text("PLATFORM FINANCIAL REPORT", margin, 26);

      // Meta info
      doc.setFontSize(8.5);
      doc.setTextColor(241, 245, 249);
      const dateStr = `Generated: ${new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`;
      doc.text(dateStr, margin, 34);

      // Filter Badge text
      doc.setFont('helvetica', 'bold');
      doc.text(`PERIOD: ${filterLabel.toUpperCase()}`, pageWidth - margin - 80, 18, { align: 'left' });

      // Clean divider
      doc.setDrawColor(59, 130, 246);
      doc.setLineWidth(0.8);
      doc.line(0, 42, pageWidth, 42);

      let currentY = 52;

      // Section Title: Metrics Summary
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(15, 23, 42);
      doc.text("1. Financial Summary (Selected Period)", margin, currentY);
      currentY += 6;

      // Draw Summary Cards 2x2 grid
      const cardW = (pageWidth - (margin * 2) - 6) / 2;
      const cardH = 22;

      const drawMetricCard = (x: number, y: number, label: string, value: string, accentColor: [number, number, number]) => {
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'F');

        doc.setFillColor(...accentColor);
        doc.rect(x, y, 1.5, cardH, 'F');

        doc.setTextColor(100, 116, 139);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(label.toUpperCase(), x + 4, y + 6);

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.text(value, x + 4, y + 15);
      };

      // Row 1 Cards
      drawMetricCard(
        margin, 
        currentY, 
        "Subscription Revenue", 
        formatCurrency(periodSubscriptionRevenue), 
        [59, 130, 246]
      );
      
      drawMetricCard(
        margin + cardW + 6, 
        currentY, 
        "Active / Matching Licenses", 
        `${periodActiveLicensesCount} Active / ${filteredLicenses.length} Total`, 
        [16, 185, 129]
      );

      currentY += cardH + 4;

      // Row 2 Cards
      drawMetricCard(
        margin, 
        currentY, 
        "Operational Ledger (Net Balance)", 
        formatCurrency(periodNetBalance), 
        periodNetBalance >= 0 ? [59, 130, 246] : [239, 68, 68]
      );
      
      drawMetricCard(
        margin + cardW + 6, 
        currentY, 
        "Operational Incomes vs Expenses", 
        `In: ${formatCurrency(periodOpIncome)} | Out: ${formatCurrency(periodOpExpense)}`, 
        [245, 158, 11]
      );

      currentY += cardH + 12;

      const drawSectionHeader = (title: string, yPos: number): number => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(title, margin, yPos);
        return yPos + 4;
      };

      // Table 1: Subscription Tiers (Configs are period-independent)
      currentY = drawSectionHeader("2. Platform Subscription Tiers", currentY);
      autoTable(doc, {
        head: [["Plan Name", "Billing Cycle", "Price", "Capacity Limits", "Status"]],
        body: plans.map(p => [
          p.name,
          p.billing_cycle,
          formatCurrency(p.price, p.currency),
          p.max_students ? `${p.min_students} - ${p.max_students} students` : `${p.min_students}+ students (Unlimited)`,
          p.is_active ? "Active" : "Disabled"
        ]),
        startY: currentY,
        theme: 'striped',
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 2: { fontStyle: 'bold' } }
      });

      currentY = (doc as any).lastAutoTable.finalY + 12;

      // Table 2: School Subscription Registry
      if (currentY > pageHeight - 40) {
        doc.addPage();
        currentY = 20;
      }
      currentY = drawSectionHeader("3. School Subscription Registry (Period Filtered)", currentY);

      if (filteredLicenses.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(100);
        doc.text("No licenses generated during this period.", margin, currentY + 4);
        currentY += 12;
      } else {
        autoTable(doc, {
          head: [["School Name", "Plan Tier", "End Date", "Contract Value", "Status"]],
          body: filteredLicenses.map(l => [
            l.schoolName,
            l.plan,
            new Date(l.endDate).toLocaleDateString(),
            formatCurrency(l.totalCost, l.currency),
            l.status.toUpperCase()
          ]),
          startY: currentY,
          theme: 'striped',
          styles: { fontSize: 8.5, cellPadding: 2.5 },
          headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
          columnStyles: { 3: { fontStyle: 'bold' } },
          didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 4) {
              if (data.cell.text[0] === 'ACTIVE') {
                data.cell.styles.textColor = [16, 185, 129];
              } else {
                data.cell.styles.textColor = [239, 68, 68];
              }
            }
          }
        });
        currentY = (doc as any).lastAutoTable.finalY + 12;
      }

      // Table 3: Operational Ledger
      if (currentY > pageHeight - 40) {
        doc.addPage();
        currentY = 20;
      }
      currentY = drawSectionHeader("4. Operational Ledger (Period Filtered)", currentY);

      if (filteredLedger.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(100);
        doc.text("No operational transactions recorded during this period.", margin, currentY + 4);
      } else {
        autoTable(doc, {
          head: [["Type", "Category", "Date", "Amount", "Description"]],
          body: filteredLedger.map(t => [
            t.type.toUpperCase(),
            t.category,
            new Date(t.date).toLocaleDateString(),
            `${t.type === 'expense' ? '-' : '+'}${formatCurrency(t.amount, t.currency)}`,
            t.description || '-'
          ]),
          startY: currentY,
          theme: 'striped',
          styles: { fontSize: 8.5, cellPadding: 2.5 },
          headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
          columnStyles: { 3: { fontStyle: 'bold' } },
          didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 3) {
              if (data.cell.text[0].startsWith('+')) {
                data.cell.styles.textColor = [16, 185, 129];
              } else {
                data.cell.styles.textColor = [239, 68, 68];
              }
            }
          }
        });
      }

      // Page numbers and footers
      const pageCount = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        
        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.3);
        doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

        doc.setFont('helvetica', 'normal');
        doc.text("MUCHI Platform Finance Report - Confidential", margin, pageHeight - 7);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin - 15, pageHeight - 7);
      }

      const safePeriodName = exportPeriod === 'custom' ? 'Custom' : exportPeriod;
      doc.save(`MUCHI_Financial_Report_${safePeriodName}.pdf`);

      toast({
        title: "Success",
        description: `Financial report PDF for period (${filterLabel}) downloaded successfully.`
      });
      setIsExportModalOpen(false);
    } catch (err: any) {
      console.error("PDF Export Error:", err);
      toast({
        title: "Error",
        description: "Failed to generate financial PDF report: " + err.message,
        variant: "destructive"
      });
    }
  };

  // Compute Ledger details
  const getFilteredTransactions = () => {
    if (periodFilter === 'all') return transactions;
    const now = new Date();
    const startOfDay = (d: Date) => {
      const res = new Date(d);
      res.setHours(0, 0, 0, 0);
      return res;
    };

    return transactions.filter(t => {
      if (!t.date) return false;
      const txDate = new Date(t.date);
      if (periodFilter === '30days') {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(now.getDate() - 30);
        return txDate >= startOfDay(thirtyDaysAgo);
      }
      if (periodFilter === 'thisMonth') {
        const firstDayThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        return txDate >= startOfDay(firstDayThisMonth);
      }
      if (periodFilter === 'lastMonth') {
        const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
        return txDate >= startOfDay(firstDayLastMonth) && txDate <= lastDayLastMonth;
      }
      if (periodFilter === 'thisYear') {
        const firstDayThisYear = new Date(now.getFullYear(), 0, 1);
        return txDate >= startOfDay(firstDayThisYear);
      }
      return true;
    });
  };

  const filteredTxs = getFilteredTransactions();

  const totalOpIncome = filteredTxs
    .filter(t => t.type === 'income')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const totalOpExpense = filteredTxs
    .filter(t => t.type === 'expense')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const netBalance = totalOpIncome - totalOpExpense;

  // Analytics & BI computations
  const totalProspects = prospects.length;
  
  const funnelCounts = {
    'New': prospects.filter(p => p.status === 'New').length,
    'Contacted': prospects.filter(p => p.status === 'Contacted').length,
    'Demo Scheduled': prospects.filter(p => p.status === 'Demo Scheduled').length,
    'Negotiation': prospects.filter(p => p.status === 'Negotiation').length,
    'Closed Won': prospects.filter(p => p.status === 'Closed Won').length,
    'Closed Lost': prospects.filter(p => p.status === 'Closed Lost').length,
  };
  
  const contactedCount = prospects.filter(p => p.status !== 'New').length;
  const demoCount = prospects.filter(p => !['New', 'Contacted'].includes(p.status)).length;
  const negotiationCount = prospects.filter(p => ['Negotiation', 'Closed Won', 'Closed Lost'].includes(p.status)).length;
  const convertedLeads = funnelCounts['Closed Won'];
  
  const leadToContactRate = totalProspects > 0 ? Math.round((contactedCount / totalProspects) * 100) : 0;
  const contactToDemoRate = contactedCount > 0 ? Math.round((demoCount / contactedCount) * 100) : 0;
  const demoToNegotiationRate = demoCount > 0 ? Math.round((negotiationCount / demoCount) * 100) : 0;
  const winRate = totalProspects > 0 ? Math.round((convertedLeads / totalProspects) * 100) : 0;

  const marketingSpend = transactions
    .filter(t => t.type === 'expense' && t.category.toLowerCase() === 'marketing')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const customersAcquired = convertedLeads || stats?.summary.activeSubscriptions || 0;
  const cac = customersAcquired > 0 ? Math.round(marketingSpend / customersAcquired) : 0;

  const totalLicenses = stats?.licenses.length || 0;
  const expiredLicenses = stats?.licenses.filter(l => l.status === 'expired' || l.status === 'suspended').length || 0;
  const churnRate = totalLicenses > 0 ? (expiredLicenses / totalLicenses) : 0;

  const totalContractValue = stats?.licenses.reduce((sum, l) => sum + Number(l.totalCost), 0) || 0;
  const acv = totalLicenses > 0 ? totalContractValue / totalLicenses : 0;

  const arpu = stats?.summary.arpu || 500;
  const ltv = churnRate > 0 ? Math.round(arpu / churnRate) : Math.round(arpu * 36);
  const ltvToCacRatio = cac > 0 ? Number((ltv / cac).toFixed(1)) : 0;

  // Platform Fixed Expenses Context
  const overheadSummary = overheadTotals(fixedOverheads);
  const fixedExpenses = overheadSummary.zmw;
  const nowForBurn = new Date();
  const travelSpendThisMonth = transactions
    .filter(t => {
      const isTravel = t.type === 'expense' && t.category.toLowerCase().includes('travel');
      if (!isTravel) return false;
      const txDate = new Date(t.date);
      return txDate.getMonth() === nowForBurn.getMonth() && txDate.getFullYear() === nowForBurn.getFullYear();
    })
    .reduce((sum, t) => sum + Number(t.amount), 0);
  const netMonthlyPosition = (stats?.summary.mrr || 0) - fixedExpenses - travelSpendThisMonth;

  const capacityWarnings = registeredSchools
    .map(school => {
      const planObj = plans.find(p => p.name.toLowerCase() === school.plan.toLowerCase());
      const countObj = schoolStudentCounts.find(c => c.school_id === school.id);
      const studentCount = countObj?.student_count || 0;
      
      if (planObj && planObj.max_students) {
        const limit = planObj.max_students;
        const utilization = (studentCount / limit) * 100;
        return {
          schoolId: school.id,
          schoolName: school.name,
          planName: school.plan,
          studentCount,
          limit,
          utilization: Math.round(utilization)
        };
      }
      return null;
    })
    .filter((warning): warning is NonNullable<typeof warning> => warning !== null && warning.utilization >= 80);

  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const statusDotClass = (ok: boolean) => (ok ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600');
  const usdTotal = overheadSummary.usd;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-foreground">Business finances</h2>
          <p className="text-sm text-muted-foreground mt-1">Subscription revenue, operating ledger, plans and pipeline analytics.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={refreshAll} variant="outline" className="h-9">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button onClick={() => setIsExportModalOpen(true)} className="h-9">
            <FileText className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      <Tabs defaultValue="subscriptions" className="w-full">
        <TabsList className="flex w-full max-w-full h-auto justify-start gap-1 overflow-x-auto bg-muted/50 p-1 rounded-lg border border-border">
          <TabsTrigger value="subscriptions" className="shrink-0 text-[13px] px-3 py-1.5">Subscriptions</TabsTrigger>
          <TabsTrigger value="ledger" className="shrink-0 text-[13px] px-3 py-1.5">Operating ledger</TabsTrigger>
          <TabsTrigger value="analytics" className="shrink-0 text-[13px] px-3 py-1.5">Pipeline &amp; analytics</TabsTrigger>
        </TabsList>

        <TabsContent value="subscriptions" className="mt-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard
              label="Lifetime revenue"
              value={formatCurrency(stats?.summary.totalRevenue || 0)}
              meta={<><span className="font-medium text-foreground tabular-nums">{stats?.summary.totalSchools ?? 0}</span> schools registered</>}
            />
            <StatCard
              label="Monthly recurring revenue"
              value={formatCurrency(stats?.summary.mrr || 0)}
              meta={<span className="text-emerald-600 dark:text-emerald-400">Active subscriptions this month</span>}
            />
            <StatCard
              label="Net monthly position"
              value={formatCurrency(netMonthlyPosition)}
              valueClassName={netMonthlyPosition >= 0 ? 'text-emerald-600' : 'text-rose-600'}
              meta={<>Fixed {formatCurrency(fixedExpenses)} · Travel {formatCurrency(travelSpendThisMonth)}</>}
            />
            <StatCard
              label="Active subscriptions"
              value={stats?.summary.activeSubscriptions ?? 0}
              meta={<><span className="font-medium text-foreground tabular-nums">{Math.round(((stats?.summary.activeSubscriptions || 0) / (stats?.summary.totalSchools || 1)) * 100)}%</span> conversion from registered schools</>}
            />
            <StatCard
              label="Average revenue per school"
              value={formatCurrency(stats?.summary.arpu || 0)}
              meta="Weighted across active tiers"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base font-medium">Subscription revenue</CardTitle>
                <CardDescription>License revenue over the past 6 months (ZMW).</CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                {stats?.revenueTrends && stats.revenueTrends.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={stats.revenueTrends} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis
                        dataKey="month"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: 8, border: '1px solid hsl(var(--border))', fontSize: 12 }}
                        labelStyle={{ color: 'hsl(var(--muted-foreground))' }}
                        formatter={(value) => [formatCurrency(Number(value)), 'Revenue']}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="hsl(var(--primary))"
                        strokeWidth={2}
                        fill="hsl(var(--primary))"
                        fillOpacity={0.08}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
                    No financial trends available yet
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">Active plan distribution</CardTitle>
                  <CardDescription>Active subscriber tiers.</CardDescription>
                </CardHeader>
                <CardContent>
                  {stats?.planDistribution && stats.planDistribution.length > 0 ? (() => {
                    const total = stats.planDistribution.reduce((sum, entry) => sum + entry.value, 0);
                    return (
                      <div className="space-y-3">
                        {stats.planDistribution.map((entry) => {
                          const share = total > 0 ? Math.round((entry.value / total) * 100) : 0;
                          return (
                            <div key={entry.name}>
                              <div className="flex justify-between text-[13px]">
                                <span className="text-foreground">{entry.name}</span>
                                <span className="text-muted-foreground tabular-nums">{entry.value} · {share}%</span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-slate-400 dark:bg-slate-500"
                                  style={{ width: `${share}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })() : (
                    <div className="py-6 text-center text-sm text-muted-foreground">
                      No active subscriptions to display
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-medium">Fixed monthly overheads</CardTitle>
                  <CardDescription>Operating costs configured in Global settings (1 USD = 26 ZMW).</CardDescription>
                </CardHeader>
                <CardContent className="p-0 px-4 pb-4">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="h-8 text-xs font-medium py-0">Item</TableHead>
                          <TableHead className="h-8 text-xs font-medium py-0 text-right">USD</TableHead>
                          <TableHead className="h-8 text-xs font-medium py-0 text-right">ZMW</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {fixedOverheads.length === 0 ? (
                          <TableRow className="hover:bg-transparent">
                            <TableCell colSpan={3} className="py-3 text-[13px] text-muted-foreground">
                              No overheads configured
                            </TableCell>
                          </TableRow>
                        ) : fixedOverheads.map((row, index) => (
                          <TableRow key={`${row.item}-${index}`} className="hover:bg-transparent">
                            <TableCell className="py-2 text-[13px]">{row.item}</TableCell>
                            <TableCell className="py-2 text-right text-[13px] tabular-nums text-muted-foreground">
                              {row.usd !== null ? `$${row.usd.toFixed(2)}` : '—'}
                            </TableCell>
                            <TableCell className="py-2 text-right text-[13px] tabular-nums text-foreground">
                              {formatCurrency(row.zmw)}
                            </TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="hover:bg-transparent border-0 font-medium">
                          <TableCell className="py-2 text-[13px] text-foreground">Total</TableCell>
                          <TableCell className="py-2 text-right text-[13px] tabular-nums text-foreground">${usdTotal.toFixed(2)}</TableCell>
                          <TableCell className="py-2 text-right text-[13px] tabular-nums text-foreground">{formatCurrency(fixedExpenses)}</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base font-medium">Subscription tiers</CardTitle>
                <CardDescription>Package descriptions, student capacity and pricing.</CardDescription>
              </div>
              <Button onClick={() => handleOpenPlanModal()} size="sm">
                <Plus className="h-4 w-4" />
                Add plan
              </Button>
            </CardHeader>
            <CardContent>
              {loadingPlans ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : plans.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No subscription plans defined. Add the first plan tier above.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Plan</TableHead>
                        <TableHead className="text-xs">Description</TableHead>
                        <TableHead className="text-xs">Capacity</TableHead>
                        <TableHead className="text-xs">Cycle</TableHead>
                        <TableHead className="text-xs">Price</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                        <TableHead className="text-xs text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plans.map((plan) => (
                        <TableRow key={plan.id}>
                          <TableCell className="py-3 font-medium text-foreground">{plan.name}</TableCell>
                          <TableCell className="py-3 max-w-[220px] truncate text-[13px] text-muted-foreground" title={plan.description}>
                            {plan.description || '—'}
                          </TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">
                            {plan.max_students
                              ? `${plan.min_students} – ${plan.max_students} students`
                              : `${plan.min_students}+ students (unlimited)`
                            }
                          </TableCell>
                          <TableCell className="py-3 text-[13px] capitalize text-muted-foreground">{plan.billing_cycle}</TableCell>
                          <TableCell className="py-3 text-[13px] font-medium tabular-nums text-foreground">
                            {formatCurrency(plan.price, plan.currency)}
                          </TableCell>
                          <TableCell className="py-3">
                            <span className="inline-flex items-center gap-1.5 text-[13px]">
                              <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(plan.is_active)}`} aria-hidden="true" />
                              <span className="text-foreground">{plan.is_active ? 'Active' : 'Disabled'}</span>
                            </span>
                          </TableCell>
                          <TableCell className="py-3 text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                onClick={() => handleOpenPlanModal(plan)}
                                variant="ghost"
                                size="sm"
                                title="Edit plan"
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                onClick={() => handleDeletePlan(plan.id)}
                                variant="ghost"
                                size="sm"
                                title="Delete plan"
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">School subscription registry</CardTitle>
              <CardDescription>Generated licenses, expirations and contract values.</CardDescription>
            </CardHeader>
            <CardContent>
              {!stats?.licenses || stats.licenses.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No school licenses found in the registry
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">School</TableHead>
                        <TableHead className="text-xs">Plan</TableHead>
                        <TableHead className="text-xs">Start</TableHead>
                        <TableHead className="text-xs">End</TableHead>
                        <TableHead className="text-xs">Contract value</TableHead>
                        <TableHead className="text-xs">License key</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                        <TableHead className="text-xs text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stats.licenses.map((license) => (
                        <TableRow key={license.id}>
                          <TableCell className="py-3">
                            <p className="font-medium text-foreground">{license.schoolName}</p>
                            <p className="text-xs text-muted-foreground">{license.schoolSlug}</p>
                          </TableCell>
                          <TableCell className="py-3 text-[13px] text-muted-foreground">{license.plan}</TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(license.startDate).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(license.endDate).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 text-[13px] font-medium tabular-nums text-foreground">
                            {formatCurrency(license.totalCost, license.currency)}
                          </TableCell>
                          <TableCell className="py-3">
                            <div className="flex items-center gap-1 font-mono text-xs">
                              <span>{license.licenseKey.substring(0, 8)}…</span>
                              <button
                                onClick={() => copyToClipboard(license.licenseKey, license.id)}
                                className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors"
                                title="Copy full key"
                              >
                                {copiedKeyId === license.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </TableCell>
                          <TableCell className="py-3">
                            <span className="inline-flex items-center gap-1.5 text-[13px] capitalize">
                              <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(license.status === 'active')}`} aria-hidden="true" />
                              <span className="text-foreground">{license.status}</span>
                            </span>
                          </TableCell>
                          <TableCell className="py-3 text-right">
                            <Button
                              onClick={() => handleDeleteLicense(license.id)}
                              variant="ghost"
                              size="sm"
                              title="Delete license"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="mt-6 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">Transactions in the selected period</p>
            <select
              aria-label="Filter period"
              className="flex h-9 w-44 rounded-md border border-input bg-background px-3 py-1 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as any)}
            >
              <option value="all">All time</option>
              <option value="30days">Last 30 days</option>
              <option value="thisMonth">This month</option>
              <option value="lastMonth">Last month</option>
              <option value="thisYear">This year</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard
              label="Operational income"
              value={formatCurrency(totalOpIncome)}
              meta="Custom setup and consultations"
            />
            <StatCard
              label="Operating expenses"
              value={formatCurrency(totalOpExpense)}
              meta="Servers, ads and software"
            />
            <StatCard
              label="Net operating balance"
              value={formatCurrency(netBalance)}
              valueClassName={netBalance >= 0 ? 'text-emerald-600' : 'text-rose-600'}
              meta="Income minus expenses for the period"
            />
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base font-medium">Operating ledger</CardTitle>
                <CardDescription>Custom income and platform expense entries.</CardDescription>
              </div>
              <Button onClick={() => setIsTxModalOpen(true)} size="sm">
                <Plus className="h-4 w-4" />
                Record transaction
              </Button>
            </CardHeader>
            <CardContent>
              {loadingTransactions ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : transactions.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No operating transactions recorded yet
                </div>
              ) : filteredTxs.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No transactions in the selected period
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Type</TableHead>
                        <TableHead className="text-xs">Category</TableHead>
                        <TableHead className="text-xs">Date</TableHead>
                        <TableHead className="text-xs">Description</TableHead>
                        <TableHead className="text-xs">Amount</TableHead>
                        <TableHead className="text-xs text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredTxs.map((tx) => (
                        <TableRow key={tx.id}>
                          <TableCell className="py-3">
                            <span className="inline-flex items-center gap-1.5 text-[13px] capitalize">
                              <span className={`h-1.5 w-1.5 rounded-full ${tx.type === 'income' ? 'bg-emerald-500' : 'bg-rose-500'}`} aria-hidden="true" />
                              <span className="text-foreground">{tx.type}</span>
                            </span>
                          </TableCell>
                          <TableCell className="py-3 text-[13px] font-medium text-foreground">{tx.category}</TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(tx.date).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 max-w-[250px] truncate text-[13px] text-muted-foreground" title={tx.description}>
                            {tx.description || '—'}
                          </TableCell>
                          <TableCell className={`py-3 text-[13px] font-medium tabular-nums ${tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {tx.type === 'expense' ? '−' : '+'}{formatCurrency(tx.amount, tx.currency)}
                          </TableCell>
                          <TableCell className="py-3 text-right">
                            <Button
                              onClick={() => handleDeleteTransaction(tx.id)}
                              variant="ghost"
                              size="sm"
                              title="Delete transaction"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="analytics" className="mt-6 space-y-6">
          {sharedData?.lastOnboardingReminder && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-[13px] font-medium text-foreground">Automated setup auditing active</p>
                <p className="mt-0.5 text-xs leading-normal">
                  Last bi-weekly onboarding email dispatched{' '}
                  <span className="text-foreground">
                    {new Date(sharedData.lastOnboardingReminder.sent_at).toLocaleDateString()} at {new Date(sharedData.lastOnboardingReminder.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {' '}to {sharedData.lastOnboardingReminder.recipient} · {sharedData.lastOnboardingReminder.status}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Pipeline leads"
              value={prospects.length}
              meta={<><span className="font-medium text-foreground tabular-nums">{funnelCounts['Closed Won']}</span> won · <span className="font-medium text-foreground tabular-nums">{funnelCounts['Closed Lost']}</span> lost</>}
            />
            <StatCard
              label="Win rate"
              value={`${winRate}%`}
              valueClassName="text-emerald-600"
              meta="Closed won against all leads"
            />
            <StatCard
              label="Churn rate"
              value={`${Math.round(churnRate * 100)}%`}
              valueClassName="text-rose-600"
              meta="Expired or suspended licenses"
            />
            <StatCard
              label="Average contract value"
              value={formatCurrency(acv)}
              meta="Average value per generated license"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base font-medium">Sales funnel</CardTitle>
                <CardDescription>Stage drop-off and conversion across the leads lifecycle.</CardDescription>
              </CardHeader>
              <CardContent>
                {prospects.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
                    No prospects in the pipeline yet
                  </div>
                ) : (
                  <div className="space-y-4">
                    {([
                      {
                        label: 'New leads',
                        count: totalProspects,
                        pct: totalProspects > 0 ? 100 : 0,
                        note: undefined as string | undefined,
                        accent: false,
                      },
                      {
                        label: 'Contacted',
                        count: contactedCount,
                        pct: leadToContactRate,
                        note: leadToContactRate > 0 ? `Dropoff ${100 - leadToContactRate}%` : undefined,
                        accent: false,
                      },
                      {
                        label: 'Demos completed',
                        count: demoCount,
                        pct: totalProspects > 0 ? Math.round((demoCount / totalProspects) * 100) : 0,
                        note: contactedCount > 0 ? `Contact to demo ${contactToDemoRate}%` : undefined,
                        accent: false,
                      },
                      {
                        label: 'Negotiation',
                        count: negotiationCount,
                        pct: totalProspects > 0 ? Math.round((negotiationCount / totalProspects) * 100) : 0,
                        note: demoCount > 0 ? `Demo to negotiation ${demoToNegotiationRate}%` : undefined,
                        accent: false,
                      },
                      {
                        label: 'Closed won',
                        count: convertedLeads,
                        pct: winRate,
                        note: `Win rate ${winRate}%`,
                        accent: true,
                      },
                    ]).map((stage) => (
                      <div key={stage.label}>
                        <div className="flex justify-between text-[13px]">
                          <span className="font-medium text-foreground">{stage.label}</span>
                          <span className="tabular-nums text-muted-foreground">{stage.count} schools · {stage.pct}%</span>
                        </div>
                        <div className="mt-1.5 h-2 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className={cn('h-full rounded-full transition-colors duration-300', stage.accent ? 'bg-primary' : 'bg-slate-400 dark:bg-slate-500')}
                            style={{ width: `${stage.pct}%` }}
                          />
                        </div>
                        {stage.note && (
                          <p className="mt-1 text-xs tabular-nums text-muted-foreground">{stage.note}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base font-medium">LTV to CAC</CardTitle>
                <CardDescription>Unit economics of acquisition spend.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-3">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted-foreground">Marketing spend</span>
                    <span className="font-medium tabular-nums text-foreground">{formatCurrency(marketingSpend)}</span>
                  </div>
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted-foreground">Customer acquisition cost</span>
                    <span className="font-medium tabular-nums text-foreground">{formatCurrency(cac)}</span>
                  </div>
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted-foreground">Estimated LTV</span>
                    <span className="font-medium tabular-nums text-foreground">{formatCurrency(ltv)}</span>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-border pt-3">
                    <span className="text-[13px] text-muted-foreground">LTV to CAC ratio</span>
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-medium tabular-nums text-foreground">{ltvToCacRatio}x</span>
                      {(() => {
                        if (cac === 0) return <Badge variant="outline" className="font-medium">Organic</Badge>;
                        if (ltvToCacRatio >= 3.0) return <Badge variant="outline" className="font-medium text-emerald-700 border-emerald-200 dark:text-emerald-300 dark:border-emerald-900">Healthy</Badge>;
                        if (ltvToCacRatio >= 1.0) return <Badge variant="outline" className="font-medium text-amber-700 border-amber-200 dark:text-amber-300 dark:border-amber-900">Warning</Badge>;
                        return <Badge variant="outline" className="font-medium text-rose-700 border-rose-200 dark:text-rose-300 dark:border-rose-900">Critical</Badge>;
                      })()}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-colors duration-300',
                        cac === 0 ? 'bg-slate-400' :
                        ltvToCacRatio >= 3.0 ? 'bg-emerald-500' :
                        ltvToCacRatio >= 1.0 ? 'bg-amber-500' : 'bg-rose-500'
                      )}
                      style={{ width: `${Math.min(100, cac === 0 ? 100 : (ltvToCacRatio / 6) * 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                    <span>Critical &lt;1x</span>
                    <span>Target 3x</span>
                    <span>Scale 5x+</span>
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-3 text-[13px] leading-relaxed text-muted-foreground">
                  {cac === 0 ? (
                    <p><strong className="font-medium text-foreground">Organic growth.</strong> Marketing spend is zero, so acquisition is effectively free. Growth stays capped until paid channels are tested.</p>
                  ) : ltvToCacRatio >= 3.0 ? (
                    <p><strong className="font-medium text-foreground">Scalable efficiency.</strong> LTV is more than 3x CAC. Paid acquisition is profitable, so increasing budget on converting channels is viable.</p>
                  ) : ltvToCacRatio >= 1.0 ? (
                    <p><strong className="font-medium text-foreground">Low efficiency.</strong> CAC is close to the lifetime value each school returns. Raise prices, reduce churn or target higher-value schools.</p>
                  ) : (
                    <p><strong className="font-medium text-foreground">Critical loss.</strong> Acquisition costs more than the customer returns. Cut low-performing channels and review subscription pricing.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-base font-medium">Pricing and marketing advisor</CardTitle>
                <CardDescription>
                  Analyzes platform metrics, pipeline conversion and the ledger to suggest growth actions.
                </CardDescription>
              </div>
              <Button
                onClick={() => {
                  const schoolsList = registeredSchools.map(s => {
                    const countObj = schoolStudentCounts.find(c => c.school_id === s.id);
                    const sharedSchool = sharedData?.schoolsWithStats?.find((sh: any) => sh.id === s.id);
                    return {
                      name: s.name,
                      plan: s.plan,
                      students: countObj?.student_count || 0,
                      onboarding_status: sharedSchool?.onboarding_status || 'Pending',
                      profile_completion: sharedSchool?.profile_completion || 0,
                      classes_count: sharedSchool?.classes_count || 0,
                      subjects_count: sharedSchool?.subjects_count || 0,
                      active7d: sharedSchool?.sign_ins_7d || 0,
                      active30d: sharedSchool?.sign_ins_30d || 0
                    };
                  });
                  fetchAiInsights({
                    summary: stats?.summary,
                    funnel: funnelCounts,
                    marketingSpend,
                    cac,
                    ltv,
                    ltvToCacRatio,
                    plans: stats?.planDistribution,
                    schools: schoolsList,
                    fixedExpenses,
                    travelExpenses: travelSpendThisMonth
                  });
                }}
                disabled={loadingAi || loading}
                size="sm"
                className="shrink-0 self-start sm:self-center"
              >
                {loadingAi ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating
                  </>
                ) : (
                  'Generate insights'
                )}
              </Button>
            </CardHeader>
            <CardContent>
              {aiInsights ? (
                <div className="max-h-[450px] overflow-y-auto rounded-lg border border-border bg-muted/30 p-5 scrollbar-thin">
                  {renderMarkdown(aiInsights)}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border py-10 text-center">
                  <p className="text-sm text-muted-foreground">No insights generated yet</p>
                  <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Generate an analysis to get recommendations from your live financial and pipeline data.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {capacityWarnings.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  Plan capacity alerts
                </CardTitle>
                <CardDescription>Schools approaching or over their plan's student capacity.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border">
                  {capacityWarnings.map((warning, index) => (
                    <div key={index} className="flex flex-col justify-between gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                      <div>
                        <h4 className="text-[13px] font-medium text-foreground">{warning.schoolName}</h4>
                        <p className="text-xs text-muted-foreground">Plan {warning.planName}</p>
                      </div>
                      <div className="w-full sm:w-56">
                        <div className="flex justify-between text-xs tabular-nums">
                          <span className="text-amber-600 dark:text-amber-400">{warning.studentCount} / {warning.limit} students</span>
                          <span className="text-muted-foreground">{warning.utilization}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-500 transition-colors duration-300"
                            style={{ width: `${Math.min(100, warning.utilization)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Growth simulator</CardTitle>
              <CardDescription>Adjust pricing, conversion and marketing spend to preview outcomes.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="price-sim" className="text-[13px] font-medium text-muted-foreground">Subscription price</Label>
                    <span className="text-[13px] font-medium tabular-nums text-foreground">{simPriceChange >= 0 ? `+${simPriceChange}` : simPriceChange}%</span>
                  </div>
                  <input
                    id="price-sim"
                    type="range"
                    min="-50"
                    max="100"
                    value={simPriceChange}
                    onChange={(e) => setSimPriceChange(Number(e.target.value))}
                    className="w-full h-1.5 cursor-pointer appearance-none rounded-lg bg-muted accent-primary"
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Changes fees across all plans. Affects ARPU and lifetime value.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="conv-sim" className="text-[13px] font-medium text-muted-foreground">Funnel conversion</Label>
                    <span className="text-[13px] font-medium tabular-nums text-foreground">{simConversionChange >= 0 ? `+${simConversionChange}` : simConversionChange}%</span>
                  </div>
                  <input
                    id="conv-sim"
                    type="range"
                    min="-50"
                    max="100"
                    value={simConversionChange}
                    onChange={(e) => setSimConversionChange(Number(e.target.value))}
                    className="w-full h-1.5 cursor-pointer appearance-none rounded-lg bg-muted accent-primary"
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Improves outreach or demo success. Affects win rate and customer count.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="marketing-sim" className="text-[13px] font-medium text-muted-foreground">Marketing budget</Label>
                    <span className="text-[13px] font-medium tabular-nums text-foreground">{simMarketingChange >= 0 ? `+${simMarketingChange}` : simMarketingChange}%</span>
                  </div>
                  <input
                    id="marketing-sim"
                    type="range"
                    min="-100"
                    max="200"
                    value={simMarketingChange}
                    onChange={(e) => setSimMarketingChange(Number(e.target.value))}
                    className="w-full h-1.5 cursor-pointer appearance-none rounded-lg bg-muted accent-primary"
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Adjusts marketing and advertising spend. Affects cost basis and CAC.
                  </p>
                </div>
              </div>

              {(() => {
                const simulatedArpu = arpu * (1 + simPriceChange / 100);
                const simulatedSpend = marketingSpend * (1 + simMarketingChange / 100);
                const simulatedWinRate = Math.min(100, winRate * (1 + simConversionChange / 100));

                const simulatedCustomers = totalProspects > 0 ? Math.round(totalProspects * (simulatedWinRate / 100)) : (stats?.summary.activeSubscriptions || 0);
                const simulatedCac = simulatedCustomers > 0 ? Math.round(simulatedSpend / simulatedCustomers) : 0;

                const simulatedLtv = churnRate > 0 ? Math.round(simulatedArpu / churnRate) : Math.round(simulatedArpu * 36);
                const simulatedRatio = simulatedCac > 0 ? Number((simulatedLtv / simulatedCac).toFixed(1)) : 0;

                const winRateDiff = simulatedWinRate - winRate;
                const cacDiff = simulatedCac - cac;
                const ltvDiff = simulatedLtv - ltv;

                return (
                  <div className="rounded-lg border border-border bg-muted/40 p-5">
                    <h4 className="text-[13px] font-medium text-foreground">Projected outcomes</h4>
                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                      <div>
                        <p className="text-xs text-muted-foreground">Projected win rate</p>
                        <p className="mt-1 text-xl font-medium tabular-nums text-foreground">{simulatedWinRate.toFixed(0)}%</p>
                        {winRateDiff !== 0 && (
                          <p className={cn('mt-1 text-xs tabular-nums', winRateDiff > 0 ? 'text-emerald-600' : 'text-rose-600')}>
                            {winRateDiff > 0 ? `+${winRateDiff.toFixed(0)}%` : `${winRateDiff.toFixed(0)}%`} vs current
                          </p>
                        )}
                      </div>

                      <div>
                        <p className="text-xs text-muted-foreground">Projected CAC</p>
                        <p className="mt-1 text-xl font-medium tabular-nums text-foreground">{formatCurrency(simulatedCac)}</p>
                        {cacDiff !== 0 && (
                          <p className={cn('mt-1 text-xs tabular-nums', cacDiff < 0 ? 'text-emerald-600' : 'text-rose-600')}>
                            {cacDiff > 0 ? `+${formatCurrency(cacDiff)}` : `${formatCurrency(cacDiff)}`} vs current
                          </p>
                        )}
                      </div>

                      <div>
                        <p className="text-xs text-muted-foreground">Projected LTV</p>
                        <p className="mt-1 text-xl font-medium tabular-nums text-foreground">{formatCurrency(simulatedLtv)}</p>
                        {ltvDiff !== 0 && (
                          <p className={cn('mt-1 text-xs tabular-nums', ltvDiff > 0 ? 'text-emerald-600' : 'text-rose-600')}>
                            {ltvDiff > 0 ? `+${formatCurrency(ltvDiff)}` : `${formatCurrency(ltvDiff)}`} vs current
                          </p>
                        )}
                      </div>

                      <div>
                        <p className="text-xs text-muted-foreground">Projected LTV to CAC</p>
                        <div className="mt-1 flex items-center gap-2">
                          <p className="text-xl font-medium tabular-nums text-foreground">
                            {simulatedCac > 0 ? `${simulatedRatio}x` : 'N/A'}
                          </p>
                          {simulatedCac > 0 && (
                            <Badge
                              variant="outline"
                              className={cn(
                                'font-medium',
                                simulatedRatio >= 3.0 ? 'text-emerald-700 border-emerald-200 dark:text-emerald-300 dark:border-emerald-900' :
                                simulatedRatio >= 1.0 ? 'text-amber-700 border-amber-200 dark:text-amber-300 dark:border-amber-900' :
                                'text-rose-700 border-rose-200 dark:text-rose-300 dark:border-rose-900'
                              )}
                            >
                              {simulatedRatio >= 3.0 ? 'Healthy' : simulatedRatio >= 1.0 ? 'Warning' : 'Critical'}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">Target 3x or higher</p>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Plan Details Dialog */}
      <Dialog open={isPlanModalOpen} onOpenChange={setIsPlanModalOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>{selectedPlan ? 'Edit pricing plan' : 'Create pricing plan'}</DialogTitle>
            <DialogDescription>
              Pricing parameters governing billing and capacity limits.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSavePlan}>
            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="plan_name">Plan name</Label>
                <Input
                  id="plan_name"
                  value={planForm.name}
                  onChange={(e) => setPlanForm(prev => ({ ...prev, name: e.target.value }))}
                  required
                  placeholder="e.g. Premium plan"
                  disabled={!!selectedPlan}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="plan_description">Description</Label>
                <Input
                  id="plan_description"
                  value={planForm.description}
                  onChange={(e) => setPlanForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Essential features for standard schools"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="plan_price">
                    {planForm.billing_cycle === 'monthly' && 'Monthly price'}
                    {planForm.billing_cycle === 'termly' && 'Price per term'}
                    {planForm.billing_cycle === 'yearly' && 'Price per year'}
                    {planForm.billing_cycle === 'custom' && 'Price per period'}
                  </Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs font-medium text-muted-foreground">K</span>
                    <Input
                      id="plan_price"
                      type="number"
                      value={planForm.price}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, price: Number(e.target.value) }))}
                      required
                      className="pl-7"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="plan_cycle">Billing cycle</Label>
                  <Select
                    value={planForm.billing_cycle}
                    onValueChange={(val) => {
                      let durVal = planForm.duration_value;
                      let durUnit = planForm.duration_unit;
                      if (val === 'monthly') {
                        durVal = 1;
                        durUnit = 'months';
                      } else if (val === 'termly') {
                        durVal = 4;
                        durUnit = 'months';
                      } else if (val === 'yearly') {
                        durVal = 12;
                        durUnit = 'months';
                      }
                      setPlanForm(prev => ({
                        ...prev,
                        billing_cycle: val,
                        duration_value: durVal,
                        duration_unit: durUnit as any
                      }));
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select cycle" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="termly">Termly</SelectItem>
                      <SelectItem value="yearly">Yearly</SelectItem>
                      <SelectItem value="custom">Custom duration</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {planForm.billing_cycle === 'custom' && (
                <div className="grid grid-cols-2 gap-4 rounded-lg border border-border bg-muted/50 p-3">
                  <div className="space-y-1.5">
                    <Label className="font-medium text-foreground">Duration value</Label>
                    <Input
                      type="number"
                      min="1"
                      value={planForm.duration_value}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, duration_value: Number(e.target.value) || 1 }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="font-medium text-foreground">Duration unit</Label>
                    <Select
                      value={planForm.duration_unit}
                      onValueChange={(val: any) => setPlanForm(prev => ({ ...prev, duration_unit: val }))}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Unit" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="months">Months</SelectItem>
                        <SelectItem value="days">Days</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="plan_min_students">Min students</Label>
                  <Input
                    id="plan_min_students"
                    type="number"
                    value={planForm.min_students}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, min_students: Number(e.target.value) }))}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="plan_max_students">Max students</Label>
                  <Input
                    id="plan_max_students"
                    type="number"
                    value={planForm.max_students}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, max_students: e.target.value }))}
                    placeholder="Blank for unlimited"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border pt-4">
                <div className="space-y-0.5">
                  <Label className="text-sm font-medium">Active status</Label>
                  <p className="text-xs text-muted-foreground">Allow schools to select or redeem this tier.</p>
                </div>
                <Switch
                  checked={planForm.is_active}
                  onCheckedChange={(checked) => setPlanForm(prev => ({ ...prev, is_active: checked }))}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsPlanModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={savingPlan}>
                {savingPlan ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving
                  </>
                ) : (
                  'Save plan'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Transaction Dialog */}
      <Dialog open={isTxModalOpen} onOpenChange={setIsTxModalOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Record transaction</DialogTitle>
            <DialogDescription>
              Add a platform-level operating income or expense entry.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTransaction}>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="tx_type">Type</Label>
                  <select
                    id="tx_type"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    value={txForm.type}
                    onChange={(e) => setTxForm(prev => ({ ...prev, type: e.target.value as 'income' | 'expense' }))}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tx_date">Date</Label>
                  <Input
                    id="tx_date"
                    type="date"
                    value={txForm.date}
                    onChange={(e) => setTxForm(prev => ({ ...prev, date: e.target.value }))}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tx_category">Category</Label>
                {txForm.type === 'expense' ? (
                  <select
                    id="tx_category"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    value={txForm.category}
                    onChange={(e) => setTxForm(prev => ({ ...prev, category: e.target.value }))}
                  >
                    <option value="Server Hosting">Server Hosting</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Software Licenses">Software Licenses</option>
                    <option value="Salaries &amp; Wages">Salaries &amp; Wages</option>
                    <option value="Office Supplies">Office Supplies</option>
                    <option value="Utilities">Utilities</option>
                    <option value="Other">Other</option>
                  </select>
                ) : (
                  <select
                    id="tx_category"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    value={txForm.category}
                    onChange={(e) => setTxForm(prev => ({ ...prev, category: e.target.value }))}
                  >
                    <option value="Setup Assistance">Setup Assistance</option>
                    <option value="Consulting">Consulting</option>
                    <option value="Offline License Payment">Offline License Payment</option>
                    <option value="Other">Other</option>
                  </select>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="tx_amount">Amount</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs font-medium text-muted-foreground">K</span>
                    <Input
                      id="tx_amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={txForm.amount}
                      onChange={(e) => setTxForm(prev => ({ ...prev, amount: Number(e.target.value) }))}
                      required
                      className="pl-7"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tx_currency">Currency</Label>
                  <Input
                    id="tx_currency"
                    value={txForm.currency}
                    required
                    disabled
                    className="bg-muted/50 text-muted-foreground"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tx_desc">Description</Label>
                <Input
                  id="tx_desc"
                  value={txForm.description}
                  onChange={(e) => setTxForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Details of the payment"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsTxModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={savingTx}>
                {savingTx ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Recording
                  </>
                ) : (
                  'Record transaction'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Export Report Dialog */}
      <Dialog open={isExportModalOpen} onOpenChange={setIsExportModalOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Export financial report</DialogTitle>
            <DialogDescription>
              Choose a period or custom date range for the MUCHI financial PDF report.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="export_period">Report period</Label>
              <select
                id="export_period"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                value={exportPeriod}
                onChange={(e) => setExportPeriod(e.target.value as any)}
              >
                <option value="all">All time</option>
                <option value="30days">Last 30 days</option>
                <option value="thisMonth">This month</option>
                <option value="lastMonth">Last month</option>
                <option value="thisYear">This year</option>
                <option value="custom">Custom date range</option>
              </select>
            </div>

            {exportPeriod === 'custom' && (
              <div className="grid grid-cols-2 gap-4 rounded-lg border border-border bg-muted/50 p-3">
                <div className="space-y-1.5">
                  <Label htmlFor="export_start_date" className="font-medium text-foreground">Start date</Label>
                  <Input
                    id="export_start_date"
                    type="date"
                    value={exportStartDate}
                    onChange={(e) => setExportStartDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="export_end_date" className="font-medium text-foreground">End date</Label>
                  <Input
                    id="export_end_date"
                    type="date"
                    value={exportEndDate}
                    onChange={(e) => setExportEndDate(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsExportModalOpen(false)}>Cancel</Button>
            <Button onClick={handleExportPDF}>
              <FileText className="h-4 w-4" />
              Generate PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
