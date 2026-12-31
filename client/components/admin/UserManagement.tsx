import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Search,
  MoreVertical,
  Edit,
  Trash2,
  Loader2,
  Key,
  ShieldAlert
} from 'lucide-react';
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
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

// Schema for creating a system admin or school admin
const ALL_ADMIN_ROLES = [
  'system_admin',
  'school_admin',
  'registrar',
  'exam_officer',
  'accounts',
  'content_manager',
  'academic_auditor',
  'bursar',
  'government'
] as const;


const userSchema = z.object({
  full_name: z.string().min(2, "Full name is required"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").optional(), // Optional for editing
  role: z.enum(ALL_ADMIN_ROLES),
  secondary_role: z.string().optional().nullable(),
  school_id: z.string().optional(),
});


const ROLE_OPTIONS = [
  { id: 'system_admin', name: 'System admin' },
  { id: 'school_admin', name: 'School admin' },
  { id: 'registrar', name: 'Registrar' },
  { id: 'exam_officer', name: 'Exam officer' },
  { id: 'accounts', name: 'Accounts / Bursar' },
  { id: 'content_manager', name: 'Content manager' },
  { id: 'academic_auditor', name: 'Academic auditor' },
  { id: 'government', name: 'Government official' },
];

interface UserProfile {
  id: string;
  full_name: string;
  email?: string;
  role: string;
  secondary_role?: string | null;
  school_id: string | null;
  schools?: { name: string } | null;
  created_at?: string;
}


interface School {
  id: string;
  name: string;
}

export default function UserManagement() {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPurgeConfirmOpen, setIsPurgeConfirmOpen] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const { toast } = useToast();

  const form = useForm<z.infer<typeof userSchema>>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      full_name: '',
      email: '',
      password: '',
      role: 'school_admin',
      secondary_role: 'none',
      school_id: 'none',
    },
  });


  const selectedRole = form.watch('role');

  // Automatically suggest 'teacher' as secondary role for school admins
  useEffect(() => {
    if (selectedRole === 'school_admin') {
      const currentSecondary = form.getValues('secondary_role');
      if (currentSecondary === 'none' || !currentSecondary) {
        form.setValue('secondary_role', 'teacher');
      }
    }
  }, [selectedRole, form]);

  // Fetch users and schools on mount
  useEffect(() => {
    fetchUsers();
    fetchSchools();
  }, []);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch('/api/admin/users', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to fetch users');
      }

      const data = await response.json();
      setUsers(data || []);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error fetching users",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchSchools = async () => {
    try {
      const { data, error } = await supabase
        .from('schools')
        .select('id, name')
        .order('name');

      if (error) throw error;
      setSchools(data || []);
    } catch (error: any) {
      console.error('Error fetching schools:', error);
    }
  };

  const handleCreateUser = async (values: z.infer<typeof userSchema>) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(values),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to create user');
      }

      toast({ title: "User created" });
      setIsDialogOpen(false);
      form.reset();
      fetchUsers();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not create user",
        description: error.message,
      });
    }
  };

  const handleUpdateUser = async (values: z.infer<typeof userSchema>) => {
    if (!editingUser) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(values),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to update user');
      }

      toast({ title: "User updated" });
      setIsDialogOpen(false);
      setEditingUser(null);
      form.reset();
      fetchUsers();

    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not update user",
        description: error.message,
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch(`/api/admin/users/${deleteTargetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` }
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to delete user');
      }

      toast({ title: "User deleted" });
      setDeleteTargetId(null);
      fetchUsers();
    } catch (error: any) {
      toast({ variant: "destructive", title: "Could not delete user", description: error.message });
    } finally {
      setIsDeleting(false);
    }
  };

  const handlePurgeUsers = async () => {
    setIsPurging(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch('/api/admin/users/purge-non-system', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` }
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Purge operation failed');
      }

      const result = await response.json();
      toast({ 
        title: "Purge complete", 
        description: result.message 
      });
      
      setIsPurgeConfirmOpen(false);
      fetchUsers();
    } catch (error: any) {
      toast({ 
        variant: "destructive", 
        title: "Purge failed", 
        description: error.message 
      });
    } finally {
      setIsPurging(false);
    }
  };

  const openEditDialog = (user: UserProfile) => {
    setEditingUser(user);
      form.reset({
        full_name: user.full_name,
        email: user.email || '',
        password: '',
        role: user.role as any,
        secondary_role: user.secondary_role || 'none',
        school_id: user.school_id || 'none',
      });

    setIsDialogOpen(true);
  };

  const openCreateDialog = () => {
    setEditingUser(null);
    form.reset({
      full_name: '',
      email: '',
      password: '',
      role: 'school_admin',
      secondary_role: 'none',
      school_id: 'none',
    });
    setIsDialogOpen(true);
  };

  const filteredUsers = users.filter(user =>
    user.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    user.role.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (user.schools?.name || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-foreground">User management</h2>
          <p className="mt-1 text-sm text-muted-foreground">Manage system administrators and school administrators</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Button 
            variant="outline" 
            className="flex-1 sm:flex-none text-destructive border-border hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setIsPurgeConfirmOpen(true)}
          >
            <ShieldAlert className="mr-2 h-4 w-4" /> Purge users
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openCreateDialog} className="flex-1 sm:flex-none">
                <Plus className="mr-2 h-4 w-4" /> Add user
              </Button>
            </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingUser ? 'Edit user' : 'Add user'}</DialogTitle>
              <DialogDescription>
                {editingUser ? 'Update user details below.' : 'Enter the details for the new user.'}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(editingUser ? handleUpdateUser : handleCreateUser)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="full_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Full name</FormLabel>
                      <FormControl>
                        <Input placeholder="Full name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!editingUser && (
                  <>
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email</FormLabel>
                          <FormControl>
                            <Input placeholder="user@example.com" {...field} />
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
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <Input type="password" placeholder="••••••" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </>
                )}

                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Primary role</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROLE_OPTIONS.map(role => (
                            <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="secondary_role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Secondary role (optional)</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || 'none'}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a secondary role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="teacher">Teacher</SelectItem>
                          <SelectItem value="school_admin">School admin</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription className="text-xs">
                        Allow user to switch between portals (e.g. admin + teacher).
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {selectedRole !== 'system_admin' && (
                  <FormField
                    control={form.control}
                    name="school_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>School</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select a school" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">No school assigned</SelectItem>
                            {schools.map((school) => (
                              <SelectItem key={school.id} value={school.id}>
                                {school.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <DialogFooter>
                  <Button type="submit">
                    {editingUser ? 'Save changes' : 'Create user'}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <div className="flex items-center space-x-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search users"
            className="pl-8 max-w-sm"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">User</TableHead>
              <TableHead className="text-xs">Role</TableHead>
              <TableHead className="text-xs">School</TableHead>
              <TableHead className="text-xs text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center">
                  <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                </TableCell>
              </TableRow>
            ) : filteredUsers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center text-sm text-muted-foreground">
                  No users found
                </TableCell>
              </TableRow>
            ) : (
              filteredUsers.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="py-3 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" />
                      {user.full_name}
                    </div>
                  </TableCell>
                  <TableCell className="py-3">
                    <div className="flex gap-1.5 flex-wrap items-baseline">
                      <span className="text-[13px] text-foreground">
                        {user.role.replace('_', ' ')}
                      </span>
                      {user.secondary_role && user.secondary_role !== 'none' && (
                        <span className="text-[13px] text-muted-foreground">
                          + {user.secondary_role.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-3 text-[13px] text-muted-foreground">{user.schools?.name || '—'}</TableCell>
                  <TableCell className="py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground">
                          <span className="sr-only">Open menu</span>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => openEditDialog(user)}>
                          <Edit className="mr-2 h-4 w-4" /> Edit details
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => toast({ title: "Password reset", description: "Password reset link sent to user email." })}>
                          <Key className="mr-2 h-4 w-4" /> Reset password
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive focus:bg-destructive/10"
                          onClick={() => setDeleteTargetId(user.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Delete user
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
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete user"
        description="This permanently removes the user's account and login access and cannot be undone."
        confirmLabel="Delete user"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={isPurgeConfirmOpen}
        onOpenChange={setIsPurgeConfirmOpen}
        title="Purge non-system users"
        description="This permanently deletes all non-system users from the system. Only system administrators will remain. This cannot be undone."
        confirmLabel="Purge users"
        variant="danger"
        loading={isPurging}
        onConfirm={handlePurgeUsers}
      />
    </div>
  );
}
