import React, { useState, useEffect } from 'react';
import { 
  BarChart3, 
  Package, 
  Truck, 
  ShoppingCart, 
  Utensils, 
  Plus, 
  Search, 
  Filter, 
  Download,
  AlertCircle,
  CheckCircle2,
  Clock,
  MoreVertical,
  ArrowRight,
  TrendingUp,
  History,
  Loader2
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from '@/lib/utils';
import { syncFetch } from '@/lib/syncService';
import { getProfileSchoolId, schoolCacheKey } from '@/lib/schoolScope';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const smallPrimaryBtn = "h-8 text-xs bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const smallOutlineBtn = "h-8 text-xs border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const tabsListClass = "h-10 w-fit rounded-lg bg-[color:var(--sa-raised)] p-1";
const tabsTriggerClass = "sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none";
const th = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const td = "px-4 py-2.5 text-sm";
const statusText = "inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]";

export default function FeedingProgramManagement() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  // Dialog states
  const [isProcurementModalOpen, setIsProcurementModalOpen] = useState(false);
  const [procForm, setProcForm] = useState({ itemName: '', quantity: '', unit: '', estimatedCost: '' });
  const [isMealModalOpen, setIsMealModalOpen] = useState(false);
  const [mealForm, setMealForm] = useState({ mealType: '', beneficiaries: '', itemsUsed: '' });
  const [selectedProcurement, setSelectedProcurement] = useState<any | null>(null);
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);

  // State for data
  const [inventory, setInventory] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [procurements, setProcurements] = useState<any[]>([]);
  const [meals, setMeals] = useState<any[]>([]);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };
      const schoolId = await getProfileSchoolId();

      const [invRes, delRes, procRes, mealRes] = await Promise.all([
        syncFetch('/api/school/feeding-program/inventory', { headers, cacheKey: schoolCacheKey('feeding-inventory', schoolId) }),
        syncFetch('/api/school/feeding-program/deliveries', { headers, cacheKey: schoolCacheKey('feeding-deliveries', schoolId) }),
        syncFetch('/api/school/feeding-program/procurements', { headers, cacheKey: schoolCacheKey('feeding-procurements', schoolId) }),
        syncFetch('/api/school/feeding-program/meals', { headers, cacheKey: schoolCacheKey('feeding-meals', schoolId) })
      ]);

      setInventory(invRes || []);
      setDeliveries(delRes || []);
      setProcurements(procRes || []);
      setMeals(mealRes || []);

    } catch (error) {
      console.error('Error fetching feeding program data:', error);
      toast({ title: "Error", description: "Failed to load module data", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadInventoryReport = () => {
    if (inventory.length === 0) {
      toast({ title: "No data", description: "There is no inventory to export.", variant: "destructive" });
      return;
    }
    const escapeCell = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Item name', 'Quantity', 'Unit', 'Status', 'Last updated'],
      ...inventory.map(item => [
        item.item_name,
        item.quantity,
        item.unit,
        Number(item.quantity) < 20 ? 'Low stock' : 'Healthy',
        new Date(item.last_updated).toLocaleString()
      ])
    ];
    const csv = rows.map(row => row.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `feeding_inventory_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast({ title: "Report downloaded", description: `Exported ${inventory.length} inventory items.` });
  };

  const handleProcurementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!procForm.itemName || !procForm.quantity || !procForm.unit || !procForm.estimatedCost) {
      toast({ title: "Error", description: "Please fill in all fields", variant: "destructive" });
      return;
    }

    setIsFormSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/feeding-program/procurements', {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${session?.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          item_name: procForm.itemName, 
          quantity: Number(procForm.quantity), 
          unit: procForm.unit, 
          estimated_cost: Number(procForm.estimatedCost) 
        })
      });
      
      if (result.offline) {
        toast({ title: "Offline Mode", description: "Procurement request queued for sync." });
      } else {
        toast({ title: "Success", description: "Procurement request submitted." });
      }
      setIsProcurementModalOpen(false);
      setProcForm({ itemName: '', quantity: '', unit: '', estimatedCost: '' });
      fetchData();
    } catch (e) {
      console.error(e);
      toast({ title: "Error", description: "An error occurred.", variant: "destructive" });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  const handleMealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mealForm.mealType || !mealForm.beneficiaries || !mealForm.itemsUsed) {
      toast({ title: "Error", description: "Please fill in all fields", variant: "destructive" });
      return;
    }

    setIsFormSubmitting(true);
    const items_used: any = {};
    mealForm.itemsUsed.split(',').forEach(i => {
      const [k, v] = i.split(':');
      if (k && v) items_used[k.trim()] = v.trim();
    });

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/feeding-program/meals', {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${session?.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          date: new Date().toISOString().split('T')[0],
          meal_type: mealForm.mealType, 
          beneficiaries_count: Number(mealForm.beneficiaries), 
          items_used 
        })
      });
      
      if (result.offline) {
        toast({ title: "Offline Mode", description: "Meal record queued for sync." });
      } else {
        toast({ title: "Success", description: "Meal record added." });
      }
      setIsMealModalOpen(false);
      setMealForm({ mealType: '', beneficiaries: '', itemsUsed: '' });
      fetchData();
    } catch (e) {
      console.error(e);
      toast({ title: "Error", description: "An error occurred.", variant: "destructive" });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Feeding program</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage school snacks, meals and food inventory.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={fetchData} className={outlineBtn}>
            <History className="h-4 w-4" strokeWidth={1.5} /> Refresh
          </Button>
          <Button className={primaryBtn} onClick={() => setIsMealModalOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.5} /> Log daily meal
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className={tabsListClass}>
          <TabsTrigger value="dashboard" className={tabsTriggerClass}>
            <BarChart3 className="mr-1.5 h-4 w-4" strokeWidth={1.5} /> Overview
          </TabsTrigger>
          <TabsTrigger value="inventory" className={tabsTriggerClass}>
            <Package className="mr-1.5 h-4 w-4" strokeWidth={1.5} /> Inventory
          </TabsTrigger>
          <TabsTrigger value="deliveries" className={tabsTriggerClass}>
            <Truck className="mr-1.5 h-4 w-4" strokeWidth={1.5} /> Deliveries
          </TabsTrigger>
          <TabsTrigger value="procurement" className={tabsTriggerClass}>
            <ShoppingCart className="mr-1.5 h-4 w-4" strokeWidth={1.5} /> Procurement
          </TabsTrigger>
          <TabsTrigger value="meals" className={tabsTriggerClass}>
            <Utensils className="mr-1.5 h-4 w-4" strokeWidth={1.5} /> Meals
          </TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Total beneficiaries</p>
                <p className="mt-2 text-3xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                  {meals.reduce((acc, m) => acc + m.beneficiaries_count, 0)}
                </p>
                <p className="mt-3 flex items-center gap-1.5 text-xs text-[color:var(--sa-text-3)]">
                  <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Across {meals.length} meal logs
                </p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Items in stock</p>
                <p className="mt-2 text-3xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                  {inventory.length}
                </p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">
                  Across {inventory.filter(i => Number(i.quantity) < 10).length} low stock items
                </p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Recent deliveries</p>
                <p className="mt-2 text-3xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                  {deliveries.filter(d => d.status === 'Received').length}
                </p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Successful arrivals this term</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Pending requests</p>
                <p className="mt-2 text-3xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                  {procurements.filter(p => p.status === 'Pending').length}
                </p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Awaiting district approval</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className={cn(quietCard, "lg:col-span-2")}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Recent meal distribution</CardTitle>
                <CardDescription className={caption}>Daily feeding activity at the school.</CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <div>
                  {meals.slice(0, 5).map((meal, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-3 last:border-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Utensils className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[color:var(--sa-text)]">{meal.meal_type}</p>
                          <p className="text-xs tabular-nums text-[color:var(--sa-text-3)]">{new Date(meal.date).toLocaleDateString()}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{meal.beneficiaries_count} students</p>
                        <p className={caption}>Served successfully</p>
                      </div>
                    </div>
                  ))}
                  {meals.length === 0 && (
                    <div className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No meals logged yet</div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Low stock alerts</CardTitle>
                <CardDescription className={caption}>Items needing replenishment.</CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <div>
                  {inventory.filter(i => Number(i.quantity) < 20).map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2.5 border-b border-[color:var(--sa-hairline)] py-3 last:border-0 last:pb-0"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[color:var(--sa-text)]">{item.item_name}</p>
                        <p className="text-xs tabular-nums text-amber-600 dark:text-amber-400">
                          {item.quantity} {item.unit} remaining
                        </p>
                      </div>
                    </div>
                  ))}
                  {inventory.filter(i => Number(i.quantity) < 20).length === 0 && (
                    <div className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">All stock levels healthy</div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="inventory" className="mt-6 space-y-4">
          <Card className={cn(quietCard, "overflow-hidden")}>
            <CardHeader className="flex flex-row items-center justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Current inventory</CardTitle>
                <CardDescription className={caption}>Stock levels for feeding program supplies.</CardDescription>
              </div>
              <Button variant="outline" size="sm" className={smallOutlineBtn} onClick={handleDownloadInventoryReport}>
                <Download className="h-4 w-4" strokeWidth={1.5} /> Report
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={th}>Item name</TableHead>
                    <TableHead className={cn(th, "text-right")}>In stock</TableHead>
                    <TableHead className={th}>Unit</TableHead>
                    <TableHead className={th}>Status</TableHead>
                    <TableHead className={th}>Last updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inventory.map((item, idx) => (
                    <TableRow key={idx} className="border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)] sa-ease">
                      <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>{item.item_name}</TableCell>
                      <TableCell className={cn(td, "text-right tabular-nums text-[color:var(--sa-text)]")}>{item.quantity}</TableCell>
                      <TableCell className={cn(td, "text-[color:var(--sa-text-2)]")}>{item.unit}</TableCell>
                      <TableCell className={td}>
                        <span className={statusText}>
                          <span className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            Number(item.quantity) < 20 ? "bg-amber-500" : "bg-[color:var(--sa-positive)]"
                          )} />
                          {Number(item.quantity) < 20 ? 'Low stock' : 'Healthy'}
                        </span>
                      </TableCell>
                      <TableCell className={cn(td, "text-xs tabular-nums text-[color:var(--sa-text-3)]")}>
                        {new Date(item.last_updated).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="deliveries" className="mt-6 space-y-4">
          {/* Implement Deliveries List */}
          <Card className={quietCard}>
            <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Supply deliveries</CardTitle>
              <CardDescription className={caption}>Track food shipments arriving at your school.</CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <div>
                {deliveries.map((delivery, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-3 border-b border-[color:var(--sa-hairline)] py-4 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <Truck
                        className={cn(
                          "h-4 w-4 shrink-0",
                          delivery.status === 'Received' ? "text-[color:var(--sa-positive)]" : "text-[color:var(--sa-text-3)]"
                        )}
                        strokeWidth={1.5}
                      />
                      <div>
                        <h4 className="text-sm font-medium text-[color:var(--sa-text)]">{delivery.item_name}</h4>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                          <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Exp. arrival: {new Date(delivery.delivery_date).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end sm:gap-2">
                      <span className={statusText}>
                        <span className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          delivery.status === 'Received' ? "bg-[color:var(--sa-positive)]" :
                          delivery.status === 'Dispatched' ? "bg-[color:var(--sa-accent)]" : "bg-amber-500"
                        )} />
                        {delivery.status}
                      </span>
                      <p className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{delivery.quantity} {delivery.unit}</p>
                      {delivery.status !== 'Received' && (
                        <Button size="sm" variant="outline" className={smallOutlineBtn} onClick={async () => {
                          try {
                            const result = await syncFetch(`/api/school/feeding-program/deliveries/${delivery.id}/receive`, {
                              method: 'POST',
                              headers: { 'Authorization': `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}` }
                            });
                            if (result.offline) {
                              toast({ title: "Offline Mode", description: "Delivery receipt queued for sync." });
                            } else {
                              toast({ title: "Success", description: "Delivery received." });
                            }
                            fetchData();
                          } catch (e) { console.error(e); }
                        }}>Confirm receipt</Button>
                      )}
                    </div>
                  </div>
                ))}
                {deliveries.length === 0 && (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                    <Truck className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <p className="text-sm text-[color:var(--sa-text-3)]">No recent deliveries recorded</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="procurement" className="mt-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">Supply requests</h3>
            <Button size="sm" className={smallPrimaryBtn} onClick={() => setIsProcurementModalOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.5} /> Request supplies
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {procurements.map((proc, idx) => (
              <Card key={idx} className={quietCard}>
                <CardHeader className="flex flex-row items-center justify-between gap-4 pb-2">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">{proc.item_name}</CardTitle>
                  <span className={statusText}>
                    <span className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      proc.status === 'Approved' ? "bg-[color:var(--sa-positive)]" :
                      proc.status === 'Pending' ? "bg-amber-500" : "bg-[color:var(--sa-negative)]"
                    )} />
                    {proc.status}
                  </span>
                </CardHeader>
                <CardContent className="pt-2">
                  <div className="mb-2 flex justify-between gap-4 text-sm">
                    <span className="text-[color:var(--sa-text-3)]">Quantity</span>
                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{proc.quantity} {proc.unit}</span>
                  </div>
                  <div className="mb-4 flex justify-between gap-4 text-sm">
                    <span className="text-[color:var(--sa-text-3)]">Est. cost</span>
                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">ZK {proc.estimated_cost}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[color:var(--sa-hairline)] pt-3">
                    <span className={cn(caption, "tabular-nums")}>Requested {new Date(proc.created_at).toLocaleDateString()}</span>
                    <Button variant="ghost" size="sm" className="h-8 px-2 text-xs font-medium text-[color:var(--sa-accent-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-accent-text)] sa-ease" onClick={() => setSelectedProcurement(proc)}>
                      Details <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="meals" className="mt-6 space-y-4">
          <Card className={cn(quietCard, "overflow-hidden")}>
            <CardHeader className="flex flex-row items-center justify-between gap-4 border-b border-[color:var(--sa-hairline)] pb-4">
              <div>
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Daily meal records</CardTitle>
                <CardDescription className={caption}>Historical log of student meal distribution.</CardDescription>
              </div>
              <Button size="sm" className={smallPrimaryBtn} onClick={() => setIsMealModalOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.5} /> New entry
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                    <TableHead className={th}>Date</TableHead>
                    <TableHead className={th}>Meal type</TableHead>
                    <TableHead className={cn(th, "text-right")}>Beneficiaries</TableHead>
                    <TableHead className={th}>Items used</TableHead>
                    <TableHead className={th}>Recorded by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {meals.map((meal, idx) => (
                    <TableRow key={idx} className="border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)] sa-ease">
                      <TableCell className={cn(td, "tabular-nums text-[color:var(--sa-text-2)]")}>{new Date(meal.date).toLocaleDateString()}</TableCell>
                      <TableCell className={td}>
                        <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                          {meal.meal_type}
                        </span>
                      </TableCell>
                      <TableCell className={cn(td, "text-right font-medium tabular-nums text-[color:var(--sa-text)]")}>{meal.beneficiaries_count}</TableCell>
                      <TableCell className={cn(td, "max-w-xs truncate text-xs text-[color:var(--sa-text-2)]")}>
                        {Object.entries(meal.items_used || {}).map(([item, qty]) => `${item}: ${qty}`).join(', ')}
                      </TableCell>
                      <TableCell className={cn(td, "text-xs tabular-nums text-[color:var(--sa-text-3)]")}>Teacher #{meal.recorded_by?.slice(0, 4)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Procurement Modal */}
      <Dialog open={isProcurementModalOpen} onOpenChange={setIsProcurementModalOpen}>
        <DialogContent className={cn("sm:max-w-[425px]", quietDialog)}>
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Request supplies</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Submit a new procurement request for feeding program supplies.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleProcurementSubmit} className="space-y-4 pt-4">
            <div className="space-y-2">
              <label className={fieldLabel}>Item name</label>
              <Input placeholder="e.g. Maize, beans, cooking oil" value={procForm.itemName} onChange={e => setProcForm({...procForm, itemName: e.target.value})} required />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className={fieldLabel}>Quantity</label>
                <Input type="number" min="1" step="0.01" placeholder="e.g. 50" value={procForm.quantity} onChange={e => setProcForm({...procForm, quantity: e.target.value})} required />
              </div>
              <div className="space-y-2">
                <label className={fieldLabel}>Unit</label>
                <Input placeholder="e.g. bags, kg, litres" value={procForm.unit} onChange={e => setProcForm({...procForm, unit: e.target.value})} required />
              </div>
            </div>
            <div className="space-y-2">
              <label className={fieldLabel}>Estimated cost (ZK)</label>
              <Input type="number" min="0" step="0.01" placeholder="e.g. 1500" value={procForm.estimatedCost} onChange={e => setProcForm({...procForm, estimatedCost: e.target.value})} required />
            </div>
            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsProcurementModalOpen(false)}>Cancel</Button>
              <SubmitButton loading={isFormSubmitting} loadingText="Submitting..." className={primaryBtn}>Submit request</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Meal Entry Modal */}
      <Dialog open={isMealModalOpen} onOpenChange={setIsMealModalOpen}>
        <DialogContent className={cn("sm:max-w-[425px]", quietDialog)}>
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Log daily meal</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Record a meal distribution and the stock items used.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleMealSubmit} className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className={fieldLabel}>Meal type</label>
                <Select value={mealForm.mealType} onValueChange={v => setMealForm({...mealForm, mealType: v})}>
                  <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Breakfast">Breakfast</SelectItem>
                    <SelectItem value="Lunch">Lunch</SelectItem>
                    <SelectItem value="Dinner">Dinner</SelectItem>
                    <SelectItem value="Snack">Snack</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className={fieldLabel}>Beneficiaries</label>
                <Input type="number" min="1" placeholder="Number of students" value={mealForm.beneficiaries} onChange={e => setMealForm({...mealForm, beneficiaries: e.target.value})} required />
              </div>
            </div>
            <div className="space-y-2">
              <label className={fieldLabel}>Items used</label>
              <Input placeholder="e.g. Maize: 5kg, Beans: 1kg" value={mealForm.itemsUsed} onChange={e => setMealForm({...mealForm, itemsUsed: e.target.value})} required />
              <p className={caption}>Format: ItemName: Quantity, ItemName: Quantity</p>
            </div>
            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsMealModalOpen(false)}>Cancel</Button>
              <SubmitButton loading={isFormSubmitting} loadingText="Saving..." className={primaryBtn}>Save record</SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Procurement Details Modal */}
      <Dialog open={!!selectedProcurement} onOpenChange={(open) => !open && setSelectedProcurement(null)}>
        <DialogContent className={cn("sm:max-w-[425px]", quietDialog)}>
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">
              {selectedProcurement?.item_name || 'Supply request'}
            </DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
              Procurement request details
            </DialogDescription>
          </DialogHeader>
          {selectedProcurement && (
            <div className="space-y-1 pt-2">
              <div className="flex justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-2.5 text-sm">
                <span className="text-[color:var(--sa-text-3)]">Status</span>
                <span className="font-medium text-[color:var(--sa-text)]">{selectedProcurement.status}</span>
              </div>
              <div className="flex justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-2.5 text-sm">
                <span className="text-[color:var(--sa-text-3)]">Quantity</span>
                <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                  {selectedProcurement.quantity} {selectedProcurement.unit}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-2.5 text-sm">
                <span className="text-[color:var(--sa-text-3)]">Estimated cost</span>
                <span className="font-medium tabular-nums text-[color:var(--sa-text)]">ZK {selectedProcurement.estimated_cost}</span>
              </div>
              <div className="flex justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-2.5 text-sm">
                <span className="text-[color:var(--sa-text-3)]">Requested</span>
                <span className="tabular-nums text-[color:var(--sa-text)]">
                  {new Date(selectedProcurement.created_at).toLocaleString()}
                </span>
              </div>
              {selectedProcurement.approved_by && (
                <div className="flex justify-between gap-4 border-b border-[color:var(--sa-hairline)] py-2.5 text-sm">
                  <span className="text-[color:var(--sa-text-3)]">Approved by</span>
                  <span className="text-[color:var(--sa-text)]">{selectedProcurement.approved_by}</span>
                </div>
              )}
              {selectedProcurement.notes && (
                <div className="py-2.5 text-sm">
                  <p className="text-[color:var(--sa-text-3)]">Notes</p>
                  <p className="mt-1 text-[color:var(--sa-text-2)]">{selectedProcurement.notes}</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter className="pt-4">
            <Button type="button" variant="outline" className={outlineBtn} onClick={() => setSelectedProcurement(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
