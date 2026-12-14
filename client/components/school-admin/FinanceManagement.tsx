import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Download,
  Plus,
  Search,
  MoreVertical,
  Edit,
  Trash2,
  Loader2,
  RefreshCw
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { FinanceRecord, FinanceStats, PaginatedResponse } from '@shared/api';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncFetch } from '@/lib/syncService';
import { isOnline } from '@/lib/offline';
import { PaginationControls } from '@/components/ui/pagination-controls';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const quietInput = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";

export default function FinanceManagement() {
  const [transactions, setTransactions] = useState<FinanceRecord[]>([]);
  const [stats, setStats] = useState<FinanceStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Pagination States
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalTransactions, setTotalTransactions] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [currentTransaction, setCurrentTransaction] = useState<FinanceRecord | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [schoolSettings, setSchoolSettings] = useState<any>(null);
  const { toast } = useToast();

  const [formData, setFormData] = useState({
    description: '',
    type: 'income' as 'income' | 'expense',
    category: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    term: '',
    academicYear: ''
  });

  const fetchFinanceData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = {
        'Authorization': `Bearer ${session.access_token}`
      };

      // 1. Fetch settings if not already set to get active term/year
      let currentTerm = selectedTerm;
      let currentYear = selectedYear;

      if (!schoolSettings) {
        const settings = await syncFetch('/api/school/settings', { headers, cacheKey: 'school-settings' });
        if (settings) {
          setSchoolSettings(settings);
          if (!selectedTerm) {
            currentTerm = settings.current_term || 'Term 1';
            setSelectedTerm(currentTerm);
          }
          if (!selectedYear) {
            currentYear = settings.academic_year || new Date().getFullYear().toString();
            setSelectedYear(currentYear);
          }
          
          // Also update formData defaults
          setFormData(prev => ({
            ...prev,
            term: currentTerm,
            academicYear: currentYear
          }));
        }
      }

      const queryParams = new URLSearchParams();
      if (currentTerm) queryParams.append('term', currentTerm);
      if (currentYear) queryParams.append('academic_year', currentYear);
      queryParams.append('page', currentPage.toString());
      queryParams.append('limit', pageSize.toString());

      // Fetch transactions using syncFetch
      const trxData = await syncFetch(`/api/school/finance?${queryParams.toString()}`, { 
        headers,
        cacheKey: `school-finance-transactions-${currentTerm}-${currentYear}-${currentPage}-${pageSize}`
      });
      
      const paginatedData = trxData as PaginatedResponse<FinanceRecord>;
      if (paginatedData && paginatedData.data) {
        setTransactions(paginatedData.data);
        setTotalTransactions(paginatedData.metadata.total);
        setTotalPages(paginatedData.metadata.totalPages);
      } else if (Array.isArray(trxData)) {
        setTransactions(trxData);
        setTotalTransactions(trxData.length);
        setTotalPages(1);
      }

      // Fetch stats using syncFetch
      const statsData = await syncFetch(`/api/school/finance/stats?${queryParams.toString()}`, { 
        headers,
        cacheKey: `school-finance-stats-${currentTerm}-${currentYear}`
      });
      setStats(statsData);

    } catch (error: any) {
      console.error('Error fetching finance data:', error);
      
      const isOfflineError = error.message?.includes('No connection and no cached data available');
      
      if (isOfflineError) {
        toast({
          title: "Offline Mode",
          description: "No cached data found for this term. Please connect to sync.",
          variant: "destructive" as any,
        });
        setTransactions([]);
        setStats(null);
      } else {
        toast({
          title: "Error",
          description: "Failed to load financial data.",
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchFinanceData();
  }, [selectedTerm, selectedYear, currentPage, pageSize]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    setFormData({
      description: '',
      type: 'income',
      category: '',
      amount: '',
      date: new Date().toISOString().split('T')[0],
      term: selectedTerm || (schoolSettings?.current_term || 'Term 1'),
      academicYear: selectedYear || (schoolSettings?.academic_year || new Date().getFullYear().toString())
    });
    setCurrentTransaction(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = currentTransaction
        ? `/api/school/finance/${currentTransaction.id}`
        : '/api/school/finance';

      const method = currentTransaction ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          ...formData,
          amount: parseFloat(formData.amount)
        })
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Transaction queued and will sync when you are back online.",
        });
      } else {
        toast({
          title: "Success",
          description: `Transaction ${currentTransaction ? 'updated' : 'recorded'} successfully`,
        });
      }

      setIsAddOpen(false);
      setIsEditOpen(false);
      resetForm();
      fetchFinanceData();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  const handleEditClick = (record: FinanceRecord) => {
    setCurrentTransaction(record);
    setFormData({
      description: record.description,
      type: record.type,
      category: record.category,
      amount: record.amount.toString(),
      date: record.date,
      term: record.term || selectedTerm,
      academicYear: record.academic_year || selectedYear
    });
    setIsEditOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/finance/${deleteTargetId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Deletion queued and will sync when you are back online.",
        });
      } else {
        toast({ title: "Success", description: "Transaction deleted successfully" });
      }

      setDeleteTargetId(null);
      fetchFinanceData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportReport = async () => {
    setIsExporting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };
      const params = new URLSearchParams();
      if (selectedTerm) params.append('term', selectedTerm);
      if (selectedYear) params.append('academic_year', selectedYear);
      params.append('page', '1');
      params.append('limit', '100000');

      const result = await syncFetch(`/api/school/finance?${params.toString()}`, {
        headers,
        cacheKey: `school-finance-export-${selectedTerm}-${selectedYear}`
      });
      const records: FinanceRecord[] = result?.data || (Array.isArray(result) ? result : []);

      if (records.length === 0) {
        toast({ title: "No data", description: "There are no transactions to export for this term.", variant: "destructive" });
        return;
      }

      const revenue = stats?.totalRevenue ?? records.filter(r => r.type === 'income').reduce((sum, r) => sum + Number(r.amount || 0), 0);
      const expenses = stats?.totalExpenses ?? records.filter(r => r.type === 'expense').reduce((sum, r) => sum + Number(r.amount || 0), 0);

      const doc = new jsPDF();
      doc.setFontSize(18);
      doc.setTextColor(17, 24, 39);
      doc.text('Financial report', 14, 20);
      doc.setFontSize(10);
      doc.setTextColor(107, 116, 135);
      doc.text(`${schoolSettings?.name || 'School'} | ${selectedTerm || 'All terms'} | ${selectedYear || ''}`, 14, 27);
      doc.text(`Generated ${new Date().toLocaleDateString()} | Transactions: ${records.length}`, 14, 33);

      doc.setTextColor(17, 24, 39);
      doc.setFontSize(10);
      doc.text(`Total income: ZK ${revenue.toFixed(2)}`, 14, 41);
      doc.text(`Total expenses: ZK ${expenses.toFixed(2)}`, 14, 47);
      doc.text(`Net balance: ZK ${(revenue - expenses).toFixed(2)}`, 14, 53);

      autoTable(doc, {
        startY: 59,
        head: [['Date', 'Type', 'Category', 'Description', 'Amount (ZK)']],
        body: records.map((record) => [
          record.date ? String(record.date).split('T')[0] : '',
          record.type === 'income' ? 'Income' : 'Expense',
          record.category || '',
          record.description || '',
          Number(record.amount || 0).toFixed(2)
        ]),
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [29, 78, 216], fontSize: 10 },
        alternateRowStyles: { fillColor: [249, 250, 251] }
      });

      const date = new Date().toISOString().split('T')[0];
      doc.save(`Financial_Report_${(selectedTerm || 'All').replace(/\s+/g, '_')}_${selectedYear || ''}_${date}.pdf`);
      toast({ title: "Report exported", description: `Exported ${records.length} transactions to PDF.` });
    } catch (error: any) {
      toast({ title: "Export failed", description: error.message, variant: "destructive" });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Financial overview</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Track income, expenses and fee collection</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Select value={selectedTerm} onValueChange={setSelectedTerm}>
              <SelectTrigger className="h-9 w-[120px] border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
                <SelectValue placeholder="Term" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Term 1">Term 1</SelectItem>
                <SelectItem value="Term 2">Term 2</SelectItem>
                <SelectItem value="Term 3">Term 3</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Select value={selectedYear} onValueChange={setSelectedYear}>
            <SelectTrigger className="h-9 w-[104px] border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {[2024, 2025, 2026, 2027].map(year => (
                <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button 
            variant="ghost" 
            size="icon" 
            className="h-9 w-9 sa-ease hover:bg-[color:var(--sa-raised)]" 
            onClick={fetchFinanceData}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 text-[color:var(--sa-text-3)] ${isLoading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
          </Button>

          <Button
            variant="outline"
            onClick={handleExportReport}
            disabled={isExporting}
            className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]"
          >
            {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />}
            Report
          </Button>
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button
                onClick={resetForm}
                className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90"
              >
                <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Record transaction
              </Button>
            </DialogTrigger>
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Record transaction</DialogTitle>
                <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                  Enter the details of the financial transaction.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="type" className={fieldLabel}>Type</Label>
                    <Select
                      name="type"
                      value={formData.type}
                      onValueChange={(val) => handleSelectChange('type', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="income">Income</SelectItem>
                        <SelectItem value="expense">Expense</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="date" className={fieldLabel}>Date</Label>
                    <Input
                      id="date"
                      name="date"
                      type="date"
                      value={formData.date}
                      onChange={handleInputChange}
                      className={quietInput}
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="term" className={fieldLabel}>Term</Label>
                    <Select
                      name="term"
                      value={formData.term}
                      onValueChange={(val) => handleSelectChange('term', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Term" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Term 1">Term 1</SelectItem>
                        <SelectItem value="Term 2">Term 2</SelectItem>
                        <SelectItem value="Term 3">Term 3</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="academicYear" className={fieldLabel}>Year</Label>
                    <Select
                      name="academicYear"
                      value={formData.academicYear}
                      onValueChange={(val) => handleSelectChange('academicYear', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent>
                        {[2024, 2025, 2026, 2027].map(year => (
                          <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="category" className={fieldLabel}>Category</Label>
                  <Select
                    name="category"
                    value={formData.category}
                    onValueChange={(val) => handleSelectChange('category', val)}
                  >
                    <SelectTrigger className={quietInput}>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Tuition Fees">Tuition fees</SelectItem>
                      <SelectItem value="Uniforms">Uniforms</SelectItem>
                      <SelectItem value="Books">Books</SelectItem>
                      <SelectItem value="Donations">Donations</SelectItem>
                      <SelectItem value="CDF">CDF</SelectItem>
                      <SelectItem value="Software Subscription">Software subscription</SelectItem>
                      <SelectItem value="School Feeding Program">School feeding program</SelectItem>
                      <SelectItem value="Salaries">Salaries</SelectItem>
                      <SelectItem value="Maintenance">Maintenance</SelectItem>
                      <SelectItem value="Utilities">Utilities</SelectItem>
                      <SelectItem value="Supplies">Supplies</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="amount" className={fieldLabel}>Amount (ZK)</Label>
                  <Input
                    id="amount"
                    name="amount"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.amount}
                    onChange={handleInputChange}
                    className={quietInput}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description" className={fieldLabel}>Description</Label>
                  <Input
                    id="description"
                    name="description"
                    placeholder="Transaction details"
                    value={formData.description}
                    onChange={handleInputChange}
                    className={quietInput}
                    required
                  />
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsAddOpen(false)}
                    className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]"
                  >
                    Cancel
                  </Button>
                  <SubmitButton
                    loading={isFormSubmitting}
                    loadingText="Saving..."
                    className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90"
                  >
                    Save transaction
                  </SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Edit transaction</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="edit-type" className={fieldLabel}>Type</Label>
                    <Select
                      name="type"
                      value={formData.type}
                      onValueChange={(val) => handleSelectChange('type', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="income">Income</SelectItem>
                        <SelectItem value="expense">Expense</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-date" className={fieldLabel}>Date</Label>
                    <Input
                      id="edit-date"
                      name="date"
                      type="date"
                      value={formData.date}
                      onChange={handleInputChange}
                      className={quietInput}
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="edit-term" className={fieldLabel}>Term</Label>
                    <Select
                      name="term"
                      value={formData.term}
                      onValueChange={(val) => handleSelectChange('term', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Term" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Term 1">Term 1</SelectItem>
                        <SelectItem value="Term 2">Term 2</SelectItem>
                        <SelectItem value="Term 3">Term 3</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-academicYear" className={fieldLabel}>Year</Label>
                    <Select
                      name="academicYear"
                      value={formData.academicYear}
                      onValueChange={(val) => handleSelectChange('academicYear', val)}
                    >
                      <SelectTrigger className={quietInput}>
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent>
                        {[2024, 2025, 2026, 2027].map(year => (
                          <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="edit-category" className={fieldLabel}>Category</Label>
                  <Select
                    name="category"
                    value={formData.category}
                    onValueChange={(val) => handleSelectChange('category', val)}
                  >
                    <SelectTrigger className={quietInput}>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Tuition Fees">Tuition fees</SelectItem>
                      <SelectItem value="Uniforms">Uniforms</SelectItem>
                      <SelectItem value="Books">Books</SelectItem>
                      <SelectItem value="Donations">Donations</SelectItem>
                      <SelectItem value="CDF">CDF</SelectItem>
                      <SelectItem value="Software Subscription">Software subscription</SelectItem>
                      <SelectItem value="School Feeding Program">School feeding program</SelectItem>
                      <SelectItem value="Salaries">Salaries</SelectItem>
                      <SelectItem value="Maintenance">Maintenance</SelectItem>
                      <SelectItem value="Utilities">Utilities</SelectItem>
                      <SelectItem value="Supplies">Supplies</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="edit-amount" className={fieldLabel}>Amount (ZK)</Label>
                  <Input
                    id="edit-amount"
                    name="amount"
                    type="number"
                    step="0.01"
                    value={formData.amount}
                    onChange={handleInputChange}
                    className={quietInput}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="edit-description" className={fieldLabel}>Description</Label>
                  <Input
                    id="edit-description"
                    name="description"
                    value={formData.description}
                    onChange={handleInputChange}
                    className={quietInput}
                    required
                  />
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsEditOpen(false)}
                    className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]"
                  >
                    Cancel
                  </Button>
                  <SubmitButton
                    loading={isFormSubmitting}
                    loadingText="Updating..."
                    className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90"
                  >
                    Update transaction
                  </SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className={quietCard}>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Total revenue</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
              ZK {stats?.totalRevenue.toLocaleString() || '0'}
            </p>
            <p className="mt-2 flex items-center gap-1 text-xs tabular-nums text-[color:var(--sa-positive)]">
              <TrendingUp className="h-4 w-4" strokeWidth={1.5} />
              {stats?.monthlyRevenue ? `+ZK ${stats.monthlyRevenue.toLocaleString()} this month` : 'No data'}
            </p>
          </CardContent>
        </Card>

        <Card className={quietCard}>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Total expenses</p>
            <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
              ZK {stats?.totalExpenses.toLocaleString() || '0'}
            </p>
            <p className="mt-2 flex items-center gap-1 text-xs tabular-nums text-[color:var(--sa-negative)]">
              <TrendingDown className="h-4 w-4" strokeWidth={1.5} />
              {stats?.monthlyExpenses ? `+ZK ${stats.monthlyExpenses.toLocaleString()} this month` : 'No data'}
            </p>
          </CardContent>
        </Card>

        <Card className={quietCard}>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Net income</p>
            <p className={`mt-2 text-2xl font-medium leading-none tabular-nums ${((stats?.netIncome || 0) >= 0) ? 'text-[color:var(--sa-text)]' : 'text-[color:var(--sa-negative)]'}`}>
              ZK {stats?.netIncome.toLocaleString() || '0'}
            </p>
            <p className={caption + " mt-2"}>
              Lifetime net income
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Transactions Table */}
      <Card className={quietCard}>
        <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
          <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Recent transactions</CardTitle>
          <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Latest financial activity</CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className="h-10 text-xs font-medium text-[color:var(--sa-text-3)]">Description</TableHead>
                  <TableHead className="h-10 text-xs font-medium text-[color:var(--sa-text-3)]">Category</TableHead>
                  <TableHead className="h-10 text-xs font-medium text-[color:var(--sa-text-3)]">Type</TableHead>
                  <TableHead className="h-10 text-xs font-medium text-[color:var(--sa-text-3)]">Date</TableHead>
                  <TableHead className="h-10 text-right text-xs font-medium text-[color:var(--sa-text-3)]">Amount</TableHead>
                  <TableHead className="h-10 text-right text-xs font-medium text-[color:var(--sa-text-3)]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableCell colSpan={6} className="py-8 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      <p className="mt-2 text-sm text-[color:var(--sa-text-3)]">Loading transactions</p>
                    </TableCell>
                  </TableRow>
                ) : transactions.length === 0 ? (
                  <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">
                      No transactions found. Record a transaction to add one.
                    </TableCell>
                  </TableRow>
                ) : (
                  transactions.map((trx) => (
                    <TableRow key={trx.id} className="border-b border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]/60">
                      <TableCell className="py-3 text-sm font-medium text-[color:var(--sa-text)]">{trx.description}</TableCell>
                      <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{trx.category}</TableCell>
                      <TableCell className="py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              trx.type === 'income' ? 'bg-[color:var(--sa-positive)]' : 'bg-[color:var(--sa-negative)]'
                            }`}
                          />
                          {trx.type.charAt(0).toUpperCase() + trx.type.slice(1)}
                        </span>
                      </TableCell>
                      <TableCell className="py-3 text-sm tabular-nums text-[color:var(--sa-text-2)]">{trx.date}</TableCell>
                      <TableCell className={`py-3 text-right text-sm font-medium tabular-nums ${trx.type === 'income' ? 'text-[color:var(--sa-positive)]' : 'text-[color:var(--sa-negative)]'}`}>
                        {trx.type === 'income' ? '+' : '-'}ZK {Number(trx.amount).toLocaleString()}
                      </TableCell>
                      <TableCell className="py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
                            onClick={() => handleEditClick(trx)}
                          >
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                            onClick={() => setDeleteTargetId(trx.id)}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            
            <div className="mt-4">
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                pageSize={pageSize}
                totalItems={totalTransactions}
                onPageChange={setCurrentPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete transaction?"
        description="Are you sure you want to delete this financial transaction? This action cannot be undone."
        confirmLabel="Delete transaction"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
