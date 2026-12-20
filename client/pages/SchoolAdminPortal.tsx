import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  GraduationCap,
  Building2,
  Calendar,
  Settings,
  CreditCard,
  PieChart,
  Globe,
  Utensils,
  ShieldAlert,
  Receipt,
  Mail,
  Phone,
  Save,
  Store,
  CalendarDays,
  Loader2,
  Clock,
  Share2,
  CheckCircle,
  MessageSquare
} from 'lucide-react';
import TuckshopManagement from '@/components/school-admin/TuckshopManagement';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import SchoolDashboard from '@/components/school-admin/SchoolDashboard';
import StudentManagement from '@/components/school-admin/StudentManagement';
import TeacherManagement from '@/components/school-admin/TeacherManagement';
import AcademicManagement from '@/components/school-admin/AcademicManagement';
import GradebookView from '@/components/school-admin/GradebookView';
import FinanceManagement from '@/components/school-admin/FinanceManagement';
import SchoolFeesManagement from '@/components/school-admin/SchoolFeesManagement';
import ReportsManagement from '@/components/school-admin/ReportsManagement';
import CalendarManagement from '@/components/school-admin/CalendarManagement';
import SchoolSettings from '@/components/school-admin/SchoolSettings';
import WebsiteManagement from '@/components/school-admin/WebsiteManagement';
import FeedingProgramManagement from '@/components/school-admin/FeedingProgramManagement';
import ApplicationsView from '@/components/school-admin/ApplicationsView';
import { GradeAnomalies } from '@/components/school-admin/GradeAnomalies';
import SchoolAdminNavbar from '@/components/school-admin/SchoolAdminNavbar';
import AccommodationManagement from '@/components/school-admin/AccommodationManagement';
import { syncFetch } from '@/lib/syncService';
import LicenseAccessDenied from '@/components/common/LicenseAccessDenied';
import { useToast } from "@/components/ui/use-toast";
import OnboardingTutorial from '@/components/school-admin/OnboardingTutorial';
import { cn } from '@/lib/utils';
import { isOnSubdomain } from '@/lib/subdomain';
import { markSettingsCompletionPopupEligibleInOneMinute } from '@/lib/settingsCompletionPrompt';
import { getProfileSchoolId, schoolCacheKey } from '@/lib/schoolScope';
import SubscriptionReminder from '@/components/common/SubscriptionReminder';
import SetupReminder from '@/components/common/SetupReminder';
import {
  SUBSCRIPTION_EXTENSION_MS,
  extendSubscriptionReminder,
  formatExtensionAvailableDate,
  getSubscriptionReminderExtensionState,
} from '@/lib/subscriptionReminder';
import { isPromotionReminderSeason } from '@shared/promotion-season';
import {
  clearReminderSnooze,
  getReminderDismissLabel,
  getReminderSnoozeState,
  recordReminderDismissal,
} from '@/lib/seasonalReminder';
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


// Mock data for School Admin Portal
const adminData = {
  id: "",
  firstName: "",
  lastName: "",
  email: "",
  role: "",
  profileImage: ""
};

export default function SchoolAdminPortal() {
  const navigate = useNavigate();
  const location = useLocation();
  
  // Derive active tab from pathname (e.g., /school-admin/students -> students)
  const activeTab = location.pathname === '/school-admin' || location.pathname === '/school-admin/' || location.pathname === '/' || location.pathname === ''
    ? "dashboard" 
    : location.pathname.split('/').pop() || "dashboard";

  const portalBase = isOnSubdomain() ? '' : '/school-admin';

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [isLoadingLicense, setIsLoadingLicense] = useState(true);
  const [userRole, setUserRole] = useState<string>("");
  const [userId, setUserId] = useState<string>("");
  const [showTutorial, setShowTutorial] = useState(false);
  const [showSubscriptionReminder, setShowSubscriptionReminder] = useState(false);
  const [showSetupReminder, setShowSetupReminder] = useState(false);
  const [showPromotionReminder, setShowPromotionReminder] = useState(false);
  const [promotionReminderInfo, setPromotionReminderInfo] = useState<{
    unmovedCount: number;
    targetAcademicYear: string;
    unmovedByClass: Array<{ className: string; count: number }>;
  } | null>(null);
  const [showGraduationReminder, setShowGraduationReminder] = useState(false);
  const [graduationReminderInfo, setGraduationReminderInfo] = useState<{
    finalGrade: string;
    targetAcademicYear: string;
    students: Array<{
      studentId: string;
      fullName: string;
      studentNumber: string | null;
      className: string;
    }>;
  } | null>(null);
  const [graduationSelectedIds, setGraduationSelectedIds] = useState<string[]>([]);
  const [isGraduationSaving, setIsGraduationSaving] = useState(false);
  const [seasonalSnoozeLabel, setSeasonalSnoozeLabel] = useState("Remind me in 5 minutes");
  const reminderTimerRef = useRef<number | null>(null);
  const loadSeasonalReminderRef = useRef<(schoolId: string) => Promise<void>>(async () => {});
  const [setupStats, setSetupStats] = useState({ classes: 0, subjects: 0, teachers: 0, students: 0, assignments: 0 });
  const [setupRewardClaimed, setSetupRewardClaimed] = useState(false);
  const [setupRewardDays, setSetupRewardDays] = useState(30);
  const [setupReminderMandatory, setSetupReminderMandatory] = useState(false);
  const [subscriptionExtensionAvailable, setSubscriptionExtensionAvailable] = useState(true);
  const [subscriptionNextExtendAt, setSubscriptionNextExtendAt] = useState<number | null>(null);
  const [schoolNameForReminder, setSchoolNameForReminder] = useState("");
  const [schoolIdForReminder, setSchoolIdForReminder] = useState("");
  const [subscriptionVariant, setSubscriptionVariant] = useState<'renew' | 'onboarding'>('renew');
  const [hasEverLicensed, setHasEverLicensed] = useState(false);
  const [schoolSettings, setSchoolSettings] = useState<any>(null);
  const [ictForm, setIctForm] = useState({ ict_name: '', ict_email: '', ict_phone: '' });
  const [isSavingIct, setIsSavingIct] = useState(false);
  const [boardingForm, setBoardingForm] = useState({ boarding_status: '', gender_composition: '' });
  const [isSavingBoarding, setIsSavingBoarding] = useState(false);
  const { toast } = useToast();


  // Listen for hash changes to support direct linking to tabs
  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash === '#data-audit') {
        navigate(`${portalBase}/data-audit`);
      }
    };
    
    // Check initial hash
    handleHashChange();
    
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const subscriptionReopenTimerRef = useRef<number | null>(null);
  const scheduleSubscriptionReopenRef = useRef<(delayMs: number, schoolId: string) => void>(() => {});

  const clearSubscriptionReopenTimer = useCallback(() => {
    if (subscriptionReopenTimerRef.current !== null) {
      window.clearTimeout(subscriptionReopenTimerRef.current);
      subscriptionReopenTimerRef.current = null;
    }
  }, []);

  const scheduleSubscriptionReopen = useCallback((delayMs: number, schoolId: string) => {
    clearSubscriptionReopenTimer();
    subscriptionReopenTimerRef.current = window.setTimeout(() => {
      subscriptionReopenTimerRef.current = null;
      const state = getSubscriptionReminderExtensionState(schoolId);
      if (state.hidden) {
        scheduleSubscriptionReopenRef.current(state.msHiddenRemaining, schoolId);
        return;
      }
      setSubscriptionExtensionAvailable(state.canExtend);
      setSubscriptionNextExtendAt(state.nextExtendAt);
      setShowSubscriptionReminder(true);
    }, Math.max(1000, delayMs));
  }, [clearSubscriptionReopenTimer]);

  useEffect(() => {
    scheduleSubscriptionReopenRef.current = scheduleSubscriptionReopen;
  }, [scheduleSubscriptionReopen]);

  useEffect(() => {
    return () => clearSubscriptionReopenTimer();
  }, [clearSubscriptionReopenTimer]);

  // Check license and pre-fetch critical data for offline use
  useEffect(() => {
    const initializePortal = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        // Fetch user profile info
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, secondary_role, has_completed_onboarding, school_id')
          .eq('id', session.user.id)
          .single();
          
        if (profile) {
          setUserRole(profile.role);
          setUserId(session.user.id);
          // Only show tutorial for school admins who haven't completed it
          if (profile.role === 'school_admin' && !profile.has_completed_onboarding) {
            setShowTutorial(true);
          }

          // Check for subscription reminder and setup completion status if user is a school admin
          const isAdmin = profile.role === 'school_admin' || profile.secondary_role === 'school_admin';
          if (isAdmin && profile.school_id) {
            const schoolId = profile.school_id;
            setSchoolIdForReminder(schoolId);
            
            // 1. Fetch school details (registration date, name, category, setup_reward_claimed, setup_reward_days_applied)
            const { data: school } = await supabase
              .from('schools')
              .select('created_at, name, category, setup_reward_claimed, setup_reward_days_applied')
              .eq('id', schoolId)
              .single();
              
            if (school) {
              setSchoolNameForReminder(school.name);
              setSetupRewardClaimed(!!school.setup_reward_claimed);

              const { data: rewardSetting } = await supabase
                .from('system_settings')
                .select('value')
                .eq('key', 'setup_completion_reward_days')
                .maybeSingle();
              const rewardDays = parseInt(rewardSetting?.value || '30') || 30;
              setSetupRewardDays(rewardDays);

              const regDate = new Date(school.created_at);
              const daysSinceReg = (Date.now() - regDate.getTime()) / (1000 * 60 * 60 * 24);
              const setupDaysApplied = school.setup_reward_days_applied || 0;
              const trialPeriod = 30 + setupDaysApplied;
              
              // A. Fetch license status if registration is older than trialPeriod.
              // Use the service-role endpoint because RLS on school_licenses only
              // exposes rows to primary school admins; a client query can wrongly
              // report "no license" and show the trial modal for licensed schools.
              let hasLicense = false;
              let hasEverHadLicense = false;
              if (daysSinceReg > trialPeriod) {
                try {
                  const licenseRes = await fetch('/api/school/license-status', {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                  });
                  if (licenseRes.ok) {
                    const licenseStatus = await licenseRes.json();
                    hasLicense = !!licenseStatus.hasValidLicense;
                    hasEverHadLicense = !!licenseStatus.hasAnyLicense;
                    setHasEverLicensed(hasEverHadLicense);
                  }
                } catch (licenseErr) {
                  console.error('Failed to load license status', licenseErr);
                }
              }

              // B. Fetch setup completion counts
              const { data: classesData } = await supabase
                .from('classes')
                .select('id')
                .eq('school_id', schoolId);
              const classesCount = classesData?.length || 0;
              const classIds = classesData?.map((c: any) => c.id) || [];

              const { data: subjectsData } = await supabase
                .from('subjects')
                .select('id')
                .eq('school_id', schoolId);
              const subjectsCount = subjectsData?.length || 0;

              let allocationsCount = 0;
              if (classIds.length > 0) {
                const { data: allocationsData } = await supabase
                  .from('class_subjects')
                  .select('id')
                  .in('class_id', classIds);
                allocationsCount = allocationsData?.length || 0;
              }

              const { count: teachersCount } = await supabase
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('school_id', schoolId)
                .eq('role', 'teacher')
                .or('employment_status.neq.Terminated,employment_status.is.null');

              const { count: studentsCount } = await supabase
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('school_id', schoolId)
                .eq('role', 'student');

              setSetupStats({
                classes: classesCount,
                subjects: subjectsCount || 0,
                teachers: teachersCount || 0,
                students: studentsCount || 0,
                assignments: allocationsCount
              });

              // Calculate if setup is complete
              const isSetupComplete = classesCount >= 5 && (subjectsCount || 0) >= 5 && allocationsCount >= 10;
              // Set mandatory flag if registered > 5 days and setup is incomplete
              setSetupReminderMandatory(daysSinceReg > 5 && !isSetupComplete);

              // C. Determine reminder to show (prioritize license if expired/needs renewal)
              let showingLicenseReminder = false;
              if (daysSinceReg > trialPeriod && !hasLicense) {
                // Determine variant based on school size & category
                const isPrivate = school.category?.toLowerCase().includes('private');
                let isOnboarded = isPrivate;

                if (!isPrivate) {
                  // Count teachers and students in parallel
                  const [teacherRes, studentRes] = await Promise.all([
                    supabase
                      .from('profiles')
                      .select('id', { count: 'exact', head: true })
                      .eq('school_id', schoolId)
                      .eq('role', 'teacher')
                      .or('employment_status.neq.Terminated,employment_status.is.null'),
                    supabase
                      .from('profiles')
                      .select('id', { count: 'exact', head: true })
                      .eq('school_id', schoolId)
                      .eq('role', 'student')
                  ]);
                  const teacherCount = teacherRes.count || 0;
                  const studentCount = studentRes.count || 0;
                  isOnboarded = teacherCount > 20 && studentCount > 500;
                }

                setSubscriptionVariant(hasEverHadLicense || isOnboarded ? 'renew' : 'onboarding');

                // The payment reminder cannot be dismissed indefinitely. A school
                // can extend it by 30 minutes once every 30 days.
                const extensionState = getSubscriptionReminderExtensionState(schoolId);
                setSubscriptionExtensionAvailable(extensionState.canExtend);
                setSubscriptionNextExtendAt(extensionState.nextExtendAt);
                if (extensionState.hidden) {
                  scheduleSubscriptionReopen(extensionState.msHiddenRemaining, schoolId);
                } else {
                  setShowSubscriptionReminder(true);
                }
                showingLicenseReminder = true;
              }

              // Show setup completion reminder if subscription reminder isn't active AND no valid license
              if (!showingLicenseReminder && !hasLicense) {
                const isSetupIncomplete = classesCount < 5 || (subjectsCount || 0) < 5 || allocationsCount < 10;
                if (isSetupIncomplete) {
                  const setupDismissedUntil = localStorage.getItem(`school_setup_reminder_dismissed_until_${schoolId}`);
                  if (!setupDismissedUntil || Date.now() > parseInt(setupDismissedUntil)) {
                    setShowSetupReminder(true);
                  }
                }
              }
            }
          }
        }


        const headers = { Authorization: `Bearer ${session.access_token}` };

        // 1. License Check
        try {
          await syncFetch('/api/school/dashboard', {
            headers,
            forceSync: true
          });
        } catch (err: any) {
          setLicenseError(err.message || "Your school license has expired or is invalid.");
        }

        const profileSchoolId = profile?.school_id ?? (await getProfileSchoolId());

        // 2. Pre-fetch School Settings (Foundation for all other data)
        const settings = await syncFetch('/api/school/settings', { 
          headers, 
          cacheKey: schoolCacheKey('school-settings', profileSchoolId),
        });
        setSchoolSettings(settings);
        const schoolId = profileSchoolId ?? settings?.id ?? null;

        // 3. If settings available, pre-fetch current term finance data
        if (settings) {
          const term = settings.current_term || 'Term 1';
          const year = settings.academic_year || new Date().getFullYear().toString();
          
          console.log(`[Offline] Pre-fetching Finance data for ${term} ${year}...`);
          
          syncFetch(`/api/school/finance?term=${term}&academic_year=${year}`, { 
            headers, 
            cacheKey: `school-finance-transactions-${term}-${year}` 
          }).catch(() => {});
          
          syncFetch(`/api/school/finance/stats?term=${term}&academic_year=${year}`, { 
            headers, 
            cacheKey: `school-finance-stats-${term}-${year}` 
          }).catch(() => {});
        }

        // 4. Pre-fetch Teachers & Subjects for Offline Management
        console.log('[Offline] Pre-fetching Management Data...');
        syncFetch('/api/school/teachers', { headers, cacheKey: 'school-teachers-list' }).catch(() => {});
        syncFetch('/api/school/subjects', { headers, cacheKey: 'school-subjects-list' }).catch(() => {});
        syncFetch('/api/school/students', { headers, cacheKey: 'school-students-list' }).catch(() => {});
        syncFetch('/api/school/classes', { headers, cacheKey: 'school-classes-list' }).catch(() => {});
        syncFetch('/api/school/calendar', { headers, cacheKey: 'school-calendar-events' }).catch(() => {});
        syncFetch('/api/school/grading-scales', { headers, cacheKey: schoolCacheKey('school-grading-scales', schoolId) }).catch(() => {});

      } catch (error) {
        console.error("Portal initialization failed:", error);
      } finally {
        setIsLoadingLicense(false);
      }
    };

    initializePortal();
  }, [refreshTrigger]);

  const clearReminderTimer = useCallback(() => {
    if (reminderTimerRef.current !== null) {
      window.clearTimeout(reminderTimerRef.current);
      reminderTimerRef.current = null;
    }
  }, []);

  const scheduleReminderCheck = useCallback((delayMs: number, schoolId: string) => {
    clearReminderTimer();
    const safeDelay = Math.max(1000, Math.min(delayMs + 500, 24 * 60 * 60 * 1000 + 60_000));
    reminderTimerRef.current = window.setTimeout(() => {
      void loadSeasonalReminderRef.current(schoolId);
    }, safeDelay);
  }, [clearReminderTimer]);

  const loadSeasonalReminderForSchool = useCallback(async (schoolId: string) => {
    if (!schoolId || !isPromotionReminderSeason()) {
      setShowPromotionReminder(false);
      setShowGraduationReminder(false);
      return;
    }

    const snooze = getReminderSnoozeState(schoolId);
    setSeasonalSnoozeLabel(getReminderDismissLabel(schoolId));
    if (snooze.snoozed) {
      scheduleReminderCheck(snooze.msRemaining, schoolId);
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const [candidatesRes, summary] = await Promise.all([
        syncFetch('/api/school/promotions/graduation-candidates', { headers, forceSync: true }).catch(() => null),
        syncFetch('/api/school/promotions/unmoved-summary', { headers, forceSync: true }).catch(() => null),
      ]);

      const candidates = candidatesRes?.students || [];
      if (candidates.length > 0 && candidatesRes?.inSeason) {
        setGraduationReminderInfo({
          finalGrade: candidatesRes.finalGrade || 'Grade 12',
          targetAcademicYear: candidatesRes.targetAcademicYear || '',
          students: candidates,
        });
        setGraduationSelectedIds(candidates.map((s: any) => s.studentId));
        setPromotionReminderInfo(null);
        setShowPromotionReminder(false);
        setShowGraduationReminder(true);
      } else if (summary?.inSeason && (summary.unmovedCount || 0) > 0) {
        setPromotionReminderInfo({
          unmovedCount: summary.unmovedCount,
          targetAcademicYear: summary.targetAcademicYear,
          unmovedByClass: summary.unmovedByClass || [],
        });
        setGraduationReminderInfo(null);
        setGraduationSelectedIds([]);
        setShowGraduationReminder(false);
        setShowPromotionReminder(true);
      } else {
        clearReminderTimer();
        clearReminderSnooze(schoolId);
        setShowGraduationReminder(false);
        setShowPromotionReminder(false);
        setGraduationReminderInfo(null);
        setPromotionReminderInfo(null);
      }
    } catch (err) {
      console.warn('Failed to load seasonal reminder:', err);
    }
  }, [clearReminderTimer, scheduleReminderCheck]);

  useEffect(() => {
    loadSeasonalReminderRef.current = loadSeasonalReminderForSchool;
  }, [loadSeasonalReminderForSchool]);

  useEffect(() => {
    return () => clearReminderTimer();
  }, [clearReminderTimer]);

  useEffect(() => {
    if (!schoolIdForReminder) return;
    void loadSeasonalReminderForSchool(schoolIdForReminder);
  }, [location.pathname, schoolIdForReminder, loadSeasonalReminderForSchool]);

  const isIctMissing = userRole === 'school_admin' && schoolSettings && (
    !schoolSettings.ict_name?.trim() ||
    !schoolSettings.ict_email?.trim() ||
    !schoolSettings.ict_phone?.trim()
  );

  const isBoardingMissing = userRole === 'school_admin' && schoolSettings && (
    !schoolSettings.boarding_status ||
    !schoolSettings.gender_composition
  );

  useEffect(() => {
    if (schoolSettings) {
      setIctForm({
        ict_name: schoolSettings.ict_name || '',
        ict_email: schoolSettings.ict_email || '',
        ict_phone: schoolSettings.ict_phone || '',
      });
      setBoardingForm({
        boarding_status: schoolSettings.boarding_status || '',
        gender_composition: schoolSettings.gender_composition || '',
      });
    }
  }, [schoolSettings]);

  const handleIctInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setIctForm(prev => ({ ...prev, [name]: value }));
  };

  const handleSaveIct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ictForm.ict_name.trim() || !ictForm.ict_email.trim() || !ictForm.ict_phone.trim()) {
      toast({
        title: "Required fields missing",
        description: "Please enter the full name, email, and phone number for your ICT support contact.",
        variant: "destructive",
      });
      return;
    }

    setIsSavingIct(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const updatedSchool = await syncFetch('/api/school/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          ...schoolSettings,
          ...ictForm,
          exam_types: ['Mid Term', 'End of Term'],
        }),
      });

      if (updatedSchool.offline) {
        toast({
          title: "Offline Mode",
          description: "ICT contact details queued and will sync when online.",
        });
      } else {
        setSchoolSettings(updatedSchool);
        markSettingsCompletionPopupEligibleInOneMinute();
        toast({
          title: "Contact saved",
          description: "ICT support details saved. You can now use all platform features.",
        });
      }
    } catch (error: any) {
      console.error('Error saving ICT details:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to save ICT contact details.",
        variant: "destructive",
      });
    } finally {
      setIsSavingIct(false);
    }
  };

  const handleSaveBoarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!boardingForm.boarding_status || !boardingForm.gender_composition) {
      toast({
        title: "Required fields missing",
        description: "Please select both Boarding Status and Gender Composition.",
        variant: "destructive",
      });
      return;
    }

    setIsSavingBoarding(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const updatedSchool = await syncFetch('/api/school/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          ...schoolSettings,
          ...boardingForm,
        }),
      });

      if (updatedSchool.offline) {
        toast({
          title: "Offline Mode",
          description: "Boarding configuration queued and will sync when online.",
        });
      } else {
        setSchoolSettings(updatedSchool);
        toast({
          title: "Configuration saved",
          description: "Boarding configuration saved. Refreshing the portal...",
        });
        setTimeout(() => {
          window.location.reload();
        }, 2000);
      }
    } catch (error: any) {
      console.error('Error saving boarding details:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to save boarding details.",
        variant: "destructive",
      });
    } finally {
      setIsSavingBoarding(false);
    }
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      navigate('/login');
    } catch (error) {
      console.error('Error logging out:', error);
      navigate('/login');
    }
  };

  const handleExtendSubscriptionReminder = () => {
    if (!schoolIdForReminder) return;
    const result = extendSubscriptionReminder(schoolIdForReminder);
    if (!result.extended) {
      const state = getSubscriptionReminderExtensionState(schoolIdForReminder);
      setSubscriptionExtensionAvailable(state.canExtend);
      setSubscriptionNextExtendAt(state.nextExtendAt);
      toast({
        title: "Extension unavailable",
        description: `Extensions can be used once every 30 days. Available again on ${formatExtensionAvailableDate(state.nextExtendAt)}.`,
      });
      return;
    }
    setSubscriptionExtensionAvailable(false);
    setSubscriptionNextExtendAt(result.nextExtendAt);
    setShowSubscriptionReminder(false);
    scheduleSubscriptionReopen(SUBSCRIPTION_EXTENSION_MS, schoolIdForReminder);
    toast({
      title: "Reminder extended for 30 minutes",
      description: `You can extend it again on ${formatExtensionAvailableDate(result.nextExtendAt)}.`,
    });
  };

  const handleSnoozeSetupReminder = () => {
    if (schoolIdForReminder) {
      const snoozeUntil = Date.now() + 1 * 24 * 60 * 60 * 1000; // 1 day
      localStorage.setItem(`school_setup_reminder_dismissed_until_${schoolIdForReminder}`, snoozeUntil.toString());
    }
    setShowSetupReminder(false);
  };

  const handleCloseSetupReminder = () => {
    setShowSetupReminder(false);
  };

  const handleSeasonalReminderDismiss = () => {
    setShowPromotionReminder(false);
    setShowGraduationReminder(false);
    if (schoolIdForReminder) {
      const { durationMs } = recordReminderDismissal(schoolIdForReminder);
      setSeasonalSnoozeLabel(getReminderDismissLabel(schoolIdForReminder));
      scheduleReminderCheck(durationMs, schoolIdForReminder);
    }
  };

  const toggleGraduationStudent = (studentId: string) => {
    setGraduationSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleAllGraduationStudents = () => {
    if (!graduationReminderInfo) return;
    setGraduationSelectedIds((prev) =>
      prev.length === graduationReminderInfo.students.length
        ? []
        : graduationReminderInfo.students.map((s) => s.studentId)
    );
  };

  const handleBulkGraduate = async () => {
    if (!graduationReminderInfo || graduationSelectedIds.length === 0) return;
    setIsGraduationSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const selected = new Set(graduationSelectedIds);
      const promotions = graduationReminderInfo.students
        .filter((s) => selected.has(s.studentId))
        .map((s) => ({ studentId: s.studentId, action: 'promote', targetClassId: null }));
      const targetAcademicYear =
        graduationReminderInfo.targetAcademicYear ||
        schoolSettings?.academic_year ||
        new Date().getFullYear().toString();

      const result = await syncFetch('/api/school/promotions/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ targetAcademicYear, promotions }),
      });

      if (result?.offline) {
        toast({ title: 'Offline Mode', description: 'Graduation updates queued for sync.' });
      } else {
        toast({
          title: 'Students marked as graduated',
          description: result?.message || `${promotions.length} students marked as Alumni.`,
        });
      }
      clearReminderTimer();
      setShowGraduationReminder(false);
      setGraduationReminderInfo(null);
      setGraduationSelectedIds([]);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err.message || 'Failed to mark students as graduated',
        variant: 'destructive',
      });
    } finally {
      setIsGraduationSaving(false);
    }
  };

  const handleClaimReward = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch('/api/school/setup/claim-reward', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
      });

      if (result.offline) {
        toast({
          title: "Offline Mode",
          description: "Reward claim queued and will process when online.",
        });
      } else {
        setSetupRewardClaimed(true);
        setShowSetupReminder(false);
        toast({
          title: "Reward Claimed!",
          description: result.message || `Successfully claimed ${setupRewardDays} free days!`,
        });
        setRefreshTrigger(prev => prev + 1);
      }
    } catch (error: any) {
      console.error('Error claiming setup reward:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to claim setup reward.",
        variant: "destructive",
      });
    }
  };

  const sidebarGroups = [
    {
      label: "Overview",
      items: [
        { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["school_admin", "bursar", "registrar", "exam_officer", "academic_auditor", "accounts", "content_manager"] },
        { id: "calendar", label: "Calendar", icon: Calendar, roles: ["school_admin", "registrar"] },
        { id: "ministry-calendar", label: "Ministry Calendar", icon: CalendarDays, roles: ["school_admin", "bursar", "registrar", "exam_officer", "academic_auditor", "accounts", "content_manager"] },
      ]
    },
    {
      label: "Management",
      items: [
        { id: "applications", label: "Applications", icon: UserPlus, roles: ["school_admin", "registrar", "academic_auditor"] },
        { id: "students", label: "Students", icon: Users, roles: ["school_admin", "registrar", "academic_auditor"] },
        { id: "teachers", label: "Teachers", icon: GraduationCap, roles: ["school_admin", "registrar", "academic_auditor"] },
        { id: "leaves", label: "Leave Requests", icon: Clock, roles: ["school_admin", "registrar", "academic_auditor"] },
      ]
    },
    {
      label: "Academic",
      items: [
        { id: "academics", label: "Academics & Results", icon: Building2, roles: ["school_admin", "registrar", "exam_officer", "academic_auditor"] },
        { id: "gradebook", label: "Gradebook", icon: GraduationCap, roles: ["school_admin", "teacher", "exam_officer"] },
        { id: "reports", label: "Academic performance", icon: PieChart, roles: ["school_admin", "academic_auditor"] },
        { id: "data-audit", label: "Data Audit", icon: ShieldAlert, roles: ["school_admin", "exam_officer", "academic_auditor"] },
      ]
    },
    {
      label: "Operations",
      items: [
        { id: "finance", label: "Finance (Ledger)", icon: CreditCard, roles: ["school_admin", "bursar", "accounts", "academic_auditor"] },
        { id: "fees", label: "School Fees", icon: Receipt, roles: ["school_admin", "bursar", "accounts"] },
        { id: "feeding_program", label: "Feeding Program", icon: Utensils, roles: ["school_admin", "bursar", "content_manager"] },
        ...(schoolSettings && schoolSettings.enable_tuckshop !== false ? [
          { id: "tuckshop", label: "Tuckshop", icon: Store, roles: ["school_admin", "bursar", "accounts"] }
        ] : []),
        ...(schoolSettings && (schoolSettings.boarding_status === 'Boarding' || schoolSettings.boarding_status === 'Both') ? [
          { id: "accommodation", label: "Accommodation", icon: Building2, roles: ["school_admin"] }
        ] : []),
        { id: "website", label: "Website", icon: Globe, roles: ["school_admin", "content_manager"] },
      ]
    },
    {
      label: "System",
      items: [
        { id: "settings", label: "Settings", icon: Settings, roles: ["school_admin"] }
      ]
    }
  ];

  const filteredSidebarGroups = sidebarGroups.map(group => ({
    ...group,
    items: group.items.filter(item => !item.roles || item.roles.includes(userRole))
  })).filter(group => group.items.length > 0);

  if (isLoadingLicense) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (licenseError) {
    return <LicenseAccessDenied message={licenseError} />;
  }

  return (
    <div className="school-admin min-h-screen">
      <SchoolAdminNavbar
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={setIsSidebarOpen}
        activeTab={activeTab}
        setActiveTab={(tab) => navigate(`${portalBase}/${tab}`)}
        onSelectStudent={setSelectedStudentId}
        onSelectTeacher={setSelectedTeacherId}
        onLogout={handleLogout}
      />

      <div className="flex">
        {/* Sidebar */}
        <aside className={cn(
          "fixed lg:sticky top-0 lg:top-16 inset-y-0 lg:inset-y-auto left-0 z-40 w-64 shrink-0 bg-[color:var(--sa-sidebar)] border-r border-[color:var(--sa-hairline)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:h-[calc(100vh-64px)]",
          isSidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}>
          <div className="flex flex-col h-full pt-16 lg:pt-0">
            <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700">
              {filteredSidebarGroups.map((group) => (
                <div key={group.label}>
                  <h3 className="px-3 mb-2 text-xs font-medium text-[color:var(--sa-text-3)]">
                    {group.label}
                  </h3>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <Button
                          key={item.id}
                          id={`sidebar-${item.id}`}
                          variant="ghost"
                          className={cn(
                            "w-full justify-start gap-2 h-9 px-3 rounded-lg sa-ease",
                            isActive
                              ? "sa-active-row text-[color:var(--sa-text)] hover:bg-[color:var(--sa-raised)]"
                              : "text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
                          )}
                          onClick={() => {
                            navigate(`${portalBase}/${item.id}`);
                            setIsSidebarOpen(false);
                          }}
                        >
                          <Icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              isActive ? "text-[color:var(--sa-accent-text)]" : "text-[color:var(--sa-text-3)]"
                            )}
                            strokeWidth={1.5}
                          />
                          <span className="text-sm font-medium">{item.label}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
            <div className="p-3 border-t border-[color:var(--sa-hairline)]">
              <Button
                size="sm"
                variant="outline"
                className="w-full h-9 justify-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-xs font-medium text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-card)] hover:text-[color:var(--sa-text)] sa-ease"
                onClick={() => window.open('https://wa.me/260570260374', '_blank')}
              >
                <MessageSquare className="h-4 w-4" strokeWidth={1.5} />
                Report a problem
              </Button>
            </div>
          </div>
        </aside>

        {/* Overlay for mobile */}
        {isSidebarOpen && (
          <div
            className="fixed inset-0 bg-black/40 z-30 lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 lg:overflow-y-auto lg:h-[calc(100vh-64px)] pb-24 lg:pb-8">
          <Routes>
            <Route index element={<Navigate to="dashboard" replace />} />
            
            <Route path="dashboard" element={
              <div className="space-y-6">
                <SchoolDashboard onRelaunchTutorial={() => setShowTutorial(true)} />
              </div>
            } />

            <Route path="applications" element={
              <div className="space-y-6">
                <ApplicationsView />
              </div>
            } />

            <Route path="students" element={
              <div className="space-y-6">
                <StudentManagement 
                  initialViewId={selectedStudentId} 
                  onClearViewId={() => setSelectedStudentId(null)} 
                />
              </div>
            } />

            <Route path="teachers" element={
              <div className="space-y-6">
                <TeacherManagement 
                  initialViewId={selectedTeacherId} 
                  onClearViewId={() => setSelectedTeacherId(null)} 
                />
              </div>
            } />

            <Route path="academics" element={
              <div className="space-y-6">
                <AcademicManagement />
              </div>
            } />

            <Route path="gradebook" element={
              <div className="space-y-6">
                <GradebookView />
              </div>
            } />

            <Route path="finance" element={
              <div className="space-y-6">
                <FinanceManagement />
              </div>
            } />

            <Route path="fees" element={
              <div className="space-y-6">
                <SchoolFeesManagement />
              </div>
            } />

            <Route path="reports" element={
              <div className="space-y-6">
                <ReportsManagement />
              </div>
            } />

            <Route path="website" element={
              <div className="space-y-6">
                <WebsiteManagement />
              </div>
            } />

            <Route path="feeding_program" element={
              <div className="space-y-6">
                <FeedingProgramManagement />
              </div>
            } />

            {schoolSettings && schoolSettings.enable_tuckshop !== false && (
              <Route path="tuckshop" element={
                <div className="space-y-6">
                  <TuckshopManagement />
                </div>
              } />
            )}

            {schoolSettings && (schoolSettings.boarding_status === 'Boarding' || schoolSettings.boarding_status === 'Both') && (
              <Route path="accommodation" element={
                <div className="space-y-6">
                  <AccommodationManagement />
                </div>
              } />
            )}

            <Route path="calendar" element={
              <div className="space-y-6">
                <CalendarManagement />
              </div>
            } />

            <Route path="ministry-calendar" element={
              <div className="space-y-6">
                <AdminMinistryCalendar />
              </div>
            } />

            <Route path="settings" element={
              <div className="space-y-6">
                <SchoolSettings onSettingsSaved={(newSettings) => setSchoolSettings(newSettings)} />
              </div>
            } />

            <Route path="data-audit" element={
              <div className="space-y-6">
                <GradeAnomalies />
              </div>
            } />

            <Route path="leaves" element={
              <div className="space-y-6">
                <AdminLeavesManagement />
              </div>
            } />
          </Routes>
        </main>
      </div>

      {showTutorial && (
        <OnboardingTutorial 
          onComplete={() => setShowTutorial(false)}
          onStepChange={(tab) => navigate(`${portalBase}/${tab}`)}
          userId={userId}
        />
      )}

      <SubscriptionReminder
        isOpen={showSubscriptionReminder}
        schoolName={schoolNameForReminder}
        variant={subscriptionVariant}
        hadLicense={hasEverLicensed}
        setupProgress={Math.round(
          (Math.min((setupStats.classes / 5) * 100, 100) +
           Math.min((setupStats.subjects / 5) * 100, 100) +
           Math.min((setupStats.teachers / 5) * 100, 100) +
           Math.min((setupStats.students / 20) * 100, 100) +
           Math.min((setupStats.assignments / 10) * 100, 100)) / 5
        )}
        rewardDays={setupRewardDays}
        rewardClaimed={setupRewardClaimed}
        onClaimReward={handleClaimReward}
        isMandatory
        extensionAvailable={subscriptionExtensionAvailable}
        extensionNextAvailableAt={subscriptionNextExtendAt}
        onExtend={handleExtendSubscriptionReminder}
      />

      <SetupReminder
        isOpen={showSetupReminder}
        onClose={handleCloseSetupReminder}
        onSnooze={handleSnoozeSetupReminder}
        schoolName={schoolNameForReminder}
        stats={setupStats}
        onNavigateToSetup={() => {
          setShowSetupReminder(false);
          navigate(`${portalBase}/academics`);
        }}
        rewardDays={setupRewardDays}
        rewardClaimed={setupRewardClaimed}
        onClaimReward={handleClaimReward}
        onRefreshStats={() => setRefreshTrigger(prev => prev + 1)}
        isMandatory={setupReminderMandatory}
      />

      {showGraduationReminder && graduationReminderInfo && !isIctMissing && !isBoardingMissing && !showTutorial && !showSubscriptionReminder && !showSetupReminder && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) handleSeasonalReminderDismiss();
          }}
        >
          <DialogContent className="sm:max-w-[520px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <DialogHeader className="space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                <GraduationCap className="h-5 w-5 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
              </div>
              <DialogTitle className="text-center text-lg font-medium text-[color:var(--sa-text)]">
                Mark final-grade students as graduated
              </DialogTitle>
              <DialogDescription className="text-center text-sm leading-relaxed text-[color:var(--sa-text-2)]">
                <span className="font-medium text-[color:var(--sa-text)]">
                  {graduationReminderInfo.students.length} {graduationReminderInfo.finalGrade}{' '}
                  {graduationReminderInfo.students.length === 1 ? 'student has' : 'students have'} not been marked as graduated or left
                </span>
                {graduationReminderInfo.targetAcademicYear ? ` for ${graduationReminderInfo.targetAcademicYear}` : ''}.
                Select who to mark as Alumni. Deselect anyone who should stay active.
              </DialogDescription>
            </DialogHeader>
            <div className="overflow-hidden rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
              <div className="flex items-center justify-between gap-3 border-b border-[color:var(--sa-hairline)] px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[color:var(--sa-text-2)]">
                  <Checkbox
                    checked={
                      graduationReminderInfo.students.length > 0 &&
                      graduationSelectedIds.length === graduationReminderInfo.students.length
                    }
                    onCheckedChange={toggleAllGraduationStudents}
                    aria-label="Select all final-grade students"
                  />
                  Select all
                </label>
                <span className="text-xs tabular-nums text-[color:var(--sa-text-3)]">
                  {graduationSelectedIds.length} of {graduationReminderInfo.students.length} selected
                </span>
              </div>
              <div className="max-h-64 divide-y divide-[color:var(--sa-hairline)] overflow-y-auto">
                {graduationReminderInfo.students.map((student) => (
                  <label
                    key={student.studentId}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[color:var(--sa-card)]"
                  >
                    <Checkbox
                      checked={graduationSelectedIds.includes(student.studentId)}
                      onCheckedChange={() => toggleGraduationStudent(student.studentId)}
                      aria-label={`Select ${student.fullName}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[color:var(--sa-text)]">{student.fullName}</span>
                      <span className="block text-xs tabular-nums text-[color:var(--sa-text-3)]">
                        {student.studentNumber || 'No Student ID'} · {student.className}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[color:var(--sa-text-3)]">
              Marking a student as graduated only changes their status to Alumni. No records, past results or enrollments are deleted.
            </p>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                variant="outline"
                className="h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                onClick={handleSeasonalReminderDismiss}
                disabled={isGraduationSaving}
              >
                {seasonalSnoozeLabel}
              </Button>
              <Button
                className="h-9 rounded-lg bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
                onClick={handleBulkGraduate}
                disabled={isGraduationSaving || graduationSelectedIds.length === 0}
              >
                {isGraduationSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />}
                Graduate {graduationSelectedIds.length} {graduationSelectedIds.length === 1 ? 'student' : 'students'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {showPromotionReminder && promotionReminderInfo && !isIctMissing && !isBoardingMissing && !showTutorial && !showSubscriptionReminder && !showSetupReminder && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) handleSeasonalReminderDismiss();
          }}
        >
          <DialogContent className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <DialogHeader className="space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                <GraduationCap className="h-5 w-5 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
              </div>
              <DialogTitle className="text-center text-lg font-medium text-[color:var(--sa-text)]">
                Year-end class upgrades
              </DialogTitle>
              <DialogDescription className="text-center text-sm leading-relaxed text-[color:var(--sa-text-2)]">
                <span className="font-medium text-[color:var(--sa-text)]">
                  {promotionReminderInfo.unmovedCount} active {promotionReminderInfo.unmovedCount === 1 ? 'student has' : 'students have'} not been moved
                </span>{' '}
                into the {promotionReminderInfo.targetAcademicYear} academic year yet.
              </DialogDescription>
            </DialogHeader>
            {promotionReminderInfo.unmovedByClass.length > 0 && (
              <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                {promotionReminderInfo.unmovedByClass.slice(0, 12).map((item) => (
                  <div key={item.className} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-[color:var(--sa-text-2)]">{item.className}</span>
                    <span className="shrink-0 font-medium tabular-nums text-[color:var(--sa-text)]">{item.count}</span>
                  </div>
                ))}
                {promotionReminderInfo.unmovedByClass.length > 12 && (
                  <p className="pt-1 text-xs text-[color:var(--sa-text-3)]">
                    +{promotionReminderInfo.unmovedByClass.length - 12} more classes
                  </p>
                )}
              </div>
            )}
            <p className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
              Move them to the next grade level in bulk under Academics, Promotions. Students already enrolled in {promotionReminderInfo.targetAcademicYear} are skipped.
            </p>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                variant="outline"
                className="h-9 rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
                onClick={handleSeasonalReminderDismiss}
              >
                {seasonalSnoozeLabel}
              </Button>
              <Button
                className="h-9 rounded-lg bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
                onClick={() => {
                  setShowPromotionReminder(false);
                  navigate(`${portalBase}/academics?tab=promotions`);
                }}
              >
                Review students
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Mobile Bottom Navigation */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-[color:var(--sa-card)] border-t border-[color:var(--sa-hairline)] z-40 px-2 py-1.5 safe-area-bottom">
        <div className="flex justify-around items-center gap-1">
          {[
            filteredSidebarGroups.flatMap(g => g.items).find(i => i.id === 'dashboard'),
            filteredSidebarGroups.flatMap(g => g.items).find(i => i.id === 'students'),
            filteredSidebarGroups.flatMap(g => g.items).find(i => i.id === 'academics'),
            filteredSidebarGroups.flatMap(g => g.items).find(i => i.id === 'finance'),
            filteredSidebarGroups.flatMap(g => g.items).find(i => i.id === 'settings')
          ].map((item) => {
            if (!item) return null;
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(`${portalBase}/${item.id}`)}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 h-14 flex-1 rounded-lg sa-ease",
                  isActive
                    ? "sa-active-row text-[color:var(--sa-accent-text)]"
                    : "text-[color:var(--sa-text-3)] hover:bg-[color:var(--sa-raised)]"
                )}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                <span className="text-[11px] font-medium truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      {isIctMissing && (
        <Dialog open={isIctMissing}>
          <DialogContent
            className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] [&>button.absolute]:hidden"
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
          >
            <DialogHeader className="space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[color:var(--sa-raised)] border border-[color:var(--sa-hairline)]">
                <ShieldAlert className="h-5 w-5 text-amber-600" strokeWidth={1.5} />
              </div>
              <DialogTitle className="text-center text-lg font-medium text-[color:var(--sa-text)]">
                Data / ICT support required
              </DialogTitle>
              <DialogDescription className="text-center text-sm text-[color:var(--sa-text-2)] leading-relaxed">
                To continue using MUCHI, you must configure the contact details for your school's designated Data or ICT support personnel.
                <span className="block mt-2 font-medium text-[color:var(--sa-text)]">
                  This contact information is mandatory and will be displayed to teachers so they can request profile updates or support.
                </span>
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveIct} className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="modal_ict_name" className="text-sm font-normal text-[color:var(--sa-text-2)]">
                  Full names <span className="text-[color:var(--sa-negative)]">*</span>
                </Label>
                <Input
                  id="modal_ict_name"
                  name="ict_name"
                  value={ictForm.ict_name}
                  onChange={handleIctInputChange}
                  placeholder="e.g. Jane Mulenga"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="modal_ict_email" className="text-sm font-normal text-[color:var(--sa-text-2)]">
                  Email address <span className="text-[color:var(--sa-negative)]">*</span>
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <Input
                    id="modal_ict_email"
                    name="ict_email"
                    type="email"
                    value={ictForm.ict_email}
                    onChange={handleIctInputChange}
                    className="pl-9"
                    placeholder="ict@school.edu"
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="modal_ict_phone" className="text-sm font-normal text-[color:var(--sa-text-2)]">
                  Phone number (WhatsApp) <span className="text-[color:var(--sa-negative)]">*</span>
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <Input
                    id="modal_ict_phone"
                    name="ict_phone"
                    value={ictForm.ict_phone}
                    onChange={handleIctInputChange}
                    className="pl-9"
                    placeholder="+260..."
                    required
                  />
                </div>
              </div>
              <SubmitButton
                type="submit"
                className="w-full"
                loading={isSavingIct}
              >
                Save contact details
              </SubmitButton>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Boarding missing modal - only shows if ICT is already set to prevent double modals */}
      {!isIctMissing && isBoardingMissing && (
        <Dialog open={isBoardingMissing}>
          <DialogContent
            className="sm:max-w-[480px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] [&>button.absolute]:hidden"
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
          >
            <DialogHeader className="space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[color:var(--sa-raised)] border border-[color:var(--sa-hairline)]">
                <Building2 className="h-5 w-5 text-[color:var(--sa-text-2)]" strokeWidth={1.5} />
              </div>
              <DialogTitle className="text-center text-lg font-medium text-[color:var(--sa-text)]">
                Boarding configuration required
              </DialogTitle>
              <DialogDescription className="text-center text-sm text-[color:var(--sa-text-2)] leading-relaxed">
                To continue using MUCHI, you must configure the boarding status and gender composition of your school.
                <span className="block mt-2 font-medium text-[color:var(--sa-text)]">
                  This helps properly set up analytics and hostels.
                </span>
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveBoarding} className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="modal_boarding_status" className="text-sm font-normal text-[color:var(--sa-text-2)]">
                  Boarding status <span className="text-[color:var(--sa-negative)]">*</span>
                </Label>
                <Select
                  value={boardingForm.boarding_status}
                  onValueChange={(val) => setBoardingForm(prev => ({ ...prev, boarding_status: val }))}
                  required
                >
                  <SelectTrigger id="modal_boarding_status" className="w-full">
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
                <Label htmlFor="modal_gender_composition" className="text-sm font-normal text-[color:var(--sa-text-2)]">
                  Gender composition <span className="text-[color:var(--sa-negative)]">*</span>
                </Label>
                <Select
                  value={boardingForm.gender_composition}
                  onValueChange={(val) => setBoardingForm(prev => ({ ...prev, gender_composition: val }))}
                  required
                >
                  <SelectTrigger id="modal_gender_composition" className="w-full">
                    <SelectValue placeholder="Select gender composition" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Co-educational">Co-educational (boys and girls)</SelectItem>
                    <SelectItem value="Boys only">Boys only</SelectItem>
                    <SelectItem value="Girls only">Girls only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <SubmitButton
                type="submit"
                className="w-full"
                loading={isSavingBoarding}
                loadingText="Saving..."
                disabled={!schoolSettings}
              >
                <Save className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Save and continue
              </SubmitButton>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

const AdminMinistryCalendar = () => {
  const [calendar, setCalendar] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const fetchCalendar = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const data = await syncFetch('/api/school/ministry-calendar', {
          headers: { 'Authorization': `Bearer ${session.access_token}` },
          cacheKey: 'school-ministry-calendar'
        });
        setCalendar(data || []);
      } catch (err) {
        console.error('Failed to load ministry calendar', err);
      } finally {
        setLoading(false);
      }
    };
    fetchCalendar();
  }, []);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  const terms = calendar.filter(item => item.type === 'Term');
  const holidays = calendar.filter(item => item.type === 'Holiday');

  const handleCopyLink = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy link:', err);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Ministry school calendar</h2>
          <p className="text-sm text-[color:var(--sa-text-2)] mt-2">Official term dates, mid-term breaks and holidays issued by the Ministry of Education.</p>
        </div>
        <Button
          onClick={handleCopyLink}
          disabled={calendar.length === 0}
          className="h-10 px-4 gap-2 rounded-lg bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white text-sm font-medium sa-ease"
        >
          {copied ? <CheckCircle className="h-4 w-4" strokeWidth={1.5} /> : <Share2 className="h-4 w-4" strokeWidth={1.5} />}
          {copied ? 'Link copied' : 'Share calendar'}
        </Button>
      </div>

      <div className="space-y-8">
        {/* Terms timeline */}
        <div className="space-y-4">
          <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">Official term timelines (2026 to 2030)</h3>
          {terms.length === 0 ? (
            <div className="text-center py-6 text-sm text-[color:var(--sa-text-3)]">No calendar terms seeded yet.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {terms
                .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
                .map((term, idx) => {
                  const isCurrent =
                    new Date(term.start_date).getTime() <= new Date().getTime() &&
                    new Date(term.end_date).getTime() >= new Date().getTime();

                  return (
                    <Card
                      key={term.id || idx}
                      className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none"
                    >
                      <CardHeader className="pb-3 flex flex-row items-center justify-between space-y-0">
                        <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">
                          {term.name} ({term.year})
                        </CardTitle>
                        {isCurrent && (
                          <span className="text-xs font-medium text-[color:var(--sa-accent-text)]">Current term</span>
                        )}
                      </CardHeader>
                      <CardContent className="space-y-2 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--sa-text-3)]">Opens</span>
                          <span className="font-medium text-[color:var(--sa-text)] tabular-nums">
                            {new Date(term.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--sa-text-3)]">Closes</span>
                          <span className="font-medium text-[color:var(--sa-text)] tabular-nums">
                            {new Date(term.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        {term.midterm_begin && (
                          <div className="border-t border-[color:var(--sa-hairline)] pt-3 mt-3 space-y-2">
                            <span className="block text-xs font-medium text-[color:var(--sa-accent-text)]">Mid-term break</span>
                            <div className="flex justify-between gap-2">
                              <span className="text-[color:var(--sa-text-3)]">Starts</span>
                              <span className="font-medium text-[color:var(--sa-text)] tabular-nums">
                                {new Date(term.midterm_begin).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-[color:var(--sa-text-3)]">Ends</span>
                              <span className="font-medium text-[color:var(--sa-text)] tabular-nums">
                                {new Date(term.midterm_end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                              </span>
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
            </div>
          )}
        </div>

        {/* Public holidays */}
        <div className="space-y-4 border-t border-[color:var(--sa-hairline)] pt-6">
          <h3 className="text-sm font-medium text-[color:var(--sa-text-2)]">National public holidays</h3>
          {holidays.length === 0 ? (
            <div className="text-center py-6 text-sm text-[color:var(--sa-text-3)]">No public holidays seeded yet.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {holidays
                .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
                .map((holiday, idx) => (
                  <Card key={holiday.id || idx} className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
                    <CardContent className="p-4">
                      <p className="text-sm font-medium text-[color:var(--sa-text)] truncate">{holiday.name}</p>
                      <p className="text-xs text-[color:var(--sa-text-3)] mt-1 tabular-nums">
                        {new Date(holiday.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </p>
                    </CardContent>
                  </Card>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const AdminLeavesManagement = () => {
  const [leaves, setLeaves] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'All' | 'Pending' | 'Approved' | 'Rejected'>('All');
  const [selectedLeave, setSelectedLeave] = useState<any | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [reviewAction, setReviewAction] = useState<'Approved' | 'Rejected'>('Approved');
  const { toast } = useToast();

  const fetchLeaves = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const data = await syncFetch('/api/school/leaves', {
        headers: { 'Authorization': `Bearer ${session.access_token}` }
      });
      setLeaves(data || []);
    } catch (err) {
      console.error('Failed to load leaves', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaves();
  }, []);

  const handleReviewLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeave) return;

    setIsSubmittingReview(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      await syncFetch(`/api/school/leaves/${selectedLeave.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          status: reviewAction,
          admin_notes: adminNotes
        })
      });

      toast({
        title: `Request ${reviewAction}`,
        description: `Successfully reviewed leave request.`
      });

      setSelectedLeave(null);
      setAdminNotes('');
      fetchLeaves();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Failed to update leave request.",
        variant: "destructive"
      });
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const filteredLeaves = leaves.filter(leave => {
    if (filter === 'All') return true;
    return leave.status === filter;
  });

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Leave requests</h2>
          <p className="text-sm text-[color:var(--sa-text-2)] mt-2">Review and manage teacher leave applications.</p>
        </div>
        <div className="flex gap-2">
          <Select value={filter} onValueChange={(val: any) => setFilter(val)}>
            <SelectTrigger className="w-[160px] h-9">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All statuses</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Approved">Approved</SelectItem>
              <SelectItem value="Rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
        <CardHeader>
          <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Applications</CardTitle>
        </CardHeader>
        <CardContent>
          {filteredLeaves.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Teacher</TableHead>
                  <TableHead>Leave type</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLeaves.map((leave) => (
                  <TableRow key={leave.id}>
                    <TableCell className="font-medium">{leave.profiles?.full_name || 'Unknown teacher'}</TableCell>
                    <TableCell>{leave.leave_type}</TableCell>
                    <TableCell>
                      <div className="flex flex-col text-xs">
                        <span className="tabular-nums">{new Date(leave.start_date).toLocaleDateString()} to {new Date(leave.end_date).toLocaleDateString()}</span>
                        <span className="text-[color:var(--sa-text-3)] tabular-nums">
                          {Math.ceil((new Date(leave.end_date).getTime() - new Date(leave.start_date).getTime()) / (1000 * 60 * 60 * 24)) + 1} days
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-xs truncate" title={leave.reason}>{leave.reason}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            leave.status === 'Approved' ? "bg-[color:var(--sa-positive)]" :
                            leave.status === 'Rejected' ? "bg-[color:var(--sa-negative)]" :
                            "bg-amber-500"
                          )}
                        />
                        {leave.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {leave.status === 'Pending' ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            className="h-8 text-xs font-medium bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90 text-white sa-ease"
                            onClick={() => {
                              setSelectedLeave(leave);
                              setReviewAction('Approved');
                            }}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs font-medium text-[color:var(--sa-negative)] border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)] sa-ease"
                            onClick={() => {
                              setSelectedLeave(leave);
                              setReviewAction('Rejected');
                            }}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-[color:var(--sa-text-3)]">Reviewed</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-8 text-sm text-[color:var(--sa-text-3)]">
              No leave requests match this filter.
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!selectedLeave} onOpenChange={(open) => !open && setSelectedLeave(null)}>
        <DialogContent className="sm:max-w-[425px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]">
          <DialogHeader>
            <DialogTitle className="text-base font-medium text-[color:var(--sa-text)]">
              {reviewAction === 'Approved' ? 'Approve leave request' : 'Reject leave request'}
            </DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
              {selectedLeave?.profiles?.full_name} · {selectedLeave?.leave_type}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReviewLeave} className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="admin_notes" className="text-sm font-normal text-[color:var(--sa-text-2)]">Admin notes</Label>
              <Textarea
                id="admin_notes"
                placeholder="Optional notes for this decision"
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                rows={4}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className="h-9 text-sm font-medium" onClick={() => setSelectedLeave(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingReview}
                className={cn(
                  "h-9 text-sm font-medium text-white sa-ease",
                  reviewAction === 'Approved'
                    ? 'bg-[color:var(--sa-accent)] hover:bg-[color:var(--sa-accent)]/90'
                    : 'bg-[color:var(--sa-negative)] hover:bg-[color:var(--sa-negative)]/90'
                )}
              >
                {isSubmittingReview ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />
                    Submitting
                  </>
                ) : (
                  `Confirm ${reviewAction.toLowerCase()}`
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
