import React, { useState, useEffect } from 'react';
import { 
  Building, 
  Plus, 
  Search, 
  MoreVertical, 
  Edit, 
  Trash2, 
  Loader2, 
  Phone, 
  Mail, 
  MapPin, 
  User, 
  FileText, 
  Filter
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { PaginationControls } from '@/components/ui/pagination-controls';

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

export default function ProspectsManagement() {
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Dialog & Form States
  const [isOpen, setIsOpen] = useState(false);
  const [editingProspect, setEditingProspect] = useState<Prospect | null>(null);
  const [schoolName, setSchoolName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<'New' | 'Contacted' | 'Demo Scheduled' | 'Negotiation' | 'Closed Won' | 'Closed Lost'>('New');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const { toast } = useToast();

  useEffect(() => {
    fetchProspects();
  }, []);

  const fetchProspects = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/admin/prospects', {
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      if (!response.ok) throw new Error('Failed to fetch prospects');
      const data = await response.json();
      setProspects(data);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error fetching prospects",
        description: error.message
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingProspect(null);
    setSchoolName('');
    setContactName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setStatus('New');
    setNotes('');
    setIsOpen(true);
  };

  const handleOpenEdit = (prospect: Prospect) => {
    setEditingProspect(prospect);
    setSchoolName(prospect.school_name);
    setContactName(prospect.contact_name || '');
    setEmail(prospect.email || '');
    setPhone(prospect.phone || '');
    setAddress(prospect.address || '');
    setStatus(prospect.status);
    setNotes(prospect.notes || '');
    setIsOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName) return;

    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const method = editingProspect ? 'PUT' : 'POST';
      const url = editingProspect ? `/api/admin/prospects/${editingProspect.id}` : '/api/admin/prospects';

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          school_name: schoolName,
          contact_name: contactName,
          email,
          phone,
          address,
          status,
          notes
        })
      });

      if (!response.ok) throw new Error(editingProspect ? 'Failed to update prospect' : 'Failed to create prospect');

      toast({
        title: "Saved",
        description: editingProspect ? "Prospect updated." : "Prospect added."
      });
      
      setIsOpen(false);
      fetchProspects();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error saving prospect",
        description: error.message
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this prospect?")) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`/api/admin/prospects/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to delete prospect');

      toast({
        title: "Prospect deleted",
        description: "The prospect was removed."
      });
      fetchProspects();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error deleting prospect",
        description: error.message
      });
    }
  };

  // Filter prospects
  const filteredProspects = prospects.filter(p => {
    const matchesSearch = 
      p.school_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.contact_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.email || '').toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesStatus = statusFilter === 'All' || p.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // Pagination Math
  const totalItems = filteredProspects.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const paginatedProspects = filteredProspects.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const getStatusBadge = (status: string) => {
    const dot = (color: string) => (
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} aria-hidden="true" />
    );
    const label = (text: string, color: string) => (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
        {dot(color)}
        {text}
      </span>
    );

    switch (status) {
      case 'New':
        return label('New', 'bg-slate-300 dark:bg-slate-600');
      case 'Contacted':
        return label('Contacted', 'bg-muted-foreground/60');
      case 'Demo Scheduled':
        return label('Demo Scheduled', 'bg-primary');
      case 'Negotiation':
        return label('Negotiation', 'bg-amber-500');
      case 'Closed Won':
        return label('Closed Won', 'bg-emerald-500');
      case 'Closed Lost':
        return label('Closed Lost', 'bg-rose-500');
      default:
        return <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">{status}</span>;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-foreground">Prospects & pipeline</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add and manage potential school leads in the registration pipeline</p>
        </div>
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
          <Button onClick={handleOpenCreate}>
            <Plus className="mr-2 h-4 w-4" /> Add prospect
          </Button>
          <DialogContent className="sm:max-w-[500px]">
            <form onSubmit={handleSubmit}>
              <DialogHeader>
                <DialogTitle>{editingProspect ? 'Edit prospect' : 'Add prospect'}</DialogTitle>
                <DialogDescription>
                  Enter the school details and their current status in the sales funnel.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="prospect-school-name">School name <span className="text-destructive">*</span></Label>
                  <Input 
                    id="prospect-school-name"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="e.g. Hilltop Heights Academy"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="prospect-contact-name">Contact person</Label>
                    <Input 
                      id="prospect-contact-name"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="e.g. Dr. Mwamba"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="prospect-status">Stage</Label>
                    <Select value={status} onValueChange={(val: any) => setStatus(val)}>
                      <SelectTrigger id="prospect-status">
                        <SelectValue placeholder="Select stage" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="New">New</SelectItem>
                        <SelectItem value="Contacted">Contacted</SelectItem>
                        <SelectItem value="Demo Scheduled">Demo scheduled</SelectItem>
                        <SelectItem value="Negotiation">Negotiation</SelectItem>
                        <SelectItem value="Closed Won">Closed won (registered)</SelectItem>
                        <SelectItem value="Closed Lost">Closed lost</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="prospect-email">Email</Label>
                    <Input 
                      id="prospect-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. admin@school.com"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="prospect-phone">Phone</Label>
                    <Input 
                      id="prospect-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. +260977000000"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prospect-address">Address / city</Label>
                  <Input 
                    id="prospect-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. Lusaka, Zambia"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prospect-notes">Correspondence notes</Label>
                  <Textarea 
                    id="prospect-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Log demo feedback, pricing constraints, or follow-up details..."
                    rows={3}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIsOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin text-muted-foreground" />}
                  {editingProspect ? 'Save changes' : 'Create prospect'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Total prospects</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-foreground">{prospects.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Demo / negotiation</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-foreground">
              {prospects.filter(p => p.status === 'Demo Scheduled' || p.status === 'Negotiation').length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Converted (won)</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-foreground">
              {prospects.filter(p => p.status === 'Closed Won').length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-[13px] text-muted-foreground">Conversion rate</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-foreground">
              {prospects.length > 0 
                ? `${Math.round((prospects.filter(p => p.status === 'Closed Won').length / prospects.length) * 100)}%`
                : '0%'}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 justify-between sm:items-center">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Search prospects"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 w-full"
          />
        </div>
        
        <div className="w-full sm:w-auto">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[200px]">
              <Filter className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All pipeline stages</SelectItem>
              <SelectItem value="New">New</SelectItem>
              <SelectItem value="Contacted">Contacted</SelectItem>
              <SelectItem value="Demo Scheduled">Demo scheduled</SelectItem>
              <SelectItem value="Negotiation">Negotiation</SelectItem>
              <SelectItem value="Closed Won">Closed won</SelectItem>
              <SelectItem value="Closed Lost">Closed lost</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">School name</TableHead>
              <TableHead className="text-xs">Contact person</TableHead>
              <TableHead className="text-xs hidden md:table-cell">Email</TableHead>
              <TableHead className="text-xs hidden sm:table-cell">Phone</TableHead>
              <TableHead className="text-xs hidden lg:table-cell">Location</TableHead>
              <TableHead className="text-xs">Stage</TableHead>
              <TableHead className="text-xs hidden md:table-cell">Notes</TableHead>
              <TableHead className="w-12 text-xs text-right pr-6"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={8} className="h-32 text-center">
                  <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                  <p className="text-[13px] text-muted-foreground mt-2">Loading prospects</p>
                </TableCell>
              </TableRow>
            ) : paginatedProspects.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-32 text-center text-sm text-muted-foreground">
                  No prospects found in this stage
                </TableCell>
              </TableRow>
            ) : (
              paginatedProspects.map((prospect) => (
                <TableRow key={prospect.id}>
                  <TableCell className="py-3 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <Building className="h-4 w-4 text-muted-foreground shrink-0" />
                      {prospect.school_name}
                    </div>
                  </TableCell>
                  <TableCell className="py-3 text-[13px] text-foreground">
                    {prospect.contact_name ? (
                      <span className="flex items-center gap-1.5">
                        <User className="h-4 w-4 text-muted-foreground shrink-0" />
                        {prospect.contact_name}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-3 hidden md:table-cell">
                    {prospect.email ? (
                      <a href={`mailto:${prospect.email}`} className="flex items-center gap-1.5 text-[13px] text-foreground underline-offset-2 hover:underline">
                        <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                        {prospect.email}
                      </a>
                    ) : (
                      <span className="text-[13px] text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-3 hidden sm:table-cell">
                    {prospect.phone ? (
                      <span className="flex items-center gap-1.5 text-[13px] tabular-nums text-muted-foreground">
                        <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                        {prospect.phone}
                      </span>
                    ) : (
                      <span className="text-[13px] text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-3 hidden lg:table-cell">
                    {prospect.address ? (
                      <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                        <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                        {prospect.address}
                      </span>
                    ) : (
                      <span className="text-[13px] text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-3">{getStatusBadge(prospect.status)}</TableCell>
                  <TableCell className="py-3 max-w-xs truncate text-[13px] text-muted-foreground hidden md:table-cell" title={prospect.notes}>
                    {prospect.notes || <span className="text-muted-foreground">No notes logged</span>}
                  </TableCell>
                  <TableCell className="py-3 text-right pr-6">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground">
                          <span className="sr-only">Open menu</span>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => handleOpenEdit(prospect)}>
                          <Edit className="mr-2 h-4 w-4" /> Edit details
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem 
                          className="text-destructive focus:text-destructive focus:bg-destructive/10"
                          onClick={() => handleDelete(prospect.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Delete prospect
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
    </div>
  );
}
