import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Download,
  Plus,
  Trash2,
  Edit,
  Loader2,
  MapPin,
  Clock
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { CalendarEvent } from '@shared/api';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const quietInput = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const quietButton = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]";
const accentButton = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";

export default function CalendarManagement() {
  const navigate = useNavigate();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isFormSubmitting, setIsFormSubmitting] = useState(false);
  const { toast } = useToast();

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    date: new Date().toISOString().split('T')[0],
    time: '08:00',
    type: 'Academic' as 'Academic' | 'Administrative' | 'Staff' | 'Extracurricular' | 'Holiday' | 'Other',
    location: ''
  });

  const fetchEvents = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch('/api/school/calendar', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: 'school-calendar-events'
      });

      setEvents(data);
    } catch (error: any) {
      console.error('Error fetching events:', error);
      
      const isOfflineError = error.message?.includes('No connection and no cached data available');
      
      if (isOfflineError) {
        toast({
          title: "Offline Mode",
          description: "No cached calendar data available. Please connect to sync.",
          variant: "destructive" as any,
        });
        setEvents([]);
      } else {
        toast({
          title: "Error",
          description: "Failed to load calendar events.",
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    setEditingId(null);
    setFormData({
      title: '',
      description: '',
      date: new Date().toISOString().split('T')[0],
      time: '08:00',
      type: 'Academic',
      location: ''
    });
  };

  const handleEdit = (event: CalendarEvent) => {
    setEditingId(event.id);
    setFormData({
      title: event.title,
      description: event.description || '',
      date: event.date,
      time: event.time,
      type: event.type,
      location: event.location || ''
    });
    setIsAddOpen(true);
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsFormSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in.", variant: "destructive" });
        return;
      }

      const url = editingId ? `/api/school/calendar/${editingId}` : '/api/school/calendar';
      const method = editingId ? 'PUT' : 'POST';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(formData)
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: `Event ${editingId ? 'update' : 'creation'} queued and will sync when online.`,
        });
      } else {
        toast({
          title: "Success",
          description: `Event ${editingId ? 'updated' : 'added'} successfully.`,
        });
      }
      setIsAddOpen(false);
      resetForm();
      fetchEvents();
    } catch (error: any) {
      console.error('Error saving event:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to save event.",
        variant: "destructive",
      });
    } finally {
      setIsFormSubmitting(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/calendar/${deleteTargetId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Event deletion queued and will sync when online." });
      } else {
        toast({ title: "Success", description: "Event deleted successfully." });
      }
      setDeleteTargetId(null);
      fetchEvents();
    } catch (error: any) {
      console.error('Error deleting event:', error);
      toast({ title: "Error", description: "Failed to delete event.", variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  const downloadIcs = (filename: string, items: CalendarEvent[]) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const escapeText = (value: string | null | undefined) =>
      String(value || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const toLocalDateTime = (dateStr: string, timeStr?: string) => {
      const [y, mo, d] = dateStr.slice(0, 10).split('-').map(Number);
      const [h, m] = (timeStr || '00:00').split(':').map(Number);
      return `${y}${pad(mo)}${pad(d)}T${pad(h || 0)}${pad(m || 0)}00`;
    };
    const dtStamp = `${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MUCHI//School Calendar//EN'];
    items.forEach((event) => {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${event.id}@muchi.lms`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(`DTSTART:${toLocalDateTime(event.date, event.time)}`);
      lines.push('DURATION:PT1H');
      lines.push(`SUMMARY:${escapeText(event.title)}`);
      if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
      if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
      if (event.type) lines.push(`CATEGORIES:${escapeText(event.type)}`);
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCalendar = () => {
    if (events.length === 0) {
      toast({ title: "No data", description: "There are no calendar events to export.", variant: "destructive" });
      return;
    }
    downloadIcs(`school_calendar_${new Date().toISOString().split('T')[0]}.ics`, events);
    toast({ title: "Export successful", description: `Exported ${events.length} events.` });
  };

  const handleDownloadTermDates = () => {
    const termEvents = events.filter(event => event.type === 'Academic' || event.type === 'Holiday');
    if (termEvents.length === 0) {
      toast({ title: "No data", description: "There are no academic or holiday dates to export.", variant: "destructive" });
      return;
    }
    downloadIcs(`term_dates_${new Date().toISOString().split('T')[0]}.ics`, termEvents);
    toast({ title: "Export successful", description: `Exported ${termEvents.length} term dates.` });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">School calendar</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage school events, holidays and deadlines</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className={quietButton} onClick={handleExportCalendar}>
            <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />
            Export calendar
          </Button>

          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button onClick={resetForm} className={accentButton}>
                <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Add event
              </Button>
            </DialogTrigger>
            <DialogContent className={quietDialog}>
              <DialogHeader>
                <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">{editingId ? 'Edit event' : 'Add event'}</DialogTitle>
                <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
                  {editingId ? 'Update event details.' : 'Schedule a new event for the school calendar.'}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAddEvent} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="title" className={fieldLabel}>Event title</Label>
                  <Input
                    id="title"
                    name="title"
                    placeholder="e.g. Final exams"
                    value={formData.title}
                    onChange={handleInputChange}
                    className={quietInput}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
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
                  <div className="space-y-2">
                    <Label htmlFor="time" className={fieldLabel}>Time</Label>
                    <Input
                      id="time"
                      name="time"
                      type="time"
                      value={formData.time}
                      onChange={handleInputChange}
                      className={quietInput}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="type" className={fieldLabel}>Event type</Label>
                  <Select
                    name="type"
                    value={formData.type}
                    onValueChange={(val) => handleSelectChange('type', val)}
                  >
                    <SelectTrigger className={quietInput}>
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Academic">Academic</SelectItem>
                      <SelectItem value="Administrative">Administrative</SelectItem>
                      <SelectItem value="Staff">Staff</SelectItem>
                      <SelectItem value="Extracurricular">Extracurricular</SelectItem>
                      <SelectItem value="Holiday">Holiday</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="location" className={fieldLabel}>Location</Label>
                  <Input
                    id="location"
                    name="location"
                    placeholder="e.g. Main hall"
                    value={formData.location}
                    onChange={handleInputChange}
                    className={quietInput}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description" className={fieldLabel}>Description</Label>
                  <Textarea
                    id="description"
                    name="description"
                    placeholder="Additional details"
                    value={formData.description}
                    onChange={handleInputChange}
                  />
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsAddOpen(false)}
                    className={quietButton}
                  >
                    Cancel
                  </Button>
                  <SubmitButton
                    loading={isFormSubmitting}
                    loadingText={editingId ? 'Updating...' : 'Adding...'}
                    className={accentButton}
                  >
                    {editingId ? 'Update event' : 'Add event'}
                  </SubmitButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card className={`${quietCard} md:col-span-2`}>
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Upcoming events</CardTitle>
            <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Scheduled activities for the term</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex justify-center p-8">
                <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
              </div>
            ) : events.length === 0 ? (
              <div className="p-8 text-center text-sm text-[color:var(--sa-text-3)]">
                No upcoming events scheduled.
              </div>
            ) : (
              <div className="space-y-4">
                {events.map((event) => (
                  <div key={event.id} className="group flex items-start gap-4 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4 sa-ease hover:bg-[color:var(--sa-raised)]">
                    <div className="w-16 flex-shrink-0 text-center">
                      <div className="text-xs font-medium text-[color:var(--sa-accent-text)]">
                        {new Date(event.date).toLocaleDateString('en-US', { month: 'short' })}
                      </div>
                      <div className="text-2xl font-medium leading-none tabular-nums text-[color:var(--sa-text)]">
                        {new Date(event.date).getDate()}
                      </div>
                    </div>
                    <div className="flex-grow">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-medium text-[color:var(--sa-text)]">{event.title}</h4>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] opacity-0 sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] group-hover:opacity-100"
                            onClick={() => handleEdit(event)}
                          >
                            <Edit className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] opacity-0 sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)] group-hover:opacity-100"
                            onClick={() => setDeleteTargetId(event.id)}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs text-[color:var(--sa-text-2)]">
                        <span className="flex items-center gap-1.5 tabular-nums">
                          <Clock className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> {event.time}
                        </span>
                        {event.location && (
                          <span className="flex items-center gap-1.5">
                            <MapPin className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> {event.location}
                          </span>
                        )}
                      </div>
                      {event.description && (
                        <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">{event.description}</p>
                      )}
                    </div>
                    <div>
                      <span className="inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                        {event.type}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className={quietCard}>
          <CardHeader>
            <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Quick actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button variant="outline" className={`w-full justify-start ${quietButton}`} onClick={() => navigate('/school-calendar')}>
              <Calendar className="mr-2 h-4 w-4 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
              View full calendar
            </Button>
            <Button variant="outline" className={`w-full justify-start ${quietButton}`} onClick={handleDownloadTermDates}>
              <Download className="mr-2 h-4 w-4 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
              Download term dates
            </Button>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete event?"
        description="Are you sure you want to delete this calendar event? This action cannot be undone."
        confirmLabel="Delete event"
        variant="danger"
        loading={isDeleting}
        onConfirm={handleDeleteEvent}
      />
    </div>
  );
}
