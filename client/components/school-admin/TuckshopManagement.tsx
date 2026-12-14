import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import {
  Store,
  Plus,
  Search,
  Trash2,
  Edit,
  ShoppingCart,
  Coins,
  Users,
  Layers,
  TrendingUp,
  Package,
  AlertTriangle,
  UserCheck,
  Check,
  X,
  CreditCard,
  UserPlus,
  Loader2,
  Filter
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar
} from 'recharts';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';

const ResponsiveContainerAny = ResponsiveContainer as any;
const AreaChartAny = AreaChart as any;
const AreaAny = Area as any;
const XAxisAny = XAxis as any;
const YAxisAny = YAxis as any;
const TooltipAny = Tooltip as any;
const CartesianGridAny = CartesianGrid as any;
const BarChartAny = BarChart as any;
const BarAny = Bar as any;


interface Product {
  id: string;
  name: string;
  sku: string;
  description: string;
  cost_price: number;
  selling_price: number;
  stock_quantity: number;
  reorder_level: number;
  category: string;
}

interface SaleItem {
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
}

interface StaffAssignment {
  id: string;
  user_id: string;
  role: 'Manager' | 'Seller' | 'Assistant';
  status: 'Active' | 'Inactive';
  profile: {
    full_name: string;
    role: string;
    email: string;
  };
}

interface Profile {
  id: string;
  full_name: string;
  role: string;
  email: string;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const inputIcon = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]";
const requiredStar = <span className="text-[color:var(--sa-negative)]">*</span>;
const primaryBtn = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineBtn = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const smallPrimaryBtn = "h-8 text-xs bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const smallOutlineBtn = "h-8 text-xs border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const tabsListClass = "mb-6 h-10 w-fit max-w-full items-center justify-start overflow-x-auto rounded-lg bg-[color:var(--sa-raised)] p-1";
const tabsTriggerClass = "sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none";
const th = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const td = "px-4 py-2.5 text-sm";
const statusText = "inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]";
const quietChip = "inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]";

export default function TuckshopManagement() {
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const chartTheme = isDark
    ? {
        accent: '#3b82f6',
        neutral: '#7a8296',
        grid: 'rgba(238, 240, 245, 0.08)',
        card: '#11141c',
        raised: '#1a1e28',
        text: '#eef0f5',
        text2: '#a3a9b8',
        text3: '#7a8296',
      }
    : {
        accent: '#1d4ed8',
        neutral: '#94a3b8',
        grid: 'rgba(17, 24, 39, 0.08)',
        card: '#ffffff',
        raised: '#eceff4',
        text: '#111827',
        text2: '#4b5565',
        text3: '#6b7487',
      };
  const chartTooltipStyle = {
    backgroundColor: chartTheme.card,
    borderRadius: '8px',
    border: `1px solid ${chartTheme.grid}`,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
    fontSize: 12,
    color: chartTheme.text,
  };
  const axisTick = { fill: chartTheme.text3, fontSize: 12 };
  
  // Dashboard & State
  const [activeTab, setActiveTab] = useState('overview');
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  
  // Inventory State
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productForm, setProductForm] = useState({
    name: '',
    sku: '',
    description: '',
    cost_price: '',
    selling_price: '',
    stock_quantity: '',
    reorder_level: '5',
    category: 'General'
  });

  // Sales State
  const [sales, setSales] = useState<any[]>([]);
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [buyerType, setBuyerType] = useState<'student' | 'staff' | 'civilian' | 'other'>('civilian');
  const [buyerId, setBuyerId] = useState<string>('');
  const [buyerName, setBuyerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Mobile Money' | 'School Wallet' | 'Other'>('Cash');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileSearch, setProfileSearch] = useState('');
  
  // Staff State
  const [staff, setStaff] = useState<StaffAssignment[]>([]);
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [staffForm, setStaffForm] = useState({
    user_id: '',
    role: 'Seller' as 'Manager' | 'Seller' | 'Assistant',
    status: 'Active' as 'Active' | 'Inactive'
  });

  // Analytics State
  const [analytics, setAnalytics] = useState({
    totalRevenue: 0,
    totalSalesCount: 0,
    grossProfit: 0,
    lowStockCount: 0,
    topProducts: [] as any[],
    salesTimeline: [] as any[]
  });

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data: profile } = await supabase
        .from('profiles')
        .select('school_id')
        .eq('id', session.user.id)
        .single();
      
      if (profile?.school_id) {
        setSchoolId(profile.school_id);
        await Promise.all([
          fetchProducts(profile.school_id),
          fetchSales(profile.school_id),
          fetchStaff(profile.school_id),
          fetchAnalytics(profile.school_id),
          fetchSchoolProfiles(profile.school_id)
        ]);
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchProducts = async (sid: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const data = await syncFetch('/api/school/tuckshop/inventory', {
      headers: { 'Authorization': `Bearer ${session.access_token}` }
    });
    if (data) {
      setProducts(data || []);
    }
  };

  const fetchSales = async (sid: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const data = await syncFetch('/api/school/tuckshop/sales', {
      headers: { 'Authorization': `Bearer ${session.access_token}` }
    });
    if (data) {
      setSales(data || []);
    }
  };

  const fetchStaff = async (sid: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const data = await syncFetch('/api/school/tuckshop/staff', {
      headers: { 'Authorization': `Bearer ${session.access_token}` }
    });
    if (data) {
      setStaff(data || []);
    }
  };

  const fetchAnalytics = async (sid: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const data = await syncFetch('/api/school/tuckshop/analytics', {
      headers: { 'Authorization': `Bearer ${session.access_token}` }
    });
    if (data) {
      setAnalytics(data);
    }
  };

  const fetchSchoolProfiles = async (sid: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role, email')
      .eq('school_id', sid)
      .order('full_name', { ascending: true });
    
    if (!error && data) {
      setProfiles(data);
    }
  };

  // ----------------------------------------------------
  // INVENTORY OPERATIONS
  // ----------------------------------------------------
  const handleOpenAddProduct = () => {
    setEditingProduct(null);
    setProductForm({
      name: '',
      sku: '',
      description: '',
      cost_price: '',
      selling_price: '',
      stock_quantity: '',
      reorder_level: '5',
      category: 'General'
    });
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (prod: Product) => {
    setEditingProduct(prod);
    setProductForm({
      name: prod.name,
      sku: prod.sku || '',
      description: prod.description || '',
      cost_price: prod.cost_price.toString(),
      selling_price: prod.selling_price.toString(),
      stock_quantity: prod.stock_quantity.toString(),
      reorder_level: prod.reorder_level.toString(),
      category: prod.category || 'General'
    });
    setIsProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.name || !productForm.cost_price || !productForm.selling_price) {
      toast({
        title: 'Validation error',
        description: 'Please complete all required fields.',
        variant: 'destructive'
      });
      return;
    }

    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = editingProduct 
        ? `/api/school/tuckshop/inventory/${editingProduct.id}`
        : '/api/school/tuckshop/inventory';
      
      const method = editingProduct ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(productForm)
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: `${productForm.name} save queued and will sync when online.`
        });
      } else {
        toast({
          title: 'Product saved',
          description: `${productForm.name} saved successfully.`
        });
      }

      setIsProductModalOpen(false);
      if (schoolId) {
        await fetchProducts(schoolId);
        await fetchAnalytics(schoolId);
      }
    } catch (err: any) {
      toast({
        title: 'Error saving product',
        description: err.message,
        variant: 'destructive'
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteProduct = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete ${name}?`)) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/tuckshop/inventory/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: `${name} deletion queued and will sync when online.`
        });
      } else {
        toast({
          title: 'Product deleted',
          description: `${name} has been removed from inventory.`
        });
      }

      if (schoolId) {
        await fetchProducts(schoolId);
        await fetchAnalytics(schoolId);
      }
    } catch (err: any) {
      toast({
        title: 'Delete failed',
        description: err.message,
        variant: 'destructive'
      });
    }
  };

  // ----------------------------------------------------
  // POS REGISTER OPERATIONS
  // ----------------------------------------------------
  const handleAddToCart = (product: Product) => {
    if (product.stock_quantity <= 0) {
      toast({
        title: 'Out of stock',
        description: `${product.name} is currently out of stock.`,
        variant: 'destructive'
      });
      return;
    }

    const existingIndex = cart.findIndex(item => item.product_id === product.id);
    if (existingIndex > -1) {
      const currentQty = cart[existingIndex].quantity;
      if (currentQty >= product.stock_quantity) {
        toast({
          title: 'Stock limit reached',
          description: `Cannot add more than ${product.stock_quantity} units of ${product.name}.`,
          variant: 'destructive'
        });
        return;
      }
      const newCart = [...cart];
      newCart[existingIndex].quantity += 1;
      setCart(newCart);
    } else {
      setCart([...cart, {
        product_id: product.id,
        name: product.name,
        quantity: 1,
        unit_price: product.selling_price
      }]);
    }
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    const existing = cart.find(item => item.product_id === productId);
    const product = products.find(p => p.id === productId);
    if (!existing || !product) return;

    const newQty = existing.quantity + delta;
    if (newQty <= 0) {
      setCart(cart.filter(item => item.product_id !== productId));
    } else {
      if (newQty > product.stock_quantity) {
        toast({
          title: 'Stock limit reached',
          description: `Cannot add more than ${product.stock_quantity} units.`,
          variant: 'destructive'
        });
        return;
      }
      setCart(cart.map(item => item.product_id === productId ? { ...item, quantity: newQty } : item));
    }
  };

  const handleRemoveFromCart = (productId: string) => {
    setCart(cart.filter(item => item.product_id !== productId));
  };

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast({
        title: 'Cart is empty',
        description: 'Please add items before checkout.',
        variant: 'destructive'
      });
      return;
    }

    if ((buyerType === 'student' || buyerType === 'staff') && !buyerId) {
      toast({
        title: 'Buyer profile required',
        description: 'Please select a student or staff member profile.',
        variant: 'destructive'
      });
      return;
    }

    if ((buyerType === 'civilian' || buyerType === 'other') && !buyerName.trim()) {
      toast({
        title: 'Buyer name required',
        description: 'Please type the name of the civilian/other buyer.',
        variant: 'destructive'
      });
      return;
    }

    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/tuckshop/sales', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          buyer_type: buyerType,
          buyer_id: buyerId || null,
          buyer_name: buyerName || null,
          payment_method: paymentMethod,
          items: cart
        })
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: 'Checkout transaction queued and will sync when online.'
        });
      } else {
        toast({
          title: 'Checkout successful',
          description: 'Transaction recorded and stock updated.'
        });
      }

      // Reset Cart and Buyer states
      setCart([]);
      setBuyerId('');
      setBuyerName('');
      
      if (schoolId) {
        await fetchProducts(schoolId);
        await fetchSales(schoolId);
        await fetchAnalytics(schoolId);
      }
    } catch (err: any) {
      toast({
        title: 'Checkout failed',
        description: err.message,
        variant: 'destructive'
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  // ----------------------------------------------------
  // STAFF ASSIGNMENTS OPERATIONS
  // ----------------------------------------------------
  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffForm.user_id) {
      toast({
        title: 'Profile required',
        description: 'Please select a profile to assign.',
        variant: 'destructive'
      });
      return;
    }

    setIsActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/tuckshop/staff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(staffForm)
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: 'Staff operator assignment queued and will sync when online.'
        });
      } else {
        toast({
          title: 'Staff assigned',
          description: 'Operator assigned successfully.'
        });
      }

      setIsStaffModalOpen(false);
      setStaffForm({ user_id: '', role: 'Seller', status: 'Active' });
      if (schoolId) await fetchStaff(schoolId);
    } catch (err: any) {
      toast({
        title: 'Assignment failed',
        description: err.message,
        variant: 'destructive'
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleUpdateStaffStatus = async (id: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'Active' ? 'Inactive' : 'Active';
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/tuckshop/staff/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ status: nextStatus })
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: `Staff status update queued and will sync when online.`
        });
      } else {
        toast({
          title: 'Status updated',
          description: `Staff operator is now ${nextStatus}.`
        });
      }

      if (schoolId) await fetchStaff(schoolId);
    } catch (err: any) {
      toast({
        title: 'Update failed',
        description: err.message,
        variant: 'destructive'
      });
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (!confirm('Are you sure you want to remove this staff assignment?')) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/tuckshop/staff/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });

      if (result.offline) {
        toast({
          title: 'Offline mode',
          description: 'Staff operator removal queued and will sync when online.'
        });
      } else {
        toast({
          title: 'Staff removed',
          description: 'Operator assignment deleted successfully.'
        });
      }

      if (schoolId) await fetchStaff(schoolId);
    } catch (err: any) {
      toast({
        title: 'Delete failed',
        description: err.message,
        variant: 'destructive'
      });
    }
  };

  // Filters
  const filteredProducts = products.filter(product => {
    const matchesSearch = product.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (product.sku && product.sku.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCategory = categoryFilter === 'All' || product.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  const categoriesList = ['All', ...Array.from(new Set(products.map(p => p.category || 'General')))];

  const totalCartCost = cart.reduce((sum, item) => sum + (item.unit_price * item.quantity), 0);

  // Search profiles for assignment or buyer
  const filteredProfiles = profiles.filter(p => 
    p.full_name.toLowerCase().includes(profileSearch.toLowerCase()) ||
    (p.email && p.email.toLowerCase().includes(profileSearch.toLowerCase()))
  );

  const selectedProfileDetails = profiles.find(p => p.id === buyerId);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-12 min-h-[400px]">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
        <p className="text-sm text-[color:var(--sa-text-3)]">Loading tuckshop details</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Tuckshop management</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Track student store inventory, sales, cashier assignments and metrics.</p>
        </div>
      </div>

      {/* TABS SELECTOR */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className={tabsListClass}>
          <TabsTrigger value="overview" className={tabsTriggerClass}>Overview</TabsTrigger>
          <TabsTrigger value="pos" className={tabsTriggerClass}>POS register</TabsTrigger>
          <TabsTrigger value="inventory" className={tabsTriggerClass}>Inventory</TabsTrigger>
          <TabsTrigger value="staff" className={tabsTriggerClass}>Staff and cashiers</TabsTrigger>
          <TabsTrigger value="sales-log" className={tabsTriggerClass}>Sales log</TabsTrigger>
        </TabsList>

        {/* ---------------------------------------------------- */}
        {/* OVERVIEW TAB */}
        {/* ---------------------------------------------------- */}
        <TabsContent value="overview" className="mt-0 space-y-6">
          {analytics.lowStockCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
              <p className="text-xs text-[color:var(--sa-text-2)]">
                <span className="font-medium text-[color:var(--sa-text)]">Inventory low-stock warning. </span>
                {analytics.lowStockCount} items are at or below their reorder levels. Check the inventory tab to restock.
              </p>
            </div>
          )}

          {/* METRIC CARDS */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-3)]">
                  <Coins className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Total revenue
                </p>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">ZMW {analytics.totalRevenue.toFixed(2)}</p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Sum of all completed store purchases.</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-3)]">
                  <ShoppingCart className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Store orders
                </p>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{analytics.totalSalesCount}</p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Number of transactions logged in POS.</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-3)]">
                  <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Gross profit margin
                </p>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">ZMW {analytics.grossProfit.toFixed(2)}</p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Estimated difference: selling vs cost price.</p>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardContent className="p-5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-3)]">
                  <Package className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Restock indicators
                </p>
                <p className="mt-2 text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">{analytics.lowStockCount}</p>
                <p className="mt-3 text-xs text-[color:var(--sa-text-3)]">Products running low in stock.</p>
              </CardContent>
            </Card>
          </div>

          {/* CHARTS CONTAINER */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Sales Chart */}
            <Card className={cn(quietCard, "lg:col-span-2")}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Daily revenue timeline</CardTitle>
                <CardDescription className={caption}>Tuckshop cashflow trends over the last 7 days.</CardDescription>
              </CardHeader>
              <CardContent className="h-72 pt-5">
                {analytics.salesTimeline.length > 0 ? (
                  <ResponsiveContainerAny width="100%" height="100%">
                    <AreaChartAny data={analytics.salesTimeline} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGridAny strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                      <XAxisAny dataKey="date" axisLine={false} tickLine={false} tick={axisTick} />
                      <YAxisAny axisLine={false} tickLine={false} tick={axisTick} />
                      <TooltipAny
                        contentStyle={chartTooltipStyle}
                        labelStyle={{ color: chartTheme.text2 }}
                        itemStyle={{ color: chartTheme.text }}
                        cursor={{ stroke: chartTheme.grid }}
                        formatter={(v) => [`ZMW ${v}`, 'Revenue']}
                      />
                      <AreaAny
                        type="monotone"
                        dataKey="amount"
                        stroke={chartTheme.accent}
                        strokeWidth={2}
                        fill={chartTheme.accent}
                        fillOpacity={0.12}
                        dot={false}
                      />
                    </AreaChartAny>
                  </ResponsiveContainerAny>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-[color:var(--sa-text-3)]">No sales logs recorded this week</div>
                )}
              </CardContent>
            </Card>

            {/* Top Products */}
            <Card className={quietCard}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Top selling products</CardTitle>
                <CardDescription className={caption}>Fastest moving items by units sold.</CardDescription>
              </CardHeader>
              <CardContent className="flex h-72 flex-col pt-5">
                {analytics.topProducts.length > 0 ? (
                  <div className="min-h-0 flex-1">
                    <ResponsiveContainerAny width="100%" height="100%">
                      <BarChartAny data={analytics.topProducts} layout="vertical" margin={{ top: 4, right: 12, left: -8, bottom: 0 }}>
                        <CartesianGridAny strokeDasharray="3 3" horizontal={false} vertical={false} stroke={chartTheme.grid} />
                        <XAxisAny type="number" hide />
                        <YAxisAny dataKey="name" type="category" axisLine={false} tickLine={false} tick={axisTick} width={84} />
                        <TooltipAny
                          contentStyle={chartTooltipStyle}
                          labelStyle={{ color: chartTheme.text2 }}
                          itemStyle={{ color: chartTheme.text }}
                          cursor={{ fill: chartTheme.raised }}
                        />
                        <BarAny dataKey="quantity" fill={chartTheme.accent} radius={[0, 4, 4, 0]} />
                      </BarChartAny>
                    </ResponsiveContainerAny>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-[color:var(--sa-text-3)]">No products sold yet</div>
                )}
                <p className={cn(caption, "mt-2 text-center")}>Refreshes after each checkout</p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ---------------------------------------------------- */}
        {/* POS REGISTER TAB */}
        {/* ---------------------------------------------------- */}
        <TabsContent value="pos" className="mt-0">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            {/* Products grid */}
            <div className="space-y-4 lg:col-span-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className={inputIcon} strokeWidth={1.5} />
                  <Input
                    placeholder="Search products by name or SKU"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="w-full sm:w-[150px]">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categoriesList.map(cat => (
                      <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Grid rendering */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredProducts.map(product => (
                  <button
                    key={product.id}
                    onClick={() => handleAddToCart(product)}
                    className={cn(
                      "group flex flex-col justify-between rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-3.5 text-left sa-ease hover:border-[color:var(--sa-accent)]",
                      product.stock_quantity <= 0 && 'cursor-not-allowed opacity-60'
                    )}
                    disabled={product.stock_quantity <= 0}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs text-[color:var(--sa-text-3)]">{product.category || 'General'}</span>
                        {product.stock_quantity <= product.reorder_level && product.stock_quantity > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            Low
                          </span>
                        )}
                        {product.stock_quantity <= 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[color:var(--sa-negative)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                            Out
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1 line-clamp-1 text-sm font-medium text-[color:var(--sa-text)] sa-ease group-hover:text-[color:var(--sa-accent-text)]">{product.name}</h4>
                      {product.sku && <p className="mt-0.5 font-mono text-xs text-[color:var(--sa-text-3)]">{product.sku}</p>}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="text-sm font-medium tabular-nums text-[color:var(--sa-accent-text)]">ZMW {product.selling_price.toFixed(2)}</span>
                      <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">Qty: {product.stock_quantity}</span>
                    </div>
                  </button>
                ))}

                {filteredProducts.length === 0 && (
                  <div className="col-span-full rounded-xl border border-dashed border-[color:var(--sa-hairline)] p-12 text-center text-sm text-[color:var(--sa-text-3)]">No products match filters. Add items in inventory first.</div>
                )}
              </div>
            </div>

            {/* Cart & Customer Sidebar */}
            <div className="space-y-6 lg:col-span-2">
              <Card className={cn(quietCard, "sticky top-6")}>
                <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-3">
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                    <ShoppingCart className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    Register cart
                  </CardTitle>
                </CardHeader>

                <CardContent className="space-y-5 pt-5">
                  {/* Buyer Select info */}
                  <div className="space-y-3 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                    <div className="flex gap-1.5">
                      {['civilian', 'student', 'staff'].map((type) => (
                        <button
                          key={type}
                          onClick={() => {
                            setBuyerType(type as any);
                            setBuyerId('');
                            setBuyerName('');
                          }}
                          className={cn(
                            "flex-1 rounded-md border px-2 py-1.5 text-xs font-medium capitalize sa-ease",
                            buyerType === type
                              ? 'border-[color:var(--sa-accent)] bg-[color:var(--sa-accent)] text-white'
                              : 'border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-[color:var(--sa-text-2)] hover:text-[color:var(--sa-text)]'
                          )}
                        >
                          {type}
                        </button>
                      ))}
                    </div>

                    {buyerType === 'civilian' ? (
                      <div className="space-y-1.5">
                        <Label className={fieldLabel}>Buyer name</Label>
                        <Input
                          placeholder="e.g. Guest customer"
                          value={buyerName}
                          onChange={(e) => setBuyerName(e.target.value)}
                          className="h-9 text-sm"
                        />
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label className={fieldLabel}>Search profile</Label>
                        <div className="relative">
                          <Search className={inputIcon} strokeWidth={1.5} />
                          <Input
                            placeholder={`Search ${buyerType}...`}
                            value={profileSearch}
                            onChange={(e) => setProfileSearch(e.target.value)}
                            className="h-9 pl-9 text-sm"
                          />
                        </div>

                        {profileSearch.trim().length > 0 && (
                          <div className="mt-1 max-h-36 divide-y divide-[color:var(--sa-hairline)] overflow-y-auto rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs">
                            {filteredProfiles
                              .filter(p => p.role === (buyerType === 'student' ? 'student' : 'teacher'))
                              .map(p => (
                                <button
                                  key={p.id}
                                  onClick={() => {
                                    setBuyerId(p.id);
                                    setBuyerName(p.full_name);
                                    setProfileSearch('');
                                  }}
                                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left sa-ease hover:bg-[color:var(--sa-raised)]"
                                >
                                  <span className="font-medium text-[color:var(--sa-text)]">{p.full_name}</span>
                                  <span className="font-mono text-xs text-[color:var(--sa-text-3)]">{p.email || 'No email'}</span>
                                </button>
                              ))}
                          </div>
                        )}

                        {buyerId && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-2.5 text-xs">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[color:var(--sa-text)]">{buyerName}</p>
                              <p className="text-xs capitalize text-[color:var(--sa-text-3)]">{selectedProfileDetails?.role}</p>
                            </div>
                            <Button size="icon" variant="ghost" className="h-6 w-6 text-[color:var(--sa-text-3)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" onClick={() => { setBuyerId(''); setBuyerName(''); }}>
                              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Cart Item rows */}
                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {cart.map(item => (
                      <div key={item.product_id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[color:var(--sa-text)]">{item.name}</p>
                          <p className="text-xs tabular-nums text-[color:var(--sa-text-3)]">ZMW {item.unit_price.toFixed(2)} each</p>
                        </div>
                        
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            onClick={() => handleUpdateQuantity(item.product_id, -1)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border border-[color:var(--sa-hairline)] text-[color:var(--sa-text-2)] sa-ease hover:bg-[color:var(--sa-raised)]"
                          >
                            -
                          </button>
                          <span className="w-6 text-center font-medium tabular-nums text-[color:var(--sa-text)]">{item.quantity}</span>
                          <button
                            onClick={() => handleUpdateQuantity(item.product_id, 1)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border border-[color:var(--sa-hairline)] text-[color:var(--sa-text-2)] sa-ease hover:bg-[color:var(--sa-raised)]"
                          >
                            +
                          </button>
                          <button
                            onClick={() => handleRemoveFromCart(item.product_id)}
                            className="ml-1.5 h-6 w-6 text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-negative)]"
                          >
                            <Trash2 className="mx-auto h-3.5 w-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    ))}

                    {cart.length === 0 && (
                      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[color:var(--sa-hairline)] p-8 text-[color:var(--sa-text-3)]">
                        <ShoppingCart className="h-4 w-4" strokeWidth={1.5} />
                        <span className="text-xs">Your sales cart is empty</span>
                      </div>
                    )}
                  </div>

                  {/* Payment method selection */}
                  {cart.length > 0 && (
                    <div className="space-y-1.5 border-t border-[color:var(--sa-hairline)] pt-4">
                      <Label className={fieldLabel}>Payment mode</Label>
                      <Select value={paymentMethod} onValueChange={(v: any) => setPaymentMethod(v)}>
                        <SelectTrigger className="h-9">
                          <SelectValue placeholder="Select payment type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Cash">Cash</SelectItem>
                          <SelectItem value="Mobile Money">Mobile money</SelectItem>
                          <SelectItem value="School Wallet">School wallet</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Total calculation & checkout button */}
                  {cart.length > 0 && (
                    <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm text-[color:var(--sa-text-2)]">Grand total</span>
                        <span className="text-base font-medium tabular-nums text-[color:var(--sa-accent-text)]">ZMW {totalCartCost.toFixed(2)}</span>
                      </div>

                      <Button
                        className={cn(primaryBtn, "w-full")}
                        onClick={handleCheckout}
                        disabled={isActionLoading}
                      >
                        {isActionLoading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <CreditCard className="h-4 w-4" strokeWidth={1.5} />}
                        Complete sale
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ---------------------------------------------------- */}
        {/* INVENTORY MANAGEMENT TAB */}
        {/* ---------------------------------------------------- */}
        <TabsContent value="inventory" className="mt-0 space-y-4">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <div className="relative w-full sm:w-[250px]">
                <Search className={inputIcon} strokeWidth={1.5} />
                <Input
                  placeholder="Search products or SKU"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-full sm:w-[150px]">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  {categoriesList.map(cat => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button onClick={handleOpenAddProduct} className={cn(primaryBtn, "w-full sm:w-auto")}>
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Add product
            </Button>
          </div>

          <Card className={cn(quietCard, "overflow-hidden")}>
            <Table>
              <TableHeader>
                <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className={th}>Product name</TableHead>
                  <TableHead className={th}>SKU</TableHead>
                  <TableHead className={th}>Category</TableHead>
                  <TableHead className={cn(th, "text-right")}>Cost price</TableHead>
                  <TableHead className={cn(th, "text-right")}>Selling price</TableHead>
                  <TableHead className={cn(th, "text-right")}>Stock</TableHead>
                  <TableHead className={th}>Status</TableHead>
                  <TableHead className={cn(th, "text-right")}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProducts.map(product => {
                  const isLow = product.stock_quantity <= product.reorder_level;
                  const isOOS = product.stock_quantity <= 0;
                  return (
                    <TableRow key={product.id} className="border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]">
                      <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>
                        {product.name}
                        {product.description && <p className="mt-0.5 line-clamp-1 text-xs font-normal text-[color:var(--sa-text-3)]">{product.description}</p>}
                      </TableCell>
                      <TableCell className={cn(td, "font-mono text-xs text-[color:var(--sa-text-3)]")}>{product.sku || '-'}</TableCell>
                      <TableCell className={td}>
                        <span className={quietChip}>{product.category || 'General'}</span>
                      </TableCell>
                      <TableCell className={cn(td, "text-right tabular-nums text-[color:var(--sa-text-2)]")}>ZMW {product.cost_price.toFixed(2)}</TableCell>
                      <TableCell className={cn(td, "text-right font-medium tabular-nums text-[color:var(--sa-text)]")}>ZMW {product.selling_price.toFixed(2)}</TableCell>
                      <TableCell className={cn(td, "text-right tabular-nums text-[color:var(--sa-text)]")}>{product.stock_quantity}</TableCell>
                      <TableCell className={td}>
                        {isOOS ? (
                          <span className={statusText}>
                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-negative)]" />
                            Out of stock
                          </span>
                        ) : isLow ? (
                          <span className={statusText}>
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            Low stock
                          </span>
                        ) : (
                          <span className={statusText}>
                            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                            In stock
                          </span>
                        )}
                      </TableCell>
                      <TableCell className={cn(td, "text-right")}>
                        <div className="flex items-center justify-end gap-1">
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-[color:var(--sa-text-3)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease" onClick={() => handleOpenEditProduct(product)}>
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-[color:var(--sa-text-3)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" onClick={() => handleDeleteProduct(product.id, product.name)}>
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}

                {filteredProducts.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No products found matching active filters</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------- */}
        {/* STAFF ASSIGNMENTS TAB */}
        {/* ---------------------------------------------------- */}
        <TabsContent value="staff" className="mt-0 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">Tuckshop staff assignments</h3>
            <Button onClick={() => setIsStaffModalOpen(true)} className={primaryBtn}>
              <UserPlus className="h-4 w-4" strokeWidth={1.5} />
              Assign cashier
            </Button>
          </div>

          <Card className={cn(quietCard, "overflow-hidden")}>
            <Table>
              <TableHeader>
                <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className={th}>Operator name</TableHead>
                  <TableHead className={th}>Base role</TableHead>
                  <TableHead className={th}>Tuckshop role</TableHead>
                  <TableHead className={th}>Status</TableHead>
                  <TableHead className={cn(th, "text-right")}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map(member => (
                  <TableRow key={member.id} className="border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]">
                    <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>
                      {member.profile?.full_name}
                      {member.profile?.email && <p className="mt-0.5 font-mono text-xs font-normal text-[color:var(--sa-text-3)]">{member.profile.email}</p>}
                    </TableCell>
                    <TableCell className={cn(td, "text-xs capitalize text-[color:var(--sa-text-3)]")}>{member.profile?.role}</TableCell>
                    <TableCell className={td}>
                      <span className={quietChip}>{member.role}</span>
                    </TableCell>
                    <TableCell className={td}>
                      <button onClick={() => handleUpdateStaffStatus(member.id, member.status)} className="sa-ease">
                        <span className={statusText}>
                          <span className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            member.status === 'Active' ? "bg-[color:var(--sa-positive)]" : "bg-[color:var(--sa-text-3)]"
                          )} />
                          {member.status}
                        </span>
                      </button>
                    </TableCell>
                    <TableCell className={cn(td, "text-right")}>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-[color:var(--sa-text-3)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] sa-ease" onClick={() => handleDeleteStaff(member.id)}>
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}

                {staff.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No operators or staff assignments configured. Admins hold access by default.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------- */}
        {/* SALES LOG TAB */}
        {/* ---------------------------------------------------- */}
        <TabsContent value="sales-log" className="mt-0">
          <Card className={cn(quietCard, "overflow-hidden")}>
            <Table>
              <TableHeader>
                <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className={th}>Transaction date</TableHead>
                  <TableHead className={th}>Buyer details</TableHead>
                  <TableHead className={th}>Payment method</TableHead>
                  <TableHead className={th}>Cashier</TableHead>
                  <TableHead className={th}>Items purchased</TableHead>
                  <TableHead className={cn(th, "text-right")}>Total amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map(sale => {
                  const dateStr = new Date(sale.created_at).toLocaleString();
                  const cashier = sale.sold_by_profile?.full_name || 'System Admin';
                  
                  // Buyer detail text
                  let buyerDetailsStr = 'Civilian Guest';
                  if (sale.buyer_type === 'student' || sale.buyer_type === 'staff') {
                    buyerDetailsStr = `${sale.buyer_profile?.full_name || sale.buyer_name || 'Deleted User'} (${sale.buyer_type.toUpperCase()})`;
                  } else if (sale.buyer_name) {
                    buyerDetailsStr = sale.buyer_name;
                  }

                  return (
                    <TableRow key={sale.id} className="border-[color:var(--sa-hairline)] sa-ease hover:bg-[color:var(--sa-raised)]">
                      <TableCell className={cn(td, "font-mono text-xs tabular-nums text-[color:var(--sa-text-3)]")}>{dateStr}</TableCell>
                      <TableCell className={cn(td, "font-medium text-[color:var(--sa-text)]")}>{buyerDetailsStr}</TableCell>
                      <TableCell className={td}>
                        <span className={quietChip}>{sale.payment_method}</span>
                      </TableCell>
                      <TableCell className={cn(td, "text-xs text-[color:var(--sa-text-2)]")}>{cashier}</TableCell>
                      <TableCell className={cn(td, "max-w-[200px] truncate text-xs text-[color:var(--sa-text-3)]")}>
                        {sale.items?.map((item: any) => `${item.product?.name || 'Item'} (x${item.quantity})`).join(', ') || '-'}
                      </TableCell>
                      <TableCell className={cn(td, "text-right font-medium tabular-nums text-[color:var(--sa-text)]")}>ZMW {Number(sale.total_amount).toFixed(2)}</TableCell>
                    </TableRow>
                  );
                })}

                {sales.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-[color:var(--sa-text-3)]">No sales transactions logged in history</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ---------------------------------------------------- */}
      {/* PRODUCT DIALOG MODAL */}
      {/* ---------------------------------------------------- */}
      <Dialog open={isProductModalOpen} onOpenChange={setIsProductModalOpen}>
        <DialogContent className={cn("sm:max-w-[450px]", quietDialog)}>
          <form onSubmit={handleSaveProduct}>
            <DialogHeader>
              <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">{editingProduct ? 'Edit product' : 'Add new product'}</DialogTitle>
              <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Fill in product specs, vendor metrics and stock thresholds.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_name" className={cn(fieldLabel, "text-right")}>Name {requiredStar}</Label>
                <Input
                  id="prod_name"
                  className="col-span-3"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="e.g. Exercise book"
                  required
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_sku" className={cn(fieldLabel, "text-right")}>SKU / code</Label>
                <Input
                  id="prod_sku"
                  className="col-span-3 font-mono"
                  value={productForm.sku}
                  onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                  placeholder="e.g. EXB-74"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_category" className={cn(fieldLabel, "text-right")}>Category</Label>
                <Select
                  value={productForm.category}
                  onValueChange={(val) => setProductForm({ ...productForm, category: val })}
                >
                  <SelectTrigger className="col-span-3">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Snacks">Snacks and drinks</SelectItem>
                    <SelectItem value="Stationery">Stationery and books</SelectItem>
                    <SelectItem value="Uniforms">Uniforms and badges</SelectItem>
                    <SelectItem value="Toiletries">Toiletries</SelectItem>
                    <SelectItem value="General">General items</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_desc" className={cn(fieldLabel, "text-right")}>Description</Label>
                <Input
                  id="prod_desc"
                  className="col-span-3"
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  placeholder="e.g. 120 pages A4 ruling"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_cost" className={cn(fieldLabel, "text-right")}>Cost price {requiredStar}</Label>
                <Input
                  id="prod_cost"
                  type="number"
                  step="0.01"
                  className="col-span-3"
                  value={productForm.cost_price}
                  onChange={(e) => setProductForm({ ...productForm, cost_price: e.target.value })}
                  placeholder="Price paid to supplier in ZMW"
                  required
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_selling" className={cn(fieldLabel, "text-right")}>Selling price {requiredStar}</Label>
                <Input
                  id="prod_selling"
                  type="number"
                  step="0.01"
                  className="col-span-3"
                  value={productForm.selling_price}
                  onChange={(e) => setProductForm({ ...productForm, selling_price: e.target.value })}
                  placeholder="Store retail price in ZMW"
                  required
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_stock" className={cn(fieldLabel, "text-right")}>Stock qty {requiredStar}</Label>
                <Input
                  id="prod_stock"
                  type="number"
                  className="col-span-3"
                  value={productForm.stock_quantity}
                  onChange={(e) => setProductForm({ ...productForm, stock_quantity: e.target.value })}
                  placeholder="Starting items count"
                  required
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="prod_reorder" className={cn(fieldLabel, "text-right")}>Reorder alert</Label>
                <Input
                  id="prod_reorder"
                  type="number"
                  className="col-span-3"
                  value={productForm.reorder_level}
                  onChange={(e) => setProductForm({ ...productForm, reorder_level: e.target.value })}
                  placeholder="Default: 5"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsProductModalOpen(false)}>Cancel</Button>
              <Button type="submit" className={primaryBtn} disabled={isActionLoading}>
                {isActionLoading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />}
                Save product
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------- */}
      {/* STAFF DIALOG MODAL */}
      {/* ---------------------------------------------------- */}
      <Dialog open={isStaffModalOpen} onOpenChange={setIsStaffModalOpen}>
        <DialogContent className={cn("sm:max-w-[400px]", quietDialog)}>
          <form onSubmit={handleAssignStaff}>
            <DialogHeader>
              <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Assign tuckshop cashier</DialogTitle>
              <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">Grant a teacher or student permissions to log in and record store sales.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="staff_profile" className={fieldLabel}>Search profile</Label>
                <div className="relative">
                  <Search className={inputIcon} strokeWidth={1.5} />
                  <Input
                    placeholder="Search name or email"
                    value={profileSearch}
                    onChange={(e) => setProfileSearch(e.target.value)}
                    className="h-9 pl-9 text-sm"
                  />
                </div>

                {profileSearch.trim().length > 0 && (
                  <div className="mt-1 max-h-36 divide-y divide-[color:var(--sa-hairline)] overflow-y-auto rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]">
                    {profiles
                      .filter(p => p.full_name.toLowerCase().includes(profileSearch.toLowerCase()) || (p.email && p.email.toLowerCase().includes(profileSearch.toLowerCase())))
                      .map(p => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setStaffForm({ ...staffForm, user_id: p.id });
                            setProfileSearch(p.full_name);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs sa-ease hover:bg-[color:var(--sa-raised)]"
                        >
                          <span className="font-medium text-[color:var(--sa-text)]">{p.full_name}</span>
                          <span className="text-xs capitalize text-[color:var(--sa-text-3)]">{p.role}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="staff_role" className={cn(fieldLabel, "text-right")}>Role</Label>
                <Select
                  value={staffForm.role}
                  onValueChange={(val: any) => setStaffForm({ ...staffForm, role: val })}
                >
                  <SelectTrigger className="col-span-3">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Seller">Seller / cashier</SelectItem>
                    <SelectItem value="Manager">Manager / auditor</SelectItem>
                    <SelectItem value="Assistant">Assistant</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="staff_status" className={cn(fieldLabel, "text-right")}>Status</Label>
                <Select
                  value={staffForm.status}
                  onValueChange={(val: any) => setStaffForm({ ...staffForm, status: val })}
                >
                  <SelectTrigger className="col-span-3">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className={outlineBtn} onClick={() => setIsStaffModalOpen(false)}>Cancel</Button>
              <Button type="submit" className={primaryBtn} disabled={isActionLoading}>
                {isActionLoading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />}
                Confirm assignment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
