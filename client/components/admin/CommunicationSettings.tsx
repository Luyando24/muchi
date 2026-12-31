import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';
import { Loader2, Save, RefreshCw, Send, MessageCircle, AlertTriangle } from 'lucide-react';

export default function CommunicationSettings() {
  const { toast } = useToast();
  
  // Credentials
  const [username, setUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [senderId, setSenderId] = useState('');
  const [waNumber, setWaNumber] = useState('');
  
  // Channel switches
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);

  // States
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingSms, setTestingSms] = useState(false);
  const [testingWhatsapp, setTestingWhatsapp] = useState(false);

  // Test form
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('This is a test notification from MUCHI.');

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
        throw new Error('Failed to fetch communication settings');
      }

      const data = await response.json();
      
      setUsername(data.africastalking_username || '');
      setApiKey(data.africastalking_apikey || '');
      setSenderId(data.africastalking_sms_sender_id || '');
      setWaNumber(data.africastalking_whatsapp_number || '');
      setSmsEnabled(data.africastalking_sms_enabled === 'true');
      setWhatsappEnabled(data.africastalking_whatsapp_enabled === 'true');
    } catch (error: any) {
      console.error('Error fetching settings:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'Failed to load settings.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      const payload = {
        africastalking_username: username,
        africastalking_apikey: apiKey,
        africastalking_sms_sender_id: senderId,
        africastalking_whatsapp_number: waNumber,
        africastalking_sms_enabled: String(smsEnabled),
        africastalking_whatsapp_enabled: String(whatsappEnabled),
      };

      const response = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to save communication settings');
      }

      toast({
        title: 'Settings saved',
        description: "Africa's Talking settings updated.",
      });
      fetchSettings();
    } catch (error: any) {
      console.error('Error saving settings:', error);
      toast({
        variant: 'destructive',
        title: 'Save failed',
        description: error.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestSms = async () => {
    if (!testPhone || !testMessage) {
      toast({
        variant: 'destructive',
        title: 'Test failed',
        description: 'Enter a test phone number and message.',
      });
      return;
    }

    setTestingSms(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/admin/communication/test-sms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ to: testPhone, message: testMessage })
      });

      const data = await response.json();
      if (!response.ok) {
        const detail = data.error ? (typeof data.error === 'object' ? JSON.stringify(data.error) : String(data.error)) : '';
        const errMsg = detail ? `Failed to send test SMS: ${detail}` : (data.message || 'Failed to send test SMS');
        throw new Error(errMsg);
      }

      toast({
        title: 'Test SMS sent',
        description: `SMS sent to ${testPhone}.`,
      });
    } catch (error: any) {
      console.error('Test SMS error:', error);
      toast({
        variant: 'destructive',
        title: 'Test SMS failed',
        description: error.message,
      });
    } finally {
      setTestingSms(false);
    }
  };

  const handleTestWhatsapp = async () => {
    if (!testPhone || !testMessage) {
      toast({
        variant: 'destructive',
        title: 'Test failed',
        description: 'Enter a test phone number and message.',
      });
      return;
    }

    setTestingWhatsapp(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/admin/communication/test-whatsapp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ to: testPhone, message: testMessage })
      });

      const data = await response.json();
      if (!response.ok) {
        const detail = data.error ? (typeof data.error === 'object' ? JSON.stringify(data.error) : String(data.error)) : '';
        const errMsg = detail ? `Failed to send test WhatsApp message: ${detail}` : (data.message || 'Failed to send test WhatsApp message');
        throw new Error(errMsg);
      }

      toast({
        title: 'Test WhatsApp sent',
        description: `WhatsApp message sent to ${testPhone}.`,
      });
    } catch (error: any) {
      console.error('Test WhatsApp error:', error);
      toast({
        variant: 'destructive',
        title: 'Test WhatsApp failed',
        description: error.message,
      });
    } finally {
      setTestingWhatsapp(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isCredentialsConfigured = username && apiKey;
  const isSandbox = username.toLowerCase() === 'sandbox';

  return (
    <div className="space-y-6">
      {/* Configuration status banner */}
      <Alert className="border-border bg-muted/40">
        {isCredentialsConfigured ? (
          <>
            <AlertTitle className="flex items-center gap-2 text-sm font-medium text-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Africa's Talking credentials configured
            </AlertTitle>
            <AlertDescription className="space-y-1 text-[13px] text-muted-foreground">
              <p>
                API connectivity is active. Running in{' '}
                <span className="font-medium text-foreground">{isSandbox ? 'Sandbox' : 'Production'}</span> mode.
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${smsEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
                    aria-hidden="true"
                  />
                  SMS {smsEnabled ? 'enabled' : 'disabled'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${whatsappEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
                    aria-hidden="true"
                  />
                  WhatsApp {whatsappEnabled ? 'enabled' : 'disabled'}
                </span>
              </div>
            </AlertDescription>
          </>
        ) : (
          <>
            <AlertTriangle className="h-4 w-4 !text-amber-600" />
            <AlertTitle className="text-sm font-medium">Credentials missing</AlertTitle>
            <AlertDescription className="text-[13px] text-muted-foreground">
              Enter your Africa's Talking username and API key to enable SMS and WhatsApp notifications.
            </AlertDescription>
          </>
        )}
      </Alert>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* API credentials */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">Africa's Talking API credentials</CardTitle>
            <CardDescription>Connection credentials for the Africa's Talking API.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="at-username">Username</Label>
              <Input
                id="at-username"
                placeholder="e.g. sandbox or your_at_username"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Use sandbox to run delivery in the test environment.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="at-apikey">API key</Label>
              <Input
                id="at-apikey"
                type="password"
                placeholder="••••••••••••••••••••••••••••••••"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Must match your environment. Sandbox keys start with atsk_ and work with the sandbox username.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="at-whatsapp-number">WhatsApp number</Label>
              <Input
                id="at-whatsapp-number"
                placeholder="e.g. +260971234567"
                value={waNumber}
                onChange={e => setWaNumber(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Registered WhatsApp channel number on Africa's Talking.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="at-senderid">SMS sender ID / shortcode</Label>
              <Input
                id="at-senderid"
                placeholder="e.g. MUCHI"
                value={senderId}
                onChange={e => setSenderId(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Approved alphanumeric sender ID or shortcode. Leave empty to use the default.</p>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          {/* Channel activation */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Channel activation</CardTitle>
              <CardDescription>Turn individual communication channels on or off.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 p-3">
                <div className="space-y-0.5">
                  <Label className="text-sm font-medium">SMS notifications</Label>
                  <p className="text-xs text-muted-foreground">Send alerts through standard SMS carrier messaging.</p>
                </div>
                <Switch 
                  checked={smsEnabled} 
                  onCheckedChange={setSmsEnabled} 
                  disabled={!isCredentialsConfigured}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 p-3">
                <div className="space-y-0.5">
                  <Label className="text-sm font-medium">WhatsApp notifications</Label>
                  <p className="text-xs text-muted-foreground">Send alerts through the Africa's Talking WhatsApp channel.</p>
                </div>
                <Switch 
                  checked={whatsappEnabled} 
                  onCheckedChange={setWhatsappEnabled} 
                  disabled={!isCredentialsConfigured || !waNumber}
                />
              </div>
            </CardContent>
          </Card>

          {/* Test message */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-medium">Send a test message</CardTitle>
              <CardDescription>Check SMS and WhatsApp delivery with your saved settings.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-[13px] text-muted-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <p>Tests use your saved settings. Save any credential changes first.</p>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="test-phone">Test phone number</Label>
                <Input 
                  id="test-phone" 
                  placeholder="e.g. +260971234567" 
                  value={testPhone}
                  onChange={e => setTestPhone(e.target.value)}
                  disabled={!isCredentialsConfigured}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="test-msg">Message content</Label>
                <Textarea 
                  id="test-msg" 
                  placeholder="Type a test message" 
                  value={testMessage}
                  onChange={e => setTestMessage(e.target.value)}
                  disabled={!isCredentialsConfigured}
                  rows={3}
                />
              </div>

              <div className="flex gap-3">
                <Button 
                  onClick={handleTestSms} 
                  disabled={testingSms || !isCredentialsConfigured || !testPhone} 
                  variant="outline"
                  className="flex-1"
                >
                  {testingSms ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : (
                    <Send className="h-4 w-4 text-muted-foreground" />
                  )}
                  Test SMS
                </Button>
                <Button 
                  onClick={handleTestWhatsapp} 
                  disabled={testingWhatsapp || !isCredentialsConfigured || !testPhone || !waNumber} 
                  variant="outline"
                  className="flex-1"
                >
                  {testingWhatsapp ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : (
                    <MessageCircle className="h-4 w-4 text-muted-foreground" />
                  )}
                  Test WhatsApp
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Save actions */}
      <div className="flex items-center gap-3 border-t border-border pt-6">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save changes
        </Button>
        <Button variant="ghost" onClick={fetchSettings}>
          <RefreshCw className="h-4 w-4" />
          Reload
        </Button>
      </div>
    </div>
  );
}
