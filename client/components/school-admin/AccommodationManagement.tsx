import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  Plus, 
  Trash2, 
  UserCheck, 
  UserX, 
  AlertTriangle, 
  Loader2, 
  ChevronDown, 
  ChevronUp, 
  Bed, 
  Users, 
  Send,
  Check,
  X,
  PlusCircle,
  HelpCircle
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const chip = "inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)]";
const thClass = "px-4 py-2.5 text-xs font-medium text-[color:var(--sa-text-3)]";
const tdClass = "px-4 py-3 text-sm";

export default function AccommodationManagement() {
  const [activeTab, setActiveTab] = useState('overview');
  const [stats, setStats] = useState<any>(null);
  const [blocks, setBlocks] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [allocations, setAllocations] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  
  const [loadingStats, setLoadingStats] = useState(true);
  const [loadingData, setLoadingData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const [currentAcademicYear, setCurrentAcademicYear] = useState(new Date().getFullYear().toString());
  
  // Dialog & Form States
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [newBlock, setNewBlock] = useState({ name: '', gender_policy: 'Mixed' });
  const [newRoom, setNewRoom] = useState({ block_id: '', room_number: '', capacity: '' });
  const [newAllocation, setNewAllocation] = useState({ student_id: '', room_id: '', academic_year: new Date().getFullYear().toString() });

  const fetchStats = async () => {
    setLoadingStats(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const data = await syncFetch('/api/school/accommodation/stats', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (data) {
        setStats(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStats(false);
    }
  };

  const fetchBlocksAndRooms = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const [blockData, roomData] = await Promise.all([
        syncFetch('/api/school/accommodation/blocks', { headers: { 'Authorization': `Bearer ${session?.access_token}` } }),
        syncFetch('/api/school/accommodation/rooms', { headers: { 'Authorization': `Bearer ${session?.access_token}` } })
      ]);
      if (blockData) setBlocks(blockData);
      if (roomData) setRooms(roomData);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchAllocationsAndApps = async () => {
    setLoadingData(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const [allocData, appData, studentData] = await Promise.all([
        syncFetch('/api/school/accommodation/allocations', { headers: { 'Authorization': `Bearer ${session?.access_token}` } }),
        syncFetch('/api/school/accommodation/applications', { headers: { 'Authorization': `Bearer ${session?.access_token}` } }),
        syncFetch('/api/school/accommodation/students', { headers: { 'Authorization': `Bearer ${session?.access_token}` } })
      ]);
      if (allocData) setAllocations(allocData);
      if (appData) setApplications(appData);
      if (studentData) setStudents(studentData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingData(false);
    }
  };

  const fetchSettings = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const data = await syncFetch('/api/school/settings', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (data && data.academic_year) {
        const yearStr = data.academic_year.toString();
        setCurrentAcademicYear(yearStr);
        setNewAllocation(prev => ({ ...prev, academic_year: yearStr }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchStats();
    fetchBlocksAndRooms();
    fetchAllocationsAndApps();
    fetchSettings();
  }, []);

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBlock.name) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/accommodation/blocks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(newBlock)
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Block creation queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Hostel block created successfully.' });
      }
      setNewBlock({ name: '', gender_policy: 'Mixed' });
      fetchBlocksAndRooms();
      fetchStats();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteBlock = async (id: string) => {
    if (!confirm('Are you sure you want to delete this block? All associated rooms and allocations will be deleted.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/accommodation/blocks/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Block deletion queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Block deleted.' });
      }
      fetchBlocksAndRooms();
      fetchStats();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoom.block_id || !newRoom.room_number || !newRoom.capacity) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/accommodation/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(newRoom)
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Room creation queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Room created successfully.' });
      }
      setNewRoom({ block_id: '', room_number: '', capacity: '' });
      fetchBlocksAndRooms();
      fetchStats();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRoom = async (id: string) => {
    if (!confirm('Are you sure you want to delete this room?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/accommodation/rooms/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Room deletion queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Room deleted.' });
      }
      fetchBlocksAndRooms();
      fetchStats();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAllocation.student_id || !newAllocation.room_id || !newAllocation.academic_year) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/accommodation/allocations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(newAllocation)
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Allocation queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Student allocated to room successfully.' });
      }
      setNewAllocation({ student_id: '', room_id: '', academic_year: currentAcademicYear });
      fetchAllocationsAndApps();
      fetchStats();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVacateAllocation = async (id: string) => {
    if (!confirm('Are you sure you want to vacate this allocation?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/accommodation/allocations/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Vacate action queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Student has vacated the room.' });
      }
      fetchAllocationsAndApps();
      fetchStats();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateAppStatus = async (id: string, status: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/accommodation/applications/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ status })
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Application update queued offline.' });
      } else {
        toast({ title: 'Success', description: `Application ${status.toLowerCase()} successfully.` });
      }
      fetchAllocationsAndApps();
      fetchStats();
    } catch (err) {
      console.error(err);
    }
  };

  const handleNotifyShortage = async () => {
    if (!stats || stats.shortage <= 0) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/accommodation/notify-shortage', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          totalBoarders: stats.totalBoarders,
          totalCapacity: stats.totalCapacity,
          shortage: stats.shortage
        })
      });
      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Ministry notification queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Ministry notified of bed space shortage successfully.' });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingStats && !stats) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  // Get gender specific options based on school gender composition
  const isConfigured = !!stats?.boardingStatus && !!stats?.genderComposition;
  const allowedGenders: string[] = !stats?.genderComposition
    ? ['Male', 'Female', 'Mixed']
    : stats.genderComposition === 'Co-educational'
    ? ['Male', 'Female', 'Mixed']
    : [stats.genderComposition === 'Boys only' ? 'Male' : 'Female'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Hostel and accommodation</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage blocks, rooms, student boarding allocations and applications.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={chip}>
            <span className={cn("h-1.5 w-1.5 rounded-full", stats?.boardingStatus ? "bg-[color:var(--sa-positive)]" : "bg-amber-500")} />
            Boarding status: {stats?.boardingStatus || 'Not configured'}
          </span>
          <span className={chip}>
            <span className={cn("h-1.5 w-1.5 rounded-full", stats?.genderComposition ? "bg-[color:var(--sa-positive)]" : "bg-amber-500")} />
            Gender type: {stats?.genderComposition || 'Not configured'}
          </span>
        </div>
      </div>

      {/* Not Configured Warning */}
      {!isConfigured && (
        <Card className={quietCard}>
          <CardContent className="flex items-start gap-3 p-4">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
            <div className="space-y-1">
              <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Boarding settings not configured</h4>
              <p className="text-sm text-[color:var(--sa-text-2)]">
                Please go to <strong className="font-medium text-[color:var(--sa-text)]">Settings</strong> and configure the school's <strong className="font-medium text-[color:var(--sa-text)]">boarding status</strong> and <strong className="font-medium text-[color:var(--sa-text)]">gender composition</strong> to ensure accurate reporting and analytics.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Critical Alert Banner for Shortages */}
      {stats?.shortage > 0 && (
        <Card className={quietCard}>
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
              <div className="space-y-1">
                <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Accommodation shortage detected</h4>
                <p className="text-sm text-[color:var(--sa-text-2)]">
                  Your school has <span className="tabular-nums">{stats.totalBoarders}</span> boarding students but only <span className="tabular-nums">{stats.totalCapacity}</span> available beds. Shortage: <span className="font-medium tabular-nums text-[color:var(--sa-negative)]">{stats.shortage} beds</span>.
                </p>
              </div>
            </div>
            <Button 
              onClick={handleNotifyShortage} 
              disabled={submitting} 
              className="h-9 shrink-0 bg-[color:var(--sa-negative)] font-medium text-white shadow-none hover:bg-[color:var(--sa-negative)]/90 sa-ease"
            >
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Send className="mr-2 h-4 w-4" strokeWidth={1.5} />}
              Notify ministry
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="mb-4 h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
          <TabsTrigger value="overview" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Overview</TabsTrigger>
          <TabsTrigger value="blocks" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Blocks & rooms</TabsTrigger>
          <TabsTrigger value="allocations" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Student allocations</TabsTrigger>
          <TabsTrigger value="applications" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Applications ({applications.filter(a => a.status === 'Pending').length})</TabsTrigger>
        </TabsList>

        {/* OVERVIEW TAB */}
        <TabsContent value="overview" className="mt-0 space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Boarding students</p>
                  <Users className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                </div>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{stats?.totalBoarders}</p>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--sa-text-3)]">{stats?.maleBoarders} M / {stats?.femaleBoarders} F</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Bed capacity</p>
                  <Bed className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                </div>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{stats?.totalCapacity}</p>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--sa-text-3)]">{stats?.maleCapacity} M / {stats?.femaleCapacity} F</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Occupied beds</p>
                  <UserCheck className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                </div>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{stats?.occupiedBeds}</p>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--sa-text-3)]">{stats?.maleOccupied} M / {stats?.femaleOccupied} F</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Vacant beds / shortage</p>
                  {stats?.shortage > 0 
                    ? <AlertTriangle className="h-4 w-4 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
                    : <Bed className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />}
                </div>
                <p className={cn(
                  "mt-2 text-2xl font-medium leading-none tabular-nums",
                  stats?.shortage > 0 ? "text-[color:var(--sa-negative)]" : "text-[color:var(--sa-text)]"
                )}>
                  {stats?.shortage > 0 ? `-${stats.shortage}` : stats?.vacantBeds}
                </p>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                  {stats?.shortage > 0 ? 'Accommodation shortage' : `${stats?.vacantMale} M / ${stats?.vacantFemale} F`}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Occupancy and capacity statistics per block */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Hostel occupancy rates</CardTitle>
                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Capacity per block against allocated beds</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {blocks.map(b => {
                  const blockRooms = rooms.filter(r => r.block_id === b.id);
                  const capacity = blockRooms.reduce((acc, curr) => acc + curr.capacity, 0);
                  const blockRoomIds = blockRooms.map(r => r.id);
                  const occupied = allocations.filter(a => blockRoomIds.includes(a.room_id)).length;
                  const percent = capacity > 0 ? Math.round((occupied / capacity) * 100) : 0;
                  
                  return (
                    <div key={b.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-sm font-medium text-[color:var(--sa-text)]">
                        <div className="flex min-w-0 items-center gap-2">
                          <Building2 className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                          <span className="truncate">{b.name} ({b.gender_policy} block)</span>
                        </div>
                        <span className="shrink-0 text-xs font-normal tabular-nums text-[color:var(--sa-text-2)]">{occupied} / {capacity} beds ({percent}%)</span>
                      </div>
                      <Progress value={percent} className="h-1.5 bg-[color:var(--sa-raised)] [&>div]:bg-[color:var(--sa-accent)]" />
                    </div>
                  );
                })}
                {blocks.length === 0 && (
                  <div className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No hostel blocks defined. Go to Blocks & rooms to create one.</div>
                )}
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Boarding demographic breakdown</CardTitle>
                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Beds allocated and boarder registrations by gender</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Male statistics */}
                <div className="space-y-3 border-b border-[color:var(--sa-hairline)] pb-5">
                  <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Male students</h4>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Boarders</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.maleBoarders}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Bed capacity</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.maleCapacity}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Allocated</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.maleOccupied}</p>
                    </div>
                  </div>
                </div>

                {/* Female statistics */}
                <div className="space-y-3">
                  <h4 className="text-sm font-medium text-[color:var(--sa-text)]">Female students</h4>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Boarders</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.femaleBoarders}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Bed capacity</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.femaleCapacity}</p>
                    </div>
                    <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                      <p className="text-xs text-[color:var(--sa-text-3)]">Allocated</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[color:var(--sa-text)]">{stats?.femaleOccupied}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* BLOCKS & ROOMS TAB */}
        <TabsContent value="blocks" className="mt-0 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            
            {/* Create block / room forms */}
            <div className="space-y-6">
              <Card className={quietCard}>
                <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Add hostel block</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Create a new block for housing students</CardDescription>
                </CardHeader>
                <CardContent className="pt-5">
                  <form onSubmit={handleCreateBlock} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="blockName" className={fieldLabel}>Block name / hostel code</Label>
                      <Input 
                        id="blockName" 
                        placeholder="e.g. Mandela Hall" 
                        value={newBlock.name}
                        onChange={e => setNewBlock({ ...newBlock, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="genderPolicy" className={fieldLabel}>Gender policy</Label>
                      <Select 
                        value={newBlock.gender_policy}
                        onValueChange={val => setNewBlock({ ...newBlock, gender_policy: val })}
                      >
                        <SelectTrigger id="genderPolicy" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {allowedGenders.map(g => (
                            <SelectItem key={g} value={g}>{g} Students</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button type="submit" disabled={submitting} className={cn(primaryBtn, "w-full")}>
                      {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                      Add hostel block
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Add room</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Create a dormitory room in a block</CardDescription>
                </CardHeader>
                <CardContent className="pt-5">
                  <form onSubmit={handleCreateRoom} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="targetBlock" className={fieldLabel}>Hostel block</Label>
                      <Select 
                        value={newRoom.block_id}
                        onValueChange={val => setNewRoom({ ...newRoom, block_id: val })}
                      >
                        <SelectTrigger id="targetBlock" className="w-full">
                          <SelectValue placeholder="Select block" />
                        </SelectTrigger>
                        <SelectContent>
                          {blocks.map(b => (
                            <SelectItem key={b.id} value={b.id}>{b.name} ({b.gender_policy})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="roomNum" className={fieldLabel}>Room number / ID</Label>
                      <Input 
                        id="roomNum" 
                        placeholder="e.g. Room 101" 
                        value={newRoom.room_number}
                        onChange={e => setNewRoom({ ...newRoom, room_number: e.target.value })}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="capacity" className={fieldLabel}>Bed capacity</Label>
                      <Input 
                        id="capacity" 
                        type="number"
                        min="1"
                        placeholder="e.g. 4" 
                        value={newRoom.capacity}
                        onChange={e => setNewRoom({ ...newRoom, capacity: e.target.value })}
                        required
                      />
                    </div>
                    <Button type="submit" disabled={submitting} className={cn(primaryBtn, "w-full")}>
                      {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                      Create room
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>

            {/* List of blocks & rooms */}
            <div className="space-y-4 lg:col-span-2">
              <h3 className="sa-register-rule inline-block text-base font-medium text-[color:var(--sa-text)]">Hostel blocks & rooms</h3>
              
              {blocks.map(b => {
                const blockRooms = rooms.filter(r => r.block_id === b.id);
                const isExpanded = expandedBlockId === b.id;
                
                return (
                  <Card key={b.id} className={cn(quietCard, "overflow-hidden")}>
                    <div 
                      className="sa-ease flex cursor-pointer items-center justify-between gap-4 p-4 hover:bg-[color:var(--sa-raised)]/60"
                      onClick={() => setExpandedBlockId(isExpanded ? null : b.id)}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Building2 className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-medium text-[color:var(--sa-text)]">{b.name}</h4>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                              {b.gender_policy} policy
                            </span>
                            <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                              {blockRooms.length} rooms ({blockRooms.reduce((acc, curr) => acc + curr.capacity, 0)} beds)
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" 
                          onClick={(e) => { e.stopPropagation(); handleDeleteBlock(b.id); }}
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease">
                          {isExpanded ? <ChevronUp className="h-4 w-4" strokeWidth={1.5} /> : <ChevronDown className="h-4 w-4" strokeWidth={1.5} />}
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <CardContent className="border-t border-[color:var(--sa-hairline)] p-0">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left">
                            <thead>
                              <tr className="border-b border-[color:var(--sa-hairline)]">
                                <th className={thClass}>Room number</th>
                                <th className={cn(thClass, "text-right")}>Beds capacity</th>
                                <th className={cn(thClass, "text-right")}>Allocated beds</th>
                                <th className={cn(thClass, "text-center")}>Status</th>
                                <th className={cn(thClass, "text-right")}>Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[color:var(--sa-hairline)]">
                              {blockRooms.map(r => {
                                const occupiedCount = allocations.filter(a => a.room_id === r.id).length;
                                const isFull = occupiedCount >= r.capacity;
                                return (
                                  <tr key={r.id} className="sa-ease hover:bg-[color:var(--sa-raised)]/60">
                                    <td className={cn(tdClass, "font-medium tabular-nums text-[color:var(--sa-text)]")}>{r.room_number}</td>
                                    <td className={cn(tdClass, "text-right tabular-nums text-[color:var(--sa-text-2)]")}>{r.capacity}</td>
                                    <td className={cn(tdClass, "text-right tabular-nums text-[color:var(--sa-text-2)]")}>{occupiedCount}</td>
                                    <td className={cn(tdClass, "text-center")}>
                                      {isFull ? (
                                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                                          Full
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                                          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                                          {r.capacity - occupiedCount} vacant
                                        </span>
                                      )}
                                    </td>
                                    <td className={cn(tdClass, "text-right")}>
                                      <Button 
                                        variant="ghost" 
                                        size="icon" 
                                        className="h-8 w-8 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" 
                                        onClick={() => handleDeleteRoom(r.id)}
                                      >
                                        <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                                      </Button>
                                    </td>
                                  </tr>
                                );
                              })}
                              {blockRooms.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-[color:var(--sa-text-3)]">No rooms added to this block yet.</td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </CardContent>
                    )}
                  </Card>
                );
              })}

              {blocks.length === 0 && (
                <div className="rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-4 py-12 text-center text-sm text-[color:var(--sa-text-3)]">
                  No hostel blocks created. Set up your hostel infrastructure using the panel on the left.
                </div>
              )}
            </div>

          </div>
        </TabsContent>

        {/* ALLOCATIONS TAB */}
        <TabsContent value="allocations" className="mt-0 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            
            {/* Allocation Form */}
            <Card className={cn(quietCard, "h-fit")}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">New bed allocation</CardTitle>
                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Assign a boarding student to a room</CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <form onSubmit={handleCreateAllocation} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="studentSelect" className={fieldLabel}>Boarding student</Label>
                    <Select 
                      value={newAllocation.student_id}
                      onValueChange={val => setNewAllocation({ ...newAllocation, student_id: val })}
                    >
                      <SelectTrigger id="studentSelect" className="w-full">
                        <SelectValue placeholder="Select student" />
                      </SelectTrigger>
                      <SelectContent>
                        {students
                          .filter(s => s.boarding_type === 'Boarder')
                          .map(s => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.full_name} ({s.gender}, Grade {s.grade || 'N/A'})
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <p className={caption}>Only showing students configured as "Boarder" in their profiles.</p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="roomSelect" className={fieldLabel}>Dormitory room</Label>
                    <Select 
                      value={newAllocation.room_id}
                      onValueChange={val => setNewAllocation({ ...newAllocation, room_id: val })}
                    >
                      <SelectTrigger id="roomSelect" className="w-full">
                        <SelectValue placeholder="Select room" />
                      </SelectTrigger>
                      <SelectContent>
                        {rooms
                          .filter(r => {
                            const occupiedCount = allocations.filter(a => a.room_id === r.id).length;
                            return occupiedCount < r.capacity; // Only rooms with capacity
                          })
                          .map(r => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.accommodation_blocks?.name} — {r.room_number} ({r.accommodation_blocks?.gender_policy} block)
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="academicYear" className={fieldLabel}>Academic year</Label>
                    <Input 
                      id="academicYear" 
                      value={newAllocation.academic_year}
                      onChange={e => setNewAllocation({ ...newAllocation, academic_year: e.target.value })}
                      required
                      className="tabular-nums"
                    />
                  </div>

                  <Button type="submit" disabled={submitting} className={cn(primaryBtn, "w-full")}>
                    {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <PlusCircle className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                    Assign room allocation
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* Allocations Table */}
            <div className="space-y-4 lg:col-span-2">
              <h3 className="sa-register-rule inline-block text-base font-medium text-[color:var(--sa-text)]">Active room assignments</h3>
              
              <Card className={cn(quietCard, "overflow-hidden")}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]">
                        <th className={thClass}>Student name</th>
                        <th className={thClass}>Gender</th>
                        <th className={thClass}>Hostel block</th>
                        <th className={cn(thClass, "text-right")}>Room no.</th>
                        <th className={cn(thClass, "text-right")}>Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[color:var(--sa-hairline)]">
                      {allocations.map(a => (
                        <tr key={a.id} className="sa-ease hover:bg-[color:var(--sa-raised)]/60">
                          <td className={tdClass}>
                            <p className="font-medium text-[color:var(--sa-text)]">{a.student?.full_name || 'Unknown student'}</p>
                            <p className="mt-0.5 text-xs tabular-nums text-[color:var(--sa-text-3)]">Grade {a.student?.grade || 'N/A'}</p>
                          </td>
                          <td className={tdClass}>
                            <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                              {a.student?.gender}
                            </span>
                          </td>
                          <td className={tdClass}>
                            <p className="font-medium text-[color:var(--sa-text)]">{a.room?.block?.name}</p>
                            <p className="mt-0.5 text-xs text-[color:var(--sa-text-3)]">{a.room?.block?.gender_policy} block</p>
                          </td>
                          <td className={cn(tdClass, "text-right font-medium tabular-nums text-[color:var(--sa-text)]")}>
                            {a.room?.room_number}
                          </td>
                          <td className={cn(tdClass, "text-right")}>
                            <Button 
                              variant="ghost" 
                              size="sm"
                              className="h-8 px-2 text-xs font-medium text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" 
                              onClick={() => handleVacateAllocation(a.id)}
                            >
                              Vacate
                            </Button>
                          </td>
                        </tr>
                      ))}
                      {allocations.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-12 text-center text-sm text-[color:var(--sa-text-3)]">No students allocated to beds yet. Use the assignment panel to assign student rooms.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>

          </div>
        </TabsContent>

        {/* APPLICATIONS TAB */}
        <TabsContent value="applications" className="mt-0">
          <Card className={cn(quietCard, "overflow-hidden")}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]">
                    <th className={thClass}>Student name</th>
                    <th className={thClass}>Gender</th>
                    <th className={thClass}>Preferred block</th>
                    <th className={thClass}>Notes</th>
                    <th className={thClass}>Date submitted</th>
                    <th className={thClass}>Status</th>
                    <th className={cn(thClass, "text-right")}>Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sa-hairline)]">
                  {applications.map(app => (
                    <tr key={app.id} className="sa-ease hover:bg-[color:var(--sa-raised)]/60">
                      <td className={cn(tdClass, "font-medium text-[color:var(--sa-text)]")}>{app.student?.full_name}</td>
                      <td className={tdClass}>
                        <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">{app.student?.gender}</span>
                      </td>
                      <td className={cn(tdClass, "text-[color:var(--sa-text-2)]")}>{app.preferred_block?.name || 'Any'}</td>
                      <td className={cn(tdClass, "max-w-xs truncate text-xs text-[color:var(--sa-text-3)]")}>{app.notes || 'None'}</td>
                      <td className={cn(tdClass, "whitespace-nowrap text-xs tabular-nums text-[color:var(--sa-text-3)]")}>{new Date(app.created_at).toLocaleDateString()}</td>
                      <td className={tdClass}>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                          <span className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            app.status === 'Pending' ? "bg-amber-500" :
                            app.status === 'Approved' ? "bg-[color:var(--sa-positive)]" :
                            app.status === 'Rejected' ? "bg-[color:var(--sa-negative)]" :
                            "bg-[color:var(--sa-text-3)]"
                          )} />
                          {app.status}
                        </span>
                      </td>
                      <td className={cn(tdClass, "text-right")}>
                        {app.status === 'Pending' ? (
                          <div className="flex justify-end gap-1">
                            <Button 
                              size="sm" 
                              variant="ghost" 
                              className="h-8 w-8 p-0 text-[color:var(--sa-positive)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-positive)] sa-ease" 
                              onClick={() => handleUpdateAppStatus(app.id, 'Approved')}
                            >
                              <Check className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                            <Button 
                              size="sm" 
                              variant="ghost" 
                              className="h-8 w-8 p-0 text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" 
                              onClick={() => handleUpdateAppStatus(app.id, 'Rejected')}
                            >
                              <X className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[color:var(--sa-text-3)]">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {applications.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-sm text-[color:var(--sa-text-3)]">No boarding applications received yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
