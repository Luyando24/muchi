
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertCircle, Save, Loader2, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { DEFAULT_FIXED_OVERHEADS, FIXED_OVERHEADS_SETTING_KEY, type OverheadItem, overheadTotals, parseFixedOverheads } from '@shared/overheads';

interface SystemSettings {
  systemName: string;
  maintenanceMode: boolean;
  registrationOpen: boolean;
  supportEmail: string;
  defaultLanguage: string;
  sessionTimeout: number; // in minutes
  whatsappNumber: string;
  defaultCurrency: string;
  supportedCurrencies: string;
  setupCompletionRewardDays: number;
  contactPhone: string;
  contactEmail: string;
  contactOffice: string;
  fixedOverheads: OverheadItem[];
}

const defaultSettings: SystemSettings = {
  systemName: "MUCHI Central",
  maintenanceMode: false,
  registrationOpen: true,
  supportEmail: "support@muchi.com",
  defaultLanguage: "en",
  sessionTimeout: 60,
  whatsappNumber: "260570260374",
  defaultCurrency: "ZMW",
  supportedCurrencies: '["ZMW", "USD", "ZAR"]',
  setupCompletionRewardDays: 30,
  contactPhone: "+260 97 1234567",
  contactEmail: "info@muchi.edu.zm",
  contactOffice: "45 Independence Avenue\nLusaka\nZambia",
  fixedOverheads: DEFAULT_FIXED_OVERHEADS
};

import ConfigurationManagement from './ConfigurationManagement';
import EmailSettings from './EmailSettings';
import CommunicationSettings from './CommunicationSettings';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';


export default function GlobalSettings() {
  const [settings, setSettings] = useState<SystemSettings>(defaultSettings);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      const response = await fetch('/api/admin/settings', {
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      
      if (!response.ok) {
        throw new Error('Failed to fetch settings');
      }

      const data = await response.json();
      
      // Map API snake_case to frontend camelCase
      const mappedSettings: SystemSettings = {
        systemName: data.system_name || defaultSettings.systemName,
        maintenanceMode: data.maintenance_mode === 'true',
        registrationOpen: data.registration_open === 'true',
        supportEmail: data.support_email || defaultSettings.supportEmail,
        defaultLanguage: data.default_language || defaultSettings.defaultLanguage,
        sessionTimeout: parseInt(data.session_timeout) || defaultSettings.sessionTimeout,
        whatsappNumber: data.whatsapp_number || defaultSettings.whatsappNumber,
        defaultCurrency: data.default_currency || defaultSettings.defaultCurrency,
        supportedCurrencies: data.supported_currencies || defaultSettings.supportedCurrencies,
        setupCompletionRewardDays: parseInt(data.setup_completion_reward_days) || defaultSettings.setupCompletionRewardDays,
        contactPhone: data.contact_phone || defaultSettings.contactPhone,
        contactEmail: data.contact_email || defaultSettings.contactEmail,
        contactOffice: data.contact_office || defaultSettings.contactOffice,
        fixedOverheads: parseFixedOverheads(data[FIXED_OVERHEADS_SETTING_KEY])
      };

      setSettings(mappedSettings);
    } catch (error) {
      console.error('Error fetching settings:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to load system settings.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      // Map frontend camelCase to API snake_case
      const apiSettings = {
        system_name: settings.systemName,
        maintenance_mode: String(settings.maintenanceMode),
        registration_open: String(settings.registrationOpen),
        support_email: settings.supportEmail,
        default_language: settings.defaultLanguage,
        session_timeout: String(settings.sessionTimeout),
        whatsapp_number: settings.whatsappNumber,
        default_currency: settings.defaultCurrency,
        supported_currencies: settings.supportedCurrencies,
        setup_completion_reward_days: String(settings.setupCompletionRewardDays),
        contact_phone: settings.contactPhone,
        contact_email: settings.contactEmail,
        contact_office: settings.contactOffice,
        [FIXED_OVERHEADS_SETTING_KEY]: JSON.stringify(
          settings.fixedOverheads
            .map((row) => ({ ...row, item: row.item.trim() }))
            .filter((row) => row.item !== '')
        )
      };

      const response = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(apiSettings)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to save settings');
      }
      
      toast({
        title: "Settings saved",
        description: "Global system configuration updated.",
      });
    } catch (error: any) {
      console.error('Error saving settings:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to save settings.",
      });
    } finally {
      setSaving(false);
    }
  };

  const updateOverhead = (index: number, patch: Partial<OverheadItem>) => {
    setSettings((prev) => ({
      ...prev,
      fixedOverheads: prev.fixedOverheads.map((row, i) => (i === index ? { ...row, ...patch } : row))
    }));
  };

  const addOverhead = () => {
    setSettings((prev) => ({
      ...prev,
      fixedOverheads: [...prev.fixedOverheads, { item: '', usd: null, zmw: 0 }]
    }));
  };

  const removeOverhead = (index: number) => {
    setSettings((prev) => ({
      ...prev,
      fixedOverheads: prev.fixedOverheads.filter((_, i) => i !== index)
    }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Tabs defaultValue="general" className="w-full">
        <div className="flex flex-col sm:flex-row gap-4 justify-between sm:items-center mb-6">
          <TabsList className="flex overflow-x-auto w-full sm:w-auto h-auto gap-1 bg-muted/50 p-1 rounded-lg border border-border scrollbar-none">
            <TabsTrigger value="general" className="shrink-0 text-[13px] px-3 py-1.5">
              General settings
            </TabsTrigger>
            <TabsTrigger value="metadata" className="shrink-0 text-[13px] px-3 py-1.5">
              Metadata management
            </TabsTrigger>
            <TabsTrigger value="email" className="shrink-0 text-[13px] px-3 py-1.5">
              Email settings
            </TabsTrigger>
            <TabsTrigger value="communication" className="shrink-0 text-[13px] px-3 py-1.5">
              Communication settings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="mt-0 w-full sm:w-auto">
            <Button onClick={handleSave} disabled={saving} className="w-full sm:w-auto">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save changes
            </Button>
          </TabsContent>
        </div>

        <TabsContent value="general" className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-medium text-foreground">Global settings</h2>
              <p className="text-sm text-muted-foreground mt-1">Manage system-wide configuration and preferences.</p>
            </div>
          </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">General configuration</CardTitle>
            <CardDescription>Basic system identity and localization settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="systemName">System name</Label>
              <Input 
                id="systemName" 
                value={settings.systemName} 
                onChange={(e) => setSettings({...settings, systemName: e.target.value})}
              />
              <p className="text-xs text-muted-foreground">Displayed in the browser title and emails.</p>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="language">Default language</Label>
              <select 
                id="language"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                value={settings.defaultLanguage}
                onChange={(e) => setSettings({...settings, defaultLanguage: e.target.value})}
              >
                <option value="en">English (US)</option>
                <option value="fr">French</option>
                <option value="es">Spanish</option>
                <option value="zh">Chinese</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="defaultCurrency">Default currency</Label>
              <Input 
                id="defaultCurrency" 
                value={settings.defaultCurrency} 
                onChange={(e) => setSettings({...settings, defaultCurrency: e.target.value.toUpperCase()})}
                placeholder="e.g. ZMW"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="supportedCurrencies">Supported currencies (JSON array)</Label>
              <Input 
                id="supportedCurrencies" 
                value={settings.supportedCurrencies} 
                onChange={(e) => setSettings({...settings, supportedCurrencies: e.target.value})}
                placeholder='e.g. ["ZMW", "USD"]'
              />
              <p className="text-xs text-muted-foreground">Currencies allowed for fees.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="supportEmail">Support email</Label>
              <Input 
                id="supportEmail" 
                value={settings.supportEmail} 
                onChange={(e) => setSettings({...settings, supportEmail: e.target.value})}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="whatsappNumber">WhatsApp support number</Label>
              <Input 
                id="whatsappNumber" 
                value={settings.whatsappNumber} 
                onChange={(e) => setSettings({...settings, whatsappNumber: e.target.value})}
                placeholder="e.g. 260970000000"
              />
              <p className="text-xs text-muted-foreground">Number for WhatsApp integration, including country code without +.</p>
            </div>

            <Separator />
            <h3 className="text-sm font-medium text-foreground">Public contact information</h3>

            <div className="space-y-2">
              <Label htmlFor="contactPhone">Contact phone number</Label>
              <Input 
                id="contactPhone" 
                value={settings.contactPhone} 
                onChange={(e) => setSettings({...settings, contactPhone: e.target.value})}
                placeholder="e.g. +260 97 1234567"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="contactEmail">Contact email address</Label>
              <Input 
                id="contactEmail" 
                value={settings.contactEmail} 
                onChange={(e) => setSettings({...settings, contactEmail: e.target.value})}
                placeholder="e.g. info@muchi.edu.zm"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="contactOffice">Office address</Label>
              <textarea 
                id="contactOffice" 
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                value={settings.contactOffice} 
                onChange={(e) => setSettings({...settings, contactOffice: e.target.value})}
                placeholder="e.g. 45 Independence Avenue..."
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">System status &amp; access</CardTitle>
            <CardDescription>Control system availability and registration.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between space-x-2">
              <div className="space-y-0.5">
                <Label>Maintenance mode</Label>
                <p className="text-xs text-muted-foreground">
                  Prevent user access during maintenance.
                </p>
              </div>
              <Switch 
                checked={settings.maintenanceMode}
                onCheckedChange={(checked) => setSettings({...settings, maintenanceMode: checked})}
              />
            </div>
            {settings.maintenanceMode && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Maintenance mode active</AlertTitle>
                <AlertDescription>
                  Only admins can sign in while maintenance mode is on.
                </AlertDescription>
              </Alert>
            )}
            
            <Separator />
            
            <div className="flex items-center justify-between space-x-2">
              <div className="space-y-0.5">
                <Label>Allow new registrations</Label>
                <p className="text-xs text-muted-foreground">
                  Let new schools and users sign up.
                </p>
              </div>
              <Switch 
                checked={settings.registrationOpen}
                onCheckedChange={(checked) => setSettings({...settings, registrationOpen: checked})}
              />
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-medium">Security policies</CardTitle>
            <CardDescription>Configure security thresholds and timeouts.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sessionTimeout">Session timeout (minutes)</Label>
              <Input 
                id="sessionTimeout" 
                type="number"
                className="tabular-nums"
                value={settings.sessionTimeout} 
                onChange={(e) => setSettings({...settings, sessionTimeout: parseInt(e.target.value) || 30})}
              />
              <p className="text-xs text-muted-foreground">Auto logout inactive users after this period.</p>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-medium">Setup completion rewards</CardTitle>
            <CardDescription>Trial extensions awarded when a school completes its initial setup.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="setupCompletionRewardDays">Free trial extension reward (days)</Label>
              <Input 
                id="setupCompletionRewardDays" 
                type="number"
                min="0"
                className="tabular-nums"
                value={settings.setupCompletionRewardDays} 
                onChange={(e) => setSettings({...settings, setupCompletionRewardDays: parseInt(e.target.value) || 0})}
              />
              <p className="text-xs text-muted-foreground">Free usage days added to a school's trial or license when setup reaches 100%.</p>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 space-y-0">
            <div className="space-y-1.5">
              <CardTitle className="text-base font-medium">Fixed monthly overheads</CardTitle>
              <CardDescription>Operating costs used in Business finances and the net monthly position. Leave USD empty when a cost is not billed in USD.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addOverhead} className="shrink-0">
              <Plus className="h-4 w-4" />
              Add overhead
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {settings.fixedOverheads.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No overhead items configured. The net monthly position will exclude fixed overheads.</p>
            ) : (
              <div className="space-y-2">
                <div className="hidden sm:grid sm:grid-cols-[1fr_140px_140px_36px] gap-2 px-1 text-xs text-muted-foreground">
                  <span>Item</span>
                  <span>USD (optional)</span>
                  <span>ZMW</span>
                  <span />
                </div>
                {settings.fixedOverheads.map((row, index) => (
                  <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_140px_140px_36px] gap-2 items-center">
                    <Input
                      value={row.item}
                      placeholder="Item name"
                      onChange={(e) => updateOverhead(index, { item: e.target.value })}
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Optional"
                      className="tabular-nums"
                      value={row.usd ?? ''}
                      onChange={(e) => updateOverhead(index, { usd: e.target.value === '' ? null : Number(e.target.value) })}
                    />
                    <Input
                      type="number"
                      min="0"
                      className="tabular-nums"
                      value={row.zmw}
                      onChange={(e) => updateOverhead(index, { zmw: Number(e.target.value) || 0 })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeOverhead(index)}
                      title="Remove overhead"
                      className="h-9 w-9 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-6 border-t border-border pt-4 text-[13px] tabular-nums">
              <span className="text-muted-foreground">USD total: ${overheadTotals(settings.fixedOverheads).usd.toFixed(2)}</span>
              <span className="font-medium text-foreground">ZMW total: {overheadTotals(settings.fixedOverheads).zmw.toLocaleString()}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </TabsContent>

    <TabsContent value="metadata">
      <ConfigurationManagement />
    </TabsContent>

    <TabsContent value="email" className="space-y-6 m-0">
      <EmailSettings />
    </TabsContent>
    <TabsContent value="communication" className="space-y-6 m-0">
      <CommunicationSettings />
    </TabsContent>
  </Tabs>
</div>
);
}
