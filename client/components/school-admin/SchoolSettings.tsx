import React, { useState, useEffect } from 'react';
import {
  Building2,
  Globe,
  Mail,
  Phone,
  Save,
  Shield,
  Loader2,
  X,
  Calendar,
  AlertCircle,
  Check
} from 'lucide-react';
import { ZAMBIAN_REGIONS } from '@/lib/regions';
import { standardizeSubjectName } from '@shared/name-standardization';
import { FINAL_GRADE_OPTIONS, DEFAULT_FINAL_GRADE } from '@shared/final-grade';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import ThemeToggle from '@/components/navigation/ThemeToggle';
import { School, SchoolCategory, Country } from '@shared/api';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { markSettingsCompletionPopupEligibleInOneMinute } from '@/lib/settingsCompletionPrompt';
import { processSchoolAsset } from '@/lib/uploadUtils';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import AdminManagement from './AdminManagement';


interface SchoolSettingsProps {
  onSettingsSaved?: (settings: any) => void;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const sectionLabel = "text-sm font-medium text-[color:var(--sa-text)]";
const caption = "text-xs text-[color:var(--sa-text-3)]";
const chip = "inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs text-[color:var(--sa-text-2)]";
const inputIcon = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sa-text-3)]";
const requiredStar = <span className="text-[color:var(--sa-negative)]">*</span>;

export default function SchoolSettings({ onSettingsSaved }: SchoolSettingsProps = {}) {
  const [school, setSchool] = useState<School | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const { toast } = useToast();
  const [ministryCalendar, setMinistryCalendar] = useState<any[]>([]);

  const [isMinistryCalendarSynced, setIsMinistryCalendarSynced] = useState(true);

  const [formData, setFormData] = useState({
    name: '',
    academic_year: '',
    current_term: '',
    final_grade: DEFAULT_FINAL_GRADE as string,
    exam_types: [] as string[],
    test_types: [] as string[],
    test_types_enabled: true,
    active_test_type: '',
    simplified_assessment_mode: true,
    final_score_mode: 'average',
    email: '',
    phone: '',
    address: '',
    province: '',
    district: '',
    website: '',
    logo_url: '',
    signature_url: '',
    seal_url: '',
    coat_of_arms_url: '',
    headteacher_name: '',
    headteacher_title: 'Headteacher',
    school_type: 'Secondary School' as string,
    category: '',
    country: 'Zambia',
    location_type: 'Urban',
    boarding_status: '',
    gender_composition: '',
    compulsory_subjects_primary: [] as string[],
    compulsory_subjects_secondary: [] as string[],
    show_teacher_on_report_card: false,
    enable_tuckshop: true,
    ict_name: '',
    ict_email: '',
    ict_phone: ''
  });

  const [categories, setCategories] = useState<SchoolCategory[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);

  const [newExamType, setNewExamType] = useState('');
  const [newTestType, setNewTestType] = useState('');
  const [newCompulsorySubjectPrimary, setNewCompulsorySubjectPrimary] = useState('');
  const [newCompulsorySubjectSecondary, setNewCompulsorySubjectSecondary] = useState('');
  const [availableSubjects, setAvailableSubjects] = useState<{ id: string; name: string }[]>([]);

  const mandatoryFields = [
    { key: "name", label: "School Name" },
    { key: "school_type", label: "School Type" },
    { key: "academic_year", label: "Academic Year" },
    { key: "current_term", label: "Current Term" },
    { key: "email", label: "Contact Email" },
    { key: "phone", label: "Phone Number" },
    { key: "province", label: "Province" },
    { key: "district", label: "District" },
    { key: "logo_url", label: "School Logo" },
    { key: "headteacher_name", label: "Headteacher Name" },
    { key: "signature_url", label: "Headteacher Signature" },
    { key: "ict_name", label: "ICT Support Name" },
    { key: "ict_email", label: "ICT Support Email" },
    { key: "ict_phone", label: "ICT Support Phone" },
    { key: "boarding_status", label: "Boarding Status" },
    { key: "gender_composition", label: "Gender Composition" }
  ];

  const missingFieldsOnClient = mandatoryFields.filter(
    field => !formData[field.key as keyof typeof formData] || 
             (typeof formData[field.key as keyof typeof formData] === 'string' && 
              (formData[field.key as keyof typeof formData] as string).trim() === '')
  );

  const completionPercentage = Math.round(
    ((mandatoryFields.length - missingFieldsOnClient.length) / mandatoryFields.length) * 100
  );

  const fetchMetadata = async () => {
    setIsLoadingMeta(true);
    try {
      const catData = await syncFetch('/api/admin/school-categories', { cacheKey: 'admin-school-categories' });
      const countData = await syncFetch('/api/admin/countries', { cacheKey: 'admin-countries' });
      
      if (catData) setCategories(catData);
      if (countData) setCountries(countData);
    } catch (error) {
      console.error('Error fetching metadata:', error);
    } finally {
      setIsLoadingMeta(false);
    }
  };

  useEffect(() => {
    fetchMetadata();
  }, []);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch('/api/school/settings', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        forceSync: true,
        cacheKey: 'school-settings'
      });

      setSchool(data);
      setIsMinistryCalendarSynced(data.apply_ministry_calendar_enabled ?? true);
      setFormData({
        name: data.name || '',
        academic_year: data.academic_year || '',
        current_term: data.current_term || '',
        final_grade: data.final_grade || DEFAULT_FINAL_GRADE,
        exam_types: data.exam_types || ['Mid Term', 'End of Term'],
        test_types: data.test_types || [],
        test_types_enabled: data.test_types_enabled ?? false,
        active_test_type: data.active_test_type || '',
        simplified_assessment_mode: data.simplified_assessment_mode ?? false,
        final_score_mode: data.final_score_mode === 'latest' ? 'latest' : 'average',
        email: data.email || '',
        phone: data.phone || '',
        address: data.address || '',
        province: data.province || '',
        district: data.district || '',
        website: data.website || '',
        logo_url: data.logo_url || '',
        signature_url: data.signature_url || '',
        seal_url: data.seal_url || '',
        coat_of_arms_url: data.coat_of_arms_url || '',
        headteacher_name: data.headteacher_name || '',
        headteacher_title: data.headteacher_title || 'Headteacher',
        school_type: data.school_type || 'Secondary School',
        category: data.category || '',
        country: data.country || 'Zambia',
        location_type: data.location_type || 'Urban',
        boarding_status: data.boarding_status || '',
        gender_composition: data.gender_composition || '',
        compulsory_subjects_primary: data.compulsory_subjects_primary || ['Special Paper 1', 'Special Paper 2'],
        compulsory_subjects_secondary: data.compulsory_subjects_secondary || ['English'],
        show_teacher_on_report_card: data.show_teacher_on_report_card ?? false,
        enable_tuckshop: data.enable_tuckshop ?? true,
        ict_name: data.ict_name || '',
        ict_email: data.ict_email || '',
        ict_phone: data.ict_phone || ''
      });
    } catch (error: any) {
      console.error('Error fetching settings:', error);
      if (toast) {
        toast({
          title: "Error",
          description: "Failed to load school settings.",
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAvailableSubjects = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const data = await syncFetch('/api/school/subjects', {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: 'school-subjects-list'
      });
      setAvailableSubjects(data || []);
    } catch (err) {
      console.error('Error fetching available subjects:', err);
    }
  };

  const fetchMinistryCalendar = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const data = await syncFetch('/api/school/ministry-calendar', {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: 'school-ministry-calendar'
      });
      setMinistryCalendar(data || []);
    } catch (err) {
      console.error('Error fetching ministry calendar:', err);
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchAvailableSubjects();
    fetchMinistryCalendar();
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const addExamType = () => {
    if (newExamType.trim() && !formData.exam_types.includes(newExamType.trim())) {
      setFormData(prev => ({
        ...prev,
        exam_types: [...prev.exam_types, newExamType.trim()]
      }));
      setNewExamType('');
    }
  };

  const removeExamType = (typeToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      exam_types: prev.exam_types.filter(type => type !== typeToRemove)
    }));
  };

  const addTestType = () => {
    if (newTestType.trim() && !(formData.test_types || []).includes(newTestType.trim())) {
      setFormData(prev => ({
        ...prev,
        test_types: [...(prev.test_types || []), newTestType.trim()]
      }));
      setNewTestType('');
    }
  };

  const removeTestType = (typeToRemove: string) => {
    setFormData(prev => {
      const updated = (prev.test_types || []).filter(type => type !== typeToRemove);
      let nextActive = prev.active_test_type;
      if (nextActive === typeToRemove) {
        nextActive = updated[0] || '';
      }
      return {
        ...prev,
        test_types: updated,
        active_test_type: nextActive
      };
    });
  };

  const handleSave = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          ...formData,
          exam_types: ['Mid Term', 'End of Term']
        })
      });

      if (result.offline) {
        toast({
          title: "Offline mode",
          description: "School settings update queued and will sync when online.",
        });
      } else {
        setSchool(result);
        if (result.academic_year) {
          setFormData(prev => ({
            ...prev,
            academic_year: result.academic_year,
            current_term: result.current_term || prev.current_term
          }));
        }
        if (onSettingsSaved) {
          onSettingsSaved(result);
        }
        const wasIctIncomplete =
          !formData.ict_name.trim() || !formData.ict_email.trim() || !formData.ict_phone.trim();
        const isIctNowComplete =
          Boolean(result.ict_name?.trim()) &&
          Boolean(result.ict_email?.trim()) &&
          Boolean(result.ict_phone?.trim());
        if (wasIctIncomplete && isIctNowComplete) {
          markSettingsCompletionPopupEligibleInOneMinute();
        }
        toast({
          title: "Saved",
          description: "Settings updated successfully"
        });
      }
    } catch (error: any) {
      console.error('Error updating settings:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to update settings.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" />
      </div>
    );
  }

  const handleHeaderSaveClick = (e: React.MouseEvent) => {
    const formEl = document.getElementById('school-settings-form') as HTMLFormElement | null;
    if (formEl) {
      if (formEl.reportValidity()) {
        handleSave(e);
      }
    } else {
      handleSave(e);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Settings</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">School parameters and preferences</p>
        </div>
        <Button
          onClick={handleHeaderSaveClick}
          disabled={isSaving}
          className="h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90"
        >
          {isSaving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Save className="mr-2 h-4 w-4" strokeWidth={1.5} />
          )}
          Save changes
        </Button>
      </div>

      {/* Settings Completion Progress Tracker */}
      <Card className={quietCard}>
        <CardContent className="flex flex-col gap-5 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-medium text-[color:var(--sa-text)]">Profile completion</h3>
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-xs",
                    completionPercentage >= 90
                      ? "text-[color:var(--sa-positive)]"
                      : "text-amber-600 dark:text-amber-400"
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      completionPercentage >= 90 ? "bg-[color:var(--sa-positive)]" : "bg-amber-500"
                    )}
                  />
                  {completionPercentage >= 90 ? "Ready to use" : "Action required"}
                </span>
              </div>
              <p className="text-sm text-[color:var(--sa-text-2)]">
                Mandatory fields must be at least 90% complete to use all system features.
              </p>
            </div>
            <span className="text-2xl font-medium tabular-nums text-[color:var(--sa-text)]">
              {completionPercentage}%
            </span>
          </div>
          <Progress
            value={completionPercentage}
            className={cn(
              "h-1.5 bg-[color:var(--sa-raised)]",
              completionPercentage >= 90 ? "[&>div]:bg-[color:var(--sa-positive)]" : "[&>div]:bg-amber-500"
            )}
          />

          <div className="flex flex-wrap gap-2">
            {mandatoryFields.map((field) => {
              const isFilled = formData[field.key as keyof typeof formData] &&
                (typeof formData[field.key as keyof typeof formData] !== 'string' ||
                 (formData[field.key as keyof typeof formData] as string).trim() !== '');
              return (
                <span
                  key={field.key}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
                    isFilled
                      ? "border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text-2)]"
                      : "border-dashed border-[color:var(--sa-hairline)] text-[color:var(--sa-text-3)]"
                  )}
                >
                  {isFilled ? (
                    <Check className="h-3 w-3 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                  ) : (
                    <span className="h-1 w-1 rounded-full bg-current opacity-60" />
                  )}
                  {field.label}
                </span>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="general" className="w-full">
        <TabsList className="mb-6 h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
          {[
            { value: 'general', label: 'General' },
            { value: 'certification', label: 'Certification' },
            { value: 'admins', label: 'Admin access' },
            { value: 'calendar', label: 'Ministry calendar' },
          ].map(tab => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
            >
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="general" className="mt-0">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <form id="school-settings-form" onSubmit={handleSave} className="space-y-6">

                {/* CARD 1: School Identity */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">School identity</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Official name, registration identifiers and school type.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="name" className={fieldLabel}>School name {requiredStar}</Label>
                      <div className="relative">
                        <Building2 className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="name"
                          name="name"
                          value={formData.name}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="Enter school name"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label className={fieldLabel}>School ID</Label>
                      <Input
                        value={school?.id || ''}
                        disabled
                        className="border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] font-mono text-sm text-[color:var(--sa-text-3)]"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="school_type" className={fieldLabel}>School type {requiredStar}</Label>
                      <Select
                        value={formData.school_type}
                        onValueChange={(value: 'Primary School' | 'Secondary School' | 'Basic School' | 'Combined School' | 'Preschool' | 'Lower Primary' | 'Upper Primary' | 'Combined Primary' | 'Combined Primary & Preschool') =>
                          setFormData(prev => ({ ...prev, school_type: value }))
                        }
                      >
                        <SelectTrigger id="school_type" className="w-full">
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Preschool">Preschool / ECD (Baby class to KG)</SelectItem>
                          <SelectItem value="Lower Primary">Lower primary (Grades 1-4)</SelectItem>
                          <SelectItem value="Upper Primary">Upper primary (Grades 5-7)</SelectItem>
                          <SelectItem value="Combined Primary">Combined primary (Grades 1-7)</SelectItem>
                          <SelectItem value="Combined Primary & Preschool">Combined primary and preschool (ECD to Grade 7)</SelectItem>
                          <SelectItem value="Primary School">Primary school (Legacy 1-7)</SelectItem>
                          <SelectItem value="Secondary School">Secondary school (Grades 8-12)</SelectItem>
                          <SelectItem value="Basic School">Basic school (Grades 1-9)</SelectItem>
                          <SelectItem value="Combined School">Combined school (Grades 1-12)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="category" className={fieldLabel}>School category</Label>
                      <Select
                        value={formData.category}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, category: value }))
                        }
                      >
                        <SelectTrigger id="category" className="w-full">
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          {isLoadingMeta ? (
                            <div className="p-2 flex justify-center">
                              <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sa-text-3)]" />
                            </div>
                          ) : categories.length > 0 ? (
                            categories.map(cat => (
                              <SelectItem key={cat.id} value={cat.name}>{cat.name}</SelectItem>
                            ))
                          ) : (
                            <>
                              <SelectItem value="Government">Government / Public</SelectItem>
                              <SelectItem value="Private">Private school</SelectItem>
                              <SelectItem value="Mission">Mission school</SelectItem>
                              <SelectItem value="Community">Community school</SelectItem>
                              <SelectItem value="Other">Other</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                      <p className={caption}>Collected for Ministry of Education statistical purposes.</p>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="location_type" className={fieldLabel}>School location type</Label>
                      <Select
                        value={formData.location_type}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, location_type: value }))
                        }
                      >
                        <SelectTrigger id="location_type" className="w-full">
                          <SelectValue placeholder="Select location type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Urban">Urban (Town / City)</SelectItem>
                          <SelectItem value="Rural">Rural (Village / Remote area)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className={caption}>Used by the government to track teacher deployment and rural shortages.</p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="boarding_status" className={fieldLabel}>Boarding status</Label>
                      <Select
                        value={formData.boarding_status}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, boarding_status: value }))
                        }
                      >
                        <SelectTrigger id="boarding_status" className="w-full">
                          <SelectValue placeholder="Select boarding status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Day">Day school only</SelectItem>
                          <SelectItem value="Both">Day and boarding</SelectItem>
                          <SelectItem value="Boarding">Boarding only</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="gender_composition" className={fieldLabel}>Gender composition</Label>
                      <Select
                        value={formData.gender_composition}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, gender_composition: value }))
                        }
                      >
                        <SelectTrigger id="gender_composition" className="w-full">
                          <SelectValue placeholder="Select composition" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Co-educational">Co-educational</SelectItem>
                          <SelectItem value="Girls only">Girls only</SelectItem>
                          <SelectItem value="Boys only">Boys only</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 2: Academic Period & Grading */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Academic calendar and grading</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Active calendar period, assessment types and nested test structures.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6 pt-5">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="academic_year" className={fieldLabel}>Academic year {requiredStar}</Label>
                        <Input
                          id="academic_year"
                          name="academic_year"
                          value={formData.academic_year}
                          disabled={isMinistryCalendarSynced}
                          onChange={handleInputChange}
                          placeholder="e.g. 2026"
                          className={isMinistryCalendarSynced
                            ? "cursor-not-allowed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] font-medium text-[color:var(--sa-text-3)]"
                            : "font-medium"}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="current_term" className={fieldLabel}>Current term {requiredStar}</Label>
                        {isMinistryCalendarSynced ? (
                          <Input
                            id="current_term"
                            name="current_term"
                            value={formData.current_term}
                            disabled
                            placeholder="e.g. Term 1"
                            className="cursor-not-allowed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] font-medium text-[color:var(--sa-text-3)]"
                          />
                        ) : (
                          <Select
                            value={formData.current_term}
                            onValueChange={(val) => setFormData(prev => ({ ...prev, current_term: val }))}
                          >
                            <SelectTrigger id="current_term" className="w-full font-medium">
                              <SelectValue placeholder="Select term" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Term 1">Term 1</SelectItem>
                              <SelectItem value="Term 2">Term 2</SelectItem>
                              <SelectItem value="Term 3">Term 3</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      <div className="flex items-start gap-2.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 md:col-span-2">
                        <AlertCircle
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0",
                            isMinistryCalendarSynced ? "text-[color:var(--sa-accent-text)]" : "text-amber-600 dark:text-amber-400"
                          )}
                          strokeWidth={1.5}
                        />
                        <p className="text-xs text-[color:var(--sa-text-2)]">
                          {isMinistryCalendarSynced
                            ? "Active term and academic year are managed automatically by the Ministry of Education school calendar. School administrators cannot modify these values directly."
                            : "Ministry calendar auto-sync is currently disabled by government policy. You can manually set your school's academic year and active term above."}
                        </p>
                      </div>

                      <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="final_grade" className={fieldLabel}>Final grade</Label>
                        <Select
                          value={formData.final_grade}
                          onValueChange={(value) =>
                            setFormData(prev => ({ ...prev, final_grade: value }))
                          }
                        >
                          <SelectTrigger id="final_grade" className="w-full font-medium md:max-w-xs">
                            <SelectValue placeholder="Select final grade" />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from(new Set([
                              ...FINAL_GRADE_OPTIONS,
                              ...(formData.final_grade ? [formData.final_grade] : []),
                            ])).map((grade) => (
                              <SelectItem key={grade} value={grade}>{grade}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className={caption}>
                          Final class level at this school. Students in this grade are prompted for bulk graduation between 1 December and 30 January.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[color:var(--sa-hairline)] pt-5">
                      <Label className={fieldLabel}>Assessment and exam types</Label>
                      <div className="flex flex-wrap gap-2">
                        {['Mid Term', 'End of Term'].map((type, idx) => (
                          <span key={idx} className={chip}>{type}</span>
                        ))}
                      </div>
                      <p className={caption}>Assessment types are locked to the Mid Term and End of Term defaults.</p>
                    </div>

                    <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-5">
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <Label className={sectionLabel}>Enable nested test types</Label>
                          <p className={caption}>Record individual test scores (e.g. Test 1, Test 2, Test 3) under Mid Term or End of Term assessments.</p>
                        </div>
                        <Switch
                          checked={formData.test_types_enabled}
                          onCheckedChange={(checked) =>
                            setFormData(prev => ({ ...prev, test_types_enabled: checked }))
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 border-t border-[color:var(--sa-hairline)] pt-4">
                        <div className="space-y-0.5">
                          <Label className={sectionLabel}>Simplified assessment mode</Label>
                          <p className={caption}>Hide mid-term and end-of-term options. All entries are allocated directly into the active term.</p>
                        </div>
                        <Switch
                          checked={formData.simplified_assessment_mode}
                          onCheckedChange={(checked) =>
                            setFormData(prev => ({ ...prev, simplified_assessment_mode: checked }))
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 border-t border-[color:var(--sa-hairline)] pt-4">
                        <div className="space-y-0.5">
                          <Label className={sectionLabel}>Display teacher names on report card</Label>
                          <p className={caption}>Show the class teacher in the header and each subject teacher under their subject, formatted as first initial and last name (e.g. J. Doe).</p>
                        </div>
                        <Switch
                          checked={formData.show_teacher_on_report_card}
                          onCheckedChange={(checked) =>
                            setFormData(prev => ({ ...prev, show_teacher_on_report_card: checked }))
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between gap-4 border-t border-[color:var(--sa-hairline)] pt-4">
                        <div className="space-y-0.5">
                          <Label className={sectionLabel}>Enable tuckshop management</Label>
                          <p className={caption}>Allow tracking sales, managing inventory and assigning personnel to run the school tuckshop.</p>
                        </div>
                        <Switch
                          checked={formData.enable_tuckshop}
                          onCheckedChange={(checked) =>
                            setFormData(prev => ({ ...prev, enable_tuckshop: checked }))
                          }
                        />
                      </div>
                    </div>

                    {formData.test_types_enabled && (
                      <div className="space-y-4 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                        <Label className={sectionLabel}>Configure active test types</Label>
                        <div className="flex flex-col gap-3">
                          <div className="flex flex-wrap gap-2">
                            {(formData.test_types || []).map((type, idx) => (
                              <span key={idx} className={chip}>
                                {type}
                                <button
                                  type="button"
                                  onClick={() => removeTestType(type)}
                                  className="text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-text)]"
                                >
                                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                                </button>
                              </span>
                            ))}
                            {(!formData.test_types || formData.test_types.length === 0) && (
                              <span className="text-xs text-[color:var(--sa-text-3)]">
                                No custom test types defined. Defaults to Test 1, Test 2 and Test 3.
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Input
                              placeholder="e.g. Test 1"
                              value={newTestType}
                              onChange={(e) => setNewTestType(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addTestType();
                                  }
                                }}
                              className="max-w-xs"
                            />
                            <Button type="button" onClick={addTestType} variant="secondary" className="h-9">Add</Button>
                          </div>
                          <p className={caption}>Configure nested test types. These appear as sub-selections in the gradebook and render as columns on report cards.</p>

                          <div className="flex flex-col gap-1.5 border-t border-[color:var(--sa-hairline)] pt-3">
                            <Label className={sectionLabel}>Active gradebook test type</Label>
                            <Select
                              value={formData.active_test_type || ((formData.test_types && formData.test_types.length > 0) ? formData.test_types[0] : 'Test 1')}
                              onValueChange={(value) => setFormData(prev => ({ ...prev, active_test_type: value }))}
                            >
                              <SelectTrigger className="max-w-xs">
                                <SelectValue placeholder="Select active test type" />
                              </SelectTrigger>
                              <SelectContent>
                                {((formData.test_types && formData.test_types.length > 0) 
                                  ? formData.test_types 
                                  : ['Test 1', 'Test 2', 'Test 3']
                                ).map((testType, i) => (
                                  <SelectItem key={i} value={testType}>
                                    {testType}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <p className={caption}>Select which test type is active and default-selected when opening the gradebook.</p>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-5">
                      <div className="flex flex-col gap-1.5">
                        <Label className={sectionLabel}>Final score calculation</Label>
                        <Select
                          value={formData.final_score_mode}
                          onValueChange={(value) => setFormData(prev => ({ ...prev, final_score_mode: value }))}
                        >
                          <SelectTrigger className="max-w-md">
                            <SelectValue placeholder="Select how the final score is calculated" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="average">Average of all tests (Test 1 + 2 + 3)</SelectItem>
                            <SelectItem value="latest">Latest test only</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className={caption}>
                          Controls the subject final percentage, rankings and the Master Score Sheet. Average reflects every test sat; latest uses only the most recently entered test.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 3: Compulsory Subjects */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Compulsory subjects</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Required core subjects for overall averages and point calculations.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6 pt-5">
                    <div className="space-y-3">
                      <Label className={fieldLabel}>Compulsory subjects (senior secondary points calculation)</Label>
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          {(formData.compulsory_subjects_secondary || []).map((subject, idx) => (
                            <span key={idx} className={chip}>
                              {subject}
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    compulsory_subjects_secondary: prev.compulsory_subjects_secondary.filter(s => s !== subject)
                                  }));
                                }}
                                className="text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-text)]"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                              </button>
                            </span>
                          ))}
                          {(!formData.compulsory_subjects_secondary || formData.compulsory_subjects_secondary.length === 0) && (
                            <span className="text-xs text-[color:var(--sa-text-3)]">No secondary compulsory subjects configured. Defaults to English.</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            onValueChange={(value) => {
                              if (value && !formData.compulsory_subjects_secondary.includes(value)) {
                                setFormData(prev => ({
                                  ...prev,
                                  compulsory_subjects_secondary: [...prev.compulsory_subjects_secondary, value]
                                }));
                              }
                            }}
                          >
                            <SelectTrigger className="max-w-xs">
                              <SelectValue placeholder="Select subject" />
                            </SelectTrigger>
                            <SelectContent>
                              {availableSubjects.map(sub => (
                                <SelectItem key={sub.id} value={sub.name}>{sub.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <span className="px-1 text-xs text-[color:var(--sa-text-3)]">or</span>
                          <Input
                            placeholder="Custom subject"
                            value={newCompulsorySubjectSecondary}
                            onChange={(e) => setNewCompulsorySubjectSecondary(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const standardized = standardizeSubjectName(newCompulsorySubjectSecondary.trim());
                                if (standardized && !formData.compulsory_subjects_secondary.includes(standardized)) {
                                  setFormData(prev => ({
                                    ...prev,
                                    compulsory_subjects_secondary: [...prev.compulsory_subjects_secondary, standardized]
                                  }));
                                  setNewCompulsorySubjectSecondary('');
                                }
                              }
                            }}
                            className="max-w-xs"
                          />
                          <Button 
                            type="button" 
                            onClick={() => {
                              const standardized = standardizeSubjectName(newCompulsorySubjectSecondary.trim());
                              if (standardized && !formData.compulsory_subjects_secondary.includes(standardized)) {
                                setFormData(prev => ({
                                  ...prev,
                                  compulsory_subjects_secondary: [...prev.compulsory_subjects_secondary, standardized]
                                }));
                                setNewCompulsorySubjectSecondary('');
                              }
                            }} 
                            variant="secondary"
                            className="h-9"
                          >
                            Add custom
                          </Button>
                        </div>
                        <p className={caption}>Configure secondary compulsory subjects. Default is English.</p>
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-[color:var(--sa-hairline)] pt-5">
                      <Label className={fieldLabel}>Compulsory subjects (primary Grade 5 to 7 marks calculation)</Label>
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          {(formData.compulsory_subjects_primary || []).map((subject, idx) => (
                            <span key={idx} className={chip}>
                              {subject}
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    compulsory_subjects_primary: prev.compulsory_subjects_primary.filter(s => s !== subject)
                                  }));
                                }}
                                className="text-[color:var(--sa-text-3)] sa-ease hover:text-[color:var(--sa-text)]"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                              </button>
                            </span>
                          ))}
                          {(!formData.compulsory_subjects_primary || formData.compulsory_subjects_primary.length === 0) && (
                            <span className="text-xs text-[color:var(--sa-text-3)]">No primary compulsory subjects configured. Defaults to Special Paper 1 and 2.</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            onValueChange={(value) => {
                              if (value && !formData.compulsory_subjects_primary.includes(value)) {
                                setFormData(prev => ({
                                  ...prev,
                                  compulsory_subjects_primary: [...prev.compulsory_subjects_primary, value]
                                }));
                              }
                            }}
                          >
                            <SelectTrigger className="max-w-xs">
                              <SelectValue placeholder="Select subject" />
                            </SelectTrigger>
                            <SelectContent>
                              {availableSubjects.map(sub => (
                                <SelectItem key={sub.id} value={sub.name}>{sub.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <span className="px-1 text-xs text-[color:var(--sa-text-3)]">or</span>
                          <Input
                            placeholder="Custom subject"
                            value={newCompulsorySubjectPrimary}
                            onChange={(e) => setNewCompulsorySubjectPrimary(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const standardized = standardizeSubjectName(newCompulsorySubjectPrimary.trim());
                                if (standardized && !formData.compulsory_subjects_primary.includes(standardized)) {
                                  setFormData(prev => ({
                                    ...prev,
                                    compulsory_subjects_primary: [...prev.compulsory_subjects_primary, standardized]
                                  }));
                                  setNewCompulsorySubjectPrimary('');
                                }
                              }
                            }}
                            className="max-w-xs"
                          />
                          <Button 
                            type="button" 
                            onClick={() => {
                              const standardized = standardizeSubjectName(newCompulsorySubjectPrimary.trim());
                              if (standardized && !formData.compulsory_subjects_primary.includes(standardized)) {
                                setFormData(prev => ({
                                  ...prev,
                                  compulsory_subjects_primary: [...prev.compulsory_subjects_primary, standardized]
                                }));
                                setNewCompulsorySubjectPrimary('');
                              }
                            }} 
                            variant="secondary"
                            className="h-9"
                          >
                            Add custom
                          </Button>
                        </div>
                        <p className={caption}>Configure primary compulsory subjects. Default is Special Paper 1 and Special Paper 2.</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 4: School Administration */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Administration</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Headteacher credentials appearing on official reports.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="headteacher_name" className={fieldLabel}>Headteacher name {requiredStar}</Label>
                      <Input
                        id="headteacher_name"
                        name="headteacher_name"
                        value={formData.headteacher_name}
                        onChange={handleInputChange}
                        placeholder="e.g. Mr. John Doe"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="headteacher_title" className={fieldLabel}>Headteacher qualifications (title)</Label>
                      <Input
                        id="headteacher_title"
                        name="headteacher_title"
                        value={formData.headteacher_title}
                        onChange={handleInputChange}
                        placeholder="e.g. MA(Edn Mgt), BA(Edn)"
                      />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 5: Contact & Location */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Contact and location</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Contact information and geographic region details.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="email" className={fieldLabel}>Contact email {requiredStar}</Label>
                      <div className="relative">
                        <Mail className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="email"
                          name="email"
                          type="email"
                          value={formData.email}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="info@school.edu"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="phone" className={fieldLabel}>Phone number {requiredStar}</Label>
                      <div className="relative">
                        <Phone className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="phone"
                          name="phone"
                          value={formData.phone}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="+260..."
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="country" className={fieldLabel}>Country</Label>
                      <Select
                        value={formData.country}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, country: value }))
                        }
                      >
                        <SelectTrigger id="country" className="w-full">
                          <SelectValue placeholder="Select country" />
                        </SelectTrigger>
                        <SelectContent>
                          {isLoadingMeta ? (
                            <div className="p-2 flex justify-center">
                              <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sa-text-3)]" />
                            </div>
                          ) : countries.length > 0 ? (
                            countries.map(country => (
                              <SelectItem key={country.id} value={country.name}>{country.name}</SelectItem>
                            ))
                          ) : (
                            <SelectItem value="Zambia">Zambia</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="province" className={fieldLabel}>Province {requiredStar}</Label>
                      <Select
                        value={formData.province}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, province: value, district: '' }))
                        }
                      >
                        <SelectTrigger id="province" className="w-full">
                          <SelectValue placeholder="Select province" />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.keys(ZAMBIAN_REGIONS).map(province => (
                            <SelectItem key={province} value={province}>{province}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="district" className={fieldLabel}>District {requiredStar}</Label>
                      <Select
                        value={formData.district}
                        onValueChange={(value) =>
                          setFormData(prev => ({ ...prev, district: value }))
                        }
                        disabled={!formData.province}
                      >
                        <SelectTrigger id="district" className="w-full">
                          <SelectValue placeholder="Select district" />
                        </SelectTrigger>
                        <SelectContent>
                          {formData.province && ZAMBIAN_REGIONS[formData.province as keyof typeof ZAMBIAN_REGIONS]?.map(district => (
                            <SelectItem key={district} value={district}>{district}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="website" className={fieldLabel}>Website</Label>
                      <div className="relative">
                        <Globe className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="website"
                          name="website"
                          value={formData.website}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="https://..."
                        />
                      </div>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="address" className={fieldLabel}>Address</Label>
                      <Input
                        id="address"
                        name="address"
                        value={formData.address}
                        onChange={handleInputChange}
                        placeholder="School physical address"
                      />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 6: ICT & Data Support Personnel */}
                <Card className={quietCard}>
                  <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Data and ICT support personnel</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Contact details for your school's designated data or ICT support personnel. This information is required before school features can be accessed, and is shown to teachers who need help with profile completeness.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="ict_name" className={fieldLabel}>Full names {requiredStar}</Label>
                      <Input
                        id="ict_name"
                        name="ict_name"
                        value={formData.ict_name}
                        onChange={handleInputChange}
                        placeholder="e.g. Jane Mulenga"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="ict_email" className={fieldLabel}>Email address {requiredStar}</Label>
                      <div className="relative">
                        <Mail className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="ict_email"
                          name="ict_email"
                          type="email"
                          value={formData.ict_email}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="ict@school.edu"
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="ict_phone" className={fieldLabel}>Phone number (WhatsApp) {requiredStar}</Label>
                      <div className="relative">
                        <Phone className={inputIcon} strokeWidth={1.5} />
                        <Input
                          id="ict_phone"
                          name="ict_phone"
                          value={formData.ict_phone}
                          onChange={handleInputChange}
                          className="pl-9"
                          placeholder="+260..."
                          required
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>


              </form>
            </div>

            <div className="space-y-4">
              <Card className={quietCard}>
                <CardHeader className="p-5 pb-3">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Appearance</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Customize interface theme</CardDescription>
                </CardHeader>
                <CardContent className="p-5 pt-0">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-medium text-[color:var(--sa-text)]">Theme mode</Label>
                      <p className="text-xs text-[color:var(--sa-text-3)]">Switch between light and dark mode</p>
                    </div>
                    <ThemeToggle />
                  </div>
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className="p-5 pb-3">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Notifications</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">System alerts and emails</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 p-5 pt-0">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-medium text-[color:var(--sa-text)]">Email alerts</Label>
                      <p className="text-xs text-[color:var(--sa-text-3)]">Receive daily summaries</p>
                    </div>
                    <Switch defaultChecked />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[color:var(--sa-hairline)] pt-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-medium text-[color:var(--sa-text)]">System notifications</Label>
                      <p className="text-xs text-[color:var(--sa-text-3)]">In-app alerts for critical events</p>
                    </div>
                    <Switch defaultChecked />
                  </div>
                </CardContent>
              </Card>

              <Card className={quietCard}>
                <CardHeader className="p-5 pb-3">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Security</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Access control settings</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 p-5 pt-0">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-medium text-[color:var(--sa-text)]">Two-factor authentication</Label>
                      <p className="text-xs text-[color:var(--sa-text-3)]">Secure your account</p>
                    </div>
                    <Switch />
                  </div>
                  <Button variant="outline" className="h-9 w-full text-sm font-medium shadow-none">
                    <Shield className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Manage access logs
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="certification" className="mt-0">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[
              { id: 'logo_url', label: 'School logo', required: true, description: 'Appears on headers and website' },
              { id: 'signature_url', label: 'Headteacher signature', required: true, description: 'Official digitized signature' },
              { id: 'seal_url', label: 'Official school seal', required: false, description: 'Used for report card authenticity' },
              { id: 'coat_of_arms_url', label: 'Coat of arms logo', required: false, description: 'Appears on top right of report card' }
            ].map((asset) => (
              <Card key={asset.id} className={quietCard}>
                <CardHeader className="p-5 pb-3">
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">
                    {asset.label} {asset.required && requiredStar}
                  </CardTitle>
                  <CardDescription className="text-xs text-[color:var(--sa-text-3)]">{asset.description}</CardDescription>
                </CardHeader>
                <CardContent className="p-5 pt-0">
                  <div className="flex flex-col items-center gap-3">
                    <div className="relative group flex h-32 w-full items-center justify-center rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                      {(formData as any)[asset.id] ? (
                        <img
                          src={(formData as any)[asset.id]}
                          alt={asset.label}
                          className="max-h-full max-w-full object-contain p-2"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1.5 text-[color:var(--sa-text-3)]">
                          <Building2 className="h-5 w-5" strokeWidth={1.5} />
                          <span className="text-xs">No image</span>
                        </div>
                      )}

                      <div className="sa-ease absolute inset-0 flex items-center justify-center rounded-lg bg-[color:var(--sa-page)]/80 opacity-0 group-hover:opacity-100">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-8 text-xs font-medium"
                          onClick={() => document.getElementById(`upload-${asset.id}`)?.click()}
                        >
                          Change image
                        </Button>
                      </div>
                    </div>

                    <input
                      type="file"
                      id={`upload-${asset.id}`}
                      className="hidden"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;

                        setIsSaving(true);
                        try {
                          const schoolId = school?.id;
                          if (!schoolId) {
                            throw new Error("School details are not loaded yet. Please wait and try again.");
                          }

                          // Process file (convert to WebP and validate <= 5MB)
                          const processedFile = await processSchoolAsset(file);

                          const filePath = `${schoolId}/${asset.id}-${Date.now()}.webp`;

                          const { data, error } = await supabase.storage
                            .from('school-assets')
                            .upload(filePath, processedFile, {
                              cacheControl: '31536000, immutable',
                              upsert: true
                            });

                          if (error) throw error;

                          const { data: { publicUrl } } = supabase.storage
                            .from('school-assets')
                            .getPublicUrl(data.path);

                          setFormData(prev => ({ ...prev, [asset.id]: publicUrl }));
                          toast({ title: "Success", description: `${asset.label} uploaded temporarily. Save changes to finalise.` });
                        } catch (err: any) {
                          toast({ title: "Upload error", description: err.message, variant: "destructive" });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                    />

                    {(formData as any)[asset.id] && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs font-medium text-[color:var(--sa-negative)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                        onClick={() => setFormData(prev => ({ ...prev, [asset.id]: '' }))}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}


          </div>
        </TabsContent>

        <TabsContent value="admins" className="mt-0">
          <AdminManagement />
        </TabsContent>

        <TabsContent value="calendar" className="mt-0">
          <Card className={quietCard}>
            <CardHeader className="p-5 pb-4 sm:p-6 sm:pb-4">
              <CardTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                <Calendar className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                Ministry school calendar (2026 to 2030)
              </CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                Official calendar issued by the Ministry of Education. Use this timeline to track term openings, closures and holidays.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8 p-5 sm:p-6">
              {/* Terms Timeline */}
              <div className="space-y-4">
                <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">Official term timelines</h3>
                {ministryCalendar.filter(item => item.type === 'Term').length === 0 ? (
                  <div className="py-6 text-center text-sm text-[color:var(--sa-text-3)]">No calendar terms seeded yet.</div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {ministryCalendar
                      .filter(item => item.type === 'Term')
                      .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
                      .map((term, idx) => {
                        const isCurrent = 
                          new Date(term.start_date).getTime() <= new Date().getTime() &&
                          new Date(term.end_date).getTime() >= new Date().getTime();

                        return (
                          <div 
                            key={term.id || idx} 
                            className={cn(
                              "rounded-xl border border-[color:var(--sa-hairline)] p-4",
                              isCurrent ? "bg-[color:var(--sa-card)]" : "bg-[color:var(--sa-raised)]"
                            )}
                          >
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <span className="text-sm font-medium text-[color:var(--sa-text)]">{term.name} ({term.year})</span>
                              {isCurrent && (
                                <span className="text-xs font-medium text-[color:var(--sa-accent-text)]">Current term</span>
                              )}
                            </div>
                            <div className="space-y-2 text-xs">
                              <div className="flex justify-between gap-2">
                                <span className="text-[color:var(--sa-text-3)]">Opens</span>
                                <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                                  {new Date(term.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[color:var(--sa-text-3)]">Closes</span>
                                <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                                  {new Date(term.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </span>
                              </div>
                              {term.midterm_begin && (
                                <div className="mt-2 border-t border-[color:var(--sa-hairline)] pt-2">
                                  <span className="text-xs font-medium text-[color:var(--sa-accent-text)]">Mid-term break</span>
                                  <div className="mt-1 flex justify-between gap-2">
                                    <span className="text-[color:var(--sa-text-3)]">Starts</span>
                                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                                      {new Date(term.midterm_begin).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex justify-between gap-2">
                                    <span className="text-[color:var(--sa-text-3)]">Ends</span>
                                    <span className="font-medium tabular-nums text-[color:var(--sa-text)]">
                                      {new Date(term.midterm_end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Public Holidays */}
              <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-6">
                <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">National public holidays</h3>
                {ministryCalendar.filter(item => item.type === 'Holiday').length === 0 ? (
                  <div className="py-6 text-center text-sm text-[color:var(--sa-text-3)]">No public holidays seeded yet.</div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                    {ministryCalendar
                      .filter(item => item.type === 'Holiday')
                      .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
                      .map((holiday, idx) => (
                        <div key={holiday.id || idx} className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                          <p className="truncate text-sm font-medium text-[color:var(--sa-text)]">{holiday.name}</p>
                          <p className="mt-1 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                            {new Date(holiday.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
