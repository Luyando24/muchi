import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Plus, 
  Trash2, 
  Loader2, 
  Building, 
  Globe, 
  AlertCircle,
  RefreshCw,
  CreditCard,
  Package,
  Pencil,
  Ticket,
  ClipboardCopy
} from 'lucide-react';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LicenseCode, SchoolType, SchoolCategory, Country, SubscriptionPlan } from '@shared/api';


export default function ConfigurationManagement() {
  const [categories, setCategories] = useState<SchoolCategory[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [schoolTypes, setSchoolTypes] = useState<SchoolType[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  
  // Form fields
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newPrice, setNewPrice] = useState('0');
  const [newDescription, setNewDescription] = useState('');
  const [newBillingCycle, setNewBillingCycle] = useState('monthly');
  const [newDurationValue, setNewDurationValue] = useState('1');
  const [newDurationUnit, setNewDurationUnit] = useState<'months' | 'days'>('months');
  const [selectedCountryIds, setSelectedCountryIds] = useState<string[]>([]);
  const [newMinStudents, setNewMinStudents] = useState('0');
  const [newMaxStudents, setNewMaxStudents] = useState('');
  
  // Edit state
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);

  // License Codes state
  const [licenseCodes, setLicenseCodes] = useState<LicenseCode[]>([]);
  const [newCodeDuration, setNewCodeDuration] = useState('12');
  const [newCodePlan, setNewCodePlan] = useState('');
  
  const { toast } = useToast();

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      const fetchItem = async (url: string) => {
        const res = await fetch(url, {
          headers: { 'Authorization': `Bearer ${session?.access_token}` }
        });
        if (!res.ok) {
          const error = await res.json().catch(() => ({}));
          throw new Error(error.message || `Failed to fetch ${url}`);
        }
        return res.json();
      };

      // Fetch all in parallel but handle failures individually to prevent "disappearing data" issue
      const [catRes, countRes, planRes, codeRes, typeRes] = await Promise.allSettled([
        fetchItem('/api/admin/configurations/categories'),
        fetchItem('/api/admin/configurations/countries'),
        fetchItem('/api/admin/configurations/plans'),
        fetchItem('/api/admin/configurations/codes'),
        fetchItem('/api/admin/configurations/types')
      ]);

      if (catRes.status === 'fulfilled') setCategories(catRes.value);
      if (countRes.status === 'fulfilled') setCountries(countRes.value);
      if (planRes.status === 'fulfilled') setPlans(planRes.value);
      if (codeRes.status === 'fulfilled') setLicenseCodes(codeRes.value);
      if (typeRes.status === 'fulfilled') setSchoolTypes(typeRes.value);

      // Log any errors to console without breaking the UI flow
      [catRes, countRes, planRes, codeRes, typeRes].forEach((r, i) => {
        if (r.status === 'rejected') console.error(`Resource ${i} failed:`, r.reason);
      });

    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAddType = async () => {
    if (!newName.trim()) return;
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/configurations/types', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ name: newName, description: newDescription })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to add school type');
      }
      
      const newType = await res.json();
      setSchoolTypes(prev => [...prev, newType].sort((a, b) => a.name.localeCompare(b.name)));
      setNewName('');
      setNewDescription('');
      toast({ title: "Success", description: "School type added successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteType = async (id: string) => {
    if (!confirm('Are you sure you want to delete this school type? Schools using it will be affected.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/types/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (!res.ok) throw new Error('Failed to delete school type');
      
      setSchoolTypes(prev => prev.filter(t => t.id !== id));
      toast({ title: "Deleted", description: "School type removed successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  const handleAddCategory = async () => {

    if (!newName.trim()) return;
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/configurations/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ name: newName })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to add category');
      }
      
      const newCat = await res.json();
      setCategories(prev => [...prev, newCat].sort((a, b) => a.name.localeCompare(b.name)));
      setNewName('');
      toast({ title: "Success", description: "Category added successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteCategory = async (id: string) => {
    if (!confirm('Are you sure you want to delete this category? Schools using it will be affected.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/categories/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (!res.ok) throw new Error('Failed to delete category');
      
      setCategories(prev => prev.filter(c => c.id !== id));
      toast({ title: "Deleted", description: "Category removed successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  const handleAddCountry = async () => {
    if (!newName.trim()) return;
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/configurations/countries', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ name: newName, code: newCode })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to add country');
      }
      
      const newCountry = await res.json();
      setCountries(prev => [...prev, newCountry].sort((a, b) => a.name.localeCompare(b.name)));
      setNewName('');
      setNewCode('');
      toast({ title: "Success", description: "Country added successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteCountry = async (id: string) => {
    if (!confirm('Are you sure you want to delete this country?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/countries/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (!res.ok) throw new Error('Failed to delete country');
      
      setCountries(prev => prev.filter(c => c.id !== id));
      toast({ title: "Deleted", description: "Country removed successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  const handleAddPlan = async () => {
    if (!newName.trim()) return;
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/configurations/plans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ 
          name: newName, 
          description: newDescription,
          price: parseFloat(newPrice),
          currency: 'ZMW',
          billing_cycle: newBillingCycle,
          is_active: true,
          country_ids: selectedCountryIds,
          min_students: parseInt(newMinStudents) || 0,
          max_students: newMaxStudents ? parseInt(newMaxStudents) : null,
          duration_value: parseInt(newDurationValue) || 1,
          duration_unit: newDurationUnit
        })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to add plan');
      }
      
      const newPlan = await res.json();
      setPlans(prev => [...prev, newPlan].sort((a, b) => a.price - b.price));
      setNewName('');
      setNewDescription('');
      setNewPrice('0');
      setNewBillingCycle('monthly');
      setNewDurationValue('1');
      setNewDurationUnit('months');
      setSelectedCountryIds([]);
      setNewMinStudents('0');
      setNewMaxStudents('');
      toast({ title: "Success", description: "Subscription plan added successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  };

  const handleUpdatePlan = async () => {
    if (!editingPlan || !newName.trim()) return;
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/plans/${editingPlan.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ 
          name: newName, 
          description: newDescription,
          price: parseFloat(newPrice),
          currency: 'ZMW',
          billing_cycle: newBillingCycle,
          is_active: true,
          country_ids: selectedCountryIds,
          min_students: parseInt(newMinStudents) || 0,
          max_students: newMaxStudents ? parseInt(newMaxStudents) : null,
          duration_value: parseInt(newDurationValue) || 1,
          duration_unit: newDurationUnit
        })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to update plan');
      }
      
      const updated = await res.json();
      setPlans(prev => prev.map(p => p.id === updated.id ? updated : p));
      setIsEditDialogOpen(false);
      setEditingPlan(null);
      toast({ title: "Success", description: "Subscription plan updated" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  }

  const handleDeletePlan = async (id: string) => {
    if (!confirm('Are you sure you want to delete this subscription plan? Existing schools on this plan will remain mapped to it, but it will no longer be available for new selections.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/plans/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (!res.ok) throw new Error('Failed to delete plan');
      
      setPlans(prev => prev.filter(p => p.id !== id));
      toast({ title: "Deleted", description: "Subscription plan removed successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  const handleGenerateCode = async () => {
    if (!newCodePlan) {
      toast({ variant: "destructive", title: "Please wait", description: "Please select a plan for this code" });
      return;
    }
    setIsAdding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/configurations/codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ 
          plan_name: newCodePlan, 
          duration_months: parseInt(newCodeDuration),
          description: newDescription
        })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to generate code');
      }
      
      const newCodeData = await res.json();
      setLicenseCodes(prev => [newCodeData, ...prev]);
      setNewDescription('');
      toast({ title: "Code generated", description: "The new license code is ready to use" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteCode = async (id: string) => {
    if (!confirm('Revoke this unused license code?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/configurations/codes/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (!res.ok) throw new Error('Failed to delete/revoke code');
      
      setLicenseCodes(prev => prev.filter(c => c.id !== id));
      toast({ title: "Revoked", description: "License code removed successfully" });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-medium text-foreground">Metadata configuration</h2>
          <p className="text-[13px] text-muted-foreground">Manage global lists for categories and countries used across the system.</p>
        </div>
        <Button variant="outline" onClick={fetchData} disabled={isLoading} className="self-start sm:self-auto">
          <RefreshCw className={cn("mr-2 h-4 w-4", isLoading && "animate-spin")} />
          Reload
        </Button>
      </div>

      <Tabs defaultValue="categories" className="w-full">
        <TabsList className="flex w-full max-w-full h-auto justify-start gap-1 overflow-x-auto bg-muted/50 p-1 rounded-lg border border-border scrollbar-none">
          <TabsTrigger value="categories" className="font-medium text-sm py-2.5 px-4 shrink-0 flex items-center gap-2">
            <Building className="h-4 w-4" />
            Categories
          </TabsTrigger>
          <TabsTrigger value="types" className="font-medium text-sm py-2.5 px-4 shrink-0 flex items-center gap-2">
            <Package className="h-4 w-4" />
            Types
          </TabsTrigger>
          <TabsTrigger value="countries" className="font-medium text-sm py-2.5 px-4 shrink-0 flex items-center gap-2">
            <Globe className="h-4 w-4" />
            Countries
          </TabsTrigger>
          <TabsTrigger value="plans" className="font-medium text-sm py-2.5 px-4 shrink-0 flex items-center gap-2">
            <CreditCard className="h-4 w-4" />
            Plans
          </TabsTrigger>
          <TabsTrigger value="codes" className="font-medium text-sm py-2.5 px-4 shrink-0 flex items-center gap-2">
            <Ticket className="h-4 w-4" />
            License codes
          </TabsTrigger>
        </TabsList>


        <TabsContent value="categories" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Manage categories</CardTitle>
              <CardDescription>These options appear during school registration and in settings.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col sm:flex-row gap-4 mb-6">
                <div className="flex-1 space-y-2">
                  <Input 
                    placeholder="New category name (e.g. Technical school)" 
                    value={newName} 
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()}
                  />
                </div>
                <Button onClick={handleAddCategory} disabled={isAdding || !newName.trim()} className="w-full sm:w-auto">
                  {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Add category
                </Button>
              </div>

              <div className="rounded-lg border border-border overflow-x-auto w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Category</TableHead>
                      <TableHead className="text-xs">Created</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center py-8">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : categories.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center py-8 text-[13px] text-muted-foreground">
                          No categories yet. Add one above.
                        </TableCell>
                      </TableRow>
                    ) : (
                      categories.map((cat) => (
                        <TableRow key={cat.id}>
                          <TableCell className="py-3 font-medium text-foreground">{cat.name}</TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(cat.created_at).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 text-right">
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              title="Delete category"
                              onClick={() => handleDeleteCategory(cat.id)}
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="types" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Manage types</CardTitle>
              <CardDescription>Configure primary, secondary and other school types.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 items-end">
                <div className="space-y-2">
                  <Label>Type name</Label>
                  <Input 
                    placeholder="e.g. Technical college" 
                    value={newName} 
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Grade range / description</Label>
                  <Input 
                    placeholder="e.g. (Grades 1-12)" 
                    value={newDescription} 
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>
                <Button onClick={handleAddType} disabled={isAdding || !newName.trim()}>
                  {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Add type
                </Button>
              </div>

              <div className="rounded-lg border border-border overflow-x-auto w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Type</TableHead>
                      <TableHead className="text-xs">Description</TableHead>
                      <TableHead className="text-xs">Created</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : schoolTypes.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-[13px] text-muted-foreground">
                          No school types yet. Add one above.
                        </TableCell>
                      </TableRow>
                    ) : (
                      schoolTypes.map((type) => (
                        <TableRow key={type.id}>
                          <TableCell className="py-3 font-medium text-foreground">{type.name}</TableCell>
                          <TableCell className="py-3 text-[13px] text-muted-foreground">{type.description || '-'}</TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(type.created_at).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 text-right">
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              title="Delete type"
                              onClick={() => handleDeleteType(type.id)}
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>


        <TabsContent value="countries" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Manage countries</CardTitle>
              <CardDescription>Supported countries for system multi-tenancy.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col sm:flex-row gap-4 mb-6 sm:items-end">
                <div className="flex-1 space-y-2">
                  <Label>Country name</Label>
                  <Input 
                    placeholder="e.g. Kenya" 
                    value={newName} 
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </div>
                <div className="w-full sm:w-24 space-y-2">
                  <Label>Code</Label>
                  <Input 
                    placeholder="KE" 
                    value={newCode} 
                    onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                    maxLength={2}
                  />
                </div>
                <Button onClick={handleAddCountry} disabled={isAdding || !newName.trim()} className="w-full sm:w-auto">
                  {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Add country
                </Button>
              </div>

              <div className="rounded-lg border border-border overflow-x-auto w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Country</TableHead>
                      <TableHead className="text-xs">Code</TableHead>
                      <TableHead className="text-xs">Created</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : countries.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-[13px] text-muted-foreground">
                          No countries yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      countries.map((country) => (
                        <TableRow key={country.id}>
                          <TableCell className="py-3 font-medium text-foreground">{country.name}</TableCell>
                          <TableCell className="py-3">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                              {country.code || 'N/A'}
                            </span>
                          </TableCell>
                          <TableCell className="py-3 text-[13px] tabular-nums text-muted-foreground">{new Date(country.created_at).toLocaleDateString()}</TableCell>
                          <TableCell className="py-3 text-right">
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              title="Delete country"
                              onClick={() => handleDeleteCountry(country.id)}
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plans" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Manage subscription plans</CardTitle>
              <CardDescription>Available service tiers for institutions during registration.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4 mb-6 p-4 border border-border rounded-lg bg-muted/50">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label>Plan name</Label>
                    <Input 
                      placeholder="e.g. Standard plan" 
                      value={newName} 
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Price (ZMW)</Label>
                    <Input 
                      type="number"
                      placeholder="e.g. 500" 
                      value={newPrice} 
                      onChange={(e) => setNewPrice(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Billing cycle / period</Label>
                    <Select 
                      value={newBillingCycle} 
                      onValueChange={(val) => {
                        setNewBillingCycle(val);
                        if (val === 'monthly') {
                          setNewDurationValue('1');
                          setNewDurationUnit('months');
                        } else if (val === 'termly') {
                          setNewDurationValue('4');
                          setNewDurationUnit('months');
                        } else if (val === 'yearly') {
                          setNewDurationValue('12');
                          setNewDurationUnit('months');
                        }
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select cycle" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="monthly">Monthly</SelectItem>
                        <SelectItem value="termly">Termly (per term)</SelectItem>
                        <SelectItem value="yearly">Yearly (for 1 year)</SelectItem>
                        <SelectItem value="custom">Custom duration</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Min students</Label>
                    <Input 
                      type="number"
                      placeholder="0" 
                      value={newMinStudents} 
                      onChange={(e) => setNewMinStudents(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Max students (empty for unlimited)</Label>
                    <Input 
                      type="number"
                      placeholder="Unlimited" 
                      value={newMaxStudents} 
                      onChange={(e) => setNewMaxStudents(e.target.value)}
                    />
                  </div>
                </div>

                {newBillingCycle === 'custom' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 border border-border rounded-lg bg-background">
                    <div className="space-y-2">
                      <Label className="text-[13px] text-muted-foreground">Custom duration value</Label>
                      <Input 
                        type="number" 
                        min="1" 
                        placeholder="e.g. 45" 
                        value={newDurationValue} 
                        onChange={(e) => setNewDurationValue(e.target.value)} 
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-[13px] text-muted-foreground">Duration unit</Label>
                      <Select 
                        value={newDurationUnit} 
                        onValueChange={(val: any) => setNewDurationUnit(val)}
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
                <div className="space-y-2">
                  <Label>Description</Label>
                  <Input 
                    placeholder="Short summary of features" 
                    value={newDescription} 
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Assigned countries (optional, leave empty for global)</Label>
                  <div className="p-3 border border-border rounded-lg bg-background">
                    <ScrollArea className="h-[120px]">
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                        {countries.map(country => (
                          <div key={country.id} className="flex items-center space-x-2">
                            <Checkbox 
                              id={`country-${country.id}`} 
                              checked={selectedCountryIds.includes(country.id)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedCountryIds(prev => [...prev, country.id]);
                                } else {
                                  setSelectedCountryIds(prev => prev.filter(id => id !== country.id));
                                }
                              }}
                            />
                            <label 
                              htmlFor={`country-${country.id}`}
                              className="text-sm font-medium leading-none cursor-pointer"
                            >
                              {country.name}
                            </label>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                </div>
                <Button onClick={handleAddPlan} disabled={isAdding || !newName.trim()} className="w-full">
                  {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Add subscription plan
                </Button>
              </div>

              <div className="rounded-lg border border-border overflow-x-auto w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Plan</TableHead>
                      <TableHead className="text-xs">Price</TableHead>
                      <TableHead className="text-xs">Students</TableHead>
                      <TableHead className="text-xs">Availability</TableHead>
                      <TableHead className="text-xs">Description</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : plans.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-[13px] text-muted-foreground">
                          No plans yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      plans.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="py-3 font-medium text-foreground">{p.name}</TableCell>
                          <TableCell className="py-3">
                            <span className="font-medium tabular-nums text-foreground">{p.currency} {p.price.toLocaleString()}</span>
                            <span className="ml-1 text-xs text-muted-foreground">/{p.billing_cycle}</span>
                          </TableCell>
                          <TableCell className="py-3">
                            <span className="text-[13px] tabular-nums text-muted-foreground">
                              {p.min_students || 0} – {p.max_students || '∞'}
                            </span>
                          </TableCell>
                          <TableCell className="py-3">
                            {p.country_ids && p.country_ids.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {p.country_ids.map(id => (
                                  <span key={id} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                    {countries.find(c => c.id === id)?.code || '...'}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[13px] text-muted-foreground">Global</span>
                            )}
                          </TableCell>
                          <TableCell className="py-3 max-w-xs truncate text-[13px] text-muted-foreground">{p.description || '-'}</TableCell>
                          <TableCell className="py-3 text-right">
                            <div className="flex justify-end gap-1">
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                title="Edit plan"
                                onClick={() => {
                                  setEditingPlan(p);
                                  setNewName(p.name);
                                  setNewDescription(p.description || '');
                                  setNewPrice(String(p.price));
                                  setNewBillingCycle(p.billing_cycle);
                                  setNewDurationValue(String(p.duration_value || 1));
                                  setNewDurationUnit(p.duration_unit || 'months');
                                  setSelectedCountryIds(p.country_ids || []);
                                  setNewMinStudents(String(p.min_students || 0));
                                  setNewMaxStudents(p.max_students ? String(p.max_students) : '');
                                  setIsEditDialogOpen(true);
                                }}
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                title="Delete plan"
                                onClick={() => handleDeletePlan(p.id)}
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="codes" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">License codes</CardTitle>
              <CardDescription>Generate pre-paid codes for school subscription activation.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-6 p-4 border border-border rounded-lg bg-muted/50 items-end">
                <div className="space-y-2">
                  <Label>Target plan</Label>
                  <Select value={newCodePlan} onValueChange={setNewCodePlan}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select plan" />
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map(p => (
                        <SelectItem key={p.id} value={p.name}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Duration (months)</Label>
                  <Input 
                    type="number"
                    value={newCodeDuration}
                    onChange={(e) => setNewCodeDuration(e.target.value)}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2 md:col-span-1">
                  <Label>Admin notes</Label>
                  <Input 
                    placeholder="e.g. Batch for XYZ donor"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>
                <Button onClick={handleGenerateCode} disabled={isAdding || !newCodePlan} className="w-full sm:col-span-2 md:col-span-1">
                  {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Generate code
                </Button>
              </div>

              <div className="rounded-lg border border-border overflow-x-auto w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">License code</TableHead>
                      <TableHead className="text-xs">Plan & duration</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs">Redeemed by</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : licenseCodes.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-[13px] text-muted-foreground">
                          No license codes generated yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      licenseCodes.map((code) => (
                        <TableRow key={code.id}>
                          <TableCell className="py-3">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                                {code.code}
                              </span>
                              {!code.is_used && (
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  title="Copy code"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" 
                                  onClick={() => {
                                    navigator.clipboard.writeText(code.code);
                                    toast({ title: "Copied", description: "Code copied to clipboard" });
                                  }}
                                >
                                  <ClipboardCopy className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{code.description}</p>
                          </TableCell>
                          <TableCell className="py-3">
                            <span className="text-[13px] font-medium text-foreground">{code.plan_name}</span>
                            <p className="text-xs tabular-nums text-muted-foreground">{code.duration_months} months</p>
                          </TableCell>
                          <TableCell className="py-3">
                            {code.is_used ? (
                              <span className="inline-flex items-center gap-1.5 text-[13px]">
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
                                <span className="text-muted-foreground">Used</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[13px]">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                                <span className="text-foreground">Available</span>
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="py-3">
                            {code.is_used ? (
                              <div>
                                <p className="text-[13px] font-medium text-foreground">Auto-fetched from API</p>
                                <p className="text-xs tabular-nums text-muted-foreground">{code.redeemed_at && new Date(code.redeemed_at).toLocaleDateString()}</p>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="py-3 text-right">
                            {!code.is_used && (
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                title="Revoke code"
                                onClick={() => handleDeleteCode(code.id)}
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Plan Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">Edit subscription plan</DialogTitle>
            <DialogDescription>Update plan details and country availability.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Plan name</Label>
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Price (ZMW)</Label>
                <Input type="number" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Billing cycle / period</Label>
                <Select 
                  value={newBillingCycle} 
                  onValueChange={(val) => {
                    setNewBillingCycle(val);
                    if (val === 'monthly') {
                      setNewDurationValue('1');
                      setNewDurationUnit('months');
                    } else if (val === 'termly') {
                      setNewDurationValue('4');
                      setNewDurationUnit('months');
                    } else if (val === 'yearly') {
                      setNewDurationValue('12');
                      setNewDurationUnit('months');
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select cycle" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="termly">Termly (per term)</SelectItem>
                    <SelectItem value="yearly">Yearly (for 1 year)</SelectItem>
                    <SelectItem value="custom">Custom duration</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {newBillingCycle === 'custom' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 border border-border rounded-lg bg-muted/50">
                <div className="space-y-2">
                  <Label className="text-[13px] text-muted-foreground">Custom duration value</Label>
                  <Input 
                    type="number" 
                    min="1" 
                    placeholder="e.g. 45" 
                    value={newDurationValue} 
                    onChange={(e) => setNewDurationValue(e.target.value)} 
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-[13px] text-muted-foreground">Duration unit</Label>
                  <Select 
                    value={newDurationUnit} 
                    onValueChange={(val: any) => setNewDurationUnit(val)}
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Min students</Label>
                <Input type="number" value={newMinStudents} onChange={(e) => setNewMinStudents(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Max students (empty for unlimited)</Label>
                <Input type="number" value={newMaxStudents} onChange={(e) => setNewMaxStudents(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Input value={newDescription} onChange={(e) => setNewDescription(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Assigned countries (optional)</Label>
              <div className="p-3 border border-border rounded-lg">
                <ScrollArea className="h-[120px]">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {countries.map(country => (
                      <div key={country.id} className="flex items-center space-x-2">
                        <Checkbox 
                          id={`edit-country-${country.id}`} 
                          checked={selectedCountryIds.includes(country.id)}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setSelectedCountryIds(prev => [...prev, country.id]);
                            } else {
                              setSelectedCountryIds(prev => prev.filter(id => id !== country.id));
                            }
                          }}
                        />
                        <label htmlFor={`edit-country-${country.id}`} className="text-sm font-medium leading-none cursor-pointer">
                          {country.name}
                        </label>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleUpdatePlan} disabled={isAdding}>
              {isAdding && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Alert>
        <AlertCircle className="h-4 w-4" />
        <AlertTitle className="text-sm font-medium">Important note</AlertTitle>
        <AlertDescription className="text-[13px]">
          Changes made here are global. Deleting a category or country will not remove it from existing schools, 
          but they will no longer be selectable for new registrations or settings updates.
        </AlertDescription>
      </Alert>
    </div>
  );
}
