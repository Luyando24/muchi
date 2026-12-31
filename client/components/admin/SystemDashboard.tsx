
import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  Building, 
  Users, 
  Server, 
  Cpu, 
  CheckCircle, 
  AlertTriangle, 
  Plus,
  X,
  RefreshCw,
  DollarSign,
  TrendingUp,
  Trash2,
  Zap
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';

interface SystemStats {
  totalSchools: number;
  activeUsers: number;
  totalRevenue: number;
  onlineUsers: number;
}

interface ServiceHealth {
  name: string;
  status: 'Operational' | 'Maintenance' | 'Degraded';
  load: number;
  latency: string;
}

interface Alert {
  id: string;
  type: 'Warning' | 'Error' | 'Info';
  message: string;
  time: string;
  source: string;
}

interface SystemDashboardProps {
  onNavigate?: (tab: string) => void;
  sharedData?: any;
  loadingShared?: boolean;
  onRefreshShared?: () => void;
}

export default function SystemDashboard({ 
  onNavigate, 
  sharedData, 
  loadingShared, 
  onRefreshShared 
}: SystemDashboardProps) {
  const [stats, setStats] = useState<SystemStats>({
    totalSchools: 0,
    activeUsers: 0,
    totalRevenue: 0,
    onlineUsers: 0
  });
  
  interface RecentSchool {
    id: string;
    name: string;
    slug: string;
    created_at: string;
    school_licenses: Array<{
      status: string;
      plan: string;
    }>;
    student_count: number;
    teacher_count: number;
  }

  interface ActivityLog {
    id: string;
    type: 'Warning' | 'Error' | 'Info' | 'Success';
    message: string;
    time: string;
    source: string;
  }

  interface UsageSchool {
    id: string;
    name: string;
    slug: string;
    created_at: string;
    student_count: number;
    teacher_count: number;
    sign_ins_7d: number;
    sign_ins_30d: number;
  }

  const [recentSchools, setRecentSchools] = useState<RecentSchool[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [inactiveSchools, setInactiveSchools] = useState<UsageSchool[]>([]);
  const [topPerformingSchools, setTopPerformingSchools] = useState<UsageSchool[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    if (sharedData) {
      setStats(sharedData.stats);
      setRecentSchools(sharedData.recentSchools || []);
      setActivities(sharedData.activities || []);
      setInactiveSchools(sharedData.inactiveSchools || []);
      setTopPerformingSchools(sharedData.topPerformingSchools || []);
      setLoading(loadingShared !== undefined ? loadingShared : false);
    } else {
      fetchDashboardData();
      const interval = setInterval(fetchDashboardData, 15 * 60 * 1000); // Refresh every 15 minutes
      return () => clearInterval(interval);
    }
  }, [sharedData, loadingShared]);

  const fetchDashboardData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch('/api/admin/dashboard', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Dashboard fetch failed: ${response.status} ${response.statusText}`, errorText);
        throw new Error(`Failed to fetch dashboard data: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      setStats(data.stats);
      setRecentSchools(data.recentSchools || []);
      setActivities(data.activities || []);
      setInactiveSchools(data.inactiveSchools || []);
      setTopPerformingSchools(data.topPerformingSchools || []);
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      if (loading) {
        toast({
          variant: "destructive",
          title: "Error",
          description: "Failed to load system dashboard",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleProvisionSchool = () => {
    if (onNavigate) {
      onNavigate('schools');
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
        toast({
          title: "Deleted",
          description: "Transaction removed successfully."
        });
        fetchDashboardData();
      } else {
        throw new Error('Failed to delete transaction');
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err.message || "Failed to delete transaction"
      });
    }
  };


  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900 dark:border-white"></div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-slate-900 dark:text-white">
            System overview
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Platform health, school usage and recent activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Button variant="outline" onClick={onRefreshShared || fetchDashboardData} className="flex-1 sm:flex-none">
            <RefreshCw className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Refresh
          </Button>
          {onNavigate && (
            <Button 
              variant="outline" 
              onClick={() => onNavigate('database')} 
              className="flex-1 sm:flex-none"
            >
              <Zap className="h-4 w-4 mr-2 text-muted-foreground" strokeWidth={1.5} />
              Report card cache
            </Button>
          )}
          <Button className="flex-1 sm:flex-none" onClick={handleProvisionSchool}>
            <Plus className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Provision school
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Total schools</p>
            <p className="mt-2 text-[28px] font-medium leading-none tabular-nums text-foreground">{stats.totalSchools}</p>
            <p className="mt-2 text-[13px] text-muted-foreground">Registered on the platform</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Active users</p>
            <p className="mt-2 text-[28px] font-medium leading-none tabular-nums text-foreground">{stats.activeUsers.toLocaleString()}</p>
            <p className="mt-2 text-[13px] text-muted-foreground">Registered accounts</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Platform revenue · lifetime</p>
            <p className="mt-2 text-[28px] font-medium leading-none tabular-nums text-foreground">
              {new Intl.NumberFormat('en-ZM', { style: 'currency', currency: 'ZMW' }).format(stats.totalRevenue)}
            </p>
            <p className="mt-2 text-[13px] text-muted-foreground">Contract value from licenses</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Online users</p>
            <p className="mt-2 flex items-center gap-2 text-[28px] font-medium leading-none tabular-nums text-foreground">
              {stats.onlineUsers}
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            </p>
            <p className="mt-2 text-[13px] text-muted-foreground">Active in the last 15 minutes</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recent Tenants */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-medium">Recent school tenants</CardTitle>
            <CardDescription>Newly provisioned schools and their subscription status</CardDescription>
          </CardHeader>
          <CardContent>
            {recentSchools.length === 0 ? (
              <div className="text-center text-muted-foreground py-10 text-sm">
                No recent school tenants found
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted-foreground bg-muted/40">
                    <tr>
                      <th className="px-3 py-2 font-medium">School</th>
                      <th className="px-3 py-2 font-medium">Registered</th>
                      <th className="px-3 py-2 font-medium">Plan</th>
                      <th className="px-3 py-2 font-medium">License</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentSchools.map((school) => {
                      const license = school.school_licenses?.[0];
                      const planName = license?.plan || 'No license';
                      const status = license?.status || 'inactive';
                      
                      const fiveDaysAgo = new Date();
                      fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);
                      const isGracePeriodOver = new Date(school.created_at) < fiveDaysAgo;
                      const isLowEnrollment = isGracePeriodOver && (school.student_count ?? 0) < 500;
                      const isUnderstaffed = isGracePeriodOver && (school.teacher_count ?? 0) < 20;
                      
                      return (
                        <tr 
                          key={school.id} 
                          className="border-b border-border last:border-b-0 hover:bg-muted/30 transition-colors"
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex flex-col gap-1">
                              <span className="font-medium text-foreground">{school.name}</span>
                              <div className="flex flex-wrap gap-1">
                                {isLowEnrollment && (
                                  <Badge variant="outline" className="text-[11px] py-0 px-1.5 font-normal text-muted-foreground">
                                    Low enrollment ({school.student_count} students)
                                  </Badge>
                                )}
                                {isUnderstaffed && (
                                  <Badge variant="outline" className="text-[11px] py-0 px-1.5 font-normal text-muted-foreground">
                                    Understaffed ({school.teacher_count} teachers)
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-[13px] text-muted-foreground tabular-nums">
                            {new Date(school.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="text-[13px] text-foreground">{planName}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1.5 text-[13px] capitalize text-muted-foreground">
                              <span className={`h-1.5 w-1.5 rounded-full ${status === 'active' ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true" />
                              {status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Platform Activity Feed */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">Platform activity</CardTitle>
            <CardDescription>Audit log of recent system events</CardDescription>
          </CardHeader>
          <CardContent>
            <div>
              {activities.length === 0 ? (
                <div className="text-center text-muted-foreground py-10 text-sm">
                  No recent activity recorded
                </div>
              ) : (
                activities.map((activity) => (
                  <div key={activity.id} className="flex gap-3 items-start py-3 border-b border-border last:border-b-0">
                    {activity.type === 'Warning' ? (
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                    ) : activity.type === 'Error' ? (
                      <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" strokeWidth={1.5} />
                    ) : activity.type === 'Success' ? (
                      <CheckCircle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" strokeWidth={1.5} />
                    ) : (
                      <CheckCircle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" strokeWidth={1.5} />
                    )}
                    <div className="flex-1 flex justify-between items-start gap-2">
                      <div>
                        <p className="text-[13px] text-foreground leading-relaxed">
                          {activity.message}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-xs text-muted-foreground">{activity.source}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {new Date(activity.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                      {activity.source === 'Finance' && (
                        <Button
                          onClick={() => {
                            const txId = activity.id.replace('tx-', '');
                            handleDeleteTransaction(txId);
                          }}
                          variant="ghost"
                          size="sm"
                          className="hover:bg-transparent hover:text-destructive text-muted-foreground h-7 w-7 p-0 shrink-0"
                          title="Delete transaction"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Usage tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Low Activity Alert Table */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              Low activity
            </CardTitle>
            <CardDescription>
              Schools with no login in the past 7 days or fewer than 20 logins in the past 30 days
            </CardDescription>
          </CardHeader>
          <CardContent>
            {inactiveSchools.length === 0 ? (
              <div className="text-center text-muted-foreground py-10 text-sm">
                No inactive schools flagged
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted-foreground bg-muted/40 sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2 font-medium bg-muted/90">School</th>
                      <th className="px-3 py-2 font-medium bg-muted/90 text-right">Active · 7d</th>
                      <th className="px-3 py-2 font-medium bg-muted/90 text-right">Active · 30d</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inactiveSchools.map((school) => {
                      const isNoLogins7d = school.sign_ins_7d === 0;
                      const isLowLogins30d = school.sign_ins_30d < 20;

                      return (
                        <tr 
                          key={school.id} 
                          className="border-b border-border last:border-b-0 hover:bg-muted/30 transition-colors"
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex flex-col gap-1">
                              <span className="font-medium text-foreground">{school.name}</span>
                              <div className="flex flex-wrap gap-1">
                                {isNoLogins7d && (
                                  <Badge variant="outline" className="text-[11px] py-0 px-1.5 font-normal text-muted-foreground">
                                    No logins (7d)
                                  </Badge>
                                )}
                                {isLowLogins30d && (
                                  <Badge variant="outline" className="text-[11px] py-0 px-1.5 font-normal text-muted-foreground">
                                    {school.sign_ins_30d} logins (30d)
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {school.sign_ins_7d}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {school.sign_ins_30d}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top Usage Performance Table */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
              Top usage
            </CardTitle>
            <CardDescription>
              Schools ranked by active users in the past 30 days
            </CardDescription>
          </CardHeader>
          <CardContent>
            {topPerformingSchools.length === 0 ? (
              <div className="text-center text-muted-foreground py-10 text-sm">
                No active usage records
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted-foreground bg-muted/40 sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2 font-medium bg-muted/90">School</th>
                      <th className="px-3 py-2 font-medium bg-muted/90 text-right">Active · 7d</th>
                      <th className="px-3 py-2 font-medium bg-muted/90 text-right">Active · 30d</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topPerformingSchools.map((school, idx) => {
                      const rank = idx + 1;
                      return (
                        <tr 
                          key={school.id} 
                          className="border-b border-border last:border-b-0 hover:bg-muted/30 transition-colors"
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <span className="text-xs text-muted-foreground tabular-nums w-4 text-right">
                                {rank}
                              </span>
                              <span className="font-medium text-foreground">{school.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {school.sign_ins_7d}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {school.sign_ins_30d}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
