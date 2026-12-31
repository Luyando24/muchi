import React, { useState, useEffect } from 'react';
import {
  Building,
  Plus,
  Search,
  MoreHorizontal,
  Edit,
  Trash2,
  Loader2,
  ExternalLink,
  UserX,
  Users
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import SchoolDetails from './SchoolDetails';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PaginationControls } from '@/components/ui/pagination-controls';

// Schema for creating/editing a school
const schoolSchema = z.object({
  name: z.string().min(2, "School name is required"),
  slug: z.string().min(2, "Slug is required").regex(/^[a-z0-9-]+$/, "Slug must be lowercase, numbers, and hyphens only"),
  plan: z.string().default('Standard'),
  address: z.string().optional(),
  contact_email: z.string().email().optional().or(z.literal('')),
});

interface License {
  id: string;
  status: 'active' | 'expired' | 'suspended' | 'pending';
  start_date: string;
  end_date: string;
  plan: string;
  license_key: string;
  created_at: string;
}

interface School {
  id: string;
  name: string;
  slug: string;
  plan: string;
  address?: string;
  contact_email?: string;
  status?: string;
  onboarding_status?: string;
  created_at: string;
  school_licenses?: License[];
  school_contact_logs?: { contacted_at: string; channel: string }[];
  teacher_count?: number;
  student_count?: number;
}

export default function SchoolManagement({ sharedData }: { sharedData?: any }) {
  const [schools, setSchools] = useState<School[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingSchool, setEditingSchool] = useState<School | null>(null);

  const getDisplayOnboardingStatus = (school: School) => {
    const tc = school.teacher_count || 0;
    const sc = school.student_count || 0;
    if (school.onboarding_status === 'Active & Onboarded' || (tc > 20 && sc > 500)) {
      return 'Active & Onboarded';
    }
    if (school.onboarding_status === 'In Progress' || (tc >= 5 && sc >= 100)) {
      return 'In Progress';
    }
    return 'Pending';
  };

  // License Management State
  const [isLicenseDialogOpen, setIsLicenseDialogOpen] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState<School | null>(null);
  const [licenseDuration, setLicenseDuration] = useState(1);
  const [generatingLicense, setGeneratingLicense] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewingSchool, setViewingSchool] = useState<School | null>(null);
  const [teacherDeleteTargetId, setTeacherDeleteTargetId] = useState<string | null>(null);
  const [isDeletingTeachers, setIsDeletingTeachers] = useState(false);

  // Custom Pricing Subscription Plans
  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlanName, setSelectedPlanName] = useState<string>('');
  const [selectedDurationOption, setSelectedDurationOption] = useState<string>('');

  const getDurationOptions = (plan: any): Array<{ label: string; value: string; months?: number; days?: number }> => {
    if (!plan) return [];
    
    const cycle = plan.billing_cycle;
    const durVal = plan.duration_value || 1;
    const durUnit = plan.duration_unit || 'months';

    if (cycle === 'termly') {
      return [
        { label: "1 Term (4 Months)", months: 4, value: "4m" },
        { label: "2 Terms (8 Months)", months: 8, value: "8m" },
        { label: "3 Terms / Full Year (12 Months)", months: 12, value: "12m" },
        { label: "6 Terms / 2 Years (24 Months)", months: 24, value: "24m" }
      ];
    } else if (cycle === 'yearly') {
      return [
        { label: "1 Year (12 Months)", months: 12, value: "12m" },
        { label: "2 Years (24 Months)", months: 24, value: "24m" },
        { label: "3 Years (36 Months)", months: 36, value: "36m" }
      ];
    } else if (cycle === 'monthly') {
      return [
        { label: "1 Month", months: 1, value: "1m" },
        { label: "3 Months (1 Term)", months: 3, value: "3m" },
        { label: "6 Months", months: 6, value: "6m" },
        { label: "12 Months / Full Year", months: 12, value: "12m" },
        { label: "24 Months / 2 Years", months: 24, value: "24m" }
      ];
    } else {
      if (durUnit === 'days') {
        return [
          { label: `1 Period (${durVal} Days)`, days: durVal, value: `${durVal}d` },
          { label: `2 Periods (${durVal * 2} Days)`, days: durVal * 2, value: `${durVal * 2}d` },
          { label: `3 Periods (${durVal * 3} Days)`, days: durVal * 3, value: `${durVal * 3}d` },
          { label: `6 Periods (${durVal * 6} Days)`, days: durVal * 6, value: `${durVal * 6}d` }
        ];
      } else {
        return [
          { label: `1 Period (${durVal} Months)`, months: durVal, value: `${durVal}m` },
          { label: `2 Periods (${durVal * 2} Months)`, months: durVal * 2, value: `${durVal * 2}m` },
          { label: `3 Periods (${durVal * 3} Months)`, months: durVal * 3, value: `${durVal * 3}m` },
          { label: `6 Periods (${durVal * 6} Months)`, months: durVal * 6, value: `${durVal * 6}m` }
        ];
      }
    }
  };

  useEffect(() => {
    const plan = plans.find(p => p.name === selectedPlanName);
    if (plan) {
      const opts = getDurationOptions(plan);
      if (opts.length > 0) {
        setSelectedDurationOption(opts[0].value);
      }
    }
  }, [selectedPlanName, plans]);

  const { toast } = useToast();

  // Tab & Pagination states for Schools Table
  const [activeTab, setActiveTab] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Pagination states for Licenses Table
  const [licensePage, setLicensePage] = useState(1);
  const [licensePageSize, setLicensePageSize] = useState(5);

  // Reset page when tab or search query changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchQuery]);

  // Reset license page when selectedSchool changes
  useEffect(() => {
    setLicensePage(1);
  }, [selectedSchool?.id]);

  const form = useForm<z.infer<typeof schoolSchema>>({
    resolver: zodResolver(schoolSchema),
    defaultValues: {
      name: '',
      slug: '',
      plan: 'Standard',
      address: '',
      contact_email: '',
    },
  });

  // Fetch schools on mount or when sharedData changes
  useEffect(() => {
    fetchSchools();
    fetchPlans();
  }, [sharedData]);

  const fetchPlans = async () => {
    try {
      const { data, error } = await supabase
        .from('subscription_plans')
        .select('*')
        .eq('is_active', true)
        .order('price', { ascending: true });
      if (error) throw error;
      setPlans(data || []);
    } catch (error: any) {
      console.error('Error fetching subscription plans:', error);
    }
  };

  // Sync selectedSchool with schools list when it updates (to keep dialog data fresh)
  useEffect(() => {
    if (selectedSchool) {
      const updated = schools.find(s => s.id === selectedSchool.id);
      if (updated) {
        setSelectedSchool(updated);
      }
    }
  }, [schools]);

  const fetchSchools = async () => {
    setLoading(true);
    try {
      // 1. Fetch schools, licenses and logs
      const schoolsRes = await supabase
        .from('schools')
        .select('*, school_licenses(*), school_contact_logs(contacted_at, channel)')
        .order('created_at', { ascending: false });

      if (schoolsRes.error) throw schoolsRes.error;

      // 2. Map student & teacher counts
      const schoolTeacherCounts: Record<string, number> = {};
      const schoolStudentCounts: Record<string, number> = {};

      if (sharedData?.schoolsWithStats) {
        sharedData.schoolsWithStats.forEach((s: any) => {
          schoolTeacherCounts[s.id] = s.teacher_count || 0;
          schoolStudentCounts[s.id] = s.student_count || 0;
        });
      } else {
        const countsRes = await supabase
          .from('school_profile_counts')
          .select('*');
        if (countsRes.error) {
          console.warn('Fallback profile counts fetch failed:', countsRes.error);
        } else if (countsRes.data) {
          countsRes.data.forEach((row: any) => {
            schoolTeacherCounts[row.school_id] = row.teacher_count || 0;
            schoolStudentCounts[row.school_id] = row.student_count || 0;
          });
        }
      }

      const schoolsWithCounts = (schoolsRes.data || []).map((s: any) => ({
        ...s,
        teacher_count: schoolTeacherCounts[s.id] || 0,
        student_count: schoolStudentCounts[s.id] || 0
      }));

      setSchools(schoolsWithCounts);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error fetching schools",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const getActiveLicense = (school: School) => {
    if (!school.school_licenses) return null;
    return school.school_licenses.find(l =>
      l.status === 'active' && new Date(l.end_date) > new Date()
    );
  };

  const handleGenerateLicense = async () => {
    if (!selectedSchool) return;

    setGeneratingLicense(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const plan = plans.find(p => p.name === selectedPlanName);
      if (!plan) throw new Error("Please select a subscription plan");

      const options = getDurationOptions(plan);
      const selectedOpt = options.find(o => o.value === selectedDurationOption) || options[0];
      if (!selectedOpt) throw new Error("Please select a subscription duration");

      const bodyData: any = {
        schoolId: selectedSchool.id,
        plan: selectedPlanName
      };

      if (selectedOpt.days) {
        bodyData.durationDays = selectedOpt.days;
      } else if (selectedOpt.months) {
        bodyData.durationMonths = selectedOpt.months;
      } else {
        bodyData.durationYears = 1;
      }

      const response = await fetch('/api/admin/licenses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(bodyData)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to generate license');
      }

      toast({
        title: "Success",
        description: "License generated successfully",
      });

      fetchSchools();
    } catch (error: any) {
      console.error('Error generating license:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to generate license",
        variant: "destructive"
      });
    } finally {
      setGeneratingLicense(false);
    }
  };

  const handleExtendLicense = async (licenseId: string, currentEndDate: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const newEndDate = new Date(currentEndDate);
      newEndDate.setFullYear(newEndDate.getFullYear() + 1);

      const response = await fetch(`/api/admin/licenses/${licenseId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ end_date: newEndDate.toISOString() })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to extend license');
      }

      toast({ title: "License extended by 1 year" });
      fetchSchools();
    } catch (error: any) {
      console.error('Error extending license:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to extend license",
        variant: "destructive"
      });
    }
  };

  const handleRevokeLicense = async (licenseId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const response = await fetch(`/api/admin/licenses/${licenseId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ status: 'suspended' })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to revoke license');
      }

      toast({ title: "License revoked successfully" });
      fetchSchools();
    } catch (error: any) {
      console.error('Error revoking license:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to revoke license",
        variant: "destructive"
      });
    }
  };

  const handleCreateOrUpdate = async (values: z.infer<typeof schoolSchema>) => {
    try {
      if (editingSchool) {
        // Update
        const { error } = await supabase
          .from('schools')
          .update(values)
          .eq('id', editingSchool.id);

        if (error) throw error;
        toast({ title: "School updated successfully" });
      } else {
        // Create (Call backend API for robust creation logic if needed, or direct DB)
        // Using direct DB here as System Admin has full access via RLS
        const { error } = await supabase
          .from('schools')
          .insert(values);

        if (error) throw error;
        toast({ title: "School created successfully" });
      }

      setIsDialogOpen(false);
      form.reset();
      setEditingSchool(null);
      fetchSchools();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Operation failed",
        description: error.message,
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const response = await fetch(`/api/admin/schools/${deleteTargetId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete school');
      }

      toast({ title: "School deleted successfully" });
      setDeleteTargetId(null);
      fetchSchools();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error.message,
      });
    } finally {
      setIsDeleting(false);
    }
  };
  const handleDeleteTeachers = async () => {
    if (!teacherDeleteTargetId) return;
    setIsDeletingTeachers(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();

      const response = await fetch(`/api/admin/schools/${teacherDeleteTargetId}/teachers/permanent`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete teachers');
      }

      toast({ title: "All teachers deleted permanently" });
      setTeacherDeleteTargetId(null);
      fetchSchools();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Deletion failed",
        description: error.message,
      });
    } finally {
      setIsDeletingTeachers(false);
    }
  };


  const openEditDialog = (school: School) => {
    setEditingSchool(school);
    form.reset({
      name: school.name,
      slug: school.slug,
      plan: school.plan,
      address: school.address || '',
      contact_email: school.contact_email || '',
    });
    setIsDialogOpen(true);
  };

  const openCreateDialog = () => {
    setEditingSchool(null);
    form.reset({
      name: '',
      slug: '',
      plan: 'Standard',
      address: '',
      contact_email: '',
    });
    setIsDialogOpen(true);
  };

  // Sort and filter schools based on activeTab
  const getFilteredAndSortedSchools = () => {
    let result = [...schools];

    const hasActiveLicense = (s: School) => !!getActiveLicense(s);
    const hasExpiredLicense = (s: School) => {
      if (!s.school_licenses || s.school_licenses.length === 0) return false;
      return !getActiveLicense(s);
    };

    const isOverdueRegistration = (s: School) => {
      const createdTime = new Date(s.created_at).getTime();
      const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      return createdTime < thirtyDaysAgo && !hasActiveLicense(s);
    };

    // Filter by search query first
    if (searchQuery) {
      result = result.filter(school =>
        school.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        school.slug.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    // Apply active tab filtering / sorting
    switch (activeTab) {
      case 'new':
        // Sort by created_at descending (newest first)
        result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        break;
      case 'oldest':
        // Sort by created_at ascending (oldest first)
        result.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        break;
      case 'paid':
        result = result.filter(s => hasActiveLicense(s));
        break;
      case 'overdue':
        result = result.filter(s => 
          hasExpiredLicense(s) || 
          isOverdueRegistration(s)
        );
        break;
      case 'unpaid':
        // Unpaid lists schools registered less than 30 days without an active license (not overdue yet)
        result = result.filter(s => 
          !hasActiveLicense(s) && 
          !isOverdueRegistration(s)
        );
        break;
      case 'active':
        result = result.filter(s => getDisplayOnboardingStatus(s) === 'Active & Onboarded');
        break;
      case 'in-progress':
        result = result.filter(s => getDisplayOnboardingStatus(s) === 'In Progress');
        break;
      case 'pending':
        result = result.filter(s => getDisplayOnboardingStatus(s) === 'Pending');
        break;
      case 'all':
      default:
        // Default sort: newest first
        result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        break;
    }

    return result;
  };

  const processedSchools = getFilteredAndSortedSchools();
  const totalItems = processedSchools.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const paginatedSchools = processedSchools.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const statusDotClass = (status: string) => cn(
    'h-1.5 w-1.5 shrink-0 rounded-full',
    status === 'Active & Onboarded' && 'bg-emerald-500',
    status === 'In Progress' && 'bg-primary',
    status === 'Pending' && 'bg-amber-500',
  );

  const licenseStatusDotClass = (status: string) => cn(
    'h-1.5 w-1.5 shrink-0 rounded-full',
    status === 'active'
      ? 'bg-emerald-500'
      : status === 'pending' || status === 'suspended'
        ? 'bg-amber-500'
        : 'bg-rose-500',
  );

  if (viewingSchool) {
    return (
      <SchoolDetails 
        schoolId={viewingSchool.id} 
        schoolName={viewingSchool.name} 
        onBack={() => setViewingSchool(null)} 
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-foreground">Schools</h2>
          <p className="text-sm text-muted-foreground mt-1">Registered schools, onboarding and license status.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreateDialog} className="w-full sm:w-auto">
              <Plus className="h-4 w-4" /> Add school
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingSchool ? 'Edit school' : 'Add school'}</DialogTitle>
              <DialogDescription>
                {editingSchool ? 'Update the school details below.' : 'Enter the details for the new school.'}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleCreateOrUpdate)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>School name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Chongwe Secondary" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="slug"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL slug</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. chongwe-secondary" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="plan"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Subscription plan</FormLabel>
                      <FormControl>
                        <Input placeholder="Standard, Premium, Enterprise" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="contact_email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact email</FormLabel>
                      <FormControl>
                        <Input placeholder="admin@school.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Address</FormLabel>
                      <FormControl>
                        <Input placeholder="City, Country" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <Button type="submit">
                    {editingSchool ? 'Save changes' : 'Create school'}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search schools"
              className="pl-8"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="flex w-full max-w-full h-auto justify-start gap-1 overflow-x-auto scrollbar-none bg-muted/50 p-1 rounded-lg border border-border">
            <TabsTrigger value="all" className="shrink-0 text-[13px] px-3 py-1.5">All</TabsTrigger>
            <TabsTrigger value="new" className="shrink-0 text-[13px] px-3 py-1.5">Newest</TabsTrigger>
            <TabsTrigger value="oldest" className="shrink-0 text-[13px] px-3 py-1.5">Oldest</TabsTrigger>
            <TabsTrigger value="paid" className="shrink-0 text-[13px] px-3 py-1.5">Paid subscriptions</TabsTrigger>
            <TabsTrigger value="overdue" className="shrink-0 text-[13px] px-3 py-1.5">Overdue &amp; grace</TabsTrigger>
            <TabsTrigger value="unpaid" className="shrink-0 text-[13px] px-3 py-1.5">Unpaid</TabsTrigger>
            <TabsTrigger value="active" className="shrink-0 text-[13px] px-3 py-1.5">Onboarded</TabsTrigger>
            <TabsTrigger value="in-progress" className="shrink-0 text-[13px] px-3 py-1.5">In progress</TabsTrigger>
            <TabsTrigger value="pending" className="shrink-0 text-[13px] px-3 py-1.5">Pending setup</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="rounded-lg border border-border overflow-x-auto w-full max-w-full">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead colSpan={1} className="text-xs">Name</TableHead>
              <TableHead className="text-xs">Onboarding</TableHead>
              <TableHead className="text-xs hidden md:table-cell">Last contact</TableHead>
              <TableHead className="text-xs hidden sm:table-cell">Plan</TableHead>
              <TableHead className="text-xs">License</TableHead>
              <TableHead className="text-xs hidden md:table-cell">Created</TableHead>
              <TableHead className="text-xs text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground mx-auto" />
                </TableCell>
              </TableRow>
            ) : paginatedSchools.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-[13px] text-muted-foreground">
                  No schools found
                </TableCell>
              </TableRow>
            ) : (
              paginatedSchools.map((school) => (
                <TableRow key={school.id}>
                  <TableCell className="py-3 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <Building className="h-4 w-4 shrink-0 text-muted-foreground" />
                      {school.name}
                    </div>
                  </TableCell>
                  <TableCell className="py-3">
                    {(() => {
                      const onboardingStatusDisplay = getDisplayOnboardingStatus(school);
                      return (
                        <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                          <span className={statusDotClass(onboardingStatusDisplay)} aria-hidden="true" />
                          {onboardingStatusDisplay}
                        </span>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="py-3 hidden md:table-cell">
                    {(() => {
                      if (!school.school_contact_logs || school.school_contact_logs.length === 0) {
                        return <span className="text-[13px] text-muted-foreground">Never contacted</span>;
                      }
                      
                      const latestContact = school.school_contact_logs.reduce((latest, current) => {
                        return new Date(current.contacted_at) > new Date(latest.contacted_at) ? current : latest;
                      }, school.school_contact_logs[0]);
                      
                      return (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[13px] font-medium text-foreground tabular-nums">{new Date(latestContact.contacted_at).toLocaleDateString()}</span>
                          <span className="text-xs text-muted-foreground">{latestContact.channel}</span>
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="py-3 hidden sm:table-cell text-[13px] text-muted-foreground">{school.plan}</TableCell>
                  <TableCell className="py-3">
                    {(() => {
                      const license = getActiveLicense(school);
                      if (license) {
                        return (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                            <span>Active until <span className="tabular-nums">{new Date(license.end_date).toLocaleDateString()}</span></span>
                          </span>
                        );
                      } else {
                        return (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
                            Expired or none
                          </span>
                        );
                      }
                    })()}
                  </TableCell>
                  <TableCell className="py-3 hidden md:table-cell text-[13px] text-muted-foreground tabular-nums">{new Date(school.created_at).toLocaleDateString()}</TableCell>
                  <TableCell className="py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0 text-muted-foreground">
                          <span className="sr-only">Open menu</span>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => {
                          setSelectedSchool(school);
                          setSelectedPlanName(school.plan || 'Standard');
                          setIsLicenseDialogOpen(true);
                        }}>
                          <Building className="mr-2 h-4 w-4" /> Manage license
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => {
                          const url = `${window.location.origin}/${school.slug}`;
                          window.open(url, '_blank');
                        }}>
                          <ExternalLink className="mr-2 h-4 w-4" /> Visit website
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setViewingSchool(school)}
                        >
                          <Users className="mr-2 h-4 w-4" /> View details &amp; staff
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => openEditDialog(school)}>
                          <Edit className="mr-2 h-4 w-4" /> Edit details
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setDeleteTargetId(school.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Delete school
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <PaginationControls
        currentPage={currentPage}
        totalPages={totalPages}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setCurrentPage(1);
        }}
        totalItems={totalItems}
      />

      <Dialog open={isLicenseDialogOpen} onOpenChange={setIsLicenseDialogOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Manage license - {selectedSchool?.name}</DialogTitle>
            <DialogDescription>
              Review license history and generate a new license.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* License History */}
            <div className="rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Key</TableHead>
                    <TableHead className="text-xs">Start date</TableHead>
                    <TableHead className="text-xs">End date</TableHead>
                    <TableHead className="text-xs text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const licenses = selectedSchool?.school_licenses || [];
                    const sortedLicenses = [...licenses].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
                    const totalLicenses = sortedLicenses.length;
                    const totalLicensePages = Math.ceil(totalLicenses / licensePageSize);
                    const paginatedLicenses = sortedLicenses.slice((licensePage - 1) * licensePageSize, licensePage * licensePageSize);

                    if (paginatedLicenses.length > 0) {
                      return (
                        <>
                          {paginatedLicenses.map((license) => {
                            const licenseStatusDisplay = license.status === 'active' && new Date(license.end_date) < new Date() ? 'expired' : license.status;
                            return (
                              <TableRow key={license.id}>
                                <TableCell className="py-3">
                                  <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground capitalize">
                                    <span className={licenseStatusDotClass(licenseStatusDisplay)} aria-hidden="true" />
                                    {licenseStatusDisplay}
                                  </span>
                                </TableCell>
                                <TableCell className="py-3 font-mono text-xs text-muted-foreground">{license.license_key.substring(0, 8)}...</TableCell>
                                <TableCell className="py-3 text-[13px] text-muted-foreground tabular-nums">{new Date(license.start_date).toLocaleDateString()}</TableCell>
                                <TableCell className="py-3 text-[13px] text-muted-foreground tabular-nums">{new Date(license.end_date).toLocaleDateString()}</TableCell>
                                <TableCell className="py-3 text-right space-x-2">
                                  {license.status === 'active' && new Date(license.end_date) > new Date() && (
                                    <>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleExtendLicense(license.id, license.end_date)}
                                      >
                                        Extend
                                      </Button>
                                      <Button
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => handleRevokeLicense(license.id)}
                                      >
                                        Revoke
                                      </Button>
                                    </>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                          <TableRow>
                            <TableCell colSpan={5} className="p-0">
                              <PaginationControls
                                currentPage={licensePage}
                                totalPages={totalLicensePages}
                                pageSize={licensePageSize}
                                onPageChange={setLicensePage}
                                onPageSizeChange={(size) => {
                                  setLicensePageSize(size);
                                  setLicensePage(1);
                                }}
                                totalItems={totalLicenses}
                              />
                            </TableCell>
                          </TableRow>
                        </>
                      );
                    } else {
                      return (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center text-[13px] text-muted-foreground py-4">
                            No licenses found
                          </TableCell>
                        </TableRow>
                      );
                    }
                  })()}
                </TableBody>
              </Table>
            </div>

            {/* Generate New License */}
            <div className="rounded-lg border border-border p-4 bg-muted/50">
              <h4 className="text-sm font-medium text-foreground mb-4">Generate new license</h4>
              <div className="flex flex-col md:flex-row items-start md:items-end gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="plan-select">Subscription plan</Label>
                  <Select value={selectedPlanName} onValueChange={setSelectedPlanName}>
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Select plan" />
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map((p) => (
                        <SelectItem key={p.id} value={p.name}>
                          {p.name} ({p.currency} {Number(p.price).toLocaleString()})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="duration">Duration</Label>
                  <Select 
                    value={selectedDurationOption} 
                    onValueChange={setSelectedDurationOption}
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Select duration" />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const plan = plans.find(p => p.name === selectedPlanName);
                        const opts = getDurationOptions(plan);
                        return opts.map(opt => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex-1 text-[13px] text-muted-foreground pb-2 space-y-1">
                  {(() => {
                    const plan = plans.find(p => p.name === selectedPlanName);
                    if (!plan) return null;
                    const price = Number(plan.price);
                    
                    const opts = getDurationOptions(plan);
                    const selectedOpt = opts.find(o => o.value === selectedDurationOption) || opts[0];
                    if (!selectedOpt) return null;

                    // Calculate number of cycles
                    let cycles = 1;
                    const planDurationVal = plan.duration_value || 1;
                    if (selectedOpt.days) {
                      cycles = selectedOpt.days / planDurationVal;
                    } else if (selectedOpt.months) {
                      cycles = selectedOpt.months / planDurationVal;
                    }

                    const totalCost = price * cycles;

                    // Calculate expiration date
                    const expDate = new Date();
                    if (selectedOpt.days) {
                      expDate.setDate(expDate.getDate() + selectedOpt.days);
                    } else if (selectedOpt.months) {
                      expDate.setMonth(expDate.getMonth() + selectedOpt.months);
                    }

                    return (
                      <>
                        <div>
                          Rate: <span className="font-medium text-foreground tabular-nums">{plan.currency} {price.toLocaleString()} ({plan.billing_cycle === 'termly' ? 'per term' : plan.billing_cycle === 'yearly' ? 'per year' : plan.billing_cycle === 'monthly' ? 'per month' : `per ${plan.duration_value} ${plan.duration_unit}`})</span>
                        </div>
                        <div>
                          Total cost: <span className="font-medium text-foreground tabular-nums">{plan.currency} {totalCost.toLocaleString()}</span>
                        </div>
                        <div>
                          Expires on: <span className="font-medium text-foreground tabular-nums">{expDate.toLocaleDateString()}</span>
                        </div>
                      </>
                    );
                  })()}
                </div>

                <Button onClick={handleGenerateLicense} disabled={generatingLicense}>
                  {generatingLicense ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      Generating
                    </>
                  ) : (
                    'Generate license'
                  )}
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsLicenseDialogOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete school"
        description="This permanently removes the school and its data. This cannot be undone."
        confirmLabel="Delete school"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />
      <ConfirmDialog
        open={!!teacherDeleteTargetId}
        onOpenChange={(open) => !open && setTeacherDeleteTargetId(null)}
        title="Delete all teachers"
        description="This permanently deletes every teacher at this school from the database and authentication. This cannot be undone."
        confirmLabel="Delete all teachers"
        variant="danger"
        loading={isDeletingTeachers}
        onConfirm={handleDeleteTeachers}
      />
    </div>
  );
}
