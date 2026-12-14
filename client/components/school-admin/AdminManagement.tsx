
import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Search,
  MoreVertical,
  Trash2,
  Loader2,
  ShieldAlert,
  Info,
  ShieldCheck,
  KeyRound,
  UserPlus
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncFetch } from '@/lib/syncService';
import { getProfileSchoolId, schoolCacheKey } from '@/lib/schoolScope';
import { cn } from '@/lib/utils';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const cardHeader = "border-b border-[color:var(--sa-hairline)] p-5 pb-4";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const chip = "inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)]";
const th = "h-9 px-3 text-xs font-medium text-[color:var(--sa-text-3)]";
const td = "px-3 py-2.5";
const rowClass = "border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]";
const headRowClass = "border-[color:var(--sa-hairline)] hover:bg-transparent";
const quietDialog = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const dialogTitle = "text-lg font-medium text-[color:var(--sa-text)]";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const inputIcon = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]";

// Schema for creating a school admin
const adminSchema = z.object({
  full_name: z.string().min(2, "Full name is required"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.string().min(1, "Role is required"),
});

const ROLE_OPTIONS = [
  { id: 'school_admin', name: 'School Admin', description: 'Full system access & user management.' },
  { id: 'registrar', name: 'Registrar', description: 'Student & teacher records management.' },
  { id: 'exam_officer', name: 'Exam Officer', description: 'Grades, assessments & report cards.' },
  { id: 'accounts', name: 'Accounts / Bursar', description: 'Financial records & fee management.' },
  { id: 'content_manager', name: 'Content Manager', description: 'Website content & blog publication.' },
  { id: 'academic_auditor', name: 'Academic Auditor', description: 'View performance data & reports.' },
];

interface AdminProfile {
  id: string;
  full_name: string;
  email?: string;
  role: string;
  secondary_role?: string | null;
  created_at?: string;
}

export default function AdminManagement() {
  const [admins, setAdmins] = useState<AdminProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [assignTeacherTargetId, setAssignTeacherTargetId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const { toast } = useToast();

  const form = useForm<z.infer<typeof adminSchema>>({
    resolver: zodResolver(adminSchema),
    defaultValues: {
      full_name: '',
      email: '',
      password: '',
      role: 'school_admin',
    },
  });

  // Fetch admins on mount
  useEffect(() => {
    fetchAdmins();
  }, []);

  const fetchAdmins = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const schoolId = await getProfileSchoolId();
      const data = await syncFetch('/api/school/admins', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: schoolCacheKey('school-admins', schoolId)
      });

      setAdmins(data || []);
    } catch (error: any) {
      console.error('Error fetching admins:', error);
      toast({
        title: "Error",
        description: "Failed to load admin users.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (values: z.infer<typeof adminSchema>) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/admins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(values)
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Admin creation queued for sync.",
        });
      } else {
        toast({
          title: "Success",
          description: "School admin created successfully.",
        });
      }

      setIsDialogOpen(false);
      form.reset();
      fetchAdmins();
    } catch (error: any) {
      console.error('Error creating admin:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to create admin.",
        variant: "destructive",
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/admins/${deleteTargetId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Admin deletion queued for sync." });
      } else {
        toast({ title: "Success", description: "Admin removed successfully." });
      }
      setDeleteTargetId(null);
      fetchAdmins();
    } catch (error: any) {
      console.error('Error deleting admin:', error);
      toast({ title: "Error", description: error.message || "Failed to delete admin.", variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTargetId || !newPassword) return;
    if (newPassword.length < 6) {
      toast({ title: "Error", description: "Password must be at least 6 characters.", variant: "destructive" });
      return;
    }

    setIsResetting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/admins/${resetTargetId}/reset-password`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}` 
        },
        body: JSON.stringify({ newPassword })
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Password reset queued for sync." });
      } else {
        toast({ title: "Success", description: "Password reset successfully." });
      }
      setResetTargetId(null);
      setNewPassword('');
    } catch (error: any) {
      console.error('Error resetting password:', error);
      toast({ title: "Error", description: error.message || "Failed to reset password.", variant: "destructive" });
    } finally {
      setIsResetting(false);
    }
  };

  const handleAssignTeacher = async () => {
    if (!assignTeacherTargetId) return;
    setIsAssigning(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/admins/${assignTeacherTargetId}/assign-teacher`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Teacher role assignment queued for sync." });
      } else {
        toast({ title: "Success", description: "Teacher role assigned successfully." });
      }
      setAssignTeacherTargetId(null);
      fetchAdmins();
    } catch (error: any) {
      console.error('Error assigning teacher role:', error);
      toast({ title: "Error", description: error.message || "Failed to assign teacher role.", variant: "destructive" });
    } finally {
      setIsAssigning(false);
    }
  };

  const filteredAdmins = admins.filter(admin =>
    admin.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    admin.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Admin management</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage school administrators who have access to this dashboard.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button className={primaryBtn}>
              <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Add admin
            </Button>
          </DialogTrigger>
          <DialogContent className={quietDialog}>
            <DialogHeader>
              <DialogTitle className={dialogTitle}>Add school admin</DialogTitle>
              <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                Create a new administrator account for your school dashboard.
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="full_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={fieldLabel}>Full name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. John Banda" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={fieldLabel}>Email</FormLabel>
                      <FormControl>
                        <Input placeholder="admin@school.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={fieldLabel}>Password</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="At least 6 characters" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={fieldLabel}>Role</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROLE_OPTIONS.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                              {role.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                   <div className="flex items-start gap-2">
                     <Info className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                     <div className="text-xs text-[color:var(--sa-text-2)]">
                       <p className="mb-1 text-sm font-medium text-[color:var(--sa-text)]">Role capabilities</p>
                       <p>{ROLE_OPTIONS.find(r => r.id === form.watch('role'))?.description}</p>
                     </div>
                   </div>
                </div>
                <DialogFooter className="gap-2">
                  <Button type="submit" className={primaryBtn} disabled={form.formState.isSubmitting}>
                    {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
                    Create admin
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className={quietCard}>
        <CardHeader className={cardHeader}>
          <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Administrators</CardTitle>
          <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
            Accounts with administrative access: {filteredAdmins.length}
          </CardDescription>
          <div className="mt-4">
            <div className="relative w-full max-w-sm">
              <Search className={inputIcon} strokeWidth={1.5} />
              <Input
                type="search"
                placeholder="Search admins..."
                className="h-9 pl-9"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-5">
          <Table>
            <TableHeader>
              <TableRow className={headRowClass}>
                <TableHead className={th}>Name</TableHead>
                <TableHead className={th}>Email</TableHead>
                <TableHead className={th}>Role</TableHead>
                <TableHead className={cn(th, "text-right")}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow className={headRowClass}>
                  <TableCell colSpan={4} className="h-24 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  </TableCell>
                </TableRow>
              ) : filteredAdmins.length === 0 ? (
                <TableRow className={headRowClass}>
                  <TableCell colSpan={4} className={cn(td, "h-24 text-center text-sm text-[color:var(--sa-text-3)]")}>
                    No administrators found.
                  </TableCell>
                </TableRow>
              ) : (
                filteredAdmins.map((admin) => (
                  <TableRow key={admin.id} className={rowClass}>
                    <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>{admin.full_name}</TableCell>
                    <TableCell className={cn(td, "text-sm text-[color:var(--sa-text-2)]")}>{admin.email}</TableCell>
                    <TableCell className={td}>
                      <div className="flex items-center gap-2">
                        {admin.role === 'school_admin' ? (
                          <ShieldCheck className="h-4 w-4 text-[color:var(--sa-accent)]" strokeWidth={1.5} />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                        )}
                        <span className="font-medium capitalize text-[color:var(--sa-text)]">
                          {admin.role.replace('_', ' ')}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className={cn(td, "text-right")}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease">
                            <span className="sr-only">Open menu</span>
                            <MoreVertical className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Actions</DropdownMenuLabel>
                           <DropdownMenuSeparator />
                           <DropdownMenuItem
                             className="cursor-pointer"
                             onClick={() => {
                               setResetTargetId(admin.id);
                               setNewPassword('');
                             }}
                           >
                             <KeyRound className="mr-2 h-4 w-4" strokeWidth={1.5} />
                             Reset password
                           </DropdownMenuItem>
                           {admin.secondary_role !== 'teacher' && (
                             <DropdownMenuItem
                               className="cursor-pointer"
                               onClick={() => setAssignTeacherTargetId(admin.id)}
                             >
                               <UserPlus className="mr-2 h-4 w-4" strokeWidth={1.5} />
                               Assign teacher role
                             </DropdownMenuItem>
                           )}
                           <DropdownMenuSeparator />
                           <DropdownMenuItem
                             className="cursor-pointer text-[color:var(--sa-negative)] focus:text-[color:var(--sa-negative)]"
                             onClick={() => setDeleteTargetId(admin.id)}
                           >
                             <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
                             Remove access
                           </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Remove admin access?"
        description="Are you sure you want to remove this administrator? They will lose access to the school dashboard. This action cannot be undone."
        confirmLabel="Remove admin"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={!!assignTeacherTargetId}
        onOpenChange={(open) => !open && setAssignTeacherTargetId(null)}
        title="Assign teacher role?"
        description={`This will allow ${admins.find(a => a.id === assignTeacherTargetId)?.full_name} to also access the teacher portal and be assigned to classes/subjects.`}
        confirmLabel="Assign role"
        variant="info"
        loading={isAssigning}
        onConfirm={handleAssignTeacher}
      />

       <Dialog open={!!resetTargetId} onOpenChange={(open) => !open && setResetTargetId(null)}>
         <DialogContent className={quietDialog}>
           <DialogHeader>
             <DialogTitle className={dialogTitle}>Reset administrator password</DialogTitle>
             <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
               Enter a new password for {admins.find(a => a.id === resetTargetId)?.full_name}.
             </DialogDescription>
           </DialogHeader>
           <div className="space-y-4 py-4">
             <div className="space-y-2">
               <Label htmlFor="new-password" className={fieldLabel}>New password</Label>
               <Input
                 id="new-password"
                 type="password"
                 placeholder="Enter 6+ characters"
                 value={newPassword}
                 onChange={(e) => setNewPassword(e.target.value)}
                 autoFocus
               />
             </div>
           </div>
           <DialogFooter className="gap-2">
             <Button variant="outline" className={outlineBtn} onClick={() => setResetTargetId(null)}>Cancel</Button>
             <Button className={primaryBtn} onClick={handleResetPassword} disabled={isResetting}>
               {isResetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
               Update password
             </Button>
           </DialogFooter>
         </DialogContent>
       </Dialog>
    </div>
  );
}
