import React, { useState, useEffect } from 'react';
import {
  ArrowUpRight,
  ArrowDownRight,
  Download,
  Settings,
  Users,
  Megaphone,
  CheckCircle,
  XCircle,
  Play
} from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { SchoolDashboardStats } from '@shared/api';
import LicenseAccessDenied from '@/components/common/LicenseAccessDenied';
import { cn } from "@/lib/utils";
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncFetch } from '@/lib/syncService';
import { useNavigate } from 'react-router-dom';
import { isOnSubdomain } from '@/lib/subdomain';
import { useTheme } from 'next-themes';
import {
  isIctSupportComplete,
  markSettingsCompletionPopupEligibleInOneMinute,
  msUntilSettingsCompletionPopupEligible,
  SETTINGS_COMPLETION_POPUP_ELIGIBLE_KEY,
} from '@/lib/settingsCompletionPrompt';

import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';

interface SchoolDashboardProps {
  onRelaunchTutorial?: () => void;
}

export default function SchoolDashboard({ onRelaunchTutorial }: SchoolDashboardProps) {
  const navigate = useNavigate();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const chartTheme = isDark
    ? {
        accent: '#3b82f6',
        neutral: '#7a8296',
        grid: 'rgba(238, 240, 245, 0.08)',
        card: '#11141c',
        raised: '#1a1e28',
        text: '#eef0f5',
        text2: '#a3a9b8',
        text3: '#7a8296',
      }
    : {
        accent: '#1d4ed8',
        neutral: '#94a3b8',
        grid: 'rgba(17, 24, 39, 0.08)',
        card: '#ffffff',
        raised: '#eceff4',
        text: '#111827',
        text2: '#4b5565',
        text3: '#6b7487',
      };
  const chartTooltipStyle = {
    backgroundColor: chartTheme.card,
    borderRadius: '8px',
    border: `1px solid ${chartTheme.grid}`,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
    fontSize: 12,
    color: chartTheme.text,
  };
  const axisTick = { fill: chartTheme.text3, fontSize: 12 };

  const [data, setData] = useState<SchoolDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const [isCompletionWarningOpen, setIsCompletionWarningOpen] = useState(false);
  const [canShowSettingsCompletionUI, setCanShowSettingsCompletionUI] = useState(false);
  const [isTeacherCompletionWarningOpen, setIsTeacherCompletionWarningOpen] = useState(false);

  // Announcement form state
  const [isAnnouncementOpen, setIsAnnouncementOpen] = useState(false);
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', content: '' });
  const [submitting, setSubmitting] = useState(false);
  const [deleteAnnouncementId, setDeleteAnnouncementId] = useState<string | null>(null);
  const [isDeletingAnnouncement, setIsDeletingAnnouncement] = useState(false);

  const checkTeacherProfilesCompleteness = () => {
    if (data && data.teacherProfilesCompletion && !data.teacherProfilesCompletion.isComplete) {
      const dismissed = sessionStorage.getItem('teacher_completion_warning_dismissed');
      if (!dismissed) {
        setIsTeacherCompletionWarningOpen(true);
      }
    }
  };

  const fetchDashboardData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session found");

      const result = await syncFetch('/api/school/dashboard', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      setData(result);
    } catch (err: any) {
      console.error('Error fetching dashboard data:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();

    // The dashboard aggregates large term-wide scans; polling it every 30s
    // saturated database I/O. Refresh every 5 minutes and only while visible.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchDashboardData();
    }, 5 * 60 * 1000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') fetchDashboardData();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!data?.settingsCompletion || data.settingsCompletion.isComplete) {
      setCanShowSettingsCompletionUI(false);
      setIsCompletionWarningOpen(false);
      checkTeacherProfilesCompleteness();
      return;
    }

    const missingFields = data.settingsCompletion.missingFields;
    if (!isIctSupportComplete(missingFields)) {
      setCanShowSettingsCompletionUI(false);
      setIsCompletionWarningOpen(false);
      return;
    }

    const dismissed = sessionStorage.getItem('settings_completion_warning_dismissed');
    if (dismissed) {
      setCanShowSettingsCompletionUI(false);
      checkTeacherProfilesCompleteness();
      return;
    }

    if (!localStorage.getItem(SETTINGS_COMPLETION_POPUP_ELIGIBLE_KEY)) {
      markSettingsCompletionPopupEligibleInOneMinute();
    }

    const showPrompt = () => {
      setCanShowSettingsCompletionUI(true);
      setIsCompletionWarningOpen(true);
    };

    const remaining = msUntilSettingsCompletionPopupEligible();
    if (remaining === null || remaining <= 0) {
      showPrompt();
      return;
    }

    const timeoutId = setTimeout(showPrompt, remaining);
    return () => clearTimeout(timeoutId);
  }, [data]);

  const handleCreateAnnouncement = async () => {
    if (!newAnnouncement.title || !newAnnouncement.content) {
      toast({
        title: "Error",
        description: "Please fill in all fields",
        variant: "destructive"
      });
      return;
    }

    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session found");

      const result = await syncFetch('/api/school/announcements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(newAnnouncement)
      });

      if (result.offline) {
        toast({
          title: "Offline mode",
          description: "Announcement queued and will be posted when you are back online.",
        });
      } else {
        toast({
          title: "Success",
          description: "Announcement posted"
        });
      }

      setIsAnnouncementOpen(false);
      setNewAnnouncement({ title: '', content: '' });
      fetchDashboardData();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAnnouncement = async () => {
    if (!deleteAnnouncementId) return;
    setIsDeletingAnnouncement(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session found");

      const result = await syncFetch(`/api/school/announcements/${deleteAnnouncementId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (result.offline) {
        toast({
          title: "Offline mode",
          description: "Deletion queued and will be processed when you are back online.",
        });
      } else {
        toast({
          title: "Success",
          description: "Announcement deleted"
        });
      }

      setDeleteAnnouncementId(null);
      fetchDashboardData();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setIsDeletingAnnouncement(false);
    }
  };

  const handleUpdateApproval = async (id: string | number, status: 'Approved' | 'Rejected') => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session found");

      const result = await syncFetch(`/api/school/approvals/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ status })
      });

      if (result.offline) {
        toast({
          title: "Offline mode",
          description: `Request update queued and will process when online.`
        });
      } else {
        toast({
          title: "Success",
          description: `Request ${status.toLowerCase()}`
        });
      }

      fetchDashboardData();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message,
        variant: "destructive"
      });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-sm text-[color:var(--sa-text-3)]">Loading dashboard</div>
      </div>
    );
  }

  if (error) {
    const isLicenseError = error.toLowerCase().includes('license');
    if (isLicenseError) {
      return <LicenseAccessDenied message={error} />;
    }

    return (
      <div className="flex flex-col items-center justify-center h-64 text-[color:var(--sa-negative)] gap-4">
        <p className="text-sm">Error: {error}</p>
        <Button onClick={() => { setLoading(true); fetchDashboardData(); }} className="h-9 text-sm font-medium">
          Retry
        </Button>
      </div>
    );
  }

  if (!data) return null;

  if (!data.overview) {
    console.error('Invalid dashboard data structure:', data);
    return <div className="p-4 text-sm text-[color:var(--sa-negative)]">Error: Invalid data structure received from server.</div>;
  }

  const { overview, pendingApprovals, announcements, academicPerformance, enrollmentDistribution, financeTrends } = data;
  const settingsBase = isOnSubdomain() ? '' : '/school-admin';

  const statCards = [
    { label: 'Total students', stat: overview.totalStudents },
    { label: 'Total teachers', stat: overview.totalTeachers },
    { label: 'Active classes', stat: overview.activeClasses },
    { label: 'Attendance rate', stat: overview.attendanceRate },
  ];

  const enrollmentMax = Math.max(...enrollmentDistribution.map((entry: any) => entry.count), 1);
  const enrollmentTotal = enrollmentDistribution.reduce((acc: number, entry: any) => acc + entry.count, 0) || 1;

  return (
    <div className="space-y-8">
      {canShowSettingsCompletionUI && data.settingsCompletion && !data.settingsCompletion.isComplete && (
        <div className="bg-[color:var(--sa-card)] border border-[color:var(--sa-hairline)] rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--sa-text)]">
              <Settings className="h-4 w-4 text-amber-600" strokeWidth={1.5} />
              <span>School profile settings incomplete ({data.settingsCompletion.percentage}%)</span>
            </div>
            <p className="text-sm text-[color:var(--sa-text-2)]">
              Missing fields: <span className="font-medium text-[color:var(--sa-text)]">{data.settingsCompletion.missingFields.join(', ')}</span>
            </p>
          </div>
          <Button
            onClick={() => {
              navigate(`${settingsBase}/settings`);
            }}
            className="h-9 px-4 shrink-0 rounded-lg bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white text-sm font-medium sa-ease"
          >
            Configure now
          </Button>
        </div>
      )}

      <Dialog
        open={canShowSettingsCompletionUI && isCompletionWarningOpen}
        onOpenChange={setIsCompletionWarningOpen}
      >
        <DialogContent className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          <DialogHeader>
            <div className="h-10 w-10 rounded-lg bg-[color:var(--sa-raised)] border border-[color:var(--sa-hairline)] flex items-center justify-center mb-2">
              <Settings className="h-5 w-5 text-amber-600" strokeWidth={1.5} />
            </div>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">
              Complete school profile settings
            </DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)] leading-relaxed">
              Your school profile is <span className="font-medium text-[color:var(--sa-text)]">{data?.settingsCompletion?.percentage}% complete</span>. Report cards, official document exports and communication tools unlock at 90% completion of the mandatory fields.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 my-3">
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-[color:var(--sa-text-3)] tabular-nums">
                <span>Setup progress</span>
                <span>{data?.settingsCompletion?.percentage}%</span>
              </div>
              <Progress
                value={data?.settingsCompletion?.percentage || 0}
                className="h-2 bg-[color:var(--sa-raised)] [&>div]:bg-[color:var(--sa-accent)]"
              />
            </div>

            <div className="bg-[color:var(--sa-raised)] p-4 rounded-lg border border-[color:var(--sa-hairline)]">
              <h4 className="text-xs font-medium text-[color:var(--sa-text-2)] mb-2">
                Missing mandatory fields
              </h4>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-[color:var(--sa-text-2)]">
                {data?.settingsCompletion?.missingFields.map((field, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
                    {field}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="ghost"
              onClick={() => {
                sessionStorage.setItem('settings_completion_warning_dismissed', 'true');
                setIsCompletionWarningOpen(false);
                checkTeacherProfilesCompleteness();
              }}
              className="h-9 text-sm font-medium text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
            >
              Remind me later
            </Button>
            <Button
              onClick={() => {
                sessionStorage.setItem('settings_completion_warning_dismissed', 'true');
                setIsCompletionWarningOpen(false);
                navigate(`${settingsBase}/settings`);
              }}
              className="h-9 px-4 rounded-lg bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white text-sm font-medium sa-ease"
            >
              Go to settings
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isTeacherCompletionWarningOpen} onOpenChange={setIsTeacherCompletionWarningOpen}>
        <DialogContent className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          <DialogHeader>
            <div className="h-10 w-10 rounded-lg bg-[color:var(--sa-raised)] border border-[color:var(--sa-hairline)] flex items-center justify-center mb-2">
              <Users className="h-5 w-5 text-amber-600" strokeWidth={1.5} />
            </div>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">
              Incomplete teacher profiles
            </DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)] leading-relaxed">
              <span className="font-medium text-[color:var(--sa-text)]">{data?.teacherProfilesCompletion?.incompleteCount} of {data?.teacherProfilesCompletion?.totalTeachers} teacher profiles</span> are less than 100% complete. Complete profiles are needed for government reporting, access control and official records.
            </DialogDescription>
          </DialogHeader>

          <div className="bg-[color:var(--sa-raised)] p-4 rounded-lg border border-[color:var(--sa-hairline)] my-3 text-sm text-[color:var(--sa-text-2)] leading-relaxed">
            Ensure every teacher has demographic details, location type, highest qualification and contact details filled in.
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="ghost"
              onClick={() => {
                sessionStorage.setItem('teacher_completion_warning_dismissed', 'true');
                setIsTeacherCompletionWarningOpen(false);
              }}
              className="h-9 text-sm font-medium text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
            >
              Remind me later
            </Button>
            <Button
              onClick={() => {
                sessionStorage.setItem('teacher_completion_warning_dismissed', 'true');
                setIsTeacherCompletionWarningOpen(false);
                navigate(`${settingsBase}/teachers`);
              }}
              className="h-9 px-4 rounded-lg bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white text-sm font-medium sa-ease"
            >
              Go to teachers
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isAnnouncementOpen} onOpenChange={setIsAnnouncementOpen}>
        <DialogContent className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Post announcement</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
              Share an update with teachers and students on the school portal.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="announcement-title" className="text-sm font-normal text-[color:var(--sa-text-2)]">Title</Label>
              <Input
                id="announcement-title"
                value={newAnnouncement.title}
                onChange={(e) => setNewAnnouncement({ ...newAnnouncement, title: e.target.value })}
                placeholder="Announcement title"
                disabled={submitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="announcement-content" className="text-sm font-normal text-[color:var(--sa-text-2)]">Message</Label>
              <Textarea
                id="announcement-content"
                value={newAnnouncement.content}
                onChange={(e) => setNewAnnouncement({ ...newAnnouncement, content: e.target.value })}
                placeholder="Write a message"
                rows={4}
                disabled={submitting}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setIsAnnouncementOpen(false)}
              disabled={submitting}
              className="h-9 text-sm font-medium border-[color:var(--sa-hairline)]"
            >
              Cancel
            </Button>
            <SubmitButton type="button" onClick={handleCreateAnnouncement} loading={submitting} loadingText="Posting...">
              Post announcement
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">
            Dashboard
          </h2>
          <p className="text-sm text-[color:var(--sa-text-2)] mt-2">
            School performance and daily operations
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            className="w-full sm:w-auto h-9 text-sm font-medium border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-raised)] sa-ease"
          >
            <Download className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Export report
          </Button>

          <Button
            onClick={onRelaunchTutorial}
            className="w-full sm:w-auto h-9 px-4 rounded-lg bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white text-sm font-medium sa-ease"
          >
            <Play className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Tutorial
          </Button>
        </div>
      </div>

      {/* Stats overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map(({ label, stat }) => {
          const up = stat.status === 'up';
          return (
            <Card key={label} className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
              <CardContent className="p-5">
                <p className="text-xs font-medium text-[color:var(--sa-text-3)]">{label}</p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{stat.value}</span>
                  <span className={cn(
                    "flex items-center gap-0.5 text-xs font-medium tabular-nums",
                    up ? "text-[color:var(--sa-positive)]" : "text-[color:var(--sa-negative)]"
                  )}>
                    {up
                      ? <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      : <ArrowDownRight className="h-3.5 w-3.5" strokeWidth={1.5} />}
                    {stat.trend}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Academic performance */}
        <Card className="col-span-1 lg:col-span-2 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Academic performance</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Term-by-term average grade</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={academicPerformance} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                <XAxis dataKey="term" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={axisTick} />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  labelStyle={{ color: chartTheme.text2 }}
                  itemStyle={{ color: chartTheme.text }}
                  cursor={{ stroke: chartTheme.grid }}
                  formatter={(value: any) => [`${value}%`, 'Average']}
                />
                <Line
                  type="monotone"
                  dataKey="average"
                  stroke={chartTheme.accent}
                  strokeWidth={2}
                  dot={{ r: 3, fill: chartTheme.accent, strokeWidth: 0 }}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Enrollment by grade */}
        <Card className="col-span-1 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Enrollment by grade</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Student distribution</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {enrollmentDistribution.length > 0 ? (
              <div className="h-full overflow-y-auto pr-1 space-y-3">
                {enrollmentDistribution.map((entry: any) => (
                  <div key={entry.grade} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="text-[color:var(--sa-text-2)] truncate">{entry.grade}</span>
                      <span className="text-[color:var(--sa-text-3)] tabular-nums shrink-0">
                        {entry.count}
                        <span className="ml-2">{Math.round((entry.count / enrollmentTotal) * 100)}%</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded bg-[color:var(--sa-raised)]">
                      <div
                        className="h-1.5 rounded bg-[color:var(--sa-accent)]"
                        style={{ width: `${(entry.count / enrollmentMax) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-[color:var(--sa-text-3)]">
                No enrollment data
              </div>
            )}
          </CardContent>
        </Card>

        {/* Finance trends */}
        <Card className="col-span-1 lg:col-span-2 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Financial trends</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Monthly income and expenses</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={financeTrends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  labelStyle={{ color: chartTheme.text2 }}
                  itemStyle={{ color: chartTheme.text }}
                  cursor={{ fill: chartTheme.raised }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  height={32}
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 12, color: chartTheme.text2 }}
                />
                <Bar dataKey="income" fill={chartTheme.accent} radius={[4, 4, 0, 0]} name="Income" />
                <Bar dataKey="expense" fill={chartTheme.neutral} radius={[4, 4, 0, 0]} name="Expense" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Announcements */}
        <Card className="col-span-1 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Announcements</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Latest updates</CardDescription>
          </CardHeader>
          <CardContent>
            {announcements && announcements.length > 0 ? (
              <div className="space-y-3 max-h-[230px] overflow-y-auto pr-2">
                {announcements.map((announcement) => (
                  <div key={announcement.id} className="flex items-start gap-2.5 border-b border-[color:var(--sa-hairline)] pb-3 last:border-0 last:pb-0">
                    <Megaphone className="h-4 w-4 shrink-0 mt-0.5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <div className="min-w-0">
                      <h4 className="text-sm font-medium text-[color:var(--sa-text)] line-clamp-1">{announcement.title}</h4>
                      <p className="text-sm text-[color:var(--sa-text-2)] mt-1 line-clamp-2">{announcement.content}</p>
                      <p className="text-xs text-[color:var(--sa-text-3)] mt-1 tabular-nums">{announcement.date}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-10 text-sm text-[color:var(--sa-text-3)]">
                No announcements
              </div>
            )}
            <Button
              variant="ghost"
              className="w-full mt-4 h-9 text-sm font-medium text-[color:var(--sa-accent-text)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-accent-text)] sa-ease"
              onClick={() => setIsAnnouncementOpen(true)}
            >
              <Megaphone className="h-4 w-4 mr-2" strokeWidth={1.5} />
              Post announcement
            </Button>
          </CardContent>
        </Card>

        {/* Pending approvals */}
        <Card className="col-span-1 lg:col-span-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Pending approvals</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Requests requiring your attention</CardDescription>
          </CardHeader>
          <CardContent className="p-0 sm:p-6">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[120px]">Type</TableHead>
                    <TableHead className="min-w-[150px]">Applicant</TableHead>
                    <TableHead className="hidden md:table-cell">Department</TableHead>
                    <TableHead className="hidden sm:table-cell">Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingApprovals.length > 0 ? (
                    pendingApprovals.map((approval) => (
                      <TableRow key={approval.id}>
                        <TableCell className="font-medium">{approval.type}</TableCell>
                        <TableCell>{approval.applicant}</TableCell>
                        <TableCell className="hidden md:table-cell">{approval.department}</TableCell>
                        <TableCell className="hidden sm:table-cell tabular-nums">{approval.date}</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            {approval.status}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1 sm:gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-xs font-medium text-[color:var(--sa-positive)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-positive)] sa-ease"
                              onClick={() => handleUpdateApproval(approval.id, 'Approved')}
                              title="Approve"
                            >
                              <CheckCircle className="h-4 w-4 sm:mr-1.5" strokeWidth={1.5} />
                              <span className="hidden sm:inline">Approve</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-xs font-medium text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease"
                              onClick={() => handleUpdateApproval(approval.id, 'Rejected')}
                              title="Reject"
                            >
                              <XCircle className="h-4 w-4 sm:mr-1.5" strokeWidth={1.5} />
                              <span className="hidden sm:inline">Reject</span>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-sm text-[color:var(--sa-text-3)]">
                        No pending approvals
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={!!deleteAnnouncementId}
        onOpenChange={(open) => !open && setDeleteAnnouncementId(null)}
        title="Delete announcement?"
        description="Are you sure you want to delete this announcement? It will be removed for all teachers and students immediately."
        confirmLabel="Delete announcement"
        variant="danger"
        loading={isDeletingAnnouncement}
        onConfirm={handleDeleteAnnouncement}
      />
    </div>
  );
}
