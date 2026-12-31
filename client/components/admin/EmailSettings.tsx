import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Mail, Server, Send, Loader2, Save, Eye, Plus, Edit, Trash2,
  Play, RefreshCw, Clock, Users, Zap, FileText, Bot
} from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabase';

// ─── Types ────────────────────────────────────────────────────────────────────
interface SmtpConfig {
  host: string; port: number; secure: boolean;
  username: string; password: string;
  from_name: string; from_email: string;
  is_active: boolean;
  notification_emails?: string;
  last_tested_at?: string; last_test_status?: string; last_test_error?: string;
}

interface EmailTemplate {
  id: string; key: string; name: string; audience: string;
  subject: string; html_body: string; text_body: string;
  variables: { name: string; description: string; example: string }[];
  is_active: boolean; created_at: string; updated_at: string;
}

interface AutomationRule {
  id: string; name: string; trigger_event: string; audience: string;
  template_id: string | null; delay_hours: number;
  conditions: Record<string, any>; is_active: boolean;
  frequency: string;
  last_run_at?: string; created_at: string;
  email_templates?: { id: string; key: string; name: string; audience: string } | null;
}

interface EmailLog {
  id: string; recipient: string; subject: string;
  template_key?: string; status: 'sent' | 'failed' | 'test';
  error?: string; sent_at: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const AUDIENCES = ['student', 'school_admin', 'teacher', 'government', 'system_admin', 'parent'];

const AUDIENCE_LABELS: Record<string, string> = {
  student: 'Student', school_admin: 'School Admin', teacher: 'Teacher',
  government: 'Government', system_admin: 'System Admin', parent: 'Parent',
};

const TRIGGER_EVENTS = [
  { key: 'school_created', label: 'School Registered', audience: 'school_admin' },
  { key: 'teacher_created', label: 'Teacher Account Created', audience: 'teacher' },
  { key: 'student_created', label: 'Student Account Created', audience: 'student' },
  { key: 'results_published', label: 'Results Published', audience: 'student' },
  { key: 'school_setup_incomplete_3d', label: 'School Setup Incomplete (3 days)', audience: 'school_admin' },
  { key: 'school_setup_incomplete_7d', label: 'School Setup Incomplete (7 days)', audience: 'school_admin' },
  { key: 'subscription_expiring_7d', label: 'Subscription Expiring (7 days)', audience: 'school_admin' },
  { key: 'subscription_expiring_3d', label: 'Subscription Expiring (3 days)', audience: 'school_admin' },
  { key: 'subscription_expired', label: 'Subscription Expired', audience: 'school_admin' },
  { key: 'password_reset', label: 'Password Reset Requested', audience: 'student' },
];

// ─── Helper ───────────────────────────────────────────────────────────────────
async function getAuthHeaders() {
  const { data: { session } } = await supabase.auth.getSession();
  return { 'Authorization': `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' };
}

// ═══════════════════════════════════════════════════════════════════════════════
// SMTP SETTINGS TAB
// ═══════════════════════════════════════════════════════════════════════════════
function SmtpSettings() {
  const { toast } = useToast();
  const [config, setConfig] = useState<SmtpConfig>({
    host: '', port: 587, secure: false, username: '', password: '',
    from_name: 'MUCHI', from_email: '', is_active: false,
    notification_emails: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [showTestDialog, setShowTestDialog] = useState(false);

  useEffect(() => { fetchConfig(); }, []);

  const fetchConfig = async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/email/smtp', { headers });
      if (!res.ok) throw new Error('Failed to load SMTP config');
      const data = await res.json();
      setConfig(data);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally { setLoading(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/email/smtp', { method: 'PUT', headers, body: JSON.stringify(config) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: 'SMTP saved', description: 'Email server configuration has been updated.' });
      fetchConfig();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Save failed', description: err.message });
    } finally { setSaving(false); }
  };

  const handleTest = async () => {
    if (!testEmail) return;
    setTesting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/email/smtp/test', { method: 'POST', headers, body: JSON.stringify({ target_email: testEmail }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: 'Test email sent', description: `Check ${testEmail} for the test message.` });
      setShowTestDialog(false);
      fetchConfig();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Test failed', description: err.message });
    } finally { setTesting(false); }
  };

  if (loading) return <div className="flex items-center justify-center h-48"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6">
      {/* Status banner */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-muted/50 px-4 py-3 text-sm">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${config.is_active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true" />
        <span className="text-foreground">
          {config.is_active
            ? `SMTP is active. Email is sent via ${config.host}:${config.port}`
            : 'SMTP is disabled. Configure and enable it to send email.'}
        </span>
        {config.last_tested_at && (
          <span className="text-xs text-muted-foreground tabular-nums">
            Last test: {config.last_test_status === 'success' ? 'delivered' : 'failed'} · {new Date(config.last_tested_at).toLocaleString()}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Server config */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">Server configuration</CardTitle>
            <CardDescription>SMTP server connection settings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="smtp-host">SMTP host</Label>
              <Input id="smtp-host" placeholder="smtp.gmail.com" value={config.host}
                onChange={e => setConfig({ ...config, host: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="smtp-port">Port</Label>
                <Input id="smtp-port" type="number" placeholder="587" value={config.port}
                  onChange={e => setConfig({ ...config, port: Number(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label>Encryption</Label>
                <Select value={config.secure ? 'tls' : 'starttls'}
                  onValueChange={v => setConfig({ ...config, secure: v === 'tls', port: v === 'tls' ? 465 : 587 })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="starttls">STARTTLS (port 587)</SelectItem>
                    <SelectItem value="tls">SSL/TLS (port 465)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="smtp-user">Username / email</Label>
              <Input id="smtp-user" placeholder="noreply@yourschool.com" value={config.username}
                onChange={e => setConfig({ ...config, username: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="smtp-pass">Password / app password</Label>
              <Input id="smtp-pass" type="password" placeholder="••••••••" value={config.password}
                onChange={e => setConfig({ ...config, password: e.target.value })} />
              <p className="text-xs text-muted-foreground">For Gmail, use an app password from your Google account settings.</p>
            </div>
          </CardContent>
        </Card>

        {/* Sender info */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">Sender identity</CardTitle>
            <CardDescription>How emails appear in recipients' inboxes</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="from-name">From name</Label>
              <Input id="from-name" placeholder="MUCHI Academy" value={config.from_name}
                onChange={e => setConfig({ ...config, from_name: e.target.value })} />
              <p className="text-xs text-muted-foreground">Appears as the sender display name.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="from-email">From email</Label>
              <Input id="from-email" type="email" placeholder="noreply@muchiapp.com" value={config.from_email}
                onChange={e => setConfig({ ...config, from_email: e.target.value })} />
            </div>

            <div className="space-y-2 pt-2 border-t">
              <Label htmlFor="notification-emails">System notification emails</Label>
              <Textarea id="notification-emails" placeholder="admin1@example.com, admin2@example.com" value={config.notification_emails || ''}
                onChange={e => setConfig({ ...config, notification_emails: e.target.value })} rows={3} className="font-mono text-sm" />
              <p className="text-xs text-muted-foreground">Comma-separated addresses that receive system notifications, such as onboarding data completions, in addition to system admin accounts.</p>
            </div>

            <div className="pt-2 border-t">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-sm">Enable email sending</Label>
                  <p className="text-sm text-muted-foreground mt-0.5">Use this SMTP configuration for all system email</p>
                </div>
                <Switch checked={config.is_active}
                  onCheckedChange={checked => setConfig({ ...config, is_active: checked })} />
              </div>
            </div>

            {/* Provider guide */}
            <div className="rounded-lg border border-border bg-muted/50 p-4 space-y-2 mt-2">
              <p className="text-xs font-medium text-foreground">Common SMTP providers</p>
              <div className="text-xs text-muted-foreground space-y-1">
                <p><span className="font-medium text-foreground">Gmail:</span> smtp.gmail.com : 587 (STARTTLS), use an app password</p>
                <p><span className="font-medium text-foreground">Outlook:</span> smtp.office365.com : 587 (STARTTLS)</p>
                <p><span className="font-medium text-foreground">SendGrid:</span> smtp.sendgrid.net : 587 (user: apikey)</p>
                <p><span className="font-medium text-foreground">Mailgun:</span> smtp.mailgun.org : 587</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save configuration
        </Button>
        <Button variant="outline" onClick={() => setShowTestDialog(true)} disabled={!config.host || !config.is_active}>
          <Send className="h-4 w-4 mr-2" />
          Send test email
        </Button>
        <Button variant="outline" onClick={fetchConfig}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Reload
        </Button>
      </div>

      {/* Test dialog */}
      <Dialog open={showTestDialog} onOpenChange={setShowTestDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send test email</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Send a test email to verify your SMTP configuration is working.
            </p>
            <div className="space-y-2">
              <Label htmlFor="test-email-addr">Recipient email address</Label>
              <Input id="test-email-addr" type="email" placeholder="your@email.com" value={testEmail}
                onChange={e => setTestEmail(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowTestDialog(false)}>Cancel</Button>
            <Button onClick={handleTest} disabled={testing || !testEmail}>
              {testing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              {testing ? 'Sending…' : 'Send test'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// EMAIL TEMPLATES TAB
// ═══════════════════════════════════════════════════════════════════════════════
function EmailTemplates() {
  const { toast } = useToast();
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAudience, setSelectedAudience] = useState('all');
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [manualSendTemplate, setManualSendTemplate] = useState<EmailTemplate | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [showEditor, setShowEditor] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const url = selectedAudience === 'all' ? '/api/admin/email/templates' : `/api/admin/email/templates?audience=${selectedAudience}`;
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error('Failed to load templates');
      setTemplates(await res.json());
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally { setLoading(false); }
  }, [selectedAudience]);

  useEffect(() => { fetchTemplates(); }, [fetchTemplates]);

  const handleSaveTemplate = async () => {
    if (!editingTemplate) return;
    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const isNew = !editingTemplate.id;
      const url = isNew ? '/api/admin/email/templates' : `/api/admin/email/templates/${editingTemplate.id}`;
      const method = isNew ? 'POST' : 'PUT';
      const res = await fetch(url, { method, headers, body: JSON.stringify(editingTemplate) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: isNew ? 'Template created' : 'Template saved', description: `"${editingTemplate.name}" has been saved.` });
      setShowEditor(false);
      fetchTemplates();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Save failed', description: err.message });
    } finally { setSaving(false); }
  };

  const handlePreview = async () => {
    if (!editingTemplate?.id) return;
    setPreviewing(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/email/templates/${editingTemplate.id}/preview`, { method: 'POST', headers, body: JSON.stringify({}) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setPreviewHtml(data.html);
      setShowPreview(true);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Preview error', description: err.message });
    } finally { setPreviewing(false); }
  };

  const handleToggle = async (template: EmailTemplate) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/email/templates/${template.id}`, {
        method: 'PUT', headers,
        body: JSON.stringify({ ...template, is_active: !template.is_active }),
      });
      fetchTemplates();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/email/templates/${id}`, { method: 'DELETE', headers });
      toast({ title: 'Template deleted' });
      fetchTemplates();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const openNew = () => setEditingTemplate({ id: '', key: '', name: '', audience: 'student', subject: '', html_body: '', text_body: '', variables: [], is_active: true, created_at: '', updated_at: '' });

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 flex-wrap">
          {['all', ...AUDIENCES].map(aud => (
            <Button key={aud} size="sm" variant={selectedAudience === aud ? 'default' : 'outline'}
              onClick={() => setSelectedAudience(aud)}>
              {aud === 'all' ? 'All' : AUDIENCE_LABELS[aud] || aud}
            </Button>
          ))}
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4 mr-2" /> New template
        </Button>
      </div>

      {loading
        ? <div className="flex items-center justify-center h-40"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        : (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Name</TableHead>
                  <TableHead className="text-xs">Audience</TableHead>
                  <TableHead className="text-xs">Subject</TableHead>
                  <TableHead className="text-xs text-center">Status</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {templates.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center py-12 text-muted-foreground">No templates yet</TableCell></TableRow>
                )}
                {templates.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="py-3">
                      <div className="font-medium text-foreground">{t.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">{t.key}</div>
                    </TableCell>
                    <TableCell className="py-3">
                      <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                        {AUDIENCE_LABELS[t.audience] || t.audience}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3 text-sm text-muted-foreground max-w-xs truncate">{t.subject}</TableCell>
                    <TableCell className="py-3 text-center">
                      <Switch checked={t.is_active} onCheckedChange={() => handleToggle(t)} />
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" title="Send manually" onClick={() => setManualSendTemplate(t)}>
                          <Send className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" title="Edit template" onClick={() => { setEditingTemplate(t); setShowEditor(true); }}>
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive" title="Delete template"
                          onClick={() => setDeleteTargetId(t.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

      {/* Editor Dialog */}
      <Dialog open={showEditor} onOpenChange={setShowEditor}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate?.id ? 'Edit template' : 'New template'}
            </DialogTitle>
          </DialogHeader>
          {editingTemplate && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Template name</Label>
                  <Input value={editingTemplate.name}
                    onChange={e => setEditingTemplate({ ...editingTemplate, name: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Key</Label>
                  <Input value={editingTemplate.key} placeholder="e.g. welcome_student"
                    onChange={e => setEditingTemplate({ ...editingTemplate, key: e.target.value })}
                    disabled={!!editingTemplate.id} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Audience</Label>
                  <Select value={editingTemplate.audience}
                    onValueChange={v => setEditingTemplate({ ...editingTemplate, audience: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {AUDIENCES.map(a => <SelectItem key={a} value={a}>{AUDIENCE_LABELS[a]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Subject line</Label>
                  <Input value={editingTemplate.subject} placeholder="Use {{variable}} for dynamic content"
                    onChange={e => setEditingTemplate({ ...editingTemplate, subject: e.target.value })} />
                </div>
              </div>

              {/* Variables info */}
              {editingTemplate.variables.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/50 p-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">Available variables</p>
                  <div className="flex flex-wrap gap-2">
                    {editingTemplate.variables.map((v: any) => (
                      <div key={v.name} className="text-xs bg-background border border-border rounded px-2 py-1">
                        <code className="text-foreground">{'{{' + v.name + '}}'}</code>
                        <span className="text-muted-foreground ml-1">— {v.description}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label>HTML body</Label>
                <Textarea value={editingTemplate.html_body} rows={14} className="font-mono text-sm"
                  placeholder="Use {{variable}} for dynamic values."
                  onChange={e => setEditingTemplate({ ...editingTemplate, html_body: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Plain text fallback</Label>
                <Textarea value={editingTemplate.text_body} rows={4}
                  placeholder="Plain text version for email clients that don't support HTML."
                  onChange={e => setEditingTemplate({ ...editingTemplate, text_body: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowEditor(false)}>Cancel</Button>
            {editingTemplate?.id && (
              <Button variant="outline" onClick={handlePreview} disabled={previewing}>
                {previewing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Eye className="h-4 w-4 mr-2" />}
                Preview
              </Button>
            )}
            <Button onClick={handleSaveTemplate} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-3xl max-h-[85vh]">
          <DialogHeader>
            <DialogTitle>Email preview</DialogTitle>
          </DialogHeader>
          <div className="border border-border rounded-lg overflow-hidden">
            <iframe
              title="Email preview"
              srcDoc={previewHtml}
              className="w-full h-[520px]"
              sandbox="allow-same-origin"
            />
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete template"
        description="Automation rules using this template will be affected. This can't be undone."
        confirmLabel="Delete template"
        variant="danger"
        onConfirm={() => {
          if (!deleteTargetId) return;
          const id = deleteTargetId;
          setDeleteTargetId(null);
          handleDelete(id);
        }}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUTOMATION RULES TAB
// ═══════════════════════════════════════════════════════════════════════════════
function AutomationRules() {
  const { toast } = useToast();
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [editingRule, setEditingRule] = useState<Partial<AutomationRule> | null>(null);
  const [triggeringRuleId, setTriggeringRuleId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const handleTriggerRule = async (ruleId: string) => {
    setTriggeringRuleId(ruleId);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/email/rules/${ruleId}/trigger`, { method: 'POST', headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: 'Rule triggered', description: data.message });
      fetchAll();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Trigger failed', description: err.message });
    } finally {
      setTriggeringRuleId(null);
    }
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const [rulesRes, tplRes] = await Promise.all([
        fetch('/api/admin/email/rules', { headers }),
        fetch('/api/admin/email/templates', { headers }),
      ]);
      setRules(await rulesRes.json());
      setTemplates(await tplRes.json());
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleToggle = async (rule: AutomationRule) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/email/rules/${rule.id}/toggle`, { method: 'PATCH', headers });
      fetchAll();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const handleSave = async () => {
    if (!editingRule) return;
    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const isNew = !editingRule.id;
      const url = isNew ? '/api/admin/email/rules' : `/api/admin/email/rules/${editingRule.id}`;
      const res = await fetch(url, { method: isNew ? 'POST' : 'PUT', headers, body: JSON.stringify(editingRule) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: isNew ? 'Rule created' : 'Rule updated', description: `"${editingRule.name}" saved.` });
      setShowDialog(false);
      fetchAll();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Save failed', description: err.message });
    } finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/email/rules/${id}`, { method: 'DELETE', headers });
      toast({ title: 'Rule deleted' });
      fetchAll();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const openNew = () => setEditingRule({ name: '', trigger_event: '', audience: 'school_admin', template_id: null, delay_hours: 0, conditions: {}, is_active: true, frequency: 'once' });
  const getTriggerLabel = (key: string) => TRIGGER_EVENTS.find(t => t.key === key)?.label || key;
  const filteredTemplates = editingRule ? templates.filter(t => !editingRule.audience || t.audience === editingRule.audience) : templates;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-medium text-foreground">Automated email rules</h3>
          <p className="text-sm text-muted-foreground mt-0.5">Define when and to whom automated emails are sent based on system events.</p>
        </div>
        <Button onClick={() => { openNew(); setShowDialog(true); }}>
          <Plus className="h-4 w-4 mr-2" /> New rule
        </Button>
      </div>

      {loading
        ? <div className="flex items-center justify-center h-40"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        : (
          <div className="space-y-3">
            {rules.length === 0 && (
              <Card className="border-dashed">
                <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                  <Bot className="h-8 w-8 text-muted-foreground mb-4" />
                  <p className="text-sm font-medium text-foreground">No automation rules configured</p>
                  <p className="text-sm text-muted-foreground mt-1">Create rules to automatically send emails based on system events.</p>
                </CardContent>
              </Card>
            )}
            {rules.map(rule => (
              <Card key={rule.id} className={!rule.is_active ? 'opacity-60' : undefined}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h4 className="font-medium text-foreground truncate">{rule.name}</h4>
                        <span className="inline-flex items-center gap-1.5 text-xs shrink-0">
                          <span className={`h-1.5 w-1.5 rounded-full ${rule.is_active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true" />
                          <span className="text-muted-foreground">{rule.is_active ? 'Active' : 'Paused'}</span>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Zap className="h-4 w-4" /> {getTriggerLabel(rule.trigger_event)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="h-4 w-4" />
                          <span>{AUDIENCE_LABELS[rule.audience] || rule.audience}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-4 w-4" />
                          {rule.delay_hours === 0 ? 'Immediate' : `${rule.delay_hours}h delay`}
                        </span>
                        <span className="flex items-center gap-1">
                          <RefreshCw className="h-4 w-4" />
                          {rule.frequency === 'once' ? 'Once' : rule.frequency === 'daily' ? 'Daily' : rule.frequency === 'weekly' ? 'Weekly' : rule.frequency === 'monthly' ? 'Monthly' : rule.frequency}
                        </span>
                        {rule.email_templates && (
                          <span className="flex items-center gap-1">
                            <Mail className="h-4 w-4" /> {rule.email_templates.name}
                          </span>
                        )}
                      </div>
                      {rule.last_run_at && (
                        <p className="text-xs text-muted-foreground mt-1 tabular-nums">Last run: {new Date(rule.last_run_at).toLocaleString()}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Switch checked={rule.is_active} onCheckedChange={() => handleToggle(rule)} />
                      <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" title="Trigger rule now" onClick={() => handleTriggerRule(rule.id)} disabled={triggeringRuleId === rule.id}>
                        {triggeringRuleId === rule.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" title="Edit rule" onClick={() => { setEditingRule(rule); setShowDialog(true); }}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive" title="Delete rule" onClick={() => setDeleteTargetId(rule.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

      {/* Rule Editor Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingRule?.id ? 'Edit rule' : 'New automation rule'}
            </DialogTitle>
          </DialogHeader>
          {editingRule && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Rule name</Label>
                <Input value={editingRule.name || ''} placeholder="e.g. Welcome new students"
                  onChange={e => setEditingRule({ ...editingRule, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Trigger event</Label>
                <Select value={editingRule.trigger_event || ''}
                  onValueChange={v => {
                    const event = TRIGGER_EVENTS.find(t => t.key === v);
                    setEditingRule({ ...editingRule, trigger_event: v, audience: event?.audience || editingRule.audience, template_id: null });
                  }}>
                  <SelectTrigger><SelectValue placeholder="Select a trigger…" /></SelectTrigger>
                  <SelectContent>
                    {TRIGGER_EVENTS.map(t => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Audience</Label>
                <Select value={editingRule.audience || 'school_admin'}
                  onValueChange={v => setEditingRule({ ...editingRule, audience: v, template_id: null })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {AUDIENCES.map(a => <SelectItem key={a} value={a}>{AUDIENCE_LABELS[a]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Email template</Label>
                <Select value={editingRule.template_id || 'none'}
                  onValueChange={v => setEditingRule({ ...editingRule, template_id: v === 'none' ? null : v })}>
                  <SelectTrigger><SelectValue placeholder="No template" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="text-muted-foreground">No template</SelectItem>
                    {filteredTemplates.map(t => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name} <span className="text-xs text-muted-foreground ml-1">({t.key})</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filteredTemplates.length === 0 && editingRule.audience && (
                  <p className="text-xs text-muted-foreground">No templates for this audience yet. Create one in the Templates tab.</p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Delay (hours after event)</Label>
                  <Input type="number" min={0} value={editingRule.delay_hours || 0}
                    onChange={e => setEditingRule({ ...editingRule, delay_hours: Number(e.target.value) })} />
                  <p className="text-xs text-muted-foreground">Set to 0 to send immediately.</p>
                </div>
                <div className="space-y-2">
                  <Label>Frequency</Label>
                  <Select value={editingRule.frequency || 'once'}
                    onValueChange={v => setEditingRule({ ...editingRule, frequency: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="once">Once</SelectItem>
                      <SelectItem value="daily">Daily</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">How often this should be sent.</p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t">
                <Label>Active</Label>
                <Switch checked={editingRule.is_active !== false}
                  onCheckedChange={v => setEditingRule({ ...editingRule, is_active: v })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete rule"
        description="This automation rule will stop running. This can't be undone."
        confirmLabel="Delete rule"
        variant="danger"
        onConfirm={() => {
          if (!deleteTargetId) return;
          const id = deleteTargetId;
          setDeleteTargetId(null);
          handleDelete(id);
        }}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// EMAIL LOGS TAB
// ═══════════════════════════════════════════════════════════════════════════════
function EmailLogs() {
  const { toast } = useToast();
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/email/logs?limit=200&status=${statusFilter}`, { headers });
      setLogs(await res.json());
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally { setLoading(false); }
  }, [statusFilter]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const statusBadge = (status: string) => {
    const dotClass = status === 'sent' ? 'bg-emerald-500' : status === 'failed' ? 'bg-rose-500' : 'bg-slate-300 dark:bg-slate-600';
    const label = status === 'sent' ? 'Sent' : status === 'failed' ? 'Failed' : 'Test';
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px]">
        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="text-muted-foreground">{label}</span>
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          {['all', 'sent', 'failed', 'test'].map(s => (
            <Button key={s} size="sm" variant={statusFilter === s ? 'default' : 'outline'}
              onClick={() => setStatusFilter(s)}
              className="capitalize">
              {s === 'all' ? 'All' : s}
            </Button>
          ))}
        </div>
        <Button variant="outline" onClick={fetchLogs}>
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </Button>
      </div>

      <Card>
        {loading
          ? <div className="flex items-center justify-center h-40"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
          : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Recipient</TableHead>
                  <TableHead className="text-xs">Subject</TableHead>
                  <TableHead className="text-xs">Template</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Sent at</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center py-12 text-muted-foreground">No email logs yet</TableCell></TableRow>
                )}
                {logs.map(log => (
                  <TableRow key={log.id}>
                    <TableCell className="py-3 font-mono text-sm">{log.recipient}</TableCell>
                    <TableCell className="py-3 text-sm max-w-xs truncate">{log.subject}</TableCell>
                    <TableCell className="py-3"><code className="text-xs text-muted-foreground">{log.template_key || '—'}</code></TableCell>
                    <TableCell className="py-3">
                      <div>{statusBadge(log.status)}</div>
                      {log.error && <p className="text-xs text-destructive mt-1 max-w-xs truncate">{log.error}</p>}
                    </TableCell>
                    <TableCell className="py-3 text-xs text-muted-foreground tabular-nums">{new Date(log.sent_at).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MANUAL SEND DIALOG HELPER
// ═══════════════════════════════════════════════════════════════════════════════
function ManualSendDialog({ template, isOpen, onClose }: { template: EmailTemplate | null; isOpen: boolean; onClose: () => void; }) {
  const { toast } = useToast();
  const [to, setTo] = useState('');
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (isOpen && template) {
      setTo('');
      const initVars: Record<string, string> = {};
      template.variables?.forEach(v => initVars[v.name] = '');
      setVariables(initVars);
    }
  }, [isOpen, template]);

  const handleSend = async () => {
    if (!to || !template) return;
    setSending(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/email/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({ to, template_key: template.key, variables })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast({ title: 'Email sent', description: `Sent to ${to}` });
      onClose();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Send failed', description: err.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Manual send: {template?.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Recipient email</Label>
            <Input type="email" value={to} onChange={e => setTo(e.target.value)} placeholder="student@example.com" />
          </div>
          {template?.variables && template.variables.length > 0 && (
            <div className="space-y-3 border-t pt-3 mt-3">
              <Label className="text-sm font-medium text-foreground">Template variables</Label>
              {template.variables.map(v => (
                <div key={v.name} className="space-y-1">
                  <Label className="text-xs">{v.name}</Label>
                  <Input
                    value={variables[v.name] || ''}
                    onChange={e => setVariables({...variables, [v.name]: e.target.value})}
                    placeholder={v.example}
                  />
                  <p className="text-xs text-muted-foreground">{v.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSend} disabled={sending || !to}>
            {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
            Send now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROOT COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════
export default function EmailSettings() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[28px] font-medium leading-tight text-foreground">Email settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Configure SMTP, manage templates for every user type, and automate email workflows.
        </p>
      </div>

      <Tabs defaultValue="smtp" className="w-full">
        <TabsList className="flex overflow-x-auto w-full sm:w-auto h-auto gap-1 bg-muted/50 p-1 rounded-lg border border-border scrollbar-none">
          <TabsTrigger value="smtp" className="text-[13px] px-3 py-1.5 shrink-0 flex items-center gap-2">
            <Server className="h-4 w-4" /> SMTP
          </TabsTrigger>
          <TabsTrigger value="templates" className="text-[13px] px-3 py-1.5 shrink-0 flex items-center gap-2">
            <FileText className="h-4 w-4" /> Templates
          </TabsTrigger>
          <TabsTrigger value="automation" className="text-[13px] px-3 py-1.5 shrink-0 flex items-center gap-2">
            <Bot className="h-4 w-4" /> Automation
          </TabsTrigger>
          <TabsTrigger value="logs" className="text-[13px] px-3 py-1.5 shrink-0 flex items-center gap-2">
            <Clock className="h-4 w-4" /> Activity logs
          </TabsTrigger>
        </TabsList>

        <div className="mt-6">
          <TabsContent value="smtp"><SmtpSettings /></TabsContent>
          <TabsContent value="templates"><EmailTemplates /></TabsContent>
          <TabsContent value="automation"><AutomationRules /></TabsContent>
          <TabsContent value="logs"><EmailLogs /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
