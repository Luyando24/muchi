import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { 
  LayoutDashboard, 
  Server, 
  Shield, 
  Database, 
  Activity, 
  Settings, 
  LogOut, 
  Menu, 
  X, 
  Bell, 
  Building, 
  Users, 
  AlertTriangle, 
  CheckCircle, 
  Globe, 
  HardDrive,
  Cpu,
  Search,
  MoreVertical,
  Plus,
  Lock,
  RefreshCw,
  Download,
  Trash2,
  Edit,
  Terminal,
  Save,
  Clock,
  Zap
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import ThemeToggle from '@/components/navigation/ThemeToggle';
import SchoolManagement from '@/components/admin/SchoolManagement';
import UserManagement from '@/components/admin/UserManagement';
import InfrastructureSettings from '@/components/admin/InfrastructureSettings';
import GlobalSettings from '@/components/admin/GlobalSettings';
import SystemDashboard from '@/components/admin/SystemDashboard';
import SystemAdminNavbar from '@/components/admin/SystemAdminNavbar';
import GovernmentPortal from '@/pages/GovernmentPortal';
import { useToast } from "@/components/ui/use-toast";
import { Loader2, Wrench, DollarSign, UserPlus, Sparkles, MessageSquare } from 'lucide-react';
import BusinessFinances from '@/components/admin/BusinessFinances';
import ProspectsManagement from '@/components/admin/ProspectsManagement';
import AdvisorChat from '@/components/admin/AdvisorChat';
import FloatingAdvisorChat from '@/components/admin/FloatingAdvisorChat';
import ActiveCalculationModal from '@/components/school-admin/ActiveCalculationModal';

// Mock data for System Admin Portal
const databaseBackups: any[] = [];

const securityLogs: any[] = [];

const systemLogs: any[] = [];

interface SystemSchoolPrecomputeProgress {
  schoolId: string;
  schoolName: string;
  totalClasses: number;
  calculatedClasses: number;
  remainingClasses: number;
  calculationProgressPercentage: number;
  totalPdfs: number;
  builtPdfs: number;
  remainingPdfs: number;
  pdfProgressPercentage: number;
  isCalculationCompleted: boolean;
  isPdfCompleted: boolean;
  isQueued: boolean;
}

interface SystemPrecomputeSummary {
  tableReady: boolean;
  progressReady: boolean;
  cachedReportCardCount: number;
  totalSchools: number;
  schoolsWithResults: number;
  schoolsCalculationComplete: number;
  schoolsPdfComplete: number;
  schoolsFullyComplete: number;
  totalClasses: number;
  calculatedClasses: number;
  remainingClasses: number;
  calculationProgressPercentage: number;
  totalPdfs: number;
  builtPdfs: number;
  remainingPdfs: number;
  pdfProgressPercentage: number;
  schools: SystemSchoolPrecomputeProgress[];
  isCalculating: boolean;
  currentSchoolId: string | null;
  currentSchoolName: string | null;
  currentClassLabel: string | null;
  queuedSchoolsCount: number;
  generatedAt: string;
  isStale?: boolean;
  lastRefreshAttemptAt?: string;
  error?: string;
}

export default function SystemAdminPortal() {
  const queryTab = new URLSearchParams(window.location.search).get('tab');
  const [activeTab, setActiveTab] = useState(queryTab || "dashboard");

  React.useEffect(() => {
    const qTab = new URLSearchParams(window.location.search).get('tab');
    if (qTab && qTab !== activeTab) {
      setActiveTab(qTab);
    }
  }, [window.location.search]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isFixingEnrollments, setIsFixingEnrollments] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);

  const fetchDashboardData = async () => {
    try {
      setLoadingDashboard(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch('/api/admin/dashboard', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch dashboard data: ${response.status}`);
      }

      const data = await response.json();
      setDashboardData(data);
    } catch (error) {
      console.error('Error fetching dashboard data in portal:', error);
    } finally {
      setLoadingDashboard(false);
    }
  };

  React.useEffect(() => {
    fetchDashboardData();
  }, []);

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      navigate('/login');
    } catch (error) {
      console.error('Error logging out:', error);
      navigate('/login');
    }
  };

  const handleFixEnrollments = async () => {
    setIsFixingEnrollments(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No active session");

      const response = await fetch('/api/admin/system/fix-class-enrollments', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        }
      });

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.message || "Failed to fix enrollments");
      }

      toast({
        title: "Maintenance Complete",
        description: `Successfully resolved ${result.fixedCount} student enrollment mismatches.`,
      });
    } catch (error: any) {
      console.error("Fix enrollments error:", error);
      toast({
        title: "Maintenance Failed",
        description: error.message || "An error occurred during the maintenance task.",
        variant: "destructive"
      });
    } finally {
      setIsFixingEnrollments(false);
    }
  };

  const [isTriggeringPrecompute, setIsTriggeringPrecompute] = useState(false);
  const [isLoadingPrecomputeSummary, setIsLoadingPrecomputeSummary] = useState(false);
  const [precomputeSummary, setPrecomputeSummary] = useState<SystemPrecomputeSummary | null>(null);
  const [precomputeRefreshError, setPrecomputeRefreshError] = useState<string | null>(null);
  const [isActiveCalculationModalOpen, setIsActiveCalculationModalOpen] = useState(false);
  const precomputeSummaryRequestInFlight = React.useRef(false);
  const lastValidPrecomputeSummary = React.useRef<SystemPrecomputeSummary | null>(null);

  const fetchPrecomputeSummary = async () => {
    if (precomputeSummaryRequestInFlight.current) return;

    precomputeSummaryRequestInFlight.current = true;
    const controller = new AbortController();
    const requestTimeout = window.setTimeout(() => controller.abort(), 30_000);
    try {
      setIsLoadingPrecomputeSummary(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch('/api/admin/system/report-card-precompute-status', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        },
        signal: controller.signal,
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || `Unable to refresh progress (${res.status})`);
      }
      if (!data) {
        throw new Error('Unable to read the progress response.');
      }

      if (data.progressReady) {
        const nextSummary = data as SystemPrecomputeSummary;
        setPrecomputeSummary(nextSummary);
        lastValidPrecomputeSummary.current = nextSummary;
        setPrecomputeRefreshError(nextSummary.isStale ? nextSummary.error || 'Progress refresh was delayed.' : null);
      } else if (lastValidPrecomputeSummary.current) {
        const errorMessage = data.error || 'Unable to refresh system-wide progress.';
        setPrecomputeSummary({
          ...lastValidPrecomputeSummary.current,
          isStale: true,
          error: errorMessage,
          lastRefreshAttemptAt: new Date().toISOString(),
        });
        setPrecomputeRefreshError(errorMessage);
      } else {
        setPrecomputeSummary(data);
        setPrecomputeRefreshError(data.error || 'Unable to load system-wide progress.');
      }
    } catch (err: any) {
      console.error('Error fetching precompute summary:', err);
      setPrecomputeRefreshError(
        err?.name === 'AbortError'
          ? 'The progress refresh timed out. Retrying shortly.'
          : err?.message || 'Unable to refresh system-wide progress.',
      );
    } finally {
      window.clearTimeout(requestTimeout);
      precomputeSummaryRequestInFlight.current = false;
      setIsLoadingPrecomputeSummary(false);
    }
  };

  const handleTriggerPrecompute = async () => {
    setIsTriggeringPrecompute(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No active session");

      const response = await fetch('/api/admin/system/trigger-report-card-precompute', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        }
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || "Failed to trigger background calculation");
      }

      toast({
        title: "Report Card Pre-computation Started",
        description: `Enqueued ${result.totalSchools} schools for background report card generation.`,
      });

      fetchPrecomputeSummary();
    } catch (error: any) {
      console.error("Trigger precompute error:", error);
      toast({
        title: "Failed to Start Calculation",
        description: error.message || "An error occurred while triggering background computation.",
        variant: "destructive"
      });
    } finally {
      setIsTriggeringPrecompute(false);
    }
  };

  React.useEffect(() => {
    if (activeTab !== 'database') return;

    let cancelled = false;
    let refreshTimer: number | undefined;

    const poll = async () => {
      await fetchPrecomputeSummary();
      if (!cancelled) {
        refreshTimer = window.setTimeout(poll, 15_000);
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [activeTab]);

  const sidebarItems = [

    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "schools", label: "Schools management", icon: Building },
    { id: "prospects", label: "Prospects & CRM", icon: UserPlus },
    { id: "finances", label: "Business finances", icon: DollarSign },
    { id: "business-advisor", label: "Business advisor", icon: MessageSquare },
    { id: "users", label: "User directory", icon: Users },
    { id: "infrastructure", label: "Infrastructure", icon: Server },
    { id: "settings", label: "Global settings", icon: Settings },
    { id: "security", label: "Security & access", icon: Shield },
    { id: "database", label: "Database", icon: Database },
    { id: "logs", label: "System logs", icon: Activity }
  ];

  return (
    <div className="min-h-screen bg-muted/30">
      <SystemAdminNavbar 
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onLogout={handleLogout}
      />

      <div className="flex">
        {/* Sidebar */}
        <aside className={`${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#0f0f10] text-[#a1a1a6] transition-transform duration-300 ease-in-out`}>
          <div className="flex flex-col h-full pt-16 lg:pt-0">
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-sm text-left transition-colors ${
                      isActive
                        ? 'bg-[#232325] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-[#a1a1a6] hover:bg-white/[0.04] hover:text-[#ededed]'
                    }`}
                    onClick={() => {
                      if (item.id === 'business-advisor') {
                        const isSubdomain = window.location.hostname.startsWith('system.');
                        const path = isSubdomain ? '/business-advisor' : '/system-admin/business-advisor';
                        const url = `${window.location.origin}${path}`;
                        window.open(url, '_blank');
                      } else {
                        setActiveTab(item.id);
                      }
                      setIsSidebarOpen(false);
                    }}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-400' : 'text-[#85858b]'}`} strokeWidth={1.5} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/[0.08]">
              <p className="text-[11px] text-[#63636a]">MUCHI platform console</p>
            </div>
          </div>
        </aside>

        {/* Overlay for mobile */}
        {isSidebarOpen && (
          <div 
            className="fixed inset-0 bg-black bg-opacity-50 z-30 lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* Main Content */}
        <main className="flex-1 px-6 py-6 lg:px-8 overflow-y-auto h-[calc(100vh-64px)] pb-24 lg:pb-8">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            {/* Dashboard Tab */}
            <TabsContent value="dashboard" className="space-y-6">
              <SystemDashboard 
                onNavigate={setActiveTab} 
                sharedData={dashboardData} 
                loadingShared={loadingDashboard} 
                onRefreshShared={fetchDashboardData} 
              />
            </TabsContent>

            {/* Global Settings Tab */}
            <TabsContent value="settings" className="space-y-6">
              <GlobalSettings />
            </TabsContent>

            {/* Schools Tab */}
            <TabsContent value="schools" className="space-y-6">
              <SchoolManagement sharedData={dashboardData} />
            </TabsContent>

            {/* Prospects Tab */}
            <TabsContent value="prospects" className="space-y-6">
              <ProspectsManagement />
            </TabsContent>

            {/* Finances Tab */}
            <TabsContent value="finances" className="space-y-6">
              <BusinessFinances sharedData={dashboardData} />
            </TabsContent>

            {/* Business Advisor Tab */}
            <TabsContent value="business-advisor" className="space-y-6">
              <AdvisorChat sharedData={dashboardData} isLoading={loadingDashboard} />
            </TabsContent>

            {/* Users Tab */}
            <TabsContent value="users" className="space-y-6">
              <UserManagement />
            </TabsContent>

            {/* Infrastructure Tab */}
            <TabsContent value="infrastructure" className="space-y-6">
              <InfrastructureSettings />
            </TabsContent>

            {/* Security Tab */}
            <TabsContent value="security" className="space-y-6">
              <div>
                <h2 className="text-[28px] font-medium leading-tight text-slate-900 dark:text-white">Security & access</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Audit log and access controls for the platform.</p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 max-w-xl">
                <Card>
                  <CardContent className="p-5">
                    <p className="text-[13px] text-muted-foreground">Online users (15 min)</p>
                    <p className="mt-1 text-[28px] font-medium leading-none tabular-nums text-foreground">
                      {dashboardData?.stats?.onlineUsers ?? '--'}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-[13px] text-muted-foreground">Registered accounts</p>
                    <p className="mt-1 text-[28px] font-medium leading-none tabular-nums text-foreground">
                      {dashboardData?.stats?.activeUsers != null ? dashboardData.stats.activeUsers.toLocaleString() : '--'}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">Security audit log</CardTitle>
                  <CardDescription>Recent security-related events and alerts</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Event</TableHead>
                        <TableHead>User / Source</TableHead>
                        <TableHead>IP address</TableHead>
                        <TableHead>Time</TableHead>
                        <TableHead>Severity</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {securityLogs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">
                            No security events recorded
                          </TableCell>
                        </TableRow>
                      ) : securityLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="font-medium">{log.event}</TableCell>
                          <TableCell>{log.user}</TableCell>
                          <TableCell className="font-mono text-xs">{log.ip}</TableCell>
                          <TableCell className="tabular-nums">{log.time}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{log.severity}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm">
                              Details
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Database Tab */}
            <TabsContent value="database" className="space-y-6">
              <div>
                <h2 className="text-[28px] font-medium leading-tight text-slate-900 dark:text-white">Database</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Report card cache, maintenance tools and backups.</p>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-medium">Recent backups</CardTitle>
                  <CardDescription>History of automated and manual backups</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Backup ID</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Size</TableHead>
                        <TableHead>Date & Time</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {databaseBackups.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">
                            No backups recorded
                          </TableCell>
                        </TableRow>
                      ) : databaseBackups.map((backup) => (
                        <TableRow key={backup.id}>
                          <TableCell className="font-mono text-xs">{backup.id}</TableCell>
                          <TableCell>{backup.name}</TableCell>
                          <TableCell>{backup.size}</TableCell>
                          <TableCell>{backup.date}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={
                              backup.status === 'Success' ? 'bg-green-50 text-green-700 border-green-200' :
                              'bg-yellow-50 text-yellow-700 border-yellow-200'
                            }>
                              {backup.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button variant="ghost" size="sm">
                                <Download className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="sm">
                                <RefreshCw className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium">
                    <Wrench className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                    Data maintenance & repairs
                  </CardTitle>
                  <CardDescription>Run system-wide diagnostic and repair tools</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg bg-muted/40">
                    <div>
                      <h4 className="text-sm font-medium text-slate-900 dark:text-white">Fix mismatched class enrollments</h4>
                      <p className="text-sm text-muted-foreground mt-1 max-w-xl">
                        Scans all students across all schools and repairs missing or incorrect class enrollments caused by spacing/case differences in bulk Excel uploads (e.g., matching "FORM 1T3" to "FORM 1 T3").
                      </p>
                    </div>
                    <Button 
                      onClick={handleFixEnrollments} 
                      disabled={isFixingEnrollments}
                      className="shrink-0"
                    >
                      {isFixingEnrollments ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Running...
                        </>
                      ) : (
                        "Run Diagnostic & Fix"
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base font-medium">
                        <Zap className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                        Report card calculation & cache
                      </CardTitle>
                      <CardDescription>
                        Pre-calculates student report cards, subject scores, and class rankings in the background for near-instant printing.
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={() => setIsActiveCalculationModalOpen(true)}
                      >
                        <Activity className="h-4 w-4 mr-1.5" strokeWidth={1.5} />
                        Review live progress
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={fetchPrecomputeSummary}
                        disabled={isLoadingPrecomputeSummary}
                      >
                        <RefreshCw className={`h-4 w-4 mr-1 ${isLoadingPrecomputeSummary ? 'animate-spin' : ''}`} />
                        Refresh
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Status Banner */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 rounded-lg bg-muted/40 border border-border">
                      <div className="text-[13px] text-muted-foreground">Database table</div>
                      <div className="mt-1 flex items-center gap-2">
                        {precomputeSummary?.tableReady ? (
                          <>
                            <CheckCircle className="h-4 w-4 text-emerald-500" strokeWidth={1.5} />
                            <span className="font-medium text-slate-900 dark:text-white">report_card_cache ready</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-4 w-4 text-amber-500" strokeWidth={1.5} />
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              {precomputeSummary?.error ? 'Status unavailable' : 'Migration pending'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {precomputeSummary?.tableReady
                          ? 'Table connected & active'
                          : precomputeSummary?.error
                          ? 'Could not verify the Supabase table'
                          : 'Run SQL migration in Supabase'}
                      </p>
                    </div>

                    <div className="p-4 rounded-lg bg-muted/40 border border-border">
                      <div className="text-[13px] text-muted-foreground">Cached report cards</div>
                      <div className="mt-1 text-[28px] font-medium leading-none tabular-nums text-foreground">
                        {precomputeSummary?.progressReady
                          ? precomputeSummary.cachedReportCardCount.toLocaleString()
                          : '...'}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Across {precomputeSummary?.progressReady ? precomputeSummary.totalSchools : '...'} registered schools
                      </p>
                    </div>

                    <div className="p-4 rounded-lg bg-muted/40 border border-border">
                      <div className="text-[13px] text-muted-foreground">Calculation worker</div>
                      <div className="mt-1 flex items-center gap-2">
                        {!precomputeSummary?.progressReady ? (
                          <>
                            <AlertTriangle className="h-4 w-4 text-amber-500" strokeWidth={1.5} />
                            <span className="font-medium text-amber-600 dark:text-amber-400">Status unavailable</span>
                          </>
                        ) : precomputeSummary.isStale ? (
                          <>
                            <AlertTriangle className="h-4 w-4 text-amber-500" strokeWidth={1.5} />
                            <span className="font-medium text-amber-600 dark:text-amber-400">Showing cached status</span>
                          </>
                        ) : precomputeSummary.isCalculating ? (
                          <>
                            <Loader2 className="h-4 w-4 text-amber-500 animate-spin" />
                            <span className="font-medium text-amber-600 dark:text-amber-400">Calculating...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle className="h-4 w-4 text-emerald-500" strokeWidth={1.5} />
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {precomputeSummary && precomputeSummary.cachedReportCardCount > 0 ? 'Up to date' : 'Idle'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        {precomputeSummary?.isCalculating 
                          ? `${precomputeSummary.currentSchoolName || 'School'}: ${precomputeSummary.currentClassLabel || ''}`
                          : !precomputeSummary?.progressReady
                          ? 'Waiting for a successful status check'
                          : (precomputeSummary.queuedSchoolsCount ? `${precomputeSummary.queuedSchoolsCount} schools queued` : 'Waiting for trigger or new grades')}
                      </p>
                    </div>
                  </div>

                  {/* System-wide progress */}
                  <div className="border-y border-border py-5 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Activity className={`h-4 w-4 ${precomputeSummary?.isCalculating ? 'text-primary' : 'text-muted-foreground'}`} strokeWidth={1.5} />
                          <h4 className="text-sm font-medium text-slate-900 dark:text-white">Results calculation progress across all schools</h4>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {precomputeSummary?.progressReady
                            ? `${precomputeSummary.schoolsWithResults} schools have submitted results`
                            : 'Progress temporarily unavailable'}
                        </p>
                      </div>
                      <div className="md:text-right">
                        <div className="text-[28px] font-medium leading-none tabular-nums text-foreground">
                          {precomputeSummary?.progressReady
                            ? `${precomputeSummary.calculationProgressPercentage}%`
                            : '--'}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {precomputeSummary?.progressReady
                            ? `${precomputeSummary.calculatedClasses} of ${precomputeSummary.totalClasses} classes calculated`
                            : 'Progress temporarily unavailable'}
                        </p>
                      </div>
                    </div>

                    <Progress
                      value={precomputeSummary?.progressReady ? precomputeSummary.calculationProgressPercentage : 0}
                      className="h-2.5 bg-slate-200 dark:bg-slate-700 [&>div]:bg-primary"
                      aria-label="System-wide results calculation progress"
                    />

                    {precomputeSummary?.error && !precomputeSummary.progressReady && (
                      <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{precomputeSummary.error}</span>
                      </div>
                    )}

                    {precomputeSummary?.progressReady && precomputeRefreshError && (
                      <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>Showing the last successful progress snapshot. {precomputeRefreshError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground">Schools calculated</p>
                        <p className="font-medium tabular-nums text-slate-900 dark:text-white">
                          {precomputeSummary?.progressReady
                            ? `${precomputeSummary.schoolsCalculationComplete} / ${precomputeSummary.schoolsWithResults}`
                            : '--'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Classes remaining</p>
                        <p className="font-medium tabular-nums text-slate-900 dark:text-white">
                          {precomputeSummary?.progressReady ? precomputeSummary.remainingClasses : '--'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">PDFs ready</p>
                        <p className="font-medium tabular-nums text-slate-900 dark:text-white">
                          {precomputeSummary?.progressReady
                            ? `${precomputeSummary.builtPdfs} / ${precomputeSummary.totalPdfs}`
                            : '--'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">PDF progress</p>
                        <p className="font-medium tabular-nums text-slate-900 dark:text-white">
                          {precomputeSummary?.progressReady ? `${precomputeSummary.pdfProgressPercentage}%` : '--'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Per-school progress */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <h4 className="text-sm font-medium text-slate-900 dark:text-white">School progress</h4>
                      {precomputeSummary?.generatedAt && (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Updated {new Date(precomputeSummary.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </p>
                      )}
                    </div>

                    <div className="border border-border rounded-lg overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/40">
                            <TableHead className="min-w-48">School</TableHead>
                            <TableHead className="min-w-56">Class calculations</TableHead>
                            <TableHead className="min-w-44">Stored PDFs</TableHead>
                            <TableHead className="text-right">Status</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {!precomputeSummary?.schools?.length ? (
                            <TableRow>
                              <TableCell colSpan={4} className="h-24 text-center text-sm text-muted-foreground">
                                {isLoadingPrecomputeSummary
                                  ? 'Loading school progress...'
                                  : precomputeSummary?.progressReady
                                  ? 'No schools found'
                                  : 'School progress is temporarily unavailable'}
                              </TableCell>
                            </TableRow>
                          ) : precomputeSummary.schools.map((school) => {
                            const hasResults = school.totalClasses > 0;
                            const isActive = precomputeSummary.currentSchoolId === school.schoolId;
                            const isFullyComplete = school.isCalculationCompleted && school.isPdfCompleted;
                            const status = !hasResults
                              ? { label: 'No results', className: 'bg-muted text-muted-foreground border-border' }
                              : isActive
                              ? { label: 'Calculating', className: 'bg-primary/10 text-primary border-primary/20' }
                              : isFullyComplete
                              ? { label: 'Complete', className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900' }
                              : school.isCalculationCompleted
                              ? { label: 'Building PDFs', className: 'bg-muted text-muted-foreground border-border' }
                              : school.isQueued
                              ? { label: 'Queued', className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900' }
                              : { label: 'Pending', className: 'bg-muted text-muted-foreground border-border' };

                            return (
                              <TableRow key={school.schoolId}>
                                <TableCell>
                                  <div className="flex items-center gap-2">
                                    <Building className="h-4 w-4 text-slate-400 shrink-0" />
                                    <span className="font-semibold text-slate-900 dark:text-white">{school.schoolName}</span>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  {hasResults ? (
                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between gap-3 text-xs">
                                        <span className="text-muted-foreground tabular-nums">{school.calculatedClasses} / {school.totalClasses} classes</span>
                                        <span className="font-medium tabular-nums text-slate-700 dark:text-slate-300">{school.calculationProgressPercentage}%</span>
                                      </div>
                                      <Progress
                                        value={school.calculationProgressPercentage}
                                        className="h-1.5 bg-slate-200 dark:bg-slate-700 [&>div]:bg-primary"
                                        aria-label={`${school.schoolName} calculation progress`}
                                      />
                                    </div>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">No submitted classes</span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  {hasResults ? (
                                    <div className="tabular-nums">
                                      <span className="font-medium text-slate-800 dark:text-slate-200">{school.builtPdfs} / {school.totalPdfs}</span>
                                      <span className="text-xs text-muted-foreground ml-1.5">({school.pdfProgressPercentage}%)</span>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">Not applicable</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Badge variant="outline" className={`whitespace-nowrap ${status.className}`}>
                                    {isActive && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                                    {!isActive && isFullyComplete && <CheckCircle className="h-3 w-3 mr-1" strokeWidth={1.5} />}
                                    {status.label}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {/* Manual Trigger Bar */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg bg-muted/40 border border-border">
                    <div>
                      <h4 className="text-sm font-medium text-foreground flex items-center gap-2">
                        <Zap className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                        Trigger full background calculation
                      </h4>
                      <p className="text-sm text-muted-foreground mt-1 max-w-xl">
                        Enqueues all schools and submitted classes to pre-compute student scores, rankings, and populate the report card cache. Safe to run anytime in the background.
                      </p>
                    </div>
                    <Button 
                      onClick={handleTriggerPrecompute} 
                      disabled={isTriggeringPrecompute}
                      className="shrink-0"
                    >
                      {isTriggeringPrecompute ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Starting queue...
                        </>
                      ) : (
                        <>
                          <Zap className="mr-2 h-4 w-4" strokeWidth={1.5} />
                          Start / restart calculation
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <ActiveCalculationModal
                isOpen={isActiveCalculationModalOpen}
                onClose={() => setIsActiveCalculationModalOpen(false)}
                endpointUrl="/api/admin/system/active-worker-progress"
              />
            </TabsContent>

            {/* Logs Tab */}
            <TabsContent value="logs" className="space-y-6">
              <div>
                <h2 className="text-[28px] font-medium leading-tight text-slate-900 dark:text-white">System logs</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Stream of platform events.</p>
              </div>
              <div className="flex items-center justify-center h-64 border border-dashed border-border rounded-lg">
                <p className="text-sm text-muted-foreground">Log streaming is not set up yet</p>
              </div>
            </TabsContent>
          </Tabs>
        </main>
      </div>

      {/* Bottom Navigation for Mobile */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 h-16 bg-background border-t border-border z-50 flex justify-around items-center px-2 pb-safe">
        <button
          onClick={() => setActiveTab("dashboard")}
          className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
            activeTab === "dashboard" ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <LayoutDashboard className="h-[18px] w-[18px] mb-1" strokeWidth={1.5} />
          <span>Dashboard</span>
        </button>

        <button
          onClick={() => setActiveTab("schools")}
          className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
            activeTab === "schools" ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <Building className="h-[18px] w-[18px] mb-1" strokeWidth={1.5} />
          <span>Schools</span>
        </button>

        <button
          onClick={() => setActiveTab("prospects")}
          className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
            activeTab === "prospects" ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <UserPlus className="h-[18px] w-[18px] mb-1" strokeWidth={1.5} />
          <span>CRM</span>
        </button>

        <button
          onClick={() => setActiveTab("finances")}
          className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
            activeTab === "finances" ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <DollarSign className="h-[18px] w-[18px] mb-1" strokeWidth={1.5} />
          <span>Finances</span>
        </button>

        <button
          onClick={() => setIsSidebarOpen(true)}
          className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[11px] font-medium transition-colors ${
            !["dashboard", "schools", "prospects", "finances"].includes(activeTab) 
              ? "text-primary" 
              : "text-muted-foreground"
          }`}
        >
          <Menu className="h-[18px] w-[18px] mb-1" strokeWidth={1.5} />
          <span>More</span>
        </button>
      </div>

      <FloatingAdvisorChat sharedData={dashboardData} />
    </div>
  );
}
