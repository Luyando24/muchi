import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { Loader2, Plus, Receipt, FileText } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const nativeSelect = "flex h-9 w-full rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-3 py-2 text-sm text-[color:var(--sa-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const quietTh = "h-10 text-xs font-medium text-[color:var(--sa-text-3)]";

export default function SchoolFeesManagement() {
  const [activeTab, setActiveTab] = useState('invoices');
  const [feeStructures, setFeeStructures] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currencySettings, setCurrencySettings] = useState({ default: 'ZMW', supported: ['ZMW'] });
  const [availableGrades, setAvailableGrades] = useState<string[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [feeType, setFeeType] = useState('tuition');
  const [applicableTo, setApplicableTo] = useState('grade');
  const [academicYear, setAcademicYear] = useState<string>(new Date().getFullYear().toString());
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      // Fetch settings
      const settingsData = await syncFetch('/api/admin/settings', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (settingsData) {
        setCurrencySettings({
          default: settingsData.default_currency || 'ZMW',
          supported: JSON.parse(settingsData.supported_currencies || '["ZMW"]')
        });
      }

      // Fetch school type and determine available grades
      const { data: profile } = await supabase.from('profiles').select('school_id').eq('id', session?.user?.id).single();
      if (profile?.school_id) {
        const { data: school } = await supabase.from('schools').select('school_type').eq('id', profile.school_id).single();
        if (school?.school_type) {
          const { data: schoolType } = await supabase.from('school_types').select('description').eq('name', school.school_type).single();
          if (schoolType?.description) {
            const match = schoolType.description.match(/Grades?\s+(\d+)\s*-\s*(\d+)/i);
            if (match) {
              const start = parseInt(match[1]);
              const end = parseInt(match[2]);
              const grades = [];
              for (let i = start; i <= end; i++) grades.push(`Grade ${i}`);
              setAvailableGrades(grades);
            }
          }
        }
        
        // Fetch classes
        const { data: classData } = await supabase.from('classes').select('id, name').eq('school_id', profile.school_id).order('name');
        if (classData) setClasses(classData);
      }

      // Fetch structures
      const structuresData = await syncFetch('/api/finance/fees/structures', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (structuresData) setFeeStructures(structuresData);

      // Fetch invoices
      const invoicesData = await syncFetch('/api/finance/invoices', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (invoicesData) setInvoices(invoicesData);

      // Fetch school settings for academic year default
      const settingsSchool = await syncFetch('/api/school/settings', {
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      if (settingsSchool && settingsSchool.academic_year) {
        setAcademicYear(settingsSchool.academic_year.toString());
      }

    } catch (error) {
      console.error('Error fetching finance data:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to load finance data.' });
    } finally {
      setLoading(false);
    }
  };

  const handleCreateStructure = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsFormSubmitting(true);
    const formData = new FormData(e.currentTarget);
    const data = Object.fromEntries(formData.entries());

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/finance/fees/structures', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(data)
      });

      if (result.offline) {
        toast({ title: 'Offline Mode', description: 'Fee structure creation queued offline.' });
      } else {
        toast({ title: 'Success', description: 'Fee structure created.' });
      }
      fetchData();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">School fees</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Student invoices and termly fee structures</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="mb-6 h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
          <TabsTrigger
            value="invoices"
            className="sa-ease flex items-center gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
          >
            <FileText className="h-4 w-4" strokeWidth={1.5} />
            Student invoices
          </TabsTrigger>
          <TabsTrigger
            value="structures"
            className="sa-ease flex items-center gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
          >
            <Receipt className="h-4 w-4" strokeWidth={1.5} />
            Fee structures
          </TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="mt-0">
          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">All invoices</CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Track payments from students.</CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              {invoices.length === 0 ? (
                <div className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No invoices found. Generate invoices to begin tracking fees.</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                      <TableHead className={quietTh}>Student</TableHead>
                      <TableHead className={quietTh}>Term</TableHead>
                      <TableHead className={`${quietTh} text-right`}>Total amount</TableHead>
                      <TableHead className={`${quietTh} text-right`}>Paid</TableHead>
                      <TableHead className={`${quietTh} text-right`}>Balance</TableHead>
                      <TableHead className={quietTh}>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoices.map((inv) => (
                      <TableRow key={inv.id} className="border-b border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]/60">
                        <TableCell className="py-3">
                          <div className="text-sm font-medium text-[color:var(--sa-text)]">{inv.profiles?.full_name}</div>
                          <div className="text-xs text-[color:var(--sa-text-3)]">{inv.profiles?.email}</div>
                        </TableCell>
                        <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{inv.fee_structures?.term} ({inv.fee_structures?.academic_year})</TableCell>
                        <TableCell className="py-3 text-right text-sm tabular-nums">{inv.currency} {inv.total_amount}</TableCell>
                        <TableCell className="py-3 text-right text-sm tabular-nums">{inv.currency} {inv.amount_paid}</TableCell>
                        <TableCell className="py-3 text-right text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">
                          {inv.currency} {(inv.total_amount - inv.amount_paid).toFixed(2)}
                        </TableCell>
                        <TableCell className="py-3">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium capitalize text-[color:var(--sa-text-2)]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                inv.status === 'paid' ? 'bg-[color:var(--sa-positive)]' :
                                inv.status === 'partial' ? 'bg-amber-500' : 'bg-[color:var(--sa-negative)]'
                              }`}
                            />
                            {inv.status}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="structures" className="mt-0">
          <Card className={quietCard}>
            <CardHeader className="flex flex-row items-center justify-between border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Fee structures</CardTitle>
                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Define how much each grade pays per term.</CardDescription>
              </div>
              <Dialog>
                <DialogTrigger asChild>
                  <Button className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90">
                    <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> New structure
                  </Button>
                </DialogTrigger>
                <DialogContent className={quietDialog}>
                  <form onSubmit={handleCreateStructure}>
                    <DialogHeader>
                      <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Create fee structure</DialogTitle>
                      <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Set a fee amount. Choosing "All terms" applies it to Terms 1, 2 and 3.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Fee type</Label>
                        <select 
                          name="fee_type" 
                          className={nativeSelect} 
                          value={feeType} 
                          onChange={(e) => setFeeType(e.target.value)}
                        >
                          <option value="tuition">Regular tuition</option>
                          <option value="custom">Custom or once-off payment</option>
                        </select>
                      </div>

                      {feeType === 'custom' && (
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Applies to</Label>
                          <select 
                            name="applicable_to" 
                            className={nativeSelect}
                            value={applicableTo}
                            onChange={(e) => setApplicableTo(e.target.value)}
                          >
                            <option value="school">Entire school</option>
                            <option value="grade">Specific grade</option>
                            <option value="class">Specific class</option>
                          </select>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4">
                        {(feeType === 'tuition' || applicableTo === 'grade') && (
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Grade</Label>
                            {availableGrades.length > 0 ? (
                              <select name="grade" className={nativeSelect} required>
                                {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
                              </select>
                            ) : (
                              <Input name="grade" placeholder="e.g. Grade 1" required />
                            )}
                          </div>
                        )}

                        {feeType === 'custom' && applicableTo === 'school' && (
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Target</Label>
                            <Input name="grade" value="All Grades" readOnly className="bg-[color:var(--sa-raised)] text-[color:var(--sa-text-3)]" />
                          </div>
                        )}

                        {feeType === 'custom' && applicableTo === 'class' && (
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Class</Label>
                            <select name="grade" className={nativeSelect} required>
                              {classes.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                            </select>
                          </div>
                        )}

                        {feeType === 'tuition' ? (
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Term</Label>
                            <select name="term" className={nativeSelect} required>
                              <option value="All Terms">All terms (per term)</option>
                              <option value="Term 1">Term 1</option>
                              <option value="Term 2">Term 2</option>
                              <option value="Term 3">Term 3</option>
                            </select>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <Label className={fieldLabel}>Term</Label>
                            <Input name="term" value="Once-off" readOnly className="bg-[color:var(--sa-raised)] text-[color:var(--sa-text-3)]" />
                          </div>
                        )}
                      </div>
                      
                      <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Year</Label>
                          <Input name="academic_year" type="number" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} required />
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Currency</Label>
                          <select name="currency" className={nativeSelect} required defaultValue={currencySettings.default}>
                            {currencySettings.supported.map((c: string) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Amount</Label>
                          <Input name="amount" type="number" step="0.01" min="0" placeholder="e.g. 1000" required />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Description</Label>
                        <Input name="description" list="fee-descriptions" placeholder="e.g. School fees, boarding fees or notes" />
                        <datalist id="fee-descriptions">
                          <option value="School Fees" />
                          <option value="Boarding Fees" />
                        </datalist>
                      </div>
                    </div>
                    <DialogFooter>
                      <SubmitButton
                        loading={isFormSubmitting}
                        loadingText="Creating..."
                        className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90"
                      >
                        Create
                      </SubmitButton>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent className="pt-5">
              {feeStructures.length === 0 ? (
                <div className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No fee structures defined.</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                      <TableHead className={quietTh}>Target</TableHead>
                      <TableHead className={quietTh}>Type</TableHead>
                      <TableHead className={quietTh}>Term</TableHead>
                      <TableHead className={quietTh}>Year</TableHead>
                      <TableHead className={`${quietTh} text-right`}>Amount</TableHead>
                      <TableHead className={quietTh}>Description</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {feeStructures.map((fs) => (
                      <TableRow key={fs.id} className="border-b border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]/60">
                        <TableCell className="py-3 text-sm font-medium text-[color:var(--sa-text)]">{fs.grade}</TableCell>
                        <TableCell className="py-3">
                          <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                            {fs.fee_type === 'custom' ? 'Custom' : 'Tuition'}
                          </span>
                        </TableCell>
                        <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{fs.term}</TableCell>
                        <TableCell className="py-3 text-sm tabular-nums text-[color:var(--sa-text-2)]">{fs.academic_year}</TableCell>
                        <TableCell className="py-3 text-right text-sm tabular-nums text-[color:var(--sa-text)]">{fs.currency} {fs.amount}</TableCell>
                        <TableCell className="py-3 text-sm text-[color:var(--sa-text-3)]">{fs.description || '-'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
