import { Router, Request, Response } from "express";
import { supabaseAdmin } from "../lib/supabase.js";
import { WhatsAppService } from "../services/whatsappService.js";
import { SmsService } from "../services/smsService.js";
import { sendEmail, notifySystemAdmins } from "../services/emailService.js";
import { requireActiveLicense } from "../middleware/license.js";
import { rateLimiter } from "../middleware/rateLimiter.js";
import { ensureSchoolSettings } from "../lib/school-settings.js";
import { findBestClassMatch, normalizeClassName } from "../lib/class-matching.js";
import { groupClassSubjectAllocations } from "../lib/class-subject-allocations.js";
import { standardizeSubjectName, standardizeClassName, standardizeDepartmentName } from "../../shared/name-standardization.js";
import { isPromotionReminderSeason, getPromotionSeasonTargetYear } from "../../shared/promotion-season.js";
import { normalizeStudentEnrollmentStatus } from "../../shared/student-status.js";
import {
  isClassAtFinalGrade,
  isGradeLabelAtFinalGrade,
  normalizeFinalGrade,
  resolveFinalGrade,
} from "../../shared/final-grade.js";
import {
  isG57Class,
  isG14Class,
  resolveClassSection,
  resolveGradingScale,
  resolveGradingScaleForStudent,
  filterScalesForSection,
  getDefaultScalesForSection,
} from "../../shared/gradingScale.js";
import {
  schedulePrecompute,
  getCachedReportCards,
  getCacheStatus,
  invalidateCache,
  getSchoolPrecomputeStatus,
  prioritizeSchool,
  getActiveWorkerProgress,
  getSchedulerQueueInfo,
  invalidateAndRecomputeSchool,
  refreshSchoolReportCards,
  computeBatchReportCards,
} from "../services/reportCardCacheService.js";
import {
  verifyInternalRenderToken,
  generateClassPdf,
  isClassPdfReady,
  createClassPdfDownloadUrl,
  queueSchoolPdfBuild,
  generateAllClassesZip,
} from "../services/pdfGenerationService.js";

// Helper function to bypass Supabase's max_rows limit by paginating
async function fetchAll(queryBuilder: any, limit = 1000) {
  let allData: any[] = [];
  const seenIds = new Set<any>();
  let from = 0;
  let to = limit - 1;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await queryBuilder.range(from, to);
    if (error) throw error;
    
    if (data && data.length > 0) {
      for (const item of data) {
        if (item && item.id !== undefined && item.id !== null) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            allData.push(item);
          }
        } else {
          allData.push(item);
        }
      }
      if (data.length < limit) {
        hasMore = false;
      } else {
        from += limit;
        to += limit;
      }
    } else {
      hasMore = false;
    }
  }
  return allData;
}

// ─── Dashboard response cache ───────────────────────────────────────────────
// The dashboard runs several aggregate scans (attendance, grades, finance) and
// is polled by open dashboards. Serve a short-lived per-school snapshot so those
// scans run at most once per minute instead of once per request.
const DASHBOARD_TTL_MS = 60_000;
const dashboardCache = new Map<string, { data: any; expiresAt: number }>();

function invalidateDashboardCache(schoolId?: string) {
  if (schoolId) dashboardCache.delete(schoolId);
  else dashboardCache.clear();
}

// ─── Ranking Helpers ────────────────────────────────────────────────────────

/** Returns true if the class level is senior secondary (Grade 8–12 or Form classes). */
function isSeniorSecondaryLevel(level: string): boolean {
  const raw = (level || '').toLowerCase().trim();
  if (/\bform\b/.test(raw)) return true;
  const match = raw.match(/(\d{1,2})/);
  if (match) {
    const lvl = parseInt(match[1], 10);
    return lvl >= 8 && lvl <= 12;
  }
  return false;
}

/**
 * Checks if a subject name matches a configured compulsory subject.
 * Mirrors the client-side `matchesCompulsorySubject` in ReportCard.tsx.
 */
function matchesCompulsorySubjectServer(subjectName: string, configuredSubject: string): boolean {
  const normSub = subjectName.trim().toLowerCase();
  const normConfig = configuredSubject.trim().toLowerCase();
  if (!normSub || !normConfig) return false;
  // Smart English matching
  const isConfigEnglish = /^(eng|english|english\s+language|english\s+lang)$/i.test(normConfig);
  if (isConfigEnglish) return /\b(english|eng|english\s+language|english\s+lang)\b/i.test(normSub);
  if (normSub === normConfig) return true;
  try {
    const escaped = normConfig.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(normSub)) return true;
  } catch (e) { /* noop */ }
  return normSub.includes(normConfig) || normConfig.includes(normSub);
}

// Helper to calculate class rankings and averages
export async function getClassRankings(classId: string, term: string, examType: string, academicYear: string) {
  // Fetch class level (needed to detect senior secondary) alongside school_id
  const { data: classObj } = await supabaseAdmin
    .from('classes')
    .select('school_id, level')
    .eq('id', classId)
    .single();
  const schoolId = classObj?.school_id;
  const classLevel: string = classObj?.level || '';

  const { data: school } = schoolId ? await supabaseAdmin
    .from('schools')
    .select('*')
    .eq('id', schoolId)
    .single() : { data: null };
  const activeTestTypes = school?.test_types_enabled ? (school?.test_types || []) : [];
  const finalScoreMode = school?.final_score_mode === 'latest' ? 'latest' : 'average';

  // Determine ranking mode: ECZ best-6 for senior secondary, average for all others
  const seniorSec = isSeniorSecondaryLevel(classLevel);
  const compulsorySubjects: string[] = (
    Array.isArray(school?.compulsory_subjects_secondary) && school.compulsory_subjects_secondary.length > 0
      ? school.compulsory_subjects_secondary
      : ['English']
  );

  const { data: enrollments } = await supabaseAdmin
    .from('enrollments')
    .select('student_id')
    .eq('class_id', classId)
    .eq('academic_year', academicYear);

  if (!enrollments || enrollments.length === 0) return { rankings: {} as Record<string, number>, classAverage: 0, totalStudents: 0 };

  const studentIds = enrollments.map(e => e.student_id);

  // Need to use fetchAll to bypass 1000 row limit for grades if class is large
  // Fetch all grades for the term and year; include subject name for ECZ best-6 identification
  const gradesQuery = supabaseAdmin
    .from('student_grades')
    .select('id, student_id, subject_id, percentage, exam_type, test_type, subjects(id, name)')
    .in('student_id', studentIds)
    .eq('term', term)
    .eq('academic_year', academicYear)
    .order('id', { ascending: true });

  const grades = await fetchAll(gradesQuery);

  // Build a per-student map: subject_id → list of grade rows
  const studentGradesMap: Record<string, Record<string, any[]>> = {};
  studentIds.forEach(id => { studentGradesMap[id] = {}; });

  if (grades) {
    grades.forEach((g: any) => {
      if (studentGradesMap[g.student_id]) {
        if (!studentGradesMap[g.student_id][g.subject_id]) {
          studentGradesMap[g.student_id][g.subject_id] = [];
        }
        studentGradesMap[g.student_id][g.subject_id].push(g);
      }
    });
  }

  /**
   * Resolves the effective percentage for a list of grade rows for one subject,
   * applying the school's test-type configuration.
   */
  function resolveSubjectPercentage(subjectGrades: any[]): number | null {
    let percentage: number | null = null;
    if (activeTestTypes.length > 0) {
      if (activeTestTypes.includes(examType)) {
        const testGrade = subjectGrades.find(g => (g.test_type === examType || g.exam_type === examType));
        return testGrade?.percentage !== null && testGrade?.percentage !== undefined && testGrade?.percentage !== '' 
          ? Number(testGrade.percentage) 
          : null;
      }
      const hasActiveTest1 = activeTestTypes.includes('Test 1');
      const hasActiveTest2 = activeTestTypes.includes('Test 2');
      const hasActiveTest3 = activeTestTypes.includes('Test 3');
      const test1Grade = subjectGrades.find(g => (g.test_type === 'Test 1' || g.exam_type === 'Test 1'));
      const test2Grade = subjectGrades.find(g => (g.test_type === 'Test 2' || g.exam_type === 'Test 2'));
      const test3Grade = subjectGrades.find(g => (g.test_type === 'Test 3' || g.exam_type === 'Test 3'));
      const scores = [
        hasActiveTest1 ? test1Grade?.percentage : null,
        hasActiveTest2 ? test2Grade?.percentage : null,
        hasActiveTest3 ? test3Grade?.percentage : null,
      ].filter(t => t !== null && t !== undefined && t !== '') as number[];
      if (finalScoreMode === 'latest') {
        // Use only the most recently configured test that has a score.
        percentage = scores.length > 0 ? Number(scores[scores.length - 1]) : null;
      } else if (scores.length > 0) {
        percentage = scores.reduce((sum, s) => sum + Number(s), 0) / scores.length;
      }
    } else {
      const match = subjectGrades.find(g => g.exam_type === examType && (!g.test_type || g.test_type === '' || g.test_type === 'none'));
      if (match) {
        percentage = match.percentage;
      } else {
        const test1Grade = subjectGrades.find(g => (g.test_type === 'Test 1' || g.exam_type === 'Test 1'));
        const test2Grade = subjectGrades.find(g => (g.test_type === 'Test 2' || g.exam_type === 'Test 2'));
        const test3Grade = subjectGrades.find(g => (g.test_type === 'Test 3' || g.exam_type === 'Test 3'));
        const scores = [test1Grade?.percentage, test2Grade?.percentage, test3Grade?.percentage]
          .filter(t => t !== null && t !== undefined && t !== '') as number[];
        if (scores.length > 0) {
          percentage = scores.reduce((sum, s) => sum + Number(s), 0) / scores.length;
        }
      }
    }
    return percentage;
  }

  // Calculate each student's ranking score
  // For senior secondary (Grades 8-12): ECZ best-6 total (compulsory + best 5 others)
  // For other levels: simple average of all subjects
  const studentScores: Record<string, { score: number, hasGrades: boolean }> = {};

  studentIds.forEach(studentId => {
    const subjectsMap = studentGradesMap[studentId];

    if (seniorSec) {
      // --- ECZ Best-6 Method ---
      // Build list of {subjectName, percentage} for all subjects that have a score
      const subjectPercentages: { subjectId: string; subjectName: string; percentage: number }[] = [];

      Object.entries(subjectsMap).forEach(([subjectId, subjectGrades]) => {
        const pct = resolveSubjectPercentage(subjectGrades);
        if (pct !== null && pct !== undefined) {
          // Get subject name from the first grade row that has it
          const subjectName = (subjectGrades[0]?.subjects?.name || '').trim();
          subjectPercentages.push({ subjectId, subjectName, percentage: Number(pct) });
        }
      });

      if (subjectPercentages.length === 0) {
        studentScores[studentId] = { score: 0, hasGrades: false };
        return;
      }

      // Identify compulsory subject entries (e.g., English)
      const compulsoryEntries = subjectPercentages.filter(s =>
        compulsorySubjects.some(cs => matchesCompulsorySubjectServer(s.subjectName, cs))
      );
      const nonCompulsoryEntries = subjectPercentages.filter(s =>
        !compulsorySubjects.some(cs => matchesCompulsorySubjectServer(s.subjectName, cs))
      );

      // Sort non-compulsory by percentage descending (best first)
      nonCompulsoryEntries.sort((a, b) => b.percentage - a.percentage);

      // Build best-6: compulsory first, then fill up to 6 with best remaining
      const selected: { subjectId: string; subjectName: string; percentage: number }[] = [];
      for (const entry of compulsoryEntries) {
        if (selected.length >= 6) break;
        selected.push(entry);
      }
      for (const entry of nonCompulsoryEntries) {
        if (selected.length >= 6) break;
        if (selected.some(s => s.subjectId === entry.subjectId)) continue;
        selected.push(entry);
      }

      const totalMarks = selected.reduce((sum, s) => sum + s.percentage, 0);
      studentScores[studentId] = { score: totalMarks, hasGrades: true };

    } else {
      // --- Standard Average Method (Grades 1-7) ---
      let total = 0;
      let count = 0;
      Object.values(subjectsMap).forEach((subjectGrades: any[]) => {
        const pct = resolveSubjectPercentage(subjectGrades);
        if (pct !== null && pct !== undefined) {
          total += Number(pct);
          count += 1;
        }
      });
      const avg = count > 0 ? total / count : 0;
      studentScores[studentId] = { score: avg, hasGrades: count > 0 };
    }
  });

  // Sort by score descending → highest score = position 1
  const scoresList = Object.entries(studentScores).map(([id, data]) => ({ id, ...data }));
  scoresList.sort((a, b) => b.score - a.score);

  const rankings: Record<string, number> = {};
  scoresList.forEach((item, index) => {
    rankings[item.id] = index + 1; // 1-based rank
  });

  // Class average: for senior sec use average of each student's best-6 total,
  // for other levels use average of individual averages — either way it's the mean of scores.
  const validScores = scoresList.filter(s => s.hasGrades);
  const classAverage = validScores.length > 0
    ? validScores.reduce((sum, s) => sum + s.score, 0) / validScores.length
    : 0;

  return {
    rankings,
    classAverage,
    totalStudents: studentIds.length,
  };
}

function getGradingScaleForGrade(
  percentage: number,
  grade: string,
  schoolType: string,
  allScales: any[],
) {
  return resolveGradingScaleForStudent(allScales, grade, schoolType, {
    storedPercentage: Math.round(percentage),
  });
}

/** Grading scales are always scoped to the authenticated user's school. */
function resolveProfileSchoolId(
  profile: { school_id?: string | null },
  res: Response,
): string | null {
  if (!profile?.school_id) {
    res.status(403).json({
      message: "Forbidden: Your account is not linked to a school.",
    });
    return null;
  }
  return profile.school_id;
}

async function fetchGradingScalesForSchool(schoolId: string) {
  const { data, error } = await supabaseAdmin
    .from("grading_scales")
    .select("*")
    .eq("school_id", schoolId)
    .order("min_percentage", { ascending: false });

  if (error) throw error;
  return data || [];
}

const router = Router();

// --- PUBLIC ENDPOINTS ---

// GET /api/public/verify-report
// Verifies a report card based on the QR code hash
router.get("/verify-report", rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }), async (req: Request, res: Response) => {
  const { studentNumber, term, examType, academicYear, average } = req.query;

  if (!studentNumber || !term || !examType || !academicYear || !average) {
    return res.status(400).json({ message: "Missing required verification parameters" });
  }

  try {
    // 1. Find the student profile by student number
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, school_id")
      .eq("student_number", studentNumber)
      .eq("role", "student")
      .single();

    if (profileError || !profile) {
      return res.status(404).json({ message: "Student not found" });
    }

    // 2. Fetch the school name
    const { data: school, error: schoolError } = await supabaseAdmin
      .from("schools")
      .select("name")
      .eq("id", profile.school_id)
      .single();

    if (schoolError || !school) {
      return res.status(404).json({ message: "School not found" });
    }

    // 3. Verify the grades and calculate the average
    // We check if the provided average loosely matches the actual database average
    const { data: grades, error: gradesError } = await supabaseAdmin
      .from("student_grades")
      .select("percentage, grade")
      .eq("student_id", profile.id)
      .eq("term", term)
      .eq("exam_type", examType)
      .eq("academic_year", academicYear);

    if (gradesError || !grades || grades.length === 0) {
      return res.status(404).json({ message: "No grades found for this term" });
    }

    // Calculate actual average from DB
    const totalPercentage = grades.reduce((sum: number, g: any) => sum + (g.percentage || 0), 0);
    const actualAverage = grades.length > 0 ? (totalPercentage / grades.length).toFixed(1) : "0.0";

    // Compare averages (allow a tiny margin of error for floating point rounding)
    const providedAvgNum = parseFloat(average as string);
    const actualAvgNum = parseFloat(actualAverage);

    if (Math.abs(providedAvgNum - actualAvgNum) > 0.5) {
      return res.status(400).json({ 
        message: "Grade verification failed. The overall average does not match the official records." 
      });
    }

    res.json({
      valid: true,
      studentName: profile.full_name,
      schoolName: school.name,
      term,
      academicYear,
      average: actualAverage
    });

  } catch (error: any) {
    console.error("Verification Error:", error);
    res.status(500).json({ message: "Internal server error during verification" });
  }
});

// POST /api/school/teacher/reset-password
// Allows a teacher to reset their own password by providing their Email and Staff Number
router.post("/teacher/reset-password", async (req: Request, res: Response) => {
  const { email, staffNumber, newPassword } = req.body;

  if (!email || !staffNumber || !newPassword) {
    return res.status(400).json({ message: "Email, Staff Number, and New Password are required." });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters." });
  }

  try {
    // 1. Verify that the email and staff number match a profile
    // We join with auth.users to be sure the email is the one used for auth
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, role, email")
      .ilike("email", email)
      .eq("staff_number", staffNumber)
      .maybeSingle();

    if (profileError) {
      console.error("Profile lookup error:", profileError);
      return res.status(500).json({ message: "Internal server error during verification." });
    }

    if (!profile) {
      return res.status(404).json({ message: "Account not found. Please verify your Email and Staff Number." });
    }

    if (profile.role !== 'teacher') {
       // Optional: Restrict this direct reset to teachers only?
       // The requirement says "allow teachers to reset own password"
       return res.status(403).json({ message: "Direct reset is only available for Teacher accounts." });
    }

    // 2. Update the password using admin privileges
    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(profile.id, {
      password: newPassword
    });

    if (updateError) {
      console.error("Password update error:", updateError);
      return res.status(500).json({ message: "Failed to update password: " + updateError.message });
    }

    res.json({ message: "Password reset successful. You can now log in with your new password." });
  } catch (error: any) {
    console.error("Teacher Password Reset Error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

// POST /api/school/public-register
router.post("/public-register", rateLimiter({ windowMs: 15 * 60 * 1000, max: 5 }), async (req: Request, res: Response) => {
  const { name, email, password, grade, schoolSlug } = req.body;

  if (!name || !email || !password || !schoolSlug) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    // 1. Get School ID from Slug
    const { data: school, error: schoolError } = await supabaseAdmin
      .from("schools")
      .select("id, name")
      .eq("slug", schoolSlug)
      .single();

    if (schoolError || !school) {
      return res.status(404).json({ message: "School not found" });
    }

    // 2. Create Auth User
    const { data: authData, error: authError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true, // Auto-confirm for demo
        user_metadata: { name, grade },
      });

    if (authError) {
      return res.status(400).json({ message: authError.message });
    }

    if (!authData.user) {
      return res.status(500).json({ message: "Failed to create user" });
    }

    // 3. Create Profile (Student Role)
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .insert({
        id: authData.user.id,
        role: "student",
        school_id: school.id,
        full_name: name,
        // grade is not in profiles table based on schema.sql, maybe store in metadata or enrollments?
        // Checking schema.sql: enrollments table links student to class.
        // For now, we just create the profile. Enrollment happens later by admin or teacher?
        // Or maybe store grade in metadata?
      });

    if (profileError) {
      // Rollback auth user creation if profile fails (optional but good practice)
      await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
      return res
        .status(500)
        .json({ message: "Failed to create profile: " + profileError.message });
    }

    res
      .status(201)
      .json({ message: "Registration successful", userId: authData.user.id });
  } catch (error: any) {
    console.error("Registration Error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

// POST /api/school/public-apply
router.post("/public-apply", rateLimiter({ windowMs: 15 * 60 * 1000, max: 5 }), async (req: Request, res: Response) => {
  const {
    name,
    email,
    phone,
    grade,
    schoolSlug,
    previousSchool,
    guardianName,
    guardianPhone,
  } = req.body;

  if (!name || !email || !grade || !schoolSlug) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    // 1. Get School ID from Slug
    const { data: school, error: schoolError } = await supabaseAdmin
      .from("schools")
      .select("id")
      .eq("slug", schoolSlug)
      .single();

    if (schoolError || !school) {
      return res.status(404).json({ message: "School not found" });
    }

    // 2. Create Application
    const { data, error: applicationError } = await supabaseAdmin
      .from("student_applications")
      .insert({
        school_id: school.id,
        full_name: name,
        email,
        phone_number: phone,
        grade_level: grade,
        previous_school: previousSchool,
        guardian_name: guardianName,
        guardian_phone: guardianPhone,
        dynamic_fields: req.body.dynamicFields || {},
        documents: req.body.documents || {},
        status: "pending",
      })
      .select()
      .single();

    if (applicationError) throw applicationError;

    res
      .status(201)
      .json({
        message: "Application submitted successfully",
        application: data,
      });
  } catch (error: any) {
    console.error("Application Error:", error);
    res
      .status(500)
      .json({ message: "Internal Server Error: " + error.message });
  }
});

// GET /api/school/public-events
router.get("/public-events", rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }), async (req: Request, res: Response) => {
  const { schoolSlug } = req.query;

  if (!schoolSlug) {
    return res.status(400).json({ message: "School slug is required" });
  }

  try {
    // 1. Get School ID from Slug
    const { data: school, error: schoolError } = await supabaseAdmin
      .from("schools")
      .select("id")
      .eq("slug", schoolSlug)
      .single();

    if (schoolError || !school) {
      return res.status(404).json({ message: "School not found" });
    }

    // 2. Fetch Events
    const { data: events, error: eventsError } = await supabaseAdmin
      .from("calendar_events")
      .select("*")
      .eq("school_id", school.id)
      .gte("date", new Date().toISOString().split("T")[0]) // Only future/today events
      .order("date", { ascending: true })
      .limit(5);

    if (eventsError) throw eventsError;

    res.json(events);
  } catch (error: any) {
    console.error("Get Public Events Error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

// Middleware to verify School Admin or Teacher
const ADMIN_ROLES = [
  "system_admin",
  "school_admin",
  "bursar",
  "registrar",
  "exam_officer",
  "academic_auditor",
  "accounts",
  "content_manager",
];

const isAuthorizedForPromotions = (profile: any) => {
  if (!profile) return false;
  if (profile.role === 'system_admin' || profile.secondary_role === 'system_admin') {
    return true;
  }
  const isSchoolAdmin = profile.role === 'school_admin' || profile.secondary_role === 'school_admin';
  return isSchoolAdmin;
};

export const requireSchoolRole = (allowedRoles: string[]) => {
  return async (req: Request, res: Response, next: any) => {
    const token = req.headers.authorization?.split(" ")[1];

    if (!token) {
      return res
        .status(401)
        .json({ message: "Unauthorized: No token provided" });
    }

    try {
      // Get user from token
      const {
        data: { user },
        error,
      } = await supabaseAdmin.auth.getUser(token);

      if (error || !user) {
        return res.status(401).json({ message: "Unauthorized: Invalid token" });
      }

      // Check role in profiles table
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("id, role, secondary_role, school_id, current_role") 
        .eq("id", user.id)
        .limit(1);

      const profile = profiles && profiles.length > 0 ? profiles[0] : null;

      if (profileError || !profile) {
        console.error(`[Auth] Forbidden: Profile not found for UID ${user.id}`);
        return res
          .status(403)
          .json({ message: "Forbidden: Profile not found" });
      }

      // System admins always have access to school endpoints
      const isSysAdmin = profile.role === 'system_admin' || profile.secondary_role === 'system_admin';
      if (!isSysAdmin && !allowedRoles.includes(profile.role) && (!profile.secondary_role || !allowedRoles.includes(profile.secondary_role))) {
        console.error(`[Auth] Forbidden: Role mismatch for UID ${user.id}. Role: ${profile.role}, Allowed: ${allowedRoles}`);
        return res
          .status(403)
          .json({
            message: `Forbidden: Requires one of [${allowedRoles.join(", ")}]`,
          });
      }


      // Attach user and profile to request
      (req as any).user = user;
      (req as any).profile = profile;

      // 4. Extra Security: Verify user has a valid school_id
      // if (!profile.school_id && profile.role !== 'system_admin') {
      //   return res.status(403).json({ message: "Forbidden: Account not associated with any school." });
      // }

      // 5. Extra Security: Verify current user session is not expired or revoked
      // Supabase getUser() handles this by verifying the JWT token

      // Check for active license
      await requireActiveLicense(req, res, next);
    } catch (error: any) {
      console.error("Auth Middleware Error:", error);
      res
        .status(500)
        .json({ message: "Internal Server Error", error: error.message });
    }
  };
};

// POST /api/school/user/clear-temp-password
router.post(
  "/user/clear-temp-password",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student", "parent"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    
    try {
      const { data, error } = await supabaseAdmin
        .from("profiles")
        .update({ 
          is_temp_password: false,
          temp_password_expires_at: null,
          temp_password_set_at: null,
          temp_password: null
        })
        .eq("id", profile.id)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Clear Temp Password Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// --- DASHBOARD ENDPOINTS ---

// GET /api/school/dashboard
router.get(
  "/dashboard",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const user = (req as any).user;
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    console.log(
      `[Dashboard] Fetching stats for School ID: ${schoolId}, User: ${user.email}, Role: ${profile.role}`,
    );

    try {
      const cached = dashboardCache.get(schoolId);
      if (cached && Date.now() < cached.expiresAt) {
        return res.json(cached.data);
      }

      // Parallel fetch for counts
      const [students, teachers, classes] = await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
          .eq("role", "student"),
        supabaseAdmin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
          .eq("role", "teacher")
          .or('employment_status.neq.Terminated,employment_status.is.null'),
        supabaseAdmin
          .from("classes")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId),
      ]);

      if (students.error)
        console.error("[Dashboard] Students Query Error:", students.error);
      if (teachers.error)
        console.error("[Dashboard] Teachers Query Error:", teachers.error);
      if (classes.error)
        console.error("[Dashboard] Classes Query Error:", classes.error);

      const studentCount = students.count || 0;
      const teacherCount = teachers.count || 0;

      console.log(
        `[Dashboard] Counts - Students: ${studentCount}, Teachers: ${teacherCount}, Classes: ${classes.count || 0}`,
      );

      // Fetch latest announcements
      const { data: announcements } = await supabaseAdmin
        .from("announcements")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(5);

      // 4. Get current term/year and settings (needed for Attendance, Revenue, and Completion Rate)
      const settings = await ensureSchoolSettings(schoolId);

      const currentTerm = settings?.current_term || "Term 1";
      const currentYear =
        settings?.academic_year || new Date().getFullYear().toString();

      // Calculate settings completion details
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
        { key: "ict_phone", label: "ICT Support Phone (WhatsApp)" },
        { key: "boarding_status", label: "Boarding Status" },
        { key: "gender_composition", label: "Gender Composition" }
      ];

      const missingFields: string[] = [];
      let filledCount = 0;

      if (settings) {
        mandatoryFields.forEach(field => {
          const value = (settings as any)[field.key];
          if (value && typeof value === 'string' && value.trim() !== '') {
            filledCount++;
          } else {
            missingFields.push(field.label);
          }
        });
      } else {
        mandatoryFields.forEach(field => missingFields.push(field.label));
      }

      const percentage = mandatoryFields.length > 0
        ? Math.round((filledCount / mandatoryFields.length) * 100)
        : 100;

      const settingsCompletion = {
        percentage,
        missingFields,
        isComplete: percentage >= 90
      };

      // Calculate teacher profile completion details
      const { data: activeTeachersList, error: activeTeachersError } = await supabaseAdmin
        .from("profiles")
        .select("full_name, email, phone_number, address, gender, date_of_birth, department, marital_status, housing_status, disability_status, accommodation_provided, highest_qualification, institution_name, completion_year, field_of_study, current_role, location_type")
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .or('employment_status.neq.Terminated,employment_status.is.null');

      if (activeTeachersError) {
        console.error("[Dashboard] Active Teachers Query Error:", activeTeachersError);
      }

      const teacherFieldsToCheck = [
        "full_name",
        "email",
        "phone_number",
        "address",
        "gender",
        "date_of_birth",
        "department",
        "marital_status",
        "housing_status",
        "disability_status",
        "accommodation_provided",
        "highest_qualification",
        "institution_name",
        "completion_year",
        "field_of_study",
        "current_role",
        "location_type"
      ];

      let incompleteCount = 0;
      if (activeTeachersList) {
        activeTeachersList.forEach((teacher: any) => {
          let filled = 0;
          teacherFieldsToCheck.forEach((field) => {
            const val = teacher[field];
            if (val !== undefined && val !== null && String(val).trim() !== "") {
              filled++;
            }
          });
          const completeness = Math.round((filled / teacherFieldsToCheck.length) * 100);
          if (completeness < 100) {
            incompleteCount++;
          }
        });
      }

      const teacherProfilesCompletion = {
        totalTeachers: activeTeachersList?.length || 0,
        incompleteCount,
        isComplete: incompleteCount === 0
      };

      // 5. Calculate Attendance Rate (Term-wide for "real data" as in reports)
      let attendanceRateValue = "--";
      let attendanceTrend = "+0%";

      const { data: attendance } = await supabaseAdmin
        .from("attendance")
        .select("status")
        .eq("school_id", schoolId)
        .eq("term", currentTerm)
        .eq("academic_year", currentYear);

      if (attendance && attendance.length > 0) {
        const presentCount = attendance.filter(
          (a) => a.status === "present",
        ).length;
        const rate = Math.round((presentCount / attendance.length) * 100);
        attendanceRateValue = `${rate}%`;

        // Trend logic (relative to a 90% benchmark or previous month could be better,
        // but keeping it simple to match dashboard design)
        if (rate >= 90) attendanceTrend = "+2%";
        else if (rate < 80) attendanceTrend = "-3%";
      }

      // 6. Calculate Revenue (Current Term/Year)
      let totalRevenueValue = 0;
      if (settings) {
        const { data: revenueData } = await supabaseAdmin
          .from("finance_records")
          .select("amount")
          .eq("school_id", schoolId)
          .eq("type", "income")
          .eq("term", currentTerm)
          .eq("academic_year", currentYear);

        if (revenueData) {
          totalRevenueValue = revenueData.reduce(
            (sum, r) => sum + Number(r.amount),
            0,
          );
        }
      }

      // 7. Academic Performance (terms within the current academic year)
      // Previously this scanned every grade the school had ever recorded and
      // merged terms across years; scope it to the requested year.
      const { data: academicData } = await supabaseAdmin
        .from("student_grades")
        .select("term, percentage")
        .eq("school_id", schoolId)
        .eq("academic_year", currentYear)
        .order("term", { ascending: true });

      const performanceMap: Record<string, { sum: number; count: number }> = {};
      academicData?.forEach((g) => {
        if (!performanceMap[g.term])
          performanceMap[g.term] = { sum: 0, count: 0 };
        performanceMap[g.term].sum += Number(g.percentage || 0);
        performanceMap[g.term].count++;
      });

      const academicPerformance = Object.entries(performanceMap)
        .map(([term, stats]) => ({
          term,
          average: Math.round(stats.sum / stats.count),
        }))
        .slice(-3);

      // 8. Enrollment Distribution (By Grade)
      const { data: studentsByGrade } = await supabaseAdmin
        .from("profiles")
        .select("grade")
        .eq("school_id", schoolId)
        .eq("role", "student");

      const gradeMap: Record<string, number> = {};
      studentsByGrade?.forEach((s) => {
        const g = s.grade || "Unassigned";
        gradeMap[g] = (gradeMap[g] || 0) + 1;
      });

      const enrollmentDistribution = Object.entries(gradeMap)
        .map(([grade, count]) => ({
          grade,
          count,
        }))
        .sort((a, b) => a.grade.localeCompare(b.grade));

      // 9. Finance Trends (Last 6 months)
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

      const { data: financeRecords } = await supabaseAdmin
        .from("finance_records")
        .select("amount, type, date")
        .eq("school_id", schoolId)
        .gte("date", sixMonthsAgo.toISOString().split("T")[0]);

      const monthlyFinance: Record<
        string,
        { income: number; expense: number }
      > = {};
      financeRecords?.forEach((r) => {
        const month = new Date(r.date).toLocaleString("default", {
          month: "short",
        });
        if (!monthlyFinance[month])
          monthlyFinance[month] = { income: 0, expense: 0 };
        if (r.type === "income")
          monthlyFinance[month].income += Number(r.amount);
        else monthlyFinance[month].expense += Number(r.amount);
      });

      const financeTrends = Object.entries(monthlyFinance).map(
        ([month, data]) => ({
          month,
          income: data.income,
          expense: data.expense,
        }),
      );

      // Construct response matching SchoolDashboardStats interface
      const responseData = {
        overview: {
          totalStudents: { value: studentCount, trend: "+5%", status: "up" },
          totalTeachers: { value: teacherCount, trend: "+0%", status: "up" },
          activeClasses: {
            value: classes.count || 0,
            trend: "+0%",
            status: "up",
          },
          attendanceRate: {
            value: attendanceRateValue,
            trend: attendanceTrend,
            status:
              attendanceRateValue === "--" ||
              (parseInt(attendanceRateValue) >= 90)
                ? "up"
                : "down",
          },
        },
        recentActivities: [],
        financialSummary: [],
        pendingApprovals: [],
        announcements: announcements || [],
        academicPerformance,
        enrollmentDistribution,
        financeTrends,
        settingsCompletion,
        teacherProfilesCompletion,
      };

      dashboardCache.set(schoolId, {
        data: responseData,
        expiresAt: Date.now() + DASHBOARD_TTL_MS,
      });
      res.json(responseData);
    } catch (error: any) {
      console.error("Get Dashboard Stats Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/details
router.get(
  "/details",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data: school, error } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();

      if (error || !school) throw new Error("School details not found");

      res.json(school);
    } catch (error: any) {
      console.error("Get School Details Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/license-status
// Resolved with the service role: RLS on school_licenses only exposes rows to
// primary school admins, so a client-side query can wrongly report "no license"
// (and surface the trial modal) for secondary admins or licensed schools.
router.get(
  "/license-status",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    if (!schoolId) {
      return res.json({ hasValidLicense: false, hasAnyLicense: false });
    }

    try {
      const { data, error } = await supabaseAdmin
        .from("school_licenses")
        .select("id, status, plan, end_date")
        .eq("school_id", schoolId)
        .order("end_date", { ascending: false });

      if (error) throw error;

      const licenses = data || [];
      const now = Date.now();
      const current = licenses.find(
        (license: any) =>
          license.status === "active" &&
          license.end_date &&
          new Date(license.end_date).getTime() > now,
      );

      res.json({
        hasValidLicense: !!current,
        hasAnyLicense: licenses.length > 0,
        plan: current?.plan ?? licenses[0]?.plan ?? null,
        status: current?.status ?? licenses[0]?.status ?? null,
        endDate: current?.end_date ?? null,
      });
    } catch (error: any) {
      console.error("Get License Status Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- STUDENT MANAGEMENT ENDPOINTS ---

// GET /api/school/students
router.get(
  "/students",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const search = req.query.search as string;

    console.log(`[Students] Fetching students (Page ${page}, Limit ${limit}) for School ID: ${schoolId}`);

    try {
      let query = supabaseAdmin
        .from("profiles")
        .select("*", { count: 'exact' })
        .eq("school_id", schoolId)
        .eq("role", "student");

      if (search) {
        query = query.or(`full_name.ilike.%${search}%,student_number.ilike.%${search}%`);
      }

      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const results = req.query.all === 'true' 
        ? { data: await fetchAll(query.order("full_name", { ascending: true })), error: null, count: null }
        : await query.order("full_name", { ascending: true }).range(from, to);

      const { data: students, error, count } = results;

      if (error) throw error;

      const { count: tuitionCount } = await supabaseAdmin
        .from('fee_structures')
        .select('*', { count: 'exact', head: true })
        .eq('school_id', schoolId)
        .eq('fee_type', 'tuition');
      
      const noTuitionFeesSet = tuitionCount === 0;

      const formattedStudents = students.map((student: any) => ({
        id: student.id,
        firstName: student.full_name?.split(" ")[0] || "",
        lastName: student.full_name?.split(" ").slice(1).join(" ") || "",
        fullName: student.full_name,
        studentNumber: student.student_number || "", // Include student_number
        email: student.email || "", // Email might not be in profile, strictly speaking it's in auth.users, but maybe we copied it?
        grade: student.grade || "Unassigned",
        gender: student.gender || "Not specified",
        status: normalizeStudentEnrollmentStatus(student.enrollment_status) || "Active",
        fees: noTuitionFeesSet && (!student.fees_status || student.fees_status === "Pending") 
              ? "Paid/Free Education" 
              : (student.fees_status || "Pending"),
        guardian: student.guardian_name || "None",
      }));

      res.json({
        data: formattedStudents,
        metadata: {
          total: count || 0,
          page,
          pageSize: limit,
          totalPages: Math.ceil((count || 0) / limit)
        }
      });
    } catch (error: any) {
      console.error("[Students] Get Students Error:", error);
      res.status(500).json({ message: error.message, stack: error.stack });
    }
  },
);

// GET /api/school/students/:id/details
router.get(
  "/students/:id/details",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const studentId = req.params.id;

    try {
      // 1. Fetch Student Profile
      const { data: student, error: studentError } = await supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("id", studentId)
        .eq("school_id", schoolId)
        .single();

      if (studentError || !student) {
        return res.status(404).json({ message: "Student not found" });
      }

      // 2. Fetch Current Enrollment (Class)
      const { data: enrollment, error: enrollmentError } = await supabaseAdmin
        .from("enrollments")
        .select("*, classes(*)")
        .eq("student_id", studentId)
        .eq("status", "Active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // 2.5 Fetch subjects assigned to the class
      let classSubjects: any[] = [];
      if (enrollment?.class_id) {
        const { data: csData } = await supabaseAdmin
          .from("class_subjects")
          .select("subjects(name, code, department)")
          .eq("class_id", enrollment.class_id);
        if (csData) classSubjects = csData;
      }

      // 3. Fetch Academic Performance (Grades)
      // Join with subjects to get subject names
      const { data: grades, error: gradesError } = await supabaseAdmin
        .from("student_grades")
        .select("*, subjects(name, code, department)")
        .eq("student_id", studentId)
        .order("academic_year", { ascending: false })
        .order("term", { ascending: false });

      // 3.5 Fetch Enrolled Subjects
      // Get subjects explicitly assigned to the student
      const { data: enrolledSubjects, error: subjectsError } =
        await supabaseAdmin
          .from("student_subjects")
          .select("subjects(name, code)")
          .eq("student_id", studentId);
      //.eq('academic_year', enrollment?.academic_year || new Date().getFullYear().toString()); // Optional: filter by year

      if (subjectsError) {
        console.error("Error fetching student subjects:", subjectsError);
      }

      // 4. Fetch Attendance Stats
      let attendanceStats;
      try {
        // Try fetching with term/year columns
        const { data, error } = await supabaseAdmin
          .from("attendance")
          .select("status, academic_year, term")
          .eq("student_id", studentId);

        if (error) throw error;
        attendanceStats = data;
      } catch (e: any) {
        // Fallback if columns don't exist
        console.warn(
          "Fetching attendance with term columns failed, falling back to basic fetch:",
          e.message,
        );
        const { data, error } = await supabaseAdmin
          .from("attendance")
          .select("status")
          .eq("student_id", studentId);

        if (!error) attendanceStats = data;
      }

      // Get current settings for term-specific stats
      const settings = await ensureSchoolSettings(schoolId);
      const currentAcademicYear =
        settings?.academic_year || new Date().getFullYear().toString();
      const currentTerm = settings?.current_term || "Term 1";

      const attendanceSummary = {
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        total: 0,
        rate: 0,
        overall: {
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          total: 0,
          rate: 0,
        },
      };

      if (attendanceStats) {
        attendanceStats.forEach((record: any) => {
          const status =
            record.status?.toLowerCase() as keyof typeof attendanceSummary;

          // Overall Stats
          if (attendanceSummary.overall.hasOwnProperty(status)) {
            (attendanceSummary.overall as any)[status]++;
          }
          attendanceSummary.overall.total++;

          // Current Term Stats (Default)
          // If record has no year/term (fallback mode), count it as current to show something
          const isCurrent =
            (record.academic_year === currentAcademicYear &&
              record.term === currentTerm) ||
            (!record.academic_year && !record.term);

          if (isCurrent) {
            if (attendanceSummary.hasOwnProperty(status)) {
              (attendanceSummary as any)[status]++;
            }
            attendanceSummary.total++;
          }
        });

        // Calculate Rates - Overall
        attendanceSummary.overall.rate =
          attendanceSummary.overall.total > 0
            ? Math.round(
                ((attendanceSummary.overall.present +
                  attendanceSummary.overall.late) /
                  attendanceSummary.overall.total) *
                  100,
              )
            : 0;

        // Calculate Rates - Current Term
        attendanceSummary.rate =
          attendanceSummary.total > 0
            ? Math.round(
                ((attendanceSummary.present + attendanceSummary.late) /
                  attendanceSummary.total) *
                  100,
              )
            : 0;
      }

      // 5. Structure the Response
      // Combine subjects from different sources
      const allSubjectNames = new Set<string>();
      
      // Add class-based subjects
      classSubjects.forEach((cs: any) => {
        if (cs.subjects?.name) allSubjectNames.add(cs.subjects.name);
      });
      
      // Add student-specific subjects
      enrolledSubjects?.forEach((s: any) => {
        if (s.subjects?.name) allSubjectNames.add(s.subjects.name);
      });
      
      // Add subjects from grades (fallback/historical)
      grades?.forEach((g: any) => {
        if (g.subjects?.name) allSubjectNames.add(g.subjects.name);
      });

      const { count: tuitionCount } = await supabaseAdmin
        .from('fee_structures')
        .select('*', { count: 'exact', head: true })
        .eq('school_id', schoolId)
        .eq('fee_type', 'tuition');
      
      const noTuitionFeesSet = tuitionCount === 0;

      const response = {
        profile: {
          ...student,
          enrollment_status:
            normalizeStudentEnrollmentStatus(student.enrollment_status) || student.enrollment_status,
          className: enrollment?.classes?.name || student.grade || "Unassigned",
          academicYear:
            enrollment?.academic_year || new Date().getFullYear().toString(),
          fees_status: noTuitionFeesSet && (!student.fees_status || student.fees_status === "Pending")
              ? "Paid/Free Education"
              : (student.fees_status || "Pending"),
        },
        academics: {
          enrollment,
          grades: grades || [],
          subjects: Array.from(allSubjectNames),
        },
        attendance: attendanceSummary,
      };

      res.json(response);
    } catch (error: any) {
      console.error("[Student Details] Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// Helper to generate a unique student number
async function generateUniqueStudentNumber(): Promise<string> {
  let isUnique = false;
  let studentNumber = "";
  let attempts = 0;
  const MAX_ATTEMPTS = 10;
  
  const now = new Date();
  const year = now.getFullYear().toString(); // 4 digits

  while (!isUnique && attempts < MAX_ATTEMPTS) {
    attempts++;
    
    // Start with 4 digits, scale to 5 digits after 3 failed attempts, and 6 digits after 6 failed attempts
    let digits = 4;
    if (attempts > 6) {
      digits = 6;
    } else if (attempts > 3) {
      digits = 5;
    }

    const min = Math.pow(10, digits - 1);
    const max = Math.pow(10, digits) - 1;
    const random = Math.floor(min + Math.random() * (max - min + 1)).toString();
    studentNumber = `${year}${random}`;

    // Check uniqueness
    const { count, error } = await supabaseAdmin
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("student_number", studentNumber);

    if (error) {
      console.error(`[StudentNumber] Error checking uniqueness:`, error);
      throw new Error(`Database error verifying student number uniqueness: ${error.message}`);
    }

    if (count === 0) {
      isUnique = true;
    }
  }

  if (!isUnique) {
    // Ultimate fallback if all attempts fail (e.g. extreme concurrency / lockups)
    // Generate a timestamp-based number to guarantee uniqueness
    console.warn(`[StudentNumber] Failed to generate a unique random student number after ${MAX_ATTEMPTS} attempts. Using fallback timestamp.`);
    const timestampPart = Date.now().toString().slice(-6); // last 6 digits of timestamp
    const randomPart = Math.floor(100 + Math.random() * 900).toString(); // 3 random digits
    studentNumber = `${year}${timestampPart}${randomPart}`;
  }

  return studentNumber;
}

// Helper to generate a unique staff number
async function generateUniqueStaffNumber(): Promise<string> {
  let isUnique = false;
  let staffNumber = "";
  let attempts = 0;
  const MAX_ATTEMPTS = 5;

  while (!isUnique && attempts < MAX_ATTEMPTS) {
    attempts++;
    // Generate format: T + YYYY + Random 4 digits (e.g., T20241234)
    const now = new Date();
    const year = now.getFullYear().toString();
    const random = Math.floor(1000 + Math.random() * 9000).toString();
    staffNumber = `T${year}${random}`;

    // Check uniqueness
    const { count, error } = await supabaseAdmin
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("staff_number", staffNumber);

    if (error) {
      console.error(`[StaffNumber] Error checking uniqueness:`, error);
      throw new Error(`Database error verifying staff number uniqueness: ${error.message}`);
    }

    if (count === 0) {
      isUnique = true;
    }
  }

  if (!isUnique) {
    throw new Error("Failed to generate a unique staff number after multiple attempts.");
  }

  return staffNumber;
}

// Helper to generate a simple random password
function generateSimplePassword() {
  const adjectives = ["Happy", "Bright", "Swift", "Brave", "Cool", "Kind", "Smart", "Wise", "Fast", "Strong", "Calm", "Bold"];
  const nouns = ["Lion", "Eagle", "Tiger", "Star", "Sun", "Moon", "River", "Forest", "Wolf", "Hawk", "Peak", "Lake"];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const num = Math.floor(Math.random() * 90) + 10; // 10-99
  return `${adj}${noun}${num}`;
}


// POST /api/school/create-student
router.post(
  "/create-student",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const {
      email,
      password,
      name,
      grade: classId,
      guardian,
      gender,
    } = req.body;

    try {
      // 1. Generate Student Number
      const studentNumber = await generateUniqueStudentNumber();

      // 2. Get Class Name (for the profiles.grade column fallback)
      let className = "Unassigned";
      if (classId) {
        const { data: classData } = await supabaseAdmin
          .from("classes")
          .select("name")
          .eq("id", classId)
          .single();
        if (classData) className = classData.name;
      }

      // 3. Determine Email to use
      const emailToUse =
        email && email.trim() !== ""
          ? email
          : `${studentNumber}@student.muchi.app`;
      
      const simplePassword = generateSimplePassword();
      const passwordToUse = password || simplePassword;

      // 4. Create Auth User
      const { data: user, error: userError } =
        await supabaseAdmin.auth.admin.createUser({
          email: emailToUse,
          password: passwordToUse,
          email_confirm: true,
          user_metadata: {
            full_name: name,
            role: "student",
            school_id: schoolId,
          },
        });

      if (userError) throw userError;

      // 5. Update Profile with extra details (Use UPSERT to handle race condition with trigger)
      if (user.user) {
        const { error: profileError } = await supabaseAdmin
          .from("profiles")
          .upsert({
            id: user.user.id,
            school_id: schoolId,
            full_name: name,
            email: emailToUse,
            role: "student",
            grade: className,
            guardian_name: guardian,
            gender: gender ? (gender.toLowerCase().trim().startsWith('m') ? 'Male' : gender.toLowerCase().trim().startsWith('f') ? 'Female' : 'Other') : null,
            student_number: studentNumber,
            temp_password: simplePassword,
            enrollment_status: "Active",
            fees_status: "Pending",
            is_temp_password: true,
            temp_password_set_at: new Date().toISOString(),
            temp_password_expires_at: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' });


        if (profileError)
          console.error("Error updating student profile:", profileError);

        // 6. Create Enrollment Record
        if (classId) {
          const { error: enrollError } = await supabaseAdmin
            .from("enrollments")
            .insert({
              student_id: user.user.id,
              class_id: classId,
              academic_year: new Date().getFullYear().toString(),
              status: "Active",
            });

          if (enrollError)
            console.error("Error creating enrollment:", enrollError);
        }
      }

      res.status(201).json({
        message: "Student created successfully",
        user: user.user,
        studentNumber: studentNumber,
        emailUsed: emailToUse,
      });

      // Notify system admins asynchronously
      (async () => {
        try {
          const { data: school } = await supabaseAdmin
            .from("schools")
            .select("name")
            .eq("id", schoolId)
            .single();
          const schoolName = school?.name || "Unknown School";

          await notifySystemAdmins(
            `[MUCHI Admin] New Student Added - ${name} (${schoolName})`,
            `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                <h2>New Student Registered</h2>
                <p><strong>Name:</strong> ${name}</p>
                <p><strong>Email:</strong> ${emailToUse}</p>
                <p><strong>Student Number:</strong> ${studentNumber}</p>
                <p><strong>Class:</strong> ${className}</p>
                <p><strong>School:</strong> ${schoolName}</p>
                <p><strong>Added By:</strong> ${profile.full_name}</p>
                <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
              </div>
            `,
            `New Student Registered\n\nName: ${name}\nEmail: ${emailToUse}\nStudent Number: ${studentNumber}\nClass: ${className}\nSchool: ${schoolName}\nAdded By: ${profile.full_name}\nTime: ${new Date().toLocaleString()}`
          );
        } catch (err) {
          console.error("Failed to notify system admins about new student:", err);
        }
      })();
    } catch (error: any) {
      console.error("Create Student Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/students/bulk
router.post(
  "/students/bulk",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    try {
      const profile = (req as any).profile;
      const schoolId = profile.school_id;
      const { students } = req.body;
      if (!students || !Array.isArray(students) || students.length === 0) {
        return res.status(400).json({ message: "No students provided" });
      }

      let importedCount = 0;
      const errors: any[] = [];

      // Fetch school settings to get the current academic year
      const { data: settings } = await supabaseAdmin
        .from("schools")
        .select("academic_year")
        .eq("id", schoolId)
        .single();

      const activeYear =
        settings?.academic_year || new Date().getFullYear().toString();

      // Fetch all classes once for the school to enable efficient matching
      const { data: allClassData } = await supabaseAdmin
        .from("classes")
        .select("id, name")
        .eq("school_id", schoolId);
      
      const schoolClasses = allClassData || [];

      // Process sequentially to avoid rate limits and ensure uniqueness
      const results: any[] = [];
      for (const student of students) {
      try {
        let existingId = null;
        let studentNumber = null;

        // Check if profile already exists by email if email is provided
        const emailCheck = student.email && student.email.trim() !== "" ? student.email.trim().toLowerCase() : null;
        if (emailCheck) {
          const { data: existingProfile } = await supabaseAdmin
            .from("profiles")
            .select("id, student_number")
            .ilike("email", emailCheck)
            .maybeSingle();
          if (existingProfile) {
            existingId = existingProfile.id;
            studentNumber = existingProfile.student_number;
          }
        }

        // Check by name if not matched by email and not forced.
        // Normalise the name before matching: strip trailing punctuation (e.g.
        // "PHIRI MISHEAL J." → "PHIRI MISHEAL J") so that re-imports of lists
        // with abbreviated middle-name initials don't slip past the duplicate guard.
        let isPotentialDuplicate = false;
        let duplicateMessage = "";
        if (!existingId && student.name && student.name.trim() && !student.forceCreate) {
          const normalisedName = student.name.trim().replace(/[.\s]+$/, '').trim();

          // Primary check: exact normalised name (case-insensitive)
          let existingProfileByName: any = null;
          const { data: exactMatch } = await supabaseAdmin
            .from("profiles")
            .select("id, student_number, email, full_name")
            .eq("school_id", schoolId)
            .eq("role", "student")
            .ilike("full_name", normalisedName)
            .maybeSingle();

          if (exactMatch) {
            existingProfileByName = exactMatch;
          } else if (normalisedName !== student.name.trim()) {
            // Fallback: also try the original name (with punctuation) in case it
            // was stored with the trailing dot in the DB
            const { data: originalMatch } = await supabaseAdmin
              .from("profiles")
              .select("id, student_number, email, full_name")
              .eq("school_id", schoolId)
              .eq("role", "student")
              .ilike("full_name", student.name.trim())
              .maybeSingle();
            if (originalMatch) existingProfileByName = originalMatch;
          }

          if (existingProfileByName) {
            isPotentialDuplicate = true;
            duplicateMessage = `A student named '${student.name}' already exists with student number '${existingProfileByName.student_number || "N/A"}'.`;
          }
        }

        if (isPotentialDuplicate) {
          results.push({
            name: student.name,
            status: "Duplicate",
            message: duplicateMessage
          });
          continue;
        }

        if (!studentNumber) {
          studentNumber = await generateUniqueStudentNumber();
        }
        const emailToUse =
          student.email && student.email.trim() !== ""
            ? student.email
            : `${studentNumber}@student.muchi.app`;

        // Generate simple random password
        const simplePassword = generateSimplePassword();
        const tempExpiresAt = new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000);
        
        let isNewAuthUser = false;
        let createdUserId = null;

        const { data: user, error: userError } =
          await supabaseAdmin.auth.admin.createUser({
            email: emailToUse,
            password: simplePassword,
            email_confirm: true,
            user_metadata: {
              full_name: student.name,
              role: "student",
              school_id: schoolId,
            },
          });
        if (userError) {
          // email_exists (code 422): the auth user already exists — this happens
          // when a previous import attempt timed out on Vercel/Cloudflare and the
          // client showed rows as "Error" even though the auth user was created.
          if (userError.code === 'email_exists' || userError.message?.includes('already registered') || userError.message?.includes('already exists')) {
            console.warn(`[BulkStudent] Email ${emailToUse} already exists — checking profile for ${student.name}`);

            // Fast path: check if a profile with this email already exists
            const { data: existingByEmail } = await supabaseAdmin
              .from('profiles')
              .select('id, school_id, role, student_number, full_name')
              .ilike('email', emailToUse)
              .maybeSingle();

            if (existingByEmail) {
              // Profile exists — student was fully imported in a previous run
              console.info(`[BulkStudent] Already imported: ${student.name} (profile ${existingByEmail.id})`);
              importedCount++;
              results.push({ name: student.name, status: 'Success' });
              continue;
            }

            // Profile is missing but auth user exists (orphaned record from a
            // timed-out import). Flag as duplicate with a human-readable message
            // so the admin knows to check — do NOT call listUsers (it's too slow
            // and causes HTTP 524 timeouts on Cloudflare).
            console.warn(`[BulkStudent] Orphaned auth user for ${student.name} — flagging for manual review`);
            results.push({
              name: student.name,
              status: 'Duplicate',
              message: `${student.name} is already registered in the system. If this is unexpected, please contact support.`,
            });
            continue;
          } else {
            throw userError;
          }
        } else {
          isNewAuthUser = true;
          createdUserId = user.user.id;
        }

        // 3. Update Profile with extra details (Use UPSERT with onConflict)
        if (createdUserId) {
          const { error: profileError } = await supabaseAdmin
            .from("profiles")
            .upsert({
              id: createdUserId,
              school_id: schoolId,
              full_name: student.name,
              email: emailToUse,
              role: "student",
              grade: student.grade,
              guardian_name: student.guardian,
              gender: student.gender,
              student_number: studentNumber,
              temp_password: simplePassword,
              enrollment_status: "Active",
              fees_status: "Pending",
              is_temp_password: true,
              temp_password_set_at: new Date().toISOString(),
              temp_password_expires_at: tempExpiresAt.toISOString(),
              updated_at: new Date().toISOString(),
            }, { onConflict: 'id' });


          if (profileError) {
            // ROLLBACK: If profile creation fails, delete the "ghost" Auth user
            if (isNewAuthUser) {
              console.warn(`[BulkStudent] Profile creation failed. Rolling back Auth User: ${createdUserId}`);
              await supabaseAdmin.auth.admin.deleteUser(createdUserId);
            }
            throw profileError;
          }

          // 4. Handle Enrollment (Try to find class by name)
            // Use the robust matching utility
            const classData = findBestClassMatch(student.grade, schoolClasses);

            if (classData) {
              // 1. Clear any existing active enrollment for this year to avoid conflicts
              // and ensure the student is only in one class per year.
              await supabaseAdmin
                .from("enrollments")
                .delete()
                .eq("student_id", createdUserId)
                .eq("academic_year", activeYear);

              // 2. Create the new enrollment
              await supabaseAdmin.from("enrollments").insert({
                student_id: createdUserId,
                class_id: classData.id,
                academic_year: activeYear,
                status: "Active",
              });

              // 3. Update profile grade with official name
              await supabaseAdmin
                .from("profiles")
                .update({ grade: classData.name })
                .eq("id", createdUserId);
            }

          importedCount++;
          results.push({ name: student.name, status: "Success" });
        }
      } catch (error: any) {
        console.error(`Error importing student ${student.name}:`, error);
        // Translate internal errors into user-friendly messages
        const rawMsg: string = error.message || '';
        let friendlyMsg: string;
        if (rawMsg.includes('duplicate') || rawMsg.includes('already') || rawMsg.includes('email_exists')) {
          friendlyMsg = `${student.name} could not be imported — a student with this email already exists. Please verify manually.`;
        } else if (rawMsg.includes('password') || rawMsg.includes('auth')) {
          friendlyMsg = `${student.name} could not be imported due to an account setup issue. Please try again or contact support.`;
        } else if (rawMsg.includes('network') || rawMsg.includes('timeout') || rawMsg.includes('fetch')) {
          friendlyMsg = `${student.name} could not be imported — network timeout. Please retry the import.`;
        } else if (rawMsg.includes('invalid') || rawMsg.includes('validation')) {
          friendlyMsg = `${student.name} has invalid data. Please check the name, email, grade or gender and try again.`;
        } else {
          friendlyMsg = `${student.name} could not be imported. Please try again or contact support if the problem persists.`;
        }
        errors.push({ name: student.name, error: rawMsg });
        results.push({ name: student.name, status: 'Error', message: friendlyMsg });
      }

    }

      res.json({
        message: "Bulk import completed",
        importedCount,
        total: students.length,
        errors,
        results,
        success: errors.length === 0,
      });

      // Notify system admins asynchronously
      (async () => {
        try {
          if (importedCount > 0) {
            const { data: school } = await supabaseAdmin
              .from("schools")
              .select("name")
              .eq("id", schoolId)
              .single();
            const schoolName = school?.name || "Unknown School";

            await notifySystemAdmins(
              `[MUCHI Admin] Bulk Students Imported - ${schoolName}`,
              `
                <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                  <h2>Bulk Students Import Completed</h2>
                  <p><strong>School:</strong> ${schoolName}</p>
                  <p><strong>Successfully Imported:</strong> ${importedCount} / ${students.length} students</p>
                  <p><strong>Added By:</strong> ${profile.full_name}</p>
                  <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
                </div>
              `,
              `Bulk Students Import Completed\n\nSchool: ${schoolName}\nSuccessfully Imported: ${importedCount} / ${students.length} students\nAdded By: ${profile.full_name}\nTime: ${new Date().toLocaleString()}`
            );
          }
        } catch (err) {
          console.error("Failed to notify system admins about bulk students import:", err);
        }
      })();
    } catch (error: any) {
      console.error("Bulk Import Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/students/re-match-classes
// maintenance endpoint to fix already uploaded data with mismatched formatting
router.post(
  "/students/re-match-classes",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. Fetch current academic year
      const { data: settings } = await supabaseAdmin
        .from("schools")
        .select("academic_year")
        .eq("id", schoolId)
        .single();
      const activeYear = settings?.academic_year || new Date().getFullYear().toString();

      // 2. Fetch all classes for the school
      const { data: classes } = await supabaseAdmin
        .from("classes")
        .select("id, name")
        .eq("school_id", schoolId);
      
      if (!classes || classes.length === 0) {
        return res.status(400).json({ message: "No classes found in the system. Create classes first." });
      }

      // 3. Fetch students who potentially need matching
      // We look for students who have a 'grade' string (raw from excel) 
      // but might not be enrolled in that specific class yet.
      const { data: students } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, grade")
        .eq("school_id", schoolId)
        .eq("role", "student")
        .not("grade", "is", null);

      if (!students || students.length === 0) {
        return res.json({ message: "No students with grade information found.", fixedCount: 0 });
      }

      let fixedCount = 0;
      const results = [];

      for (const student of students) {
        const bestMatch = findBestClassMatch(student.grade, classes);
        
        // Process ALL students for whom we can find a matching class — regardless
        // of whether the stored grade string already happens to equal the class
        // name.  A student could have the correct grade text but still have no
        // enrollment (e.g. import partially failed, or the class was created after
        // the import ran).
        if (bestMatch) {
          // Check if already enrolled in THIS specific matched class for THIS year
          const { data: existingEnrollment } = await supabaseAdmin
            .from("enrollments")
            .select("id, class_id")
            .eq("student_id", student.id)
            .eq("academic_year", activeYear)
            .maybeSingle();

          if (!existingEnrollment || existingEnrollment.class_id !== bestMatch.id) {
            // Fix / create enrollment
            if (existingEnrollment) {
              await supabaseAdmin
                .from("enrollments")
                .update({ class_id: bestMatch.id, status: "Active" })
                .eq("id", existingEnrollment.id);
            } else {
              await supabaseAdmin.from("enrollments").insert({
                student_id: student.id,
                class_id: bestMatch.id,
                academic_year: activeYear,
                status: "Active",
              });
            }

            // Always normalise the profile grade to the official class name so
            // that display and future lookups are consistent.
            await supabaseAdmin
              .from("profiles")
              .update({ grade: bestMatch.name })
              .eq("id", student.id);

            fixedCount++;
            results.push({
              student: student.full_name,
              from: student.grade,
              matchedTo: bestMatch.name,
            });
          } else if (student.grade !== bestMatch.name) {
            // Enrollment already points to the correct class, but the grade text
            // stored on the profile is still the raw / misformatted string.
            await supabaseAdmin
              .from("profiles")
              .update({ grade: bestMatch.name })
              .eq("id", student.id);

            fixedCount++;
            results.push({
              student: student.full_name,
              from: student.grade,
              matchedTo: bestMatch.name,
            });
          }
        }
      }

      res.json({
        message: `Successfully re-matched ${fixedCount} students to classes based on their records.`,
        fixedCount,
        details: results
      });
    } catch (error: any) {
      console.error("Re-match Classes Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/teachers/bulk
// Bulk import teachers from Excel data
router.post(
  "/teachers/bulk",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { teachers } = req.body;
    console.log(`[BulkTeacher] Received request with ${teachers?.length || 0} teachers`);

    if (!teachers || !Array.isArray(teachers) || teachers.length === 0) {
      return res.status(400).json({ message: "No teachers provided" });
    }

    let importedCount = 0;
    const errors: any[] = [];
    const results: any[] = [];

    // Pre-fetch all classes and subjects for the school to optimize matching
    const { data: schoolClasses } = await supabaseAdmin
      .from("classes")
      .select("id, name")
      .eq("school_id", schoolId);

    const { data: schoolSubjects } = await supabaseAdmin
      .from("subjects")
      .select("id, name, code")
      .eq("school_id", schoolId);

    // Fetch school details for ICT contact
    const { data: schoolDetails } = await supabaseAdmin
      .from("schools")
      .select("ict_name, ict_email, ict_phone")
      .eq("id", schoolId)
      .maybeSingle();

    const ictName = schoolDetails?.ict_name || "Not Configured";
    const ictEmail = schoolDetails?.ict_email || "Not Configured";
    const ictPhone = schoolDetails?.ict_phone || "Not Configured";

    for (const teacher of teachers) {
      try {
        // 1. Validate mandatory fields
        if (!teacher.name || typeof teacher.name !== "string" || !teacher.name.trim()) {
          throw new Error("Name is required");
        }
        
        let existingId = null;
        let staffNumber = null;
        
        const emailToUse = (teacher.email && teacher.email.trim() !== "") 
          ? teacher.email.trim().toLowerCase()
          : null;

        // 2. Check if a profile already exists
        if (emailToUse) {
          const { data: existingProfile } = await supabaseAdmin
            .from("profiles")
            .select("id, staff_number")
            .ilike("email", emailToUse)
            .maybeSingle();
          
          if (existingProfile) {
            existingId = existingProfile.id;
            staffNumber = existingProfile.staff_number;
          }
        }

        let isPotentialDuplicate = false;
        let duplicateMessage = "";

        // If not matched by email, match by exact name and school_id (only if we are not bypassing it)
        if (!existingId && teacher.name && teacher.name.trim() && !teacher.forceCreate) {
          const { data: existingProfileByName } = await supabaseAdmin
            .from("profiles")
            .select("id, staff_number, email")
            .eq("school_id", schoolId)
            .eq("role", "teacher")
            .ilike("full_name", teacher.name.trim())
            .maybeSingle();

          if (existingProfileByName) {
            isPotentialDuplicate = true;
            duplicateMessage = `A teacher named '${teacher.name}' already exists with email '${existingProfileByName.email || "N/A"}'.`;
          }
        }

        if (isPotentialDuplicate) {
          results.push({
            name: teacher.name,
            status: "Duplicate",
            message: duplicateMessage
          });
          continue;
        }

        // 4. Generate Staff Number if missing (for new or existing but migrated users)
        if (!staffNumber) {
          staffNumber = await generateUniqueStaffNumber();
        }

        // 3. Handle Auth User (Create if doesn't exist)
        let isNewAuthUser = false;
        if (!existingId) {
          const finalEmail = emailToUse || `${staffNumber}@teacher.muchi.app`;
          
          const { data: user, error: userError } =
            await supabaseAdmin.auth.admin.createUser({
              email: finalEmail,
              password: teacher.password || "12345678",
              email_confirm: true,
              user_metadata: {
                full_name: teacher.name,
                role: "teacher",
                school_id: schoolId,
              },
            });

          if (userError) {
            // If user already exists in Auth but not linked to a profile with this email
            if (userError.message.includes("already exists")) {
               throw new Error(`Email ${finalEmail} is already in use by another user.`);
            }
            throw userError;
          }
          existingId = user.user.id;
          isNewAuthUser = true;
        }

        // 5. Upsert Profile with latest details
        const { error: profileError } = await supabaseAdmin
          .from("profiles")
          .upsert({
            id: existingId,
            school_id: schoolId,
            full_name: teacher.name,
            email: emailToUse || `${staffNumber}@teacher.muchi.app`,
            role: "teacher",
            staff_number: staffNumber,
            username: teacher.username || null,
            phone_number: teacher.phone || null,
            department: teacher.department || null,
            subjects: Array.isArray(teacher.subjects) ? teacher.subjects : [],
            join_date: teacher.joinDate || new Date().toISOString().split("T")[0],
            employment_status: "Active",
            is_temp_password: true,
            temp_password_set_at: new Date().toISOString(),
            temp_password_expires_at: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' });

        if (profileError) {
          // 🚨 ROLLBACK: If profile creation fails, delete the "ghost" Auth user we just created
          if (isNewAuthUser) {
            console.warn(`[BulkTeacher] Profile creation failed. Rolling back Auth User: ${existingId}`);
            await supabaseAdmin.auth.admin.deleteUser(existingId);
          }
          throw profileError;
        }
        
        importedCount++;

        // Send email to Gmail or Yahoo users if new auth user
        const finalEmailStr = emailToUse || `${staffNumber}@teacher.muchi.app`;
        const emailLower = finalEmailStr.toLowerCase().trim();
        const isGmailOrYahoo = emailLower.endsWith('@gmail.com') || emailLower.endsWith('@yahoo.com');

        if (isNewAuthUser && isGmailOrYahoo) {
          const host = req.headers.host || "muchiapp.com";
          let loginUrl = "https://teacher.muchiapp.com/login";
          if (host.includes("localhost") || host.includes("127.0.0.1")) {
            loginUrl = "http://teacher.localhost:8080/login";
          }
          
          sendEmail({
            to: emailLower,
            subject: `Welcome to MUCHI, ${teacher.name}!`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; color: #1e293b;">
                <h2 style="color: #2563eb; margin-bottom: 20px;">Welcome to MUCHI, ${teacher.name}!</h2>
                <p>Dear ${teacher.name},</p>
                <p>We are absolutely thrilled to welcome you to the teaching team! Your MUCHI Portal account has been successfully created. You can now log in to manage your classes, student attendance, assignments, and grades.</p>
                
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 15px; margin: 20px 0;">
                  <h3 style="margin-top: 0; color: #475569;">Your Account Credentials:</h3>
                  <p style="margin: 8px 0;"><strong>Staff Number:</strong> <code>${staffNumber}</code></p>
                  <p style="margin: 8px 0;"><strong>Email / Username:</strong> <code>${emailLower}</code></p>
                  <p style="margin: 8px 0;"><strong>Temporary Password:</strong> <code>${teacher.password || "12345678"}</code></p>
                </div>

                <p style="margin-bottom: 25px;">Please click the button below to open the portal and sign in. You will be prompted to complete your profile registration upon your first login.</p>
                
                <div style="text-align: center; margin: 30px 0;">
                  <a href="${loginUrl}" target="_blank" style="background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Log In to Teacher Portal</a>
                </div>
                
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 15px; margin: 20px 0;">
                  <h4 style="margin-top: 0; color: #475569; font-size: 13px;">School ICT Support Contact:</h4>
                  <p style="margin: 4px 0; font-size: 13px;"><strong>Name:</strong> ${ictName}</p>
                  <p style="margin: 4px 0; font-size: 13px;"><strong>Email:</strong> ${ictEmail}</p>
                  <p style="margin: 4px 0; font-size: 13px;"><strong>Phone:</strong> ${ictPhone}</p>
                </div>
                
                <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 25px 0;" />
                <p style="font-size: 12px; color: #64748b; text-align: center;">If you have any questions or require support setting up your account, please contact your school's ICT support contact listed above.</p>
              </div>
            `,
            text: `Welcome to MUCHI, ${teacher.name}!\n\nStaff Number: ${staffNumber}\nEmail: ${emailLower}\nTemporary Password: ${teacher.password || "12345678"}\n\nLogin here: ${loginUrl}\n\nICT Support Contact Details:\nName: ${ictName}\nEmail: ${ictEmail}\nPhone: ${ictPhone}`
          }).catch(err => {
            console.error(`[BulkTeacher] Failed to send email to ${emailLower}:`, err);
          });
        }
        
        let warningMsg = "";
        // 6. Handle Class/Subject Assignments automatically if classes and subjects are provided
        if (teacher.classes && Array.isArray(teacher.classes) && teacher.subjects && Array.isArray(teacher.subjects)) {
          const warnings: string[] = [];
          for (const className of teacher.classes) {
            // Find class ID by name (case-insensitive, trimmed)
            const matchedClass = schoolClasses?.find(
              (c) => c.name.trim().toLowerCase() === className.trim().toLowerCase()
            );

            if (!matchedClass) {
              warnings.push(`Class '${className}' not found.`);
              continue;
            }

            for (const subjectName of teacher.subjects) {
              // Find subject ID by name or code (case-insensitive, trimmed)
              const matchedSubject = schoolSubjects?.find(
                (s) =>
                  s.name.trim().toLowerCase() === subjectName.trim().toLowerCase() ||
                  s.code.trim().toLowerCase() === subjectName.trim().toLowerCase()
              );

              if (!matchedSubject) {
                warnings.push(`Subject '${subjectName}' not found.`);
                continue;
              }

              // Create or update class_subjects mapping
              const { error: assignError } = await supabaseAdmin
                .from("class_subjects")
                .upsert(
                  {
                    class_id: matchedClass.id,
                    subject_id: matchedSubject.id,
                    teacher_id: existingId,
                  },
                  { onConflict: "class_id, subject_id, teacher_id" }
                );

              if (assignError) {
                console.error(`Failed to assign teacher to ${className} - ${subjectName}:`, assignError);
                warnings.push(`Failed to assign to ${className} - ${subjectName}.`);
              }
            }
          }
          if (warnings.length > 0) {
            warningMsg = warnings.join(" ");
          }
        }

        results.push({ 
          name: teacher.name, 
          status: "Success", 
          message: warningMsg || undefined 
        });
        
      } catch (error: any) {
        console.error(`Error importing teacher ${teacher.name}:`, error);
        errors.push({ name: teacher.name, error: error.message });
        results.push({ name: teacher.name, status: "Error", message: error.message });
      }
    }

    res.json({
      message: "Bulk import completed",
      importedCount,
      total: teachers.length,
      errors,
      results,
      success: errors.length === 0,
    });

    // Notify system admins asynchronously
    (async () => {
      try {
        if (importedCount > 0) {
          const { data: school } = await supabaseAdmin
            .from("schools")
            .select("name")
            .eq("id", schoolId)
            .single();
          const schoolName = school?.name || "Unknown School";

          await notifySystemAdmins(
            `[MUCHI Admin] Bulk Teachers Imported - ${schoolName}`,
            `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                <h2>Bulk Teachers Import Completed</h2>
                <p><strong>School:</strong> ${schoolName}</p>
                <p><strong>Successfully Imported:</strong> ${importedCount} / ${teachers.length} teachers</p>
                <p><strong>Added By:</strong> ${profile.full_name}</p>
                <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
              </div>
            `,
            `Bulk Teachers Import Completed\n\nSchool: ${schoolName}\nSuccessfully Imported: ${importedCount} / ${teachers.length} teachers\nAdded By: ${profile.full_name}\nTime: ${new Date().toLocaleString()}`
          );
        }
      } catch (err) {
        console.error("Failed to notify system admins about bulk teachers import:", err);
      }
    })();
  },
);

// PUT /api/school/students/:id
// Update a student
router.put(
  "/students/:id",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const {
      firstName,
      lastName,
      grade: classId,
      gender,
      guardian,
      status,
      fees,
      email,
      phone_number,
      address,
      date_of_birth,
      guardian_contact,
    } = req.body;

    try {
      // 1. Verify student belongs to this school
      const { data: studentCheck, error: checkError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (checkError || !studentCheck) {
        return res
          .status(404)
          .json({ message: "Student not found in this school" });
      }

      // 2. Get Class Name (fallback)
      let className = "Unassigned";
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          classId,
        );

      if (isUuid) {
        const { data: classData } = await supabaseAdmin
          .from("classes")
          .select("name")
          .eq("id", classId)
          .single();
        if (classData) className = classData.name;
      } else {
        className = classId;
      }

      // 3. Update Profile
      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update({
          full_name: `${firstName} ${lastName}`,
          grade: className,
          gender,
          guardian_name: guardian,
          enrollment_status: normalizeStudentEnrollmentStatus(status) ?? status,
          fees_status: fees,
          phone_number,
          address,
          date_of_birth: date_of_birth || null,
          guardian_contact,
        })
        .eq("id", id);

      if (updateError) throw updateError;

      // 4. Update Enrollment if classId is a UUID
      if (isUuid) {
        // Retrieve the current academic year from school settings
        const settings = await ensureSchoolSettings(schoolId);
        const academicYear =
          settings?.academic_year || new Date().getFullYear().toString();

        // Check for existing enrollment in this academic year
        const { data: existingEnrollment } = await supabaseAdmin
          .from("enrollments")
          .select("id")
          .eq("student_id", id)
          .eq("academic_year", academicYear)
          .maybeSingle();

        let enrollmentId = existingEnrollment?.id;

        if (existingEnrollment) {
          // Update existing enrollment
          const { error: enrollUpdateError } = await supabaseAdmin
            .from("enrollments")
            .update({
              class_id: classId,
              status: "Active",
            })
            .eq("id", existingEnrollment.id);

          if (enrollUpdateError) throw enrollUpdateError;
        } else {
          // Create new enrollment
          const { data: newEnrollment, error: enrollInsertError } =
            await supabaseAdmin
              .from("enrollments")
              .insert({
                student_id: id,
                class_id: classId,
                academic_year: academicYear,
                status: "Active",
              })
              .select()
              .single();

          if (enrollInsertError) throw enrollInsertError;
          enrollmentId = newEnrollment.id;
        }

        // Auto-subscribe to class subjects
        try {
          // Fetch subjects for the new class
          const { data: classSubjects, error: subjectsError } =
            await supabaseAdmin
              .from("class_subjects")
              .select("subject_id")
              .eq("class_id", classId);

          if (subjectsError) {
            console.error("Error fetching class subjects:", subjectsError);
          } else if (classSubjects && classSubjects.length > 0 && enrollmentId) {
            // Clear existing subjects for this enrollment (if any)
            const { error: deleteError } = await supabaseAdmin
              .from("student_subjects")
              .delete()
              .eq("enrollment_id", enrollmentId);

            if (deleteError) {
              if (deleteError.code !== "42P01") {
                console.error("Error clearing student subjects:", deleteError);
              }
            } else {
              // Insert new subjects matching the new class's subjects
              const studentSubjects = classSubjects.map((cs: any) => ({
                student_id: id,
                subject_id: cs.subject_id,
                class_id: classId,
                academic_year: academicYear,
                enrollment_id: enrollmentId,
              }));

              const { error: insertError } = await supabaseAdmin
                .from("student_subjects")
                .insert(studentSubjects);

              if (insertError) {
                console.error("Error auto-subscribing subjects:", insertError);
              }
            }
          }
        } catch (subError) {
          console.error("Auto-subscription failed (non-critical):", subError);
        }
      }

      // 5. Update Email if provided (requires auth admin)
      if (email) {
        if (typeof id === "string") {
          const { error: emailError } =
            await supabaseAdmin.auth.admin.updateUserById(id, { email });
          if (emailError)
            console.warn("Failed to update email in auth:", emailError);
        }
      }

      res.json({ message: "Student updated successfully" });
    } catch (error: any) {
      console.error("Update Student Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- APPLICATION MANAGEMENT ENDPOINTS ---

// GET /api/school/applications
router.get(
  "/applications",
  requireSchoolRole([...ADMIN_ROLES]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;

    try {
      const { data, error } = await supabaseAdmin
        .from("student_applications")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Applications Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/applications/:id
router.put(
  "/applications/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;
    const { id } = req.params;
    const { status } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("student_applications")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Application Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/applications/:id/approve-enroll
router.post(
  "/applications/:id/approve-enroll",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;
    const { id } = req.params;
    const { classId, academicYear, password } = req.body;

    if (!classId || !academicYear || !password) {
      return res
        .status(400)
        .json({
          message: "Class, Academic Year, and temporary Password are required",
        });
    }

    try {
      // 1. Get Application
      const { data: application, error: appError } = await supabaseAdmin
        .from("student_applications")
        .select("*")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (appError || !application) {
        return res.status(404).json({ message: "Application not found" });
      }

      // 2. Create Auth User
      const studentEmail = application.email.toLowerCase().trim();
      const { data: authData, error: authError } =
        await supabaseAdmin.auth.admin.createUser({
          email: studentEmail,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: application.full_name,
            role: "student",
            school_id: schoolId,
          },
        });

      if (authError) throw authError;

      // 3. Create or Update Profile
      const studentNumber = await generateUniqueStudentNumber();
      const { error: profileError } = await supabaseAdmin
        .from("profiles")
        .upsert(
          {
            id: authData.user.id,
            role: "student",
            school_id: schoolId,
            full_name: application.full_name,
            email: studentEmail,
            phone_number: application.phone_number,
            guardian_name: application.guardian_name,
            guardian_contact: application.guardian_phone,
            grade: application.grade_level,
            student_number: studentNumber,
            enrollment_status: "Active",
          },
          { onConflict: "id" },
        );

      if (profileError) {
        await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
        throw profileError;
      }

      // 4. Create Enrollment
      const { error: enrollError } = await supabaseAdmin
        .from("enrollments")
        .insert({
          student_id: authData.user.id,
          class_id: classId,
          academic_year: academicYear,
          status: "Active",
        });

      if (enrollError) throw enrollError;

      // 5. Update Application Status
      const { error: statusError } = await supabaseAdmin
        .from("student_applications")
        .update({ status: "approved", updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("school_id", schoolId);

      if (statusError) {
        console.error("Failed to update application status:", statusError);
        // We still return success since the student was created and enrolled,
        // but the application record might need manual update.
      }

      res.status(200).json({
        message: "Student approved and enrolled successfully",
        studentId: authData.user.id,
        email: application.email,
        studentNumber,
      });
    } catch (error: any) {
      console.error("Approve Enrollment Error:", error);
      res.status(400).json({ message: error.message });
    }
  },
);

// POST /api/school/students/:id/finance
// Update finance status
router.post(
  "/students/:id/finance",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ message: "Status is required" });
    }

    try {
      const { error } = await supabaseAdmin
        .from("profiles")
        .update({ fees_status: status })
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;

      res.json({ message: "Finance status updated successfully" });
    } catch (error: any) {
      console.error("Update Finance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/students/:id/enroll
// Enroll a student in a class
router.post(
  "/students/:id/enroll",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { classId, academicYear } = req.body;

    if (!classId || !academicYear) {
      return res
        .status(400)
        .json({ message: "Class ID and Academic Year are required" });
    }

    try {
      // Check for existing enrollment in this academic year
      const { data: existingEnrollment } = await supabaseAdmin
        .from("enrollments")
        .select("id")
        .eq("student_id", id)
        .eq("academic_year", academicYear)
        .maybeSingle();

      let enrollmentId = existingEnrollment?.id;

      if (existingEnrollment) {
        // Update existing enrollment
        const { error } = await supabaseAdmin
          .from("enrollments")
          .update({
            class_id: classId,
            status: "Active",
          })
          .eq("id", existingEnrollment.id);

        if (error) throw error;
      } else {
        // Create new enrollment
        const { data: newEnrollment, error } = await supabaseAdmin
          .from("enrollments")
          .insert({
            student_id: id,
            class_id: classId,
            academic_year: academicYear,
            status: "Active",
          })
          .select()
          .single();

        if (error) throw error;
        enrollmentId = newEnrollment.id;
      }

      // Auto-subscribe to class subjects
      try {
        // 1. Fetch subjects for the class
        const { data: classSubjects, error: subjectsError } =
          await supabaseAdmin
            .from("class_subjects")
            .select("subject_id")
            .eq("class_id", classId);

        if (subjectsError) {
          console.error("Error fetching class subjects:", subjectsError);
        } else if (classSubjects && classSubjects.length > 0 && enrollmentId) {
          // 2. Clear existing subjects for this enrollment (if any, e.g. class change)
          // We use try-catch here because student_subjects might not exist yet if migration failed
          const { error: deleteError } = await supabaseAdmin
            .from("student_subjects")
            .delete()
            .eq("enrollment_id", enrollmentId);

          if (deleteError) {
            // Ignore error if table doesn't exist, but log others
            if (deleteError.code !== "42P01")
              console.error("Error clearing student subjects:", deleteError);
          } else {
            // 3. Insert new subjects
            const studentSubjects = classSubjects.map((cs: any) => ({
              student_id: id,
              subject_id: cs.subject_id,
              class_id: classId,
              academic_year: academicYear,
              enrollment_id: enrollmentId,
            }));

            const { error: insertError } = await supabaseAdmin
              .from("student_subjects")
              .insert(studentSubjects);

            if (insertError)
              console.error("Error auto-subscribing subjects:", insertError);
          }
        }
      } catch (subError) {
        console.error("Auto-subscription failed (non-critical):", subError);
      }

      // Also update profile current grade/class for quick access
      // Get class name first
      const { data: classData } = await supabaseAdmin
        .from("classes")
        .select("name")
        .eq("id", classId)
        .single();
      if (classData) {
        await supabaseAdmin
          .from("profiles")
          .update({ grade: classData.name })
          .eq("id", id);
      }

      res.json({ message: "Enrollment updated successfully" });
    } catch (error: any) {
      console.error("Enrollment Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/promotions/class-students/:classId
// Fetch class students and calculate suggested promotions/graduations
router.get(
  "/promotions/class-students/:classId",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId } = req.params;

    try {
      // 1. Fetch class info
      const { data: classInfo, error: classError } = await supabaseAdmin
        .from("classes")
        .select("*")
        .eq("id", classId)
        .eq("school_id", schoolId)
        .single();

      if (classError || !classInfo) {
        return res.status(404).json({ message: "Class not found" });
      }

      // 2. Fetch school current academic year
      const { data: school, error: schoolError } = await supabaseAdmin
        .from("schools")
        .select("academic_year")
        .eq("id", schoolId)
        .single();

      if (schoolError || !school) {
        return res.status(404).json({ message: "School settings not found" });
      }

      const currentAcademicYear = school.academic_year || new Date().getFullYear().toString();

      // 3. Fetch active student enrollments for this class and academic year
      const { data: enrollments, error: enrollmentsError } = await supabaseAdmin
        .from("enrollments")
        .select(`
          student_id,
          profiles!inner(
            id,
            full_name,
            student_number,
            email,
            enrollment_status
          )
        `)
        .eq("school_id", schoolId)
        .eq("class_id", classId)
        .eq("academic_year", currentAcademicYear)
        .eq("profiles.enrollment_status", "Active");

      if (enrollmentsError) throw enrollmentsError;

      // 4. Fetch all classes in the school
      const { data: allClasses, error: classesError } = await supabaseAdmin
        .from("classes")
        .select("id, name, level")
        .eq("school_id", schoolId);

      if (classesError) throw classesError;

      // Parse level of current class
      const currentLevelVal = classInfo.level || classInfo.name.match(/\d+/)?.[0];
      const currentLevel = currentLevelVal ? parseInt(currentLevelVal) : null;
      let nextLevelClasses: any[] = [];
      let suggestedAction: "promote" | "graduate" = "promote";

      if (currentLevel !== null) {
        const nextLevel = currentLevel + 1;
        nextLevelClasses = allClasses.filter(c => {
          const lVal = c.level || c.name.match(/\d+/)?.[0];
          return lVal && parseInt(lVal) === nextLevel;
        });
      }

      if (nextLevelClasses.length === 0) {
        suggestedAction = "graduate";
      }

      const getCleanSuffix = (className: string, levelStr: string) => {
        const regex = new RegExp(`grade\\s*${levelStr}|${levelStr}`, "i");
        return className.replace(regex, "").replace(/[-\s]+/g, "").trim().toLowerCase();
      };

      const currentLevelStr = currentLevel !== null ? currentLevel.toString() : "";
      const currentSuffix = getCleanSuffix(classInfo.name, currentLevelStr);

      // Helper to find best target class
      const findSuggestedClassId = () => {
        if (nextLevelClasses.length === 0) return null;
        if (nextLevelClasses.length === 1) return nextLevelClasses[0].id;

        // Try suffix match
        const nextLevelStr = (currentLevel! + 1).toString();
        const suffixMatches = nextLevelClasses.filter(c => {
          const targetSuffix = getCleanSuffix(c.name, nextLevelStr);
          return targetSuffix === currentSuffix && currentSuffix !== "";
        });

        if (suffixMatches.length > 0) return suffixMatches[0].id;

        // Try substring match
        const substringMatches = nextLevelClasses.filter(c => {
          const targetSuffix = getCleanSuffix(c.name, nextLevelStr);
          return (targetSuffix.includes(currentSuffix) || currentSuffix.includes(targetSuffix)) && currentSuffix !== "";
        });

        if (substringMatches.length > 0) return substringMatches[0].id;

        // Default to the first one
        return nextLevelClasses[0].id;
      };

      const suggestedClassId = findSuggestedClassId();

      const students = (enrollments || []).map((e: any) => {
        const profile = e.profiles;
        return {
          studentId: profile.id,
          fullName: profile.full_name,
          studentNumber: profile.student_number,
          email: profile.email,
          currentClassId: classId,
          currentClassName: classInfo.name,
          suggestedAction: suggestedAction,
          suggestedClassId: suggestedClassId
        };
      });

      res.json({
        students,
        allClasses,
        nextLevelClasses,
        currentAcademicYear
      });
    } catch (error: any) {
      console.error("Fetch Class Students for Promotions Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// ─── Bulk class upgrade helpers ─────────────────────────────────────────────

type PromotionClassRow = {
  id: string;
  name: string;
  level: string | null;
};

type PromotionStudentRow = {
  id: string;
  full_name: string | null;
  student_number: string | null;
  email: string | null;
  grade: string | null;
  enrollment_status: string | null;
};

type PromotionEnrollmentRow = {
  id: string;
  student_id: string;
  class_id: string;
  academic_year: string;
};

const promotionSummaryCache = new Map<string, { data: any; expiresAt: number }>();
const graduationCandidatesCache = new Map<string, { data: any; expiresAt: number }>();
const PROMOTION_SUMMARY_TTL_MS = 60_000;
const MAX_EXISTING_STUDENTS_FOR_BULK_MOVE = 5;

function parseClassLevelNumber(cls: { level?: string | null; name?: string | null }): number | null {
  for (const candidate of [cls?.level, cls?.name]) {
    if (candidate === null || candidate === undefined) continue;
    const match = String(candidate).match(/\d+/);
    if (match) {
      const value = parseInt(match[0], 10);
      if (!Number.isNaN(value)) return value;
    }
  }
  return null;
}

function getClassNameSuffix(className: string, level: number | null): string {
  if (!className) return "";
  let cleaned = className;
  if (level !== null) {
    const regex = new RegExp(`grade\\s*${level}|${level}`, "i");
    cleaned = cleaned.replace(regex, "");
  }
  return cleaned.replace(/[-\s]+/g, "").trim().toLowerCase();
}

function getNextLevelClassesForSource(
  sourceClass: PromotionClassRow,
  allClasses: PromotionClassRow[]
): PromotionClassRow[] {
  const sourceLevel = parseClassLevelNumber(sourceClass);
  if (sourceLevel === null) return [];
  const nextLevel = sourceLevel + 1;
  return allClasses.filter((c) => parseClassLevelNumber(c) === nextLevel);
}

function findSuggestedNextClassId(
  sourceClass: PromotionClassRow,
  nextLevelClasses: PromotionClassRow[]
): string | null {
  if (nextLevelClasses.length === 0) return null;
  if (nextLevelClasses.length === 1) return nextLevelClasses[0].id;

  const sourceLevel = parseClassLevelNumber(sourceClass);
  const currentSuffix = getClassNameSuffix(sourceClass.name, sourceLevel);

  if (currentSuffix) {
    const suffixMatches = nextLevelClasses.filter(
      (c) => getClassNameSuffix(c.name, parseClassLevelNumber(c)) === currentSuffix
    );
    if (suffixMatches.length > 0) return suffixMatches[0].id;

    const substringMatches = nextLevelClasses.filter((c) => {
      const targetSuffix = getClassNameSuffix(c.name, parseClassLevelNumber(c));
      return targetSuffix !== "" && (targetSuffix.includes(currentSuffix) || currentSuffix.includes(targetSuffix));
    });
    if (substringMatches.length > 0) return substringMatches[0].id;
  }

  return nextLevelClasses[0].id;
}

function parseYearValue(value: string | null | undefined): number {
  if (!value) return 0;
  const match = String(value).match(/\d{4}/);
  if (match) return parseInt(match[0], 10);
  const parsed = parseInt(String(value), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function compareEnrollmentYearDesc(a: PromotionEnrollmentRow, b: PromotionEnrollmentRow): number {
  return parseYearValue(b.academic_year) - parseYearValue(a.academic_year);
}

async function loadPromotionContext(schoolId: string) {
  const [students, enrollments, classes, settings] = await Promise.all([
    fetchAll(
      supabaseAdmin
        .from("profiles")
        .select("id, full_name, student_number, email, grade, enrollment_status")
        .eq("school_id", schoolId)
        .eq("role", "student")
        .order("id", { ascending: true })
    ) as Promise<PromotionStudentRow[]>,
    fetchAll(
      supabaseAdmin
        .from("enrollments")
        .select("id, student_id, class_id, academic_year, profiles!inner(school_id)")
        .eq("profiles.school_id", schoolId)
        .order("id", { ascending: true })
    ) as Promise<PromotionEnrollmentRow[]>,
    fetchAll(
      supabaseAdmin
        .from("classes")
        .select("id, name, level")
        .eq("school_id", schoolId)
        .order("id", { ascending: true })
    ) as Promise<PromotionClassRow[]>,
    ensureSchoolSettings(schoolId),
  ]);

  const classById = new Map<string, PromotionClassRow>();
  for (const cls of classes || []) classById.set(cls.id, cls);

  const enrollmentsByStudent = new Map<string, PromotionEnrollmentRow[]>();
  for (const enrollment of enrollments || []) {
    const list = enrollmentsByStudent.get(enrollment.student_id);
    if (list) list.push(enrollment);
    else enrollmentsByStudent.set(enrollment.student_id, [enrollment]);
  }

  const activeStudents = (students || []).filter(
    (s) => (s.enrollment_status || "Active") === "Active"
  );

  return {
    schoolAcademicYear: (settings?.academic_year || new Date().getFullYear().toString()) as string,
    finalGrade: resolveFinalGrade(settings?.final_grade, classes || []),
    students: activeStudents,
    enrollmentsByStudent,
    classes: classes || [],
    classById,
  };
}

function getStudentFinalGradeClass(
  student: PromotionStudentRow,
  history: PromotionEnrollmentRow[],
  classById: Map<string, PromotionClassRow>,
  finalGrade: string
): PromotionClassRow | null {
  const latest = [...history].sort(compareEnrollmentYearDesc)[0];
  if (latest) {
    const latestClass = classById.get(latest.class_id);
    if (latestClass) {
      return isClassAtFinalGrade(latestClass, finalGrade) ? latestClass : null;
    }
  }
  if (student.grade && isGradeLabelAtFinalGrade(student.grade, finalGrade)) {
    return { id: "", name: student.grade, level: student.grade };
  }
  return null;
}

// GET /api/school/promotions/graduation-candidates
// Active students currently in the configured final grade who have not yet
// been marked as Alumni (graduated) or Leaver.
router.get(
  "/promotions/graduation-candidates",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const cached = graduationCandidatesCache.get(schoolId);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.data);
      }

      const context = await loadPromotionContext(schoolId);
      const inSeason = isPromotionReminderSeason();
      const targetAcademicYear = getPromotionSeasonTargetYear(context.schoolAcademicYear);

      const students: Array<{
        studentId: string;
        fullName: string;
        studentNumber: string | null;
        className: string;
      }> = [];

      for (const student of context.students) {
        const history = context.enrollmentsByStudent.get(student.id) || [];
        const finalClass = getStudentFinalGradeClass(
          student,
          history,
          context.classById,
          context.finalGrade
        );
        if (!finalClass) continue;
        students.push({
          studentId: student.id,
          fullName: student.full_name || "Unnamed student",
          studentNumber: student.student_number || null,
          className: finalClass.name || context.finalGrade,
        });
      }

      students.sort((a, b) => a.fullName.localeCompare(b.fullName));

      const payload = {
        inSeason,
        finalGrade: context.finalGrade,
        targetAcademicYear,
        count: students.length,
        students,
      };

      graduationCandidatesCache.set(schoolId, {
        data: payload,
        expiresAt: Date.now() + PROMOTION_SUMMARY_TTL_MS,
      });

      res.json(payload);
    } catch (error: any) {
      console.error("Graduation Candidates Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/promotions/unmoved-summary
// Counts active students without an enrollment in the target academic year
// during the 1 Dec – 30 Jan promotion window.
router.get(
  "/promotions/unmoved-summary",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const cached = promotionSummaryCache.get(schoolId);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.data);
      }

      const context = await loadPromotionContext(schoolId);
      const inSeason = isPromotionReminderSeason();
      const targetAcademicYear = getPromotionSeasonTargetYear(context.schoolAcademicYear);

      let payload: any = {
        inSeason,
        schoolAcademicYear: context.schoolAcademicYear,
        targetAcademicYear,
        unmovedCount: 0,
        unmovedByClass: [] as Array<{ className: string; count: number }>,
      };

      if (inSeason) {
        const classCounts = new Map<string, number>();
        let unmovedCount = 0;

        for (const student of context.students) {
          if ((student.grade || "").trim().toLowerCase() === "graduated") continue;

          const history = context.enrollmentsByStudent.get(student.id) || [];
          if (history.some((e) => e.academic_year === targetAcademicYear)) continue;

          if (getStudentFinalGradeClass(student, history, context.classById, context.finalGrade)) {
            continue;
          }

          const latest = [...history].sort(compareEnrollmentYearDesc)[0];
          const latestClassName = latest ? context.classById.get(latest.class_id)?.name : null;
          const className = latestClassName || (student.grade || "").trim() || "Unassigned";

          unmovedCount++;
          classCounts.set(className, (classCounts.get(className) || 0) + 1);
        }

        const unmovedByClass = Array.from(classCounts.entries())
          .map(([className, count]) => ({ className, count }))
          .sort((a, b) => b.count - a.count || a.className.localeCompare(b.className));

        payload = {
          ...payload,
          unmovedCount,
          unmovedByClass,
        };
      }

      promotionSummaryCache.set(schoolId, {
        data: payload,
        expiresAt: Date.now() + PROMOTION_SUMMARY_TTL_MS,
      });

      res.json(payload);
    } catch (error: any) {
      console.error("Unmoved Students Summary Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/promotions/upgrade-preview
// Lists active students currently in a source class who have not yet been
// enrolled in the target academic year, with next-level class suggestions.
router.get(
  "/promotions/upgrade-preview",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const sourceClassId = String(req.query.sourceClassId || "").trim();
    const requestedTargetYear = String(req.query.targetAcademicYear || "").trim();

    if (!sourceClassId) {
      return res.status(400).json({ message: "sourceClassId is required" });
    }

    try {
      const context = await loadPromotionContext(schoolId);
      const sourceClass = context.classById.get(sourceClassId);
      if (!sourceClass) {
        return res.status(404).json({ message: "Class not found" });
      }

      const targetAcademicYear = requestedTargetYear || getPromotionSeasonTargetYear(context.schoolAcademicYear);
      const nextLevelClasses = getNextLevelClassesForSource(sourceClass, context.classes);
      const suggestedTargetClassId = findSuggestedNextClassId(sourceClass, nextLevelClasses);
      const normalizedSourceName = sourceClass.name.trim().toLowerCase();

      const students: Array<{
        studentId: string;
        fullName: string;
        studentNumber: string | null;
        email: string | null;
        currentClassName: string;
      }> = [];
      let alreadyMovedCount = 0;

      for (const student of context.students) {
        if ((student.grade || "").trim().toLowerCase() === "graduated") continue;

        const history = context.enrollmentsByStudent.get(student.id) || [];
        const hasTargetEnrollment = history.some((e) => e.academic_year === targetAcademicYear);
        const latestPrior = history
          .filter((e) => e.academic_year !== targetAcademicYear)
          .sort(compareEnrollmentYearDesc)[0];

        let isFromSource = false;
        if (latestPrior) {
          isFromSource = latestPrior.class_id === sourceClassId;
        } else if (history.length === 0) {
          isFromSource = (student.grade || "").trim().toLowerCase() === normalizedSourceName;
        }

        if (!isFromSource) continue;

        if (hasTargetEnrollment) {
          alreadyMovedCount++;
          continue;
        }

        students.push({
          studentId: student.id,
          fullName: student.full_name || "Unnamed student",
          studentNumber: student.student_number || null,
          email: student.email || null,
          currentClassName: sourceClass.name,
        });
      }

      students.sort((a, b) => a.fullName.localeCompare(b.fullName));

      const targetEnrollmentCounts: Record<string, number> = {};
      for (const history of context.enrollmentsByStudent.values()) {
        for (const enrollment of history) {
          if (enrollment.academic_year !== targetAcademicYear) continue;
          targetEnrollmentCounts[enrollment.class_id] =
            (targetEnrollmentCounts[enrollment.class_id] || 0) + 1;
        }
      }
      const blockedTargetClassIds = Object.entries(targetEnrollmentCounts)
        .filter(([, count]) => count > MAX_EXISTING_STUDENTS_FOR_BULK_MOVE)
        .map(([classId]) => classId);

      res.json({
        sourceClass: { id: sourceClass.id, name: sourceClass.name, level: sourceClass.level },
        targetAcademicYear,
        schoolAcademicYear: context.schoolAcademicYear,
        allClasses: context.classes,
        nextLevelClasses,
        suggestedTargetClassId,
        eligibleCount: students.length,
        alreadyMovedCount,
        students,
        targetEnrollmentCounts,
        blockedTargetClassIds,
        bulkMoveExistingLimit: MAX_EXISTING_STUDENTS_FOR_BULK_MOVE,
      });
    } catch (error: any) {
      console.error("Upgrade Preview Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// Pre-migration fallback: non-transactional per-student loop. Only used when
// the process_school_promotions RPC has not been deployed yet.
async function processPromotionsFallback(
  schoolId: string,
  targetAcademicYear: string,
  promotions: any[]
): Promise<{ processedCount: number; graduatedCount: number }> {
  let processedCount = 0;
  let graduatedCount = 0;

  for (const p of promotions) {
    const { studentId, action, targetClassId } = p;

    if (action === "promote" && !targetClassId) {
      // Graduating: status-only change, final grade/class is preserved
      const { error: profileError } = await supabaseAdmin
        .from("profiles")
        .update({
          enrollment_status: "Alumni"
        })
        .eq("id", studentId)
        .eq("school_id", schoolId);

      if (profileError) throw profileError;
      graduatedCount++;
    } else {
      // Promoting or Repeating into a class
      if (!targetClassId) {
        console.warn(`Skipping student ${studentId} promotion due to missing targetClassId`);
        continue;
      }

      // 1. Upsert enrollment for target academic year
      const { data: existingEnrollment } = await supabaseAdmin
        .from("enrollments")
        .select("id")
        .eq("student_id", studentId)
        .eq("academic_year", targetAcademicYear)
        .maybeSingle();

      let enrollmentId = existingEnrollment?.id;

      if (existingEnrollment) {
        const { error: updateError } = await supabaseAdmin
          .from("enrollments")
          .update({
            class_id: targetClassId,
            status: "Active"
          })
          .eq("id", existingEnrollment.id);

        if (updateError) throw updateError;
      } else {
        const { data: newEnrollment, error: insertError } = await supabaseAdmin
          .from("enrollments")
          .insert({
            student_id: studentId,
            class_id: targetClassId,
            academic_year: targetAcademicYear,
            status: "Active"
          })
          .select()
          .single();

        if (insertError) throw insertError;
        enrollmentId = newEnrollment.id;
      }

      // 2. Fetch target class name to update profile
      const { data: classData, error: classError } = await supabaseAdmin
        .from("classes")
        .select("name")
        .eq("id", targetClassId)
        .eq("school_id", schoolId)
        .single();

      if (classError || !classData) throw new Error("Target class not found");

      // 3. Update profile current grade and ensure enrollment status is Active
      const { error: profileError } = await supabaseAdmin
        .from("profiles")
        .update({
          grade: classData.name,
          enrollment_status: "Active"
        })
        .eq("id", studentId)
        .eq("school_id", schoolId);

      if (profileError) throw profileError;

      // 4. Auto-subscribe to class subjects for target year
      try {
        const { data: classSubjects, error: subjectsError } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id")
          .eq("class_id", targetClassId);

        if (subjectsError) {
          console.error("Error fetching class subjects for promotion:", subjectsError);
        } else if (classSubjects && classSubjects.length > 0 && enrollmentId) {
          // Delete existing subjects for this enrollment
          await supabaseAdmin
            .from("student_subjects")
            .delete()
            .eq("enrollment_id", enrollmentId);

          const studentSubjects = classSubjects.map((cs: any) => ({
            student_id: studentId,
            subject_id: cs.subject_id,
            class_id: targetClassId,
            academic_year: targetAcademicYear,
            enrollment_id: enrollmentId
          }));

          const { error: insertSubjError } = await supabaseAdmin
            .from("student_subjects")
            .insert(studentSubjects);

          if (insertSubjError) {
            console.error("Error inserting student subjects during promotion:", insertSubjError);
          }
        }
      } catch (subError) {
        console.error("Auto-subject subscription failed during promotion (non-critical):", subError);
      }

      processedCount++;
    }
  }

  return { processedCount, graduatedCount };
}

// POST /api/school/promotions/process
// Process promotions/repetitions for multiple students
router.post(
  "/promotions/process",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { targetAcademicYear, promotions } = req.body;

    if (!targetAcademicYear || !promotions || !Array.isArray(promotions)) {
      return res.status(400).json({ message: "Invalid promotions parameters" });
    }

    try {
      // Bulk class movements are blocked when the destination class already has
      // more than the allowed number of students for the target academic year.
      const targetClassIds = Array.from(
        new Set(
          (promotions as any[])
            .map((item) => (item?.targetClassId ? String(item.targetClassId) : null))
            .filter((id): id is string => Boolean(id))
        )
      );

      if (targetClassIds.length > 0) {
        const { data: existingEnrollments, error: existingError } = await supabaseAdmin
          .from("enrollments")
          .select("class_id, classes!inner(school_id)")
          .eq("classes.school_id", schoolId)
          .eq("academic_year", String(targetAcademicYear))
          .in("class_id", targetClassIds);

        if (existingError) throw existingError;

        const existingCounts = new Map<string, number>();
        for (const row of existingEnrollments || []) {
          const classId = (row as any).class_id as string;
          existingCounts.set(classId, (existingCounts.get(classId) || 0) + 1);
        }

        const blockedClassIds = targetClassIds.filter(
          (classId) => (existingCounts.get(classId) || 0) > MAX_EXISTING_STUDENTS_FOR_BULK_MOVE
        );

        if (blockedClassIds.length > 0) {
          const { data: blockedClassesData } = await supabaseAdmin
            .from("classes")
            .select("id, name")
            .eq("school_id", schoolId)
            .in("id", blockedClassIds);
          const nameById = new Map<string, string>();
          for (const row of blockedClassesData || []) {
            nameById.set((row as any).id, (row as any).name);
          }

          const blockedClasses = blockedClassIds.map((classId) => ({
            classId,
            className: nameById.get(classId) || "Target class",
            existingCount: existingCounts.get(classId) || 0,
            limit: MAX_EXISTING_STUDENTS_FOR_BULK_MOVE,
          }));

          return res.status(409).json({
            message: `Bulk movement blocked: ${blockedClasses
              .map((b) => `${b.className} already has ${b.existingCount} students for ${targetAcademicYear} (limit ${b.limit})`)
              .join("; ")}.`,
            code: "BULK_MOVE_CLASS_LIMIT_EXCEEDED",
            blockedClasses,
          });
        }
      }

      let processedCount = 0;
      let graduatedCount = 0;

      // Single-transaction RPC: any failure rolls back the whole batch, so
      // students are never left half-promoted or half-graduated.
      const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc(
        "process_school_promotions",
        {
          p_school_id: schoolId,
          p_target_academic_year: targetAcademicYear,
          p_promotions: promotions,
        }
      );

      if (!rpcError) {
        const result = (rpcData || {}) as { processedCount?: number; graduatedCount?: number };
        processedCount = Number(result.processedCount ?? 0);
        graduatedCount = Number(result.graduatedCount ?? 0);
      } else if (
        rpcError.code === "PGRST202" ||
        rpcError.code === "42883" ||
        /could not find the function/i.test(rpcError.message || "") ||
        /function public\.process_school_promotions.*does not exist/i.test(rpcError.message || "")
      ) {
        // Legacy fallback for databases where the migration has not been applied yet.
        console.warn("process_school_promotions RPC unavailable; using non-transactional fallback");
        ({ processedCount, graduatedCount } = await processPromotionsFallback(
          schoolId,
          targetAcademicYear,
          promotions
        ));
      } else {
        throw new Error(rpcError.message || "Failed to process promotions");
      }

      promotionSummaryCache.delete(schoolId);
      graduationCandidatesCache.delete(schoolId);

      res.json({
        message: `Successfully processed promotions: ${processedCount} students enrolled, ${graduatedCount} students graduated.`,
        processedCount,
        graduatedCount
      });
    } catch (error: any) {
      console.error("Process Promotions Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);


// Helper to calculate grade from percentage
async function calculateGrade(
  schoolId: string,
  percentage: number | null,
): Promise<{ grade: string; point: number | null }> {
  if (percentage === null || percentage === undefined) {
    return { grade: "ABSENT", point: 0 };
  }

  const { data: scales, error } = await supabaseAdmin
    .from("grading_scales")
    .select("*")
    .eq("school_id", schoolId)
    .lte("min_percentage", percentage)
    .gte("max_percentage", percentage)
    .maybeSingle();

  if (error || !scales) {
    return { grade: "N/A", point: 0 };
  }

  return { grade: scales.grade, point: 0 };
}

// POST /api/school/students/:id/grades
// Add or update a grade
router.post(
  "/students/:id/grades",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { subjectId, term, examType, academicYear, percentage, comments, testType } =
      req.body;

    if (
      !subjectId ||
      !term ||
      !examType ||
      !academicYear ||
      percentage === undefined
    ) {
      return res.status(400).json({ message: "Missing required grade fields" });
    }

    try {
      // Calculate grade based on percentage
      const { grade } = await calculateGrade(schoolId, percentage);

      const { error } = await supabaseAdmin.from("student_grades").upsert(
        {
          school_id: schoolId,
          student_id: id,
          subject_id: subjectId,
          term,
          exam_type: examType,
          test_type: testType || "",
          academic_year: academicYear,
          grade,
          percentage: percentage === null || percentage === undefined ? 0 : percentage,
          comments,
          status: "Draft",
        },
        {
          onConflict: "student_id, subject_id, term, academic_year, exam_type, test_type",
        },
      );

      if (error) throw error;

      // Invalidate report card cache for this student's class asynchronously
      supabaseAdmin
        .from("enrollments")
        .select("class_id")
        .eq("student_id", id)
        .eq("academic_year", academicYear)
        .maybeSingle()
        .then(({ data: enr }) => {
          if (enr?.class_id) {
            invalidateCache({ schoolId, classId: enr.class_id, term, examType, academicYear });
            schedulePrecompute({ schoolId, classId: enr.class_id, term, examType, academicYear });
          }
        })
        .catch(() => {});

      res.json({ message: "Grade saved successfully", grade });
    } catch (error: any) {
      console.error("Save Grade Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/grades/batch
// Fetch grades for multiple students
router.get(
  "/grades/batch",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { subjectId, term, examType, academicYear, studentIds, testType } = req.query;

    if (!subjectId || !term || !examType || !academicYear || !studentIds) {
      return res.status(400).json({ message: "Missing required parameters" });
    }

    const idsArray = (studentIds as string).split(",");

    try {
      const { data, error } = await supabaseAdmin
        .from("student_grades")
        .select("*")
        .eq("school_id", schoolId)
        .eq("subject_id", subjectId)
        .eq("term", term)
        .eq("exam_type", examType)
        .eq("test_type", testType || "")
        .eq("academic_year", academicYear)
        .in("student_id", idsArray);

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Get Batch Grades Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/grades/batch
// Batch add or update grades
router.post(
  "/grades/batch",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = resolveProfileSchoolId(profile, res);
    if (!schoolId) return;
    const { grades, className, schoolType: bodySchoolType } = req.body;

    if (!grades || !Array.isArray(grades)) {
      return res.status(400).json({ message: "Invalid grades data" });
    }

    try {
      const scales = await fetchGradingScalesForSchool(schoolId);

      let schoolType = bodySchoolType || "";
      if (!schoolType) {
        const { data: schoolRow } = await supabaseAdmin
          .from("schools")
          .select("school_type")
          .eq("id", schoolId)
          .single();
        schoolType = schoolRow?.school_type || "";
      }

      const classSection = resolveClassSection(className || "", schoolType);

      const processedGrades = grades.map((g) => {
        const isAbsent =
          g.percentage === null ||
          g.percentage === undefined ||
          g.percentage === "";

        const storedPercentage = isAbsent
          ? 0
          : Math.round(Number(g.percentage));

        const scale = !isAbsent
          ? resolveGradingScale(scales || [], classSection, {
              storedPercentage,
            })
          : null;

        return {
          school_id: schoolId,
          student_id: g.studentId,
          subject_id: g.subjectId,
          term: g.term,
          exam_type: g.examType || "End of Term",
          test_type: g.testType || "",
          academic_year: g.academicYear,
          grade: isAbsent ? "ABSENT" : scale.grade,
          percentage: storedPercentage,
          comments: g.comments || (isAbsent ? "Absent" : scale.description || ""),
          status: "Draft",
          updated_at: new Date().toISOString(),
        };
      });

      const { error } = await supabaseAdmin
        .from("student_grades")
        .upsert(processedGrades, {
          onConflict: "student_id, subject_id, term, academic_year, exam_type, test_type",
        });

      if (error) throw error;

      if (grades.length > 0) {
        const first = grades[0];
        const term = first?.term || "";
        const examType = first?.examType || "";
        const academicYear = first?.academicYear || "";
        if (req.body.classId) {
          invalidateCache({ schoolId, classId: req.body.classId, term, examType, academicYear });
        } else if (first?.studentId && academicYear) {
          supabaseAdmin
            .from("enrollments")
            .select("class_id")
            .eq("student_id", first.studentId)
            .eq("academic_year", academicYear)
            .maybeSingle()
            .then(({ data: enr }) => {
              if (enr?.class_id) {
                invalidateCache({ schoolId, classId: enr.class_id, term, examType, academicYear });
              }
            })
            .catch(() => {});
        }
      }

      res.json({ message: "Batch grades saved successfully" });
    } catch (error: any) {
      console.error("Batch Save Grade Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/grades/migrate
// Migrate grades from one exam/test type to another
router.post(
  "/grades/migrate",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const {
      term,
      fromExamType,
      toExamType,
      academicYear,
      classId,
      classIds,
      subjectId,
      fromTerm,
      toTerm,
      fromAcademicYear,
      toAcademicYear,
    } = req.body;

    const sourceTerm = String(fromTerm || term || "").trim();
    const destTerm = String(toTerm || term || "").trim();
    const sourceYear = String(fromAcademicYear || academicYear || "").trim();
    const destYear = String(toAcademicYear || academicYear || "").trim();

    if (!sourceTerm || !destTerm || !sourceYear || !destYear || !fromExamType || !toExamType) {
      return res.status(400).json({ message: "Missing required fields for migration" });
    }

    const rawClassIds = Array.isArray(classIds) && classIds.length > 0
      ? classIds.map((id: any) => String(id)).filter(Boolean)
      : classId
        ? [String(classId)]
        : [];
    const isAllClasses = rawClassIds.length === 0 || rawClassIds.includes("all");

    if (!isAllClasses && rawClassIds.length === 0) {
      return res.status(400).json({ message: "Select at least one class" });
    }

    if (
      fromExamType.trim().toLowerCase() === toExamType.trim().toLowerCase() &&
      sourceTerm === destTerm &&
      sourceYear === destYear
    ) {
      return res.status(400).json({ message: "Source and destination are the same" });
    }

    const isAllSubjects = !subjectId || subjectId === "all";

    try {
      // 1. Get school settings to check test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types, exam_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const schoolTestTypes = Array.isArray(school?.test_types) ? school.test_types : [];

      const isTestType = (typeStr: string) => {
        if (!typeStr) return false;
        const trimmed = typeStr.trim();
        if (schoolTestTypes.some((t: string) => t.toLowerCase() === trimmed.toLowerCase())) return true;
        if (/^test\s*\d+/i.test(trimmed)) return true;
        if (isTestTypesEnabled && !["Mid Term", "End of Term"].includes(trimmed)) return true;
        return false;
      };

      const fromIsTest = isTestType(fromExamType);
      const toIsTest = isTestType(toExamType);

      // Determine destination exam_type and test_type
      const destExamType = toIsTest ? "Term" : toExamType.trim();
      const destTestType = toIsTest ? toExamType.trim() : "";

      // 2. Resolve the source classes and their students
      let classQuery = supabaseAdmin
        .from("classes")
        .select("id")
        .eq("school_id", schoolId);
      if (!isAllClasses) {
        classQuery = classQuery.in("id", rawClassIds);
      }
      const { data: classRows, error: classError } = await classQuery;
      if (classError) throw classError;
      const targetClassIds = (classRows || []).map((c: any) => c.id).filter(Boolean);

      if (!isAllClasses && targetClassIds.length === 0) {
        return res.status(400).json({ message: "Selected classes were not found for this school" });
      }

      let enrollments: Array<{ student_id: string; class_id: string | null }> = [];
      if (targetClassIds.length > 0) {
        const { data: enrollmentRows, error: enrollmentError } = await supabaseAdmin
          .from("enrollments")
          .select("student_id, class_id")
          .in("class_id", targetClassIds)
          .eq("academic_year", sourceYear)
          .limit(100000);
        if (enrollmentError) throw enrollmentError;
        enrollments = enrollmentRows || [];
      }

      const studentIds = Array.from(new Set(enrollments.map((e) => e.student_id).filter(Boolean)));
      if (studentIds.length === 0) {
        return res.json({ message: "No students found in the selected classes for that academic year." });
      }

      // 3. Query existing source grades for the selected classes / subject(s)
      let sourceQuery = supabaseAdmin
        .from("student_grades")
        .select("id, student_id, subject_id, exam_type, test_type, percentage, grade, comments, status")
        .eq("school_id", schoolId)
        .eq("term", sourceTerm)
        .eq("academic_year", sourceYear)
        .in("student_id", studentIds);

      if (!isAllSubjects) {
        sourceQuery = sourceQuery.eq("subject_id", subjectId);
      }

      const allGrades = await fetchAll(sourceQuery);

      const sourceGrades = (allGrades || []).filter((g) => {
        const gTest = (g.test_type || "").trim();
        const gExam = (g.exam_type || "").trim();
        if (fromIsTest) {
          return (
            gTest.toLowerCase() === fromExamType.trim().toLowerCase() ||
            gExam.toLowerCase() === fromExamType.trim().toLowerCase()
          );
        } else {
          return (
            gExam.toLowerCase() === fromExamType.trim().toLowerCase() &&
            (!gTest || gTest === "none")
          );
        }
      });

      if (sourceGrades.length === 0) {
        return res.json({ message: `No grades found for ${fromExamType} to move.` });
      }

      // 4. Prepare deduplicated records for destination
      // Using student_id + subject_id as the key to ensure no intra-batch duplicate collisions
      const dedupMap = new Map<string, any>();
      for (const g of sourceGrades) {
        const key = `${g.student_id}_${g.subject_id}`;
        if (!dedupMap.has(key) || (g.percentage !== null && g.percentage !== undefined && g.percentage !== "")) {
          dedupMap.set(key, g);
        }
      }

      const uniqueSourceGrades = Array.from(dedupMap.values());
      const recordsToUpsert = uniqueSourceGrades.map((g) => ({
        school_id: schoolId,
        student_id: g.student_id,
        subject_id: g.subject_id,
        term: destTerm,
        academic_year: destYear,
        exam_type: destExamType,
        test_type: destTestType,
        percentage: g.percentage,
        grade: g.grade,
        comments: g.comments,
        status: g.status || "Draft",
        updated_at: new Date().toISOString(),
      }));

      // 5. Upsert into destination using the unique constraint
      // Upsert natively handles conflict resolution without constraint errors
      const CHUNK_SIZE = 100;
      let movedCount = 0;

      for (let i = 0; i < recordsToUpsert.length; i += CHUNK_SIZE) {
        const chunk = recordsToUpsert.slice(i, i + CHUNK_SIZE);
        const { error: upsertError } = await supabaseAdmin
          .from("student_grades")
          .upsert(chunk, {
            onConflict: "student_id, subject_id, term, academic_year, exam_type, test_type",
          });

        if (upsertError) {
          console.error("Migrate Grades Upsert Error:", upsertError);
          throw upsertError;
        }
        movedCount += chunk.length;
      }

      // Clean up any legacy alternate representations for the destination
      if (toIsTest) {
        const targetStudentIds = Array.from(new Set(uniqueSourceGrades.map((g) => g.student_id)));
        for (let i = 0; i < targetStudentIds.length; i += 100) {
          const studentChunk = targetStudentIds.slice(i, i + 100);
          let legacyDel = supabaseAdmin
            .from("student_grades")
            .delete()
            .eq("school_id", schoolId)
            .eq("term", destTerm)
            .eq("academic_year", destYear)
            .eq("exam_type", toExamType.trim())
            .in("student_id", studentChunk);
          if (!isAllSubjects) {
            legacyDel = legacyDel.eq("subject_id", subjectId);
          }
          await legacyDel;
        }
      } else {
        const targetStudentIds = Array.from(new Set(uniqueSourceGrades.map((g) => g.student_id)));
        for (let i = 0; i < targetStudentIds.length; i += 100) {
          const studentChunk = targetStudentIds.slice(i, i + 100);
          let legacyDel = supabaseAdmin
            .from("student_grades")
            .delete()
            .eq("school_id", schoolId)
            .eq("term", destTerm)
            .eq("academic_year", destYear)
            .eq("test_type", toExamType.trim())
            .in("student_id", studentChunk);
          if (!isAllSubjects) {
            legacyDel = legacyDel.eq("subject_id", subjectId);
          }
          await legacyDel;
        }
      }

      // 6. Delete old source records by ID
      const sourceIds = sourceGrades.map((g) => g.id);
      for (let i = 0; i < sourceIds.length; i += 100) {
        const chunk = sourceIds.slice(i, i + 100);
        await supabaseAdmin.from("student_grades").delete().in("id", chunk);
      }

      // 6. Invalidate caches and trigger background precomputations
      const movedStudentIds = new Set(uniqueSourceGrades.map((g) => g.student_id));
      const affectedClassIds = Array.from(
        new Set(
          enrollments
            .filter((e) => movedStudentIds.has(e.student_id) && e.class_id)
            .map((e) => e.class_id as string)
        )
      );

      for (const affectedClassId of affectedClassIds) {
        invalidateCache({ schoolId, classId: affectedClassId, term: sourceTerm, examType: fromExamType, academicYear: sourceYear });
        invalidateCache({ schoolId, classId: affectedClassId, term: destTerm, examType: toExamType, academicYear: destYear });
        invalidateCache({ schoolId, classId: affectedClassId, term: destTerm, examType: "Term", academicYear: destYear });
        schedulePrecompute({
          schoolId,
          classId: affectedClassId,
          term: destTerm,
          examType: toExamType,
          academicYear: destYear,
        });
      }

      if (isAllClasses) {
        invalidateAndRecomputeSchool(schoolId);
      }

      const scopeDescription = isAllSubjects ? "across ALL subjects" : "for selected subject";
      res.json({
        message: `Successfully moved ${movedCount} grade records from ${fromExamType} to ${toExamType} (${destTerm} ${destYear}) ${scopeDescription}.`,
        count: movedCount,
      });
    } catch (error: any) {
      console.error("Migrate Grades Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/grades/clear
// Clear grades for a specific class, subject (or all subjects), term, and exam/test type
router.post(
  "/grades/clear",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, examType, academicYear, classId, subjectId } = req.body;

    if (!term || !examType || !academicYear || !classId) {
      return res.status(400).json({ message: "Missing required fields for clearing grades" });
    }

    const isAllSubjects = !subjectId || subjectId === "all";

    try {
      // 1. Get school settings to check test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types, exam_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const schoolTestTypes = Array.isArray(school?.test_types) ? school.test_types : [];

      const isTestType = (typeStr: string) => {
        if (!typeStr) return false;
        const trimmed = typeStr.trim();
        if (schoolTestTypes.some((t: string) => t.toLowerCase() === trimmed.toLowerCase())) return true;
        if (/^test\s*\d+/i.test(trimmed)) return true;
        if (isTestTypesEnabled && !["Mid Term", "End of Term"].includes(trimmed)) return true;
        return false;
      };

      const targetIsTest = isTestType(examType);

      // Get students in this class
      let studentIds: string[] = [];
      if (classId && classId !== "all") {
        const { data: enrollments } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year", academicYear)
          .limit(100000);

        studentIds = enrollments?.map((e) => e.student_id) || [];
        if (studentIds.length === 0) {
          return res.json({ message: "No students found in this class." });
        }
      }

      // Query records to delete
      let deleteQuery = supabaseAdmin
        .from("student_grades")
        .select("id, exam_type, test_type")
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academicYear);

      if (studentIds.length > 0) {
        deleteQuery = deleteQuery.in("student_id", studentIds);
      }

      if (!isAllSubjects) {
        deleteQuery = deleteQuery.eq("subject_id", subjectId);
      }

      const allGrades = await fetchAll(deleteQuery);

      const toDeleteGrades = (allGrades || []).filter((g) => {
        const gTest = (g.test_type || "").trim();
        const gExam = (g.exam_type || "").trim();
        if (targetIsTest) {
          return (
            gTest.toLowerCase() === examType.trim().toLowerCase() ||
            gExam.toLowerCase() === examType.trim().toLowerCase()
          );
        } else {
          return (
            gExam.toLowerCase() === examType.trim().toLowerCase() &&
            (!gTest || gTest === "none")
          );
        }
      });

      if (toDeleteGrades.length === 0) {
        return res.json({ message: `No grade records found to clear for ${examType}.`, count: 0 });
      }

      const deleteIds = toDeleteGrades.map((g) => g.id);
      const CHUNK_SIZE = 500;
      let deletedCount = 0;

      for (let i = 0; i < deleteIds.length; i += CHUNK_SIZE) {
        const chunk = deleteIds.slice(i, i + CHUNK_SIZE);
        const { error, count } = await supabaseAdmin
          .from("student_grades")
          .delete({ count: "exact" })
          .in("id", chunk);

        if (error) throw error;
        deletedCount += count || chunk.length;
      }

      if (classId && classId !== "all") {
        invalidateCache({ schoolId, classId, term, examType, academicYear });
        invalidateCache({ schoolId, classId, term, examType: "Term", academicYear });
      } else {
        invalidateAndRecomputeSchool(schoolId);
      }

      const scopeMsg = isAllSubjects ? "across ALL subjects" : "in selected subject";
      res.json({ message: `Successfully cleared ${deletedCount} grade records from ${examType} ${scopeMsg}.`, count: deletedCount });
    } catch (error: any) {
      console.error("Clear Grades Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/results/submit
// Teachers submit their grades to the admin
router.post(
  "/results/submit",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, examType, academicYear, classId, subjectId } = req.body;

    if (!term || !examType || !academicYear || !subjectId || !classId) {
      return res
        .status(400)
        .json({
          message:
            "Term, Exam Type, Academic Year, Class and Subject are required",
        });
    }
    try {
      // Get school settings for test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const activeTestTypes = isTestTypesEnabled ? (school?.test_types || []) : [];

      let query = supabaseAdmin
        .from("student_grades")
        .update({ status: "Submitted" })
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academicYear)
        .eq("subject_id", subjectId)
        .select("id", { count: "exact" });

      if (isTestTypesEnabled && activeTestTypes.includes(examType)) {
        query = query.eq("test_type", examType).eq("exam_type", "Term");
      } else {
        query = query.eq("exam_type", examType);
      }

      if (classId && classId !== "all") {
        const { data: enrollments } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year", academicYear)
          .limit(100000);

        if (enrollments && enrollments.length > 0) {
          const studentIds = enrollments.map((e) => e.student_id);
          
          // Find existing records
          let existingGradesQuery = supabaseAdmin
            .from("student_grades")
            .select("student_id")
            .eq("school_id", schoolId)
            .eq("term", term)
            .eq("academic_year", academicYear)
            .eq("subject_id", subjectId)
            .in("student_id", studentIds);

          if (isTestTypesEnabled && activeTestTypes.includes(examType)) {
            existingGradesQuery = existingGradesQuery.eq("test_type", examType).eq("exam_type", "Term");
          } else {
            existingGradesQuery = existingGradesQuery.eq("exam_type", examType);
          }

          const { data: existingGrades } = await existingGradesQuery;
            
          const existingStudentIds = new Set(existingGrades?.map(g => g.student_id) || []);
          
          // Create records for missing students
          const missingStudentIds = studentIds.filter(id => !existingStudentIds.has(id));
          
          if (missingStudentIds.length > 0) {
            const missingRecords = missingStudentIds.map(id => ({
              school_id: schoolId,
              student_id: id,
              subject_id: subjectId,
              term: term,
              exam_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? "Term" : examType,
              test_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? examType : "",
              academic_year: academicYear,
              percentage: null,
              grade: "ABSENT",
              status: "Submitted",
              comments: "Absent"
            }));
            
            await supabaseAdmin.from("student_grades").insert(missingRecords);
          }

          query = query.in("student_id", studentIds);
        } else {
          return res.json({ message: "No students found in this class" });
        }
      }

      const { data, error, count } = await query;

      if (error) throw error;

      // Every time a teacher submits a subject from gradebook, trigger precomputation for this class
      if (classId && classId !== "all") {
        schedulePrecompute({
          schoolId,
          classId,
          term,
          examType,
          academicYear,
        });
      }

      res.json({
        message: "Results submitted to admin successfully",
        count: count || data?.length || 0,
        status: "Submitted",
      });
    } catch (error: any) {
      console.error("Submit Results Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/results/publish
// Publish results for a class/term (Admin)
router.post(
  "/results/publish",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, examType, academicYear, classId, subjectId } = req.body;

    if (!term || !examType || !academicYear) {
      return res
        .status(400)
        .json({ message: "Term, Exam Type and Academic Year are required" });
    }

    try {
      const isTeacher = profile.role === "teacher";
      // Teachers submit to admin (Submitted), Admins publish to students (Published)
      const targetStatus = isTeacher ? "Submitted" : "Published";

      // If Admin is publishing, ensure we only publish 'Submitted' records,
      // OR we can publish everything.
      // Requirement: "school admin checks if all students subjects have been published before the admin can actually publish all results"
      // This implies we should check if everything is ready.

      // For this endpoint, we will simply perform the status update.
      // The check should happen in the frontend or a separate validation endpoint,
      // OR we fail here if not ready.

      // Let's implement the update logic:
      // Get school settings for test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const activeTestTypes = isTestTypesEnabled ? (school?.test_types || []) : [];

      // Let's implement the update logic:
      let query = supabaseAdmin
        .from("student_grades")
        .update({ status: targetStatus })
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academicYear);

      if (isTestTypesEnabled && activeTestTypes.includes(examType)) {
        query = query.eq("test_type", examType).eq("exam_type", "Term");
      } else {
        query = query.eq("exam_type", examType);
      }

      // Filter by subject if provided
      if (subjectId) {
        query = query.eq("subject_id", subjectId);
      }
      // If teacher didn't provide subjectId, we should probably restrict them to their subjects
      // But for now, we rely on the frontend sending the subjectId.

      // If classId is provided and not 'all', filter by student IDs in that class
      if (classId && classId !== "all") {
        const { data: enrollments } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year", academicYear)
          .limit(100000);

        if (enrollments && enrollments.length > 0) {
          const studentIds = enrollments.map((e) => e.student_id);
          
          // Find existing records
          let existingGradesQuery = supabaseAdmin
            .from("student_grades")
            .select("student_id")
            .eq("school_id", schoolId)
            .eq("term", term)
            .eq("academic_year", academicYear)
            .eq("subject_id", subjectId)
            .in("student_id", studentIds);

          if (isTestTypesEnabled && activeTestTypes.includes(examType)) {
            existingGradesQuery = existingGradesQuery.eq("test_type", examType).eq("exam_type", "Term");
          } else {
            existingGradesQuery = existingGradesQuery.eq("exam_type", examType);
          }

          const { data: existingGrades } = await existingGradesQuery;
            
          const existingStudentIds = new Set(existingGrades?.map(g => g.student_id) || []);
          
          // Create records for missing students
          const missingStudentIds = studentIds.filter(id => !existingStudentIds.has(id));
          
          if (missingStudentIds.length > 0) {
            const missingRecords = missingStudentIds.map(id => ({
              school_id: schoolId,
              student_id: id,
              subject_id: subjectId,
              term: term,
              exam_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? "Term" : examType,
              test_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? examType : "",
              academic_year: academicYear,
              percentage: null,
              grade: "ABSENT",
              status: targetStatus,
              comments: "Absent"
            }));
            
            await supabaseAdmin.from("student_grades").insert(missingRecords);
          }

          query = query.in("student_id", studentIds);
        } else {
          return res.json({ message: "No students found in this class" });
        }
      }

      const { error, count } = await query;
      if (error) throw error;

      // Trigger WhatsApp Notifications if publishing as Admin
      if (targetStatus === "Published" && count > 0) {
        try {
          // 1. Fetch Subject Name if subjectId is provided
          let subjectName = "";
          if (subjectId) {
            const { data: subject } = await supabaseAdmin
              .from("subjects")
              .select("name")
              .eq("id", subjectId)
              .single();
            subjectName = subject?.name || "";
          }

          // 2. Fetch affected students and their guardian contact info
          let studentQuery = supabaseAdmin
            .from("profiles")
            .select("id, full_name, guardian_contact")
            .eq("school_id", schoolId)
            .eq("role", "student");

          if (classId && classId !== "all") {
            const { data: enrollments } = await supabaseAdmin
              .from("enrollments")
              .select("student_id")
              .eq("class_id", classId)
              .eq("academic_year", academicYear);

            if (enrollments && enrollments.length > 0) {
              studentQuery = studentQuery.in(
                "id",
                enrollments.map((e) => e.student_id),
              );
            }
          }

          // If subjectId was provided, we strictly only notify students who have a grade for this term/subject
          // but since we just updated their status, we can assume all students in the class might be relevant
          // or we can be more precise by querying student_grades.
          const { data: studentsToNotify } = await studentQuery;

          if (studentsToNotify && studentsToNotify.length > 0) {
            console.log(
              `[Notification] Triggering WhatsApp and SMS messages for ${studentsToNotify.length} students`,
            );

            // Send notifications sequentially to avoid overwhelming the provider or rate limits
            for (const student of studentsToNotify) {
              if (student.guardian_contact) {
                // Send WhatsApp notification
                await WhatsAppService.sendResultPublishedNotification(
                  student.guardian_contact,
                  student.full_name || "your child",
                  subjectName || "the term",
                );

                // Send SMS notification
                const smsMessage = `Results for ${student.full_name || "your child"} in ${subjectName || "the term"} have been published. Please log in to the student portal to view.`;
                await SmsService.sendSms(
                  student.guardian_contact,
                  smsMessage
                );
              }
            }
          }
        } catch (notifError) {
          console.error("Failed to send result notifications:", notifError);
          // We don't fail the whole request if notifications fail
        }
      }

      // Also trigger background precomputation and PDF rebuild when admin/teacher submits or publishes
      if (classId && classId !== "all") {
        invalidateCache({ schoolId, classId, term, examType, academicYear });
        schedulePrecompute({
          schoolId,
          classId,
          term,
          examType,
          academicYear,
        });
      } else {
        invalidateAndRecomputeSchool(schoolId);
      }

      const action = isTeacher ? "submitted to admin" : "published to students";
      res.json({
        message: `Results ${action} successfully`,
        count,
        status: targetStatus,
      });
    } catch (error: any) {
      console.error("Publish Results Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/grades/status
// Check submission status for a class/term
router.get(
  "/grades/status",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, term, examType, academicYear, subjectId } = req.query;
    const isAllClasses = !classId || classId === "all";

    if (!term || !examType || !academicYear) {
      return res
        .status(400)
        .json({ message: "Term, Exam Type and Academic Year are required" });
    }

    try {
      // 2. Check grade status for each subject
      const statusReport = [];

      // 1. Fetch school settings to check test types
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const activeTestTypes = isTestTypesEnabled ? (school?.test_types || []) : [];

      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select("id, student_id, subject_id, status, exam_type, test_type")
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academicYear)
        .order("id", { ascending: true });

      if (!isAllClasses) {
        const enrollmentsQuery = supabaseAdmin
          .from("enrollments")
          .select("id, student_id")
          .eq("academic_year", academicYear)
          .eq("class_id", classId)
          .order("id", { ascending: true });

        const enrollments = await fetchAll(enrollmentsQuery);
        const studentIds = enrollments?.map((e) => e.student_id) || [];

        if (studentIds.length === 0) {
          return res.json([]);
        }
        
        gradesQuery = gradesQuery.in("student_id", studentIds);
      }

      if (subjectId && subjectId !== "all") {
        gradesQuery = gradesQuery.eq("subject_id", subjectId);
      }

      const grades = await fetchAll(gradesQuery);

      // Fetch all enrollments to map student_id -> class_id
      const allEnrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select("id, student_id, class_id, classes(name)")
        .eq("academic_year", academicYear)
        .order("id", { ascending: true });
      
      const allEnrollments = await fetchAll(allEnrollmentsQuery);
      
      const studentClassMap = new Map<string, string>();
      const classNameMap = new Map<string, string>();
      const classStudentsMap = new Map<string, string[]>();
      
      allEnrollments?.forEach(e => {
        studentClassMap.set(e.student_id, e.class_id);
        if (e.classes && (e.classes as any).name) {
          classNameMap.set(e.class_id, (e.classes as any).name);
        }
        if (!classStudentsMap.has(e.class_id)) {
          classStudentsMap.set(e.class_id, []);
        }
        classStudentsMap.get(e.class_id)!.push(e.student_id);
      });

      // Group grades by classId_subjectId
      const classSubjectGradesMap = new Map<string, any[]>();
      grades?.forEach((g) => {
        const classIdForStudent = studentClassMap.get(g.student_id);
        if (!classIdForStudent) return; // Skip if we can't find the class

        const key = `${classIdForStudent}_${g.subject_id}`;
        if (!classSubjectGradesMap.has(key)) {
          classSubjectGradesMap.set(key, []);
        }
        classSubjectGradesMap.get(key)!.push(g);
      });

      // Let's fetch all subjects to map IDs to names
      const allSubjectsQuery = supabaseAdmin
        .from("subjects")
        .select("id, name")
        .eq("school_id", schoolId);

      const allSubjects = await fetchAll(allSubjectsQuery);
      const subjectNameMap = new Map(allSubjects?.map((s) => [s.id, s.name]));

      // Fetch teachers assigned to subjects for this class
      let classAssignedTeachersQuery = supabaseAdmin
        .from("class_subjects")
        .select("class_id, subject_id, teacher:profiles(full_name)");

      if (!isAllClasses) {
        classAssignedTeachersQuery = classAssignedTeachersQuery.eq(
          "class_id",
          classId,
        );
      } else {
        const schoolClassesQuery = supabaseAdmin
          .from("classes")
          .select("id")
          .eq("school_id", schoolId);
        
        const schoolClasses = await fetchAll(schoolClassesQuery);
        const targetClassIds = (schoolClasses || []).map((c: any) => c.id);
        
        if (targetClassIds.length > 0) {
          classAssignedTeachersQuery = classAssignedTeachersQuery.in("class_id", targetClassIds);
        } else {
          return res.json([]);
        }
      }

      const classAssignedTeachers = await fetchAll(classAssignedTeachersQuery);

      const classSubjectTeacherMap = new Map<string, Set<string>>();
      const assignedClassSubjects = new Set<string>();

      classAssignedTeachers?.forEach((cs: any) => {
        const key = `${cs.class_id}_${cs.subject_id}`;
        assignedClassSubjects.add(key);

        let teacherName = null;
        if (cs.teacher && cs.teacher.full_name) {
          teacherName = cs.teacher.full_name;
        } else if (
          cs.teacher &&
          Array.isArray(cs.teacher) &&
          cs.teacher.length > 0 &&
          cs.teacher[0].full_name
        ) {
          teacherName = cs.teacher[0].full_name;
        }

        if (teacherName) {
          if (!classSubjectTeacherMap.has(key)) {
            classSubjectTeacherMap.set(key, new Set());
          }
          classSubjectTeacherMap.get(key)?.add(teacherName);
        }
      });

      // Iterate over all assigned subjects + any subjects that have grades
      const allClassSubjects = new Set([
        ...Array.from(assignedClassSubjects),
        ...Array.from(classSubjectGradesMap.keys())
      ]);

      for (const key of allClassSubjects) {
        const [cId, subjId] = key.split('_');
        const subjectGrades = classSubjectGradesMap.get(key) || [];
        const studentIdsInClass = classStudentsMap.get(cId) || [];
        const studentCount = studentIdsInClass.length;

        let overallStatus = "Not Entered";

        if (studentCount > 0) {
          if (isTestTypesEnabled && activeTestTypes.length > 0) {
            const isSpecificTest = activeTestTypes.includes(examType as string);
            const expectedCount = isSpecificTest ? studentCount : (studentCount * activeTestTypes.length);

            const relevantGrades = subjectGrades.filter(
              (g) =>
                isSpecificTest
                  ? ((g.test_type || "").trim() === (examType as string).trim() || (g.exam_type || "").trim() === (examType as string).trim())
                  : (activeTestTypes.includes(g.test_type) || activeTestTypes.includes(g.exam_type) || g.exam_type === 'Term')
            );

            const submittedOrPublishedGrades = relevantGrades.filter(
              (g) => g.status === "Submitted" || g.status === "Published"
            );

            if (submittedOrPublishedGrades.length > 0) {
              const statuses = new Set(submittedOrPublishedGrades.map((g) => g.status));
              if (Array.from(statuses).every((s) => s === "Published")) {
                overallStatus = "Published";
              } else {
                overallStatus = "Submitted";
              }
            } else if (relevantGrades.length > 0) {
              overallStatus = "Draft";
            } else {
              overallStatus = "Not Entered";
            }
          } else {
            const expectedCount = studentCount;

            const relevantGrades = subjectGrades.filter(
              (g) =>
                g.exam_type === examType &&
                (!g.test_type || g.test_type === "" || g.test_type === "none")
            );

            const submittedOrPublishedGrades = relevantGrades.filter(
              (g) => g.status === "Submitted" || g.status === "Published"
            );

            if (submittedOrPublishedGrades.length > 0) {
              const statuses = new Set(submittedOrPublishedGrades.map((g) => g.status));
              if (Array.from(statuses).every((s) => s === "Published")) {
                overallStatus = "Published";
              } else {
                overallStatus = "Submitted";
              }
            } else if (relevantGrades.length > 0) {
              overallStatus = "Draft";
            } else {
              overallStatus = "Not Entered";
            }
          }
        }

        let teacherDisplay = "Unassigned";
        const teachersSet = classSubjectTeacherMap.get(key);
        if (teachersSet && teachersSet.size > 0) {
          teacherDisplay = Array.from(teachersSet).join(", ");
        }

        const subjName = subjectNameMap.get(subjId) || "Unknown Subject";
        const cName = classNameMap.get(cId) || "Unknown Class";

        statusReport.push({
          id: key,
          name: isAllClasses ? `${subjName} (${cName})` : subjName,
          teacher: teacherDisplay,
          status: overallStatus,
        });
      }

      res.json(statusReport);
    } catch (error: any) {
      console.error("Grade Status Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/report-card/:studentId
// Generate report card data
router.get(
  "/results/report-card/:studentId",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const studentId = req.params.studentId as string;
    let { term, examType, academicYear } = req.query as {
      term?: string;
      examType?: string;
      academicYear?: string;
    };

    // Auto-set term/year from settings if not provided
    if (!term || !examType || !academicYear) {
      try {
        const settings = await ensureSchoolSettings(schoolId);
        term = term || settings?.current_term || "Term 1";
        examType = examType || "End of Term"; // fallback
        academicYear =
          academicYear ||
          settings?.academic_year ||
          new Date().getFullYear().toString();
      } catch (e) {
        console.error("Failed to fetch settings for report card defaults", e);
        term = term || "Term 1";
        examType = examType || "End of Term";
        academicYear = academicYear || new Date().getFullYear().toString();
      }
    }

    // Student can only see their own report
    if (profile.role === "student" && profile.id !== studentId) {
      return res.status(403).json({ message: "Forbidden" });
    }

    try {
      // 1. Fetch Student Profile & Class
      const { data: student } = await supabaseAdmin
        .from("profiles")
        .select("*, enrollments(class_id, classes(id, name, class_teacher_id, class_teacher_name, teacher:class_teacher_id(full_name)))")
        .eq("id", studentId)
        .eq("school_id", schoolId)
        .single();

      if (!student)
        return res.status(404).json({ message: "Student not found" });

      const classId = student.enrollments?.[0]?.class_id;

      // 2. Fetch All Class Subjects (to ensure full list)
      let allClassSubjects: any[] = [];
      if (classId) {
        const { data: subjects } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id, teacher_name, subjects(id, name, code, department), profiles(id, full_name)")
          .eq("class_id", classId);

        if (subjects) {
          allClassSubjects = subjects
            .map((s: any) => {
              const rawName = s.teacher_name || (Array.isArray(s.profiles) ? s.profiles[0]?.full_name : s.profiles?.full_name);
              let formattedTeacher = "";
              if (rawName) {
                const parts = rawName.trim().split(/\s+/);
                if (parts.length > 0) {
                  if (parts.length === 1) {
                    formattedTeacher = parts[0];
                  } else {
                    const firstName = parts[0];
                    const lastName = parts[parts.length - 1];
                    formattedTeacher = `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
                  }
                }
              }
              return s.subjects ? {
                ...s.subjects,
                teacherName: formattedTeacher || null
              } : null;
            })
            .filter(Boolean);
        }
      }


      // 3. Fetch Grades
      // Fetch all grades for this student for the term to allow processing tests in memory
      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select("*, subjects(id, name, code, department)")
        .eq("student_id", studentId)
        .eq("term", term)
        .eq("academic_year", academicYear);

      if (profile.role === "student") {
        gradesQuery = gradesQuery.eq("status", "Published");
      }

      const { data: rawGrades } = await gradesQuery;

      // Filter in-memory to keep grades that belong to this examType or are test_types
      const filteredGrades = (rawGrades || []).filter((g: any) => {
        if (!examType) return true;
        if (g.exam_type === examType) return true;
        if (g.test_type && g.test_type !== '' && g.test_type !== 'none') return true;
        if (['Test 1', 'Test 2', 'Test 3'].includes(g.exam_type)) return true;
        if (g.exam_type === 'Term') return true;
        return false;
      });

      // Remove duplicates manually (keeping the most recently calculated one if any)
      const gradesMap = new Map();
      if (filteredGrades && filteredGrades.length > 0) {
        const sortedGrades = [...filteredGrades].sort((a, b) => {
          const timeA = new Date(a.calculated_at || a.created_at).getTime();
          const timeB = new Date(b.calculated_at || b.created_at).getTime();
          return timeB - timeA; // descending
        });

        for (const grade of sortedGrades) {
          const subId = grade.subject_id || grade.subjects?.id || grade.subjects?.code;
          if (!subId) continue;
          // Key by subject + exam_type + test_type
          const key = `${subId}-${grade.exam_type}-${grade.test_type || ''}`;
          if (!gradesMap.has(key)) {
            gradesMap.set(key, grade);
          }
        }
      }

      // Group deduplicated grades by subject_id
      const gradesBySubject = new Map<string, any[]>();
      for (const grade of gradesMap.values()) {
        const subId = grade.subject_id;
        if (!gradesBySubject.has(subId)) {
          gradesBySubject.set(subId, []);
        }
        gradesBySubject.get(subId)!.push(grade);
      }

      // Merge: Ensure all class subjects are present
      const finalGrades: any[] = [];
      allClassSubjects.forEach((subject) => {
        const subjectGrades = gradesBySubject.get(subject.id) || [];
        if (subjectGrades.length > 0) {
          subjectGrades.forEach((g) => {
            finalGrades.push({
              ...g,
              subjects: {
                ...g.subjects,
                teacherName: subject.teacherName
              }
            });
          });
        } else {
          // Return placeholder for absent/missing grade
          finalGrades.push({
            id: `missing-${subject.id}`,
            student_id: studentId,
            subject_id: subject.id,
            subjects: subject,
            percentage: null,
            grade: "ABSENT", // Special marker
            remarks: "Not Recorded",
            term,
            exam_type: examType || "End of Term",
            test_type: '',
            academic_year: academicYear,
          });
        }
      });

      // Add any grades that might not be in class_subjects (e.g. electives or errors)
      const processedSubjectIds = new Set(allClassSubjects.map((s) => s.id));
      for (const grade of gradesMap.values()) {
        if (grade.subject_id && !processedSubjectIds.has(grade.subject_id)) {
          finalGrades.push(grade);
        }
      }

      // 3. Fetch Grading Scales (for key)
      const { data: scales } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      // 4. Fetch School Details
      const { data: schoolDetails } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();

      // 5. Fetch Class Rankings and Average
      let position = 0;
      let totalStudents = 0;
      let classAverage = 0;
      let classGradesKeys: string[] = [];
      
      if (classId) {
        const rankingsData = await getClassRankings(classId, term, examType, academicYear);
        position = rankingsData.rankings[studentId] || 0;
        totalStudents = rankingsData.totalStudents;
        classAverage = rankingsData.classAverage;

        const { data: classStudents } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year", academicYear);
        
        const classStudentIds = classStudents?.map(cs => cs.student_id) || [];
        if (classStudentIds.length > 0) {
          const { data: classGrades } = await supabaseAdmin
            .from("student_grades")
            .select("subject_id, exam_type, test_type")
            .in("student_id", classStudentIds)
            .eq("term", term)
            .eq("academic_year", academicYear)
            .not("percentage", "is", null);

          if (classGrades) {
            const keysSet = new Set<string>(
              classGrades.map((g: any) => `${g.subject_id}-${g.exam_type}-${g.test_type || ''}`)
            );
            classGradesKeys = Array.from(keysSet);
          }
        }
      }

      // Format teacher's name as "F. Lastname"
      const rawTeacherName = student?.enrollments?.[0]?.classes?.class_teacher_name || student?.enrollments?.[0]?.classes?.teacher?.full_name;

      let classTeacherName = "";
      if (rawTeacherName) {
        const parts = rawTeacherName.trim().split(/\s+/);
        if (parts.length > 0) {
          if (parts.length === 1) {
            classTeacherName = parts[0];
          } else {
            const firstName = parts[0];
            const lastName = parts[parts.length - 1];
            classTeacherName = `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
          }
        }
      }

      res.json({
        school: schoolDetails,
        student: {
          id: student.id,
          name: student.full_name,
          studentNumber: student.student_number,
          gender: student.gender,
          classId: student.enrollments?.[0]?.class_id || student.enrollments?.[0]?.classes?.id || null,
          class: student.enrollments?.[0]?.classes?.name || "N/A",
          classTeacherName,
          attendance: 0, // Placeholder
          position,
          totalStudents,
          classAverage
        },
        term,
        academicYear,
        grades: finalGrades || [],
        gradingScale: scales || [],
        classGradesKeys,
      });
    } catch (error: any) {
      console.error("Report Card Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/batch-report-cards
// Generate report cards for all students in a class.
// Rankings and grades are fetched in parallel (Promise.all) to cut server wait time.
router.get(
  "/results/batch-report-cards",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, term, examType, academicYear, testType } = req.query as {
      classId: string;
      term: string;
      examType: string;
      academicYear: string;
      testType?: string;
    };

    if (!classId || !term || !examType || !academicYear) {
      return res.status(400).json({ message: "Missing required parameters" });
    }

    try {
      // 0. Check pre-computed cache first (fast return: ~50ms instead of 10-30s)
      let cached = await getCachedReportCards({ schoolId, classId, term, examType, academicYear });

      // If a specific testType was requested, verify that the cached cards actually contain grades for that testType.
      // If not, check if 'Term' cache has it, or fall through to fresh batch calculation.
      if (cached && Array.isArray(cached) && cached.length > 0 && testType && testType !== 'all') {
        const lowerTest = testType.toLowerCase().trim();
        const hasTestGrades = cached.some((card: any) =>
          card.grades?.some((g: any) =>
            (g.test_type && g.test_type.toLowerCase().trim() === lowerTest && g.percentage !== null) ||
            (g.exam_type && g.exam_type.toLowerCase().trim() === lowerTest && g.percentage !== null)
          )
        );
        if (!hasTestGrades) {
          console.log(`[ReportCard] Cache for ${examType} lacks grades for testType "${testType}". Checking Term cache or computing fresh...`);
          if (examType !== 'Term') {
            const termCached = await getCachedReportCards({ schoolId, classId, term, examType: 'Term', academicYear });
            const hasTermGrades = termCached?.some((card: any) =>
              card.grades?.some((g: any) =>
                (g.test_type && g.test_type.toLowerCase().trim() === lowerTest && g.percentage !== null) ||
                (g.exam_type && g.exam_type.toLowerCase().trim() === lowerTest && g.percentage !== null)
              )
            );
            if (hasTermGrades) {
              cached = termCached;
            } else {
              cached = null; // force fresh live batch calculation
            }
          } else {
            cached = null; // force fresh live batch calculation
          }
        }
      }

      if (cached && Array.isArray(cached) && cached.length > 0) {
        return res.json(cached);
      }

      // 1. Fetch shared data (school + grading scales + enrollments + subjects)
      const { data: schoolDetails } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();

      const { data: scales } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      const enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select(
          "id, student_id, profiles!enrollments_student_id_fkey(full_name, student_number, gender), classes(name, class_teacher_id, class_teacher_name, teacher:class_teacher_id(full_name))",
        )
        .eq("class_id", classId)
        .eq("academic_year", academicYear)
        .order("id", { ascending: true });

      const enrollments = await fetchAll(enrollmentsQuery);

      if (!enrollments || enrollments.length === 0) {
        return res.json([]);
      }

      const studentIds = enrollments.map((e) => e.student_id);

      const classSubjectsQuery = supabaseAdmin
        .from("class_subjects")
        .select("id, subject_id, teacher_name, subjects(id, name, code, department), profiles(id, full_name)")
        .eq("class_id", classId)
        .order("id", { ascending: true });

      const classSubjects = await fetchAll(classSubjectsQuery);

      const allClassSubjects = (classSubjects || [])
        .map((cs: any) => {
          const rawName = cs.teacher_name || (Array.isArray(cs.profiles) ? cs.profiles[0]?.full_name : cs.profiles?.full_name);
          let formattedTeacher = "";
          if (rawName) {
            const parts = rawName.trim().split(/\s+/);
            if (parts.length > 0) {
              formattedTeacher = parts.length === 1
                ? parts[0]
                : `${parts[0].charAt(0).toUpperCase()}. ${parts[parts.length - 1]}`;
            }
          }
          return cs.subjects ? { ...cs.subjects, teacherName: formattedTeacher || null } : null;
        })
        .filter(Boolean);

      // 2. Fetch rankings and all grades IN PARALLEL — eliminates the largest sequential wait
      const allGradesQuery = supabaseAdmin
        .from("student_grades")
        .select("*, subjects(id, name, code, department)")
        .in("student_id", studentIds)
        .eq("term", term)
        .eq("academic_year", academicYear)
        .order("id", { ascending: true });

      const [rankingsData, allGrades] = await Promise.all([
        getClassRankings(classId, term, examType, academicYear),
        fetchAll(allGradesQuery),
      ]);

      const classGradesKeysSet = new Set<string>(
        (allGrades || [])
          .filter(g => g.percentage !== null && g.percentage !== undefined && g.percentage !== '')
          .map((g: any) => `${g.subject_id}-${g.exam_type}-${g.test_type || ''}`)
      );
      const classGradesKeys = Array.from(classGradesKeysSet);

      const filteredGrades = (allGrades || []).filter((g: any) => {
        if (!examType) return true;
        if (g.exam_type === examType) return true;
        if (g.test_type && g.test_type !== '' && g.test_type !== 'none') return true;
        if (['Test 1', 'Test 2', 'Test 3'].includes(g.exam_type)) return true;
        if (g.exam_type === 'Term') return true;
        return false;
      });

      // 3. Assemble one report card object per student (pure CPU — very fast)
      const reportCards = enrollments.map((enrollment) => {
        const studentId = enrollment.student_id;
        const studentRawGrades = filteredGrades?.filter((g) => g.student_id === studentId) || [];

        // Deduplicate grades (keeping newest by calculated_at / created_at)
        const gradesMap = new Map();
        [...studentRawGrades]
          .sort((a, b) => new Date(b.calculated_at || b.created_at).getTime() - new Date(a.calculated_at || a.created_at).getTime())
          .forEach((grade) => {
            const subId = grade.subject_id || grade.subjects?.id || grade.subjects?.code;
            if (!subId) return;
            const key = `${subId}-${grade.exam_type}-${grade.test_type || ''}`;
            if (!gradesMap.has(key)) gradesMap.set(key, grade);
          });

        // Group by subject
        const gradesBySubject = new Map<string, any[]>();
        for (const grade of gradesMap.values()) {
          const subId = grade.subject_id;
          if (!gradesBySubject.has(subId)) gradesBySubject.set(subId, []);
          gradesBySubject.get(subId)!.push(grade);
        }

        // Merge with class subjects, filling missing ones as ABSENT
        const finalGrades: any[] = [];
        allClassSubjects.forEach((subject: any) => {
          const subjectGrades = gradesBySubject.get(subject.id) || [];
          if (subjectGrades.length > 0) {
            subjectGrades.forEach((g) => finalGrades.push({ ...g, subjects: { ...g.subjects, teacherName: subject.teacherName } }));
          } else {
            finalGrades.push({
              student_id: studentId,
              subject_id: subject.id,
              subjects: subject,
              grade: "ABSENT",
              percentage: null,
              exam_type: examType || "End of Term",
              test_type: '',
              status: "Published",
            });
          }
        });

        // Include any grades not in class_subjects (e.g. electives)
        const processedSubjectIds = new Set(allClassSubjects.map((s) => s.id));
        for (const grade of gradesMap.values()) {
          if (grade.subject_id && !processedSubjectIds.has(grade.subject_id)) finalGrades.push(grade);
        }

        // Format class teacher name as "F. Lastname"
        const rawTeacherName = (enrollment.classes as any)?.class_teacher_name || (enrollment.classes as any)?.teacher?.full_name;
        let classTeacherName = "";
        if (rawTeacherName) {
          const parts = rawTeacherName.trim().split(/\s+/);
          classTeacherName = parts.length === 1
            ? parts[0]
            : `${parts[0].charAt(0).toUpperCase()}. ${parts[parts.length - 1]}`;
        }

        return {
          school: schoolDetails,
          student: {
            id: enrollment.student_id,
            name: (enrollment.profiles as any)?.full_name,
            studentNumber: (enrollment.profiles as any)?.student_number,
            gender: (enrollment.profiles as any)?.gender,
            class: (enrollment.classes as any)?.name || "N/A",
            classTeacherName,
            attendance: 0,
            position: rankingsData.rankings[studentId] || 0,
            totalStudents: rankingsData.totalStudents,
            classAverage: rankingsData.classAverage,
          },
          term,
          academicYear,
          grades: finalGrades,
          gradingScale: scales || [],
          classGradesKeys,
        };
      });

      // Warm the cache in background for subsequent requests
      if (reportCards && reportCards.length > 0) {
        schedulePrecompute({ schoolId, classId, term, examType, academicYear });
      }

      res.json(reportCards);
    } catch (error: any) {
      console.error("Batch Report Card Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/cache-status
// Checks if pre-computed report cards are ready in cache
router.get(
  "/results/cache-status",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, term, examType, academicYear } = req.query as {
      classId: string;
      term: string;
      examType: string;
      academicYear: string;
    };

    if (!classId || !term || !examType || !academicYear) {
      return res.status(400).json({ message: "Missing required parameters" });
    }

    try {
      const status = await getCacheStatus({ schoolId, classId, term, examType, academicYear });
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/precompute-status
// Returns overall calculation progress across all terms, remaining classes,
// queue status (active, waiting after N schools), and classes breakdown.
router.get(
  "/results/precompute-status",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    if (!schoolId) {
      return res.status(400).json({ message: "School ID not found in profile" });
    }

    try {
      const status = await getSchoolPrecomputeStatus(schoolId);
      res.json(status);
    } catch (error: any) {
      console.error("Precompute status error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/results/prioritize-precompute
// Request the calculation scheduler to calculate a school next in line
router.post(
  "/results/prioritize-precompute",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    // Strict isolation: A school can never configure priority for another school
    const targetSchoolId = profile.school_id;

    if (!targetSchoolId) {
      return res.status(400).json({ message: "School ID not found on profile" });
    }

    try {
      const prioritized = prioritizeSchool(targetSchoolId, true);
      await queueSchoolPdfBuild(targetSchoolId);
      const status = await getSchoolPrecomputeStatus(targetSchoolId);
      const queueInfo = await getSchedulerQueueInfo();
      res.json({ success: true, prioritized, queueInfo, ...status });
    } catch (error: any) {
      console.error("Prioritize precompute error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/results/refresh-report-cards
// Purges this school's derived report-card cache + pre-built PDFs and queues a
// rebuild, so printed cards reflect the latest school data/date stamp.
router.post(
  "/results/refresh-report-cards",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    if (!schoolId) {
      return res.status(400).json({ message: "School ID not found on profile" });
    }

    try {
      const result = await refreshSchoolReportCards(schoolId);
      const status = await getSchoolPrecomputeStatus(schoolId);
      res.json({ success: true, ...result, ...status });
    } catch (error: any) {
      console.error("Refresh report cards error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/scheduler-queue
// Returns the scheduler queue, priority list, and all schools
router.get(
  "/results/scheduler-queue",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    try {
      const queueInfo = await getSchedulerQueueInfo();
      res.json(queueInfo);
    } catch (error: any) {
      console.error("Scheduler queue error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/active-worker-progress
// Returns real-time progress of the school currently being calculated by the background worker
router.get(
  "/results/active-worker-progress",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    try {
      const progress = await getActiveWorkerProgress();
      res.json(progress);
    } catch (error: any) {
      console.error("Active worker progress error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/results/internal-class-report-cards
// Unauthenticated internal endpoint accessed by headless Edge to capture the report card DOM
router.get("/results/internal-class-report-cards", async (req: Request, res: Response) => {
  const { schoolId, classId, term, examType, academicYear, token, offset, limit, testType } = req.query as Record<string, string>;

  if (!verifyInternalRenderToken({
    schoolId,
    classId,
    term,
    examType,
    academicYear,
    testType: testType && testType !== 'all' ? testType : undefined
  }, token || '')) {
    return res.status(403).json({ message: "Invalid internal render token" });
  }

  if (!schoolId || !classId || !term || !examType || !academicYear) {
    return res.status(400).json({ message: "Missing required query parameters" });
  }

  try {
    const sendCards = (cards: any[]) => {
      const requestedLimit = Math.min(50, Math.max(0, Number.parseInt(limit || '0', 10) || 0));
      if (requestedLimit === 0) return res.json(cards);
      const requestedOffset = Math.max(0, Number.parseInt(offset || '0', 10) || 0);
      return res.json({
        cards: cards.slice(requestedOffset, requestedOffset + requestedLimit),
        total: cards.length,
      });
    };

    let cached = await getCachedReportCards({ schoolId, classId, term, examType, academicYear });

    // If a specific testType was requested, verify that the cached cards actually contain grades for that testType.
    // If not, check if 'Term' cache has it, or fall through to fresh batch calculation.
    if (cached && Array.isArray(cached) && cached.length > 0 && testType && testType !== 'all') {
      const lowerTest = testType.toLowerCase().trim();
      const hasTestGrades = cached.some((card: any) =>
        card.grades?.some((g: any) =>
          (g.test_type && g.test_type.toLowerCase().trim() === lowerTest && g.percentage !== null) ||
          (g.exam_type && g.exam_type.toLowerCase().trim() === lowerTest && g.percentage !== null)
        )
      );
      if (!hasTestGrades) {
        console.log(`[InternalReportCards] Cache for ${examType} lacks grades for testType "${testType}". Checking Term cache or computing fresh...`);
        if (examType !== 'Term') {
          const termCached = await getCachedReportCards({ schoolId, classId, term, examType: 'Term', academicYear });
          const hasTermGrades = termCached?.some((card: any) =>
            card.grades?.some((g: any) =>
              (g.test_type && g.test_type.toLowerCase().trim() === lowerTest && g.percentage !== null) ||
              (g.exam_type && g.exam_type.toLowerCase().trim() === lowerTest && g.percentage !== null)
            )
          );
          if (hasTermGrades) {
            cached = termCached;
          } else {
            cached = null; // force fresh live batch calculation
          }
        } else {
          cached = null; // force fresh live batch calculation
        }
      }
    }

    if (cached && Array.isArray(cached) && cached.length > 0) {
      return sendCards(cached);
    }

    // Fallback: compute live if not yet in cache
    const cards = await computeBatchReportCards(schoolId, classId, term, examType, academicYear);
    return sendCards(cards || []);
  } catch (err: any) {
    console.error("Internal class report cards error:", err);
    return res.status(500).json({ message: err.message });
  }
});

// GET /api/school/results/download-class-pdf
// Direct download of the pre-compiled A4 PDF (zero browser preview freezing)
router.get(
  "/results/download-class-pdf",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, term, examType, academicYear, testType } = req.query as Record<string, string>;

    if (!schoolId || !classId || !term || !examType || !academicYear) {
      return res.status(400).json({ message: "Missing required parameters" });
    }

    try {
      const key = {
        schoolId,
        classId,
        term,
        examType,
        academicYear,
        testType: testType && testType !== 'all' ? testType : undefined
      };
      if (!(await isClassPdfReady(key))) {
        console.log(`[PdfDownload] PDF not yet ready in cache, generating on-demand for ${classId} (testType: ${testType || 'all'})…`);
        await generateClassPdf(key);
      }

      if (!(await isClassPdfReady(key))) {
        return res.status(404).json({ message: "Unable to generate PDF. Ensure calculation is complete." });
      }

      const safeTerm = term.replace(/\s+/g, '_');
      const testSuffix = testType && testType !== 'all' ? `_${testType.replace(/\s+/g, '_')}` : '';
      const filename = `ReportCards_${safeTerm}${testSuffix}_${academicYear}.pdf`;
      const signedUrl = await createClassPdfDownloadUrl(key, filename);
      res.redirect(302, signedUrl);
    } catch (error: any) {
      console.error("PDF download error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/results/download-all-classes-zip
// Downloads all pre-compiled class PDFs for the term in a single zipped folder
router.get(
  "/results/download-all-classes-zip",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academicYear, testType } = req.query as Record<string, string>;

    if (!schoolId || !term || !academicYear) {
      return res.status(400).json({ message: "Missing required parameters: term and academicYear" });
    }

    try {
      const { buffer, filename } = await generateAllClassesZip(
        schoolId,
        term,
        academicYear,
        testType && testType !== 'all' ? testType : undefined
      );
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Length", buffer.length.toString());
      return res.send(buffer);
    } catch (error: any) {
      console.error("[ZipExport] Error generating classes ZIP:", error);
      return res.status(error.message?.includes("No pre-compiled") ? 404 : 500).json({
        message: error.message || "Failed to generate zipped folder",
      });
    }
  }
);

// GET /api/school/results/class-pdf-status
// Checks if the pre-built PDF is ready on disk
router.get(
  "/results/class-pdf-status",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, term, examType, academicYear, testType } = req.query as Record<string, string>;

    if (!schoolId || !classId || !term || !examType || !academicYear) {
      return res.status(400).json({ message: "Missing required parameters" });
    }

    const ready = await isClassPdfReady({
      schoolId,
      classId,
      term,
      examType,
      academicYear,
      testType: testType && testType !== 'all' ? testType : undefined
    });
    res.json({ ready });
  }
);

// POST /api/school/students/:id/attendance

// Add attendance record
router.post(
  "/students/:id/attendance",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { date, status, remarks } = req.body;

    if (!date || !status) {
      return res.status(400).json({ message: "Date and Status are required" });
    }

    try {
      const settings = await ensureSchoolSettings(schoolId);
      const academicYear =
        settings?.academic_year || new Date().getFullYear().toString();
      const term = settings?.current_term || "Term 1";

      const { error } = await supabaseAdmin.from("attendance").upsert(
        {
          school_id: schoolId,
          student_id: id,
          date,
          status,
          remarks,
          recorded_by: profile.id,
          academic_year: academicYear,
          term: term,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "student_id, date" },
      );

      if (error) throw error;

      res.json({ message: "Attendance recorded successfully" });
    } catch (error: any) {
      console.error("Record Attendance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/students/:id
// Delete (soft delete or hard delete) a student
router.delete(
  "/students/:id",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // 1. Verify student belongs to this school
      const { data: studentCheck, error: checkError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (checkError || !studentCheck) {
        return res
          .status(404)
          .json({ message: "Student not found in this school" });
      }

      // 2. Delete User (Cascades to profile usually, but let's be safe)
      // Using admin deleteUser removes from auth.users and usually cascades to public.profiles
      if (typeof id === "string") {
        const { error: deleteError } =
          await supabaseAdmin.auth.admin.deleteUser(id);
        if (deleteError) throw deleteError;
      }

      res.json({ message: "Student deleted successfully" });
    } catch (error: any) {
      console.error("Delete Student Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- TEACHER MANAGEMENT ENDPOINTS ---

// GET /api/school/teachers
router.get(
  "/teachers",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const search = req.query.search as string;
    const incomplete = req.query.incomplete as string;

    try {
      let query = supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .or('employment_status.neq.Terminated,employment_status.is.null')
        .order("full_name", { ascending: true });

      const { data: teachers, error } = await query;

      if (error) throw error;

      let filtered = teachers || [];

      // In-memory filter for search
      if (search) {
        const searchLower = search.toLowerCase();
        filtered = filtered.filter((t: any) => 
          (t.full_name && t.full_name.toLowerCase().includes(searchLower)) ||
          (t.department && t.department.toLowerCase().includes(searchLower)) ||
          (t.staff_number && t.staff_number.toLowerCase().includes(searchLower))
        );
      }

      const allCount = filtered.length;

      const teacherFieldsToCheck = [
        "full_name", "email", "phone_number", "address", "gender", "date_of_birth",
        "department", "marital_status", "housing_status", "disability_status",
        "accommodation_provided", "highest_qualification", "institution_name",
        "completion_year", "field_of_study", "current_role", "location_type"
      ];

      const incompleteTeachers = filtered.filter((t: any) => {
        let filled = 0;
        teacherFieldsToCheck.forEach((field) => {
          const val = t[field];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            filled++;
          }
        });
        const completeness = Math.round((filled / teacherFieldsToCheck.length) * 100);
        return completeness < 100;
      });

      const incompleteCount = incompleteTeachers.length;

      // In-memory filter for incomplete profiles
      if (incomplete === "true") {
        filtered = incompleteTeachers;
      }

      const totalCount = filtered.length;
      const paginated = filtered.slice((page - 1) * limit, page * limit);

      const formattedTeachers = paginated.map((teacher: any) => {
        let filled = 0;
        teacherFieldsToCheck.forEach((field) => {
          const val = teacher[field];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            filled++;
          }
        });
        const completeness = Math.round((filled / teacherFieldsToCheck.length) * 100);

        return {
          id: teacher.id,
          firstName: teacher.full_name?.split(" ")[0] || "",
          lastName: teacher.full_name?.split(" ").slice(1).join(" ") || "",
          fullName: teacher.full_name,
          staffNumber: teacher.staff_number,
          email: teacher.email || "",
          department: teacher.department || "General",
          subjects: teacher.subjects || [],
          status: teacher.employment_status || "Active",
          joinDate: teacher.join_date || new Date().toISOString().split("T")[0],
          gender: teacher.gender || "",
          completeness,
        };
      });

      res.json({
        data: formattedTeachers,
        metadata: {
          total: totalCount,
          page,
          pageSize: limit,
          totalPages: Math.ceil(totalCount / limit),
          allCount,
          incompleteCount
        }
      });
    } catch (error: any) {
      console.error("Get Teachers Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/create-teacher
router.post(
  "/create-teacher",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { email, password, name, username, department, subjects, joinDate, gender } = req.body;

    try {
      const staffNumber = await generateUniqueStaffNumber();
      const emailToUse = email && email.trim() !== "" 
        ? email 
        : `${staffNumber}@teacher.muchi.app`;
        
      // 1. Create Auth User
      const { data: user, error: userError } =
        await supabaseAdmin.auth.admin.createUser({
          email: emailToUse,
          password: password || "12345678",
          email_confirm: true,
          user_metadata: {
            full_name: name,
            role: "teacher",
            school_id: schoolId,
          },
        });

      if (userError) throw userError;

      // 2. Update Profile with extra details
      if (user.user) {
        const { error: profileError } = await supabaseAdmin
          .from("profiles")
          .upsert({
            id: user.user.id,
            school_id: schoolId,
            role: "teacher",
            full_name: name,
            email: emailToUse,
            username: username || null,
            department,
            subjects: Array.isArray(subjects) ? subjects : [],
            staff_number: staffNumber,
            join_date: joinDate || new Date().toISOString().split("T")[0],
            gender: gender || null,
            employment_status: "Active",
            is_temp_password: true,
            temp_password_set_at: new Date().toISOString(),
            temp_password_expires_at: new Date(
              Date.now() + 100 * 365 * 24 * 60 * 60 * 1000,
            ).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' });

        if (profileError) {
          console.error("Error updating teacher profile:", profileError);
          // Rollback user creation if profile upsert fails
          await supabaseAdmin.auth.admin.deleteUser(user.user.id);
          throw profileError;
        }
      }

      res
        .status(201)
        .json({ message: "Teacher created successfully", user: user.user });

      // Notify system admins asynchronously
      (async () => {
        try {
          const { data: school } = await supabaseAdmin
            .from("schools")
            .select("name")
            .eq("id", schoolId)
            .single();
          const schoolName = school?.name || "Unknown School";

          await notifySystemAdmins(
            `[MUCHI Admin] New Teacher Added - ${name} (${schoolName})`,
            `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                <h2>New Teacher Registered</h2>
                <p><strong>Name:</strong> ${name}</p>
                <p><strong>Email:</strong> ${emailToUse}</p>
                <p><strong>Staff Number:</strong> ${staffNumber}</p>
                <p><strong>Department:</strong> ${department || 'Unassigned'}</p>
                <p><strong>School:</strong> ${schoolName}</p>
                <p><strong>Added By:</strong> ${profile.full_name}</p>
                <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
              </div>
            `,
            `New Teacher Registered\n\nName: ${name}\nEmail: ${emailToUse}\nStaff Number: ${staffNumber}\nDepartment: ${department || 'Unassigned'}\nSchool: ${schoolName}\nAdded By: ${profile.full_name}\nTime: ${new Date().toLocaleString()}`
          );
        } catch (err) {
          console.error("Failed to notify system admins about new teacher:", err);
        }
      })();
    } catch (error: any) {
      console.error("Create Teacher Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/teachers/:id
// Get teacher details
router.get(
  "/teachers/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // 1. Fetch Teacher Profile
      const { data: teacher, error: teacherError } = await supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("id", id)
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .single();

      if (teacherError || !teacher) {
        return res.status(404).json({ message: "Teacher not found" });
      }

      // 2. Fetch Assigned Classes (as Class Teacher)
      const { data: classes, error: classesError } = await supabaseAdmin
        .from("classes")
        .select("*")
        .eq("class_teacher_id", id)
        .eq("school_id", schoolId);

      // 3. Fetch Subjects where they are Head Teacher
      const { data: subjectsHead, error: subjectsError } = await supabaseAdmin
        .from("subjects")
        .select("*")
        .eq("head_teacher_id", id)
        .eq("school_id", schoolId);

      // 3.5 Fetch Specific Teaching Assignments (from class_subjects)
      const { data: teachingAssignments, error: assignmentsError } = await supabaseAdmin
        .from("class_subjects")
        .select(`
          id,
          class_id,
          subject_id,
          classes(name),
          subjects(name, code, department)
        `)
        .eq("teacher_id", id);

      if (assignmentsError) {
        console.error("Error fetching teaching assignments:", assignmentsError);
      }

      // 3.6 Calculate unique classes count
      const uniqueClassIds = new Set([
        ...(classes?.map((c: any) => c.id) || []),
        ...(teachingAssignments?.map((ta: any) => ta.class_id) || [])
      ]);

      // 3.7 Fetch CPD records
      const { data: cpdRecords, error: cpdError } = await supabaseAdmin
        .from("teacher_cpd")
        .select("*")
        .eq("teacher_id", id)
        .order("completion_date", { ascending: false });

      if (cpdError) {
        console.error("Error fetching CPD records:", cpdError);
      }

      // 3.8 Fetch Career History records
      const { data: careerHistory, error: careerError } = await supabaseAdmin
        .from("teacher_career_history")
        .select("*")
        .eq("teacher_id", id)
        .order("change_date", { ascending: false });

      if (careerError) {
        console.error("Error fetching career history records:", careerError);
      }

      // 4. Structure Response
      const response = {
        profile: {
          ...teacher,
          firstName: teacher.full_name?.split(" ")[0] || "",
          lastName: teacher.full_name?.split(" ").slice(1).join(" ") || "",
          joinDate: teacher.join_date || teacher.created_at,
          status: teacher.employment_status || "Active",
          totalClassesCount: uniqueClassIds.size,
        },
        classes: classes || [],
        headOfSubjects: subjectsHead || [],
        teachingAssignments: teachingAssignments || [],
        cpdRecords: cpdRecords || [],
        careerHistory: careerHistory || [],
      };


      res.json(response);
    } catch (error: any) {
      console.error("Get Teacher Details Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/teachers/:id
// Update teacher details
router.put(
  "/teachers/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const {
      firstName,
      lastName,
      department,
      subjects,
      status,
      phone_number,
      address,
      date_of_birth,
      qualifications,
      work_history,
      username,
      email,
      marital_status,
      housing_status,
      living_with_spouse,
      disability_status,
      accommodation_provided,
      highest_qualification,
      institution_name,
      completion_year,
      field_of_study,
      current_role,
      location_type,
      gender,
    } = req.body;

    try {
      const updateData: any = {
        updated_at: new Date(),
      };

      if (firstName && lastName)
        updateData.full_name = `${firstName} ${lastName}`;
      if (department !== undefined) updateData.department = department;
      if (subjects !== undefined) updateData.subjects = subjects;
      if (status !== undefined) updateData.employment_status = status;
      if (phone_number !== undefined) updateData.phone_number = phone_number;
      if (address !== undefined) updateData.address = address;
      if (qualifications !== undefined)
        updateData.qualifications = qualifications;
      if (work_history !== undefined) updateData.work_history = work_history;
      if (username !== undefined) updateData.username = username || null;
      if (gender !== undefined) updateData.gender = gender;

      // Handle date_of_birth: empty string means null, undefined means no change
      if (date_of_birth !== undefined) {
        updateData.date_of_birth =
          date_of_birth &&
          typeof date_of_birth === "string" &&
          date_of_birth.trim() !== ""
            ? date_of_birth
            : null;
      }

      // Handle new government analytics fields
      if (marital_status !== undefined) updateData.marital_status = marital_status;
      if (housing_status !== undefined) updateData.housing_status = housing_status;
      if (living_with_spouse !== undefined) {
        updateData.living_with_spouse = typeof living_with_spouse === 'boolean' ? living_with_spouse : null;
      }
      if (disability_status !== undefined) updateData.disability_status = disability_status;
      if (accommodation_provided !== undefined) updateData.accommodation_provided = accommodation_provided;
      if (highest_qualification !== undefined) updateData.highest_qualification = highest_qualification;
      if (institution_name !== undefined) updateData.institution_name = institution_name;
      if (completion_year !== undefined) {
        updateData.completion_year = completion_year ? parseInt(completion_year, 10) : null;
      }
      if (field_of_study !== undefined) updateData.field_of_study = field_of_study;
      if (current_role !== undefined) {
        if (isAuthorizedForPromotions(profile)) {
          updateData.current_role = current_role;
        } else {
          console.log(`User ${profile.id} is not authorized to update current_role. Skipping.`);
        }
      }
      if (location_type !== undefined) updateData.location_type = location_type;

      const { error } = await supabaseAdmin
        .from("profiles")
        .update(updateData)
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;

      // Synchronization of class-subject assignments
      if (subjects !== undefined) {
        // Here, 'subjects' is an array of class_subject IDs.
        
        // 1. Clear existing assignments for THIS teacher
        const { error: clearError } = await supabaseAdmin
          .from("class_subjects")
          .update({ teacher_id: null })
          .eq("teacher_id", id);
        
        if (clearError) throw clearError;

        // 2. Assign new subjects to THIS teacher
        if (subjects.length > 0) {
          const { error: assignError } = await supabaseAdmin
            .from("class_subjects")
            .update({ teacher_id: id })
            .in("id", subjects);
          
          if (assignError) throw assignError;

          // 3. Update the 'subjects' text array in profiles for display/backward compatibility
          const { data: namesData } = await supabaseAdmin
            .from("class_subjects")
            .select(`
              subjects!inner(name)
            `)
            .in("id", subjects);
          
          if (namesData) {
            const subjectNames = Array.from(new Set(namesData.map((item: any) => item.subjects.name)));
            await supabaseAdmin
              .from("profiles")
              .update({ subjects: subjectNames })
              .eq("id", id);
          }
        } else {
          // Clear the subjects array if no assignments
          await supabaseAdmin
            .from("profiles")
            .update({ subjects: [] })
            .eq("id", id);
        }
      }
      
      // Update Auth Email if provided
      if (email && typeof email === 'string' && typeof id === 'string') {
        const { error: emailError } = await supabaseAdmin.auth.admin.updateUserById(id, { email });
        if (emailError) console.warn("Failed to update email in auth:", emailError);
      }

      res.json({ message: "Teacher updated successfully" });
    } catch (error: any) {
      console.error("Update Teacher Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/teachers/:id
// Hard delete teacher
router.delete(
  "/teachers/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // 1. Verify target is a teacher in the same school
      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (targetError || !target) {
        return res.status(404).json({ message: "Teacher not found" });
      }

      if (target.role !== "teacher") {
        return res
          .status(400)
          .json({ message: "Target user is not a teacher" });
      }

      // 2. Delete from Auth
      const { error: deleteError } =
        await supabaseAdmin.auth.admin.deleteUser(id);

      if (deleteError) throw deleteError;

      // Ensure profile is deleted
      await supabaseAdmin.from("profiles").delete().eq("id", id);

      res.json({ message: "Teacher deleted successfully" });
    } catch (error: any) {
      console.error("Delete Teacher Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);


// POST /api/school/teachers/:id/promote
// Promote a teacher to school admin role
router.post(
  "/teachers/:id/promote",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    if (!isAuthorizedForPromotions(profile)) {
      return res.status(403).json({ message: "Forbidden: Only School Admins can promote teachers." });
    }

    try {
      // 1. Get the current user profile
      const { data: targetProfile, error: fetchError } = await supabaseAdmin
        .from("profiles")
        .select("role, secondary_role")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (fetchError || !targetProfile) {
        return res.status(404).json({ message: "Teacher not found" });
      }

      // 2. Check if they are already an admin
      if (targetProfile.role === "school_admin" || targetProfile.secondary_role === "school_admin") {
        return res.status(400).json({ message: "User already has school admin role" });
      }

      // 3. Update the role
      // We'll set primary role to school_admin and current role to secondary_role
      // This ensures they keep their teacher access while gaining admin access
      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update({
          role: "school_admin",
          secondary_role: targetProfile.role || "teacher",
          updated_at: new Date().toISOString()
        })
        .eq("id", id);

      if (updateError) throw updateError;

      res.json({ message: "Teacher promoted to School Admin successfully" });
    } catch (error: any) {
      console.error("Promote Teacher Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/teachers/:id/cpd
// Add CPD record for a teacher
router.post(
  "/teachers/:id/cpd",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { course_name, provider, category, hours, completion_date, certificate_url } = req.body;

    try {
      // Validate teacher belongs to the school
      const { data: teacher, error: teacherError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("id", id)
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .single();

      if (teacherError || !teacher) {
        return res.status(404).json({ message: "Teacher not found in this school" });
      }

      const { data, error } = await supabaseAdmin
        .from("teacher_cpd")
        .insert({
          teacher_id: id,
          school_id: schoolId,
          course_name,
          provider,
          category,
          hours: parseInt(hours, 10),
          completion_date,
          certificate_url: certificate_url || null,
        })
        .select()
        .single();

      if (error) throw error;

      res.status(201).json({ message: "CPD record added successfully", data });
    } catch (error: any) {
      console.error("Add CPD Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/teachers/:id/cpd/:cpdId
// Delete a CPD record for a teacher
router.delete(
  "/teachers/:id/cpd/:cpdId",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id, cpdId } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("teacher_cpd")
        .delete()
        .eq("id", cpdId)
        .eq("teacher_id", id)
        .eq("school_id", schoolId);

      if (error) throw error;

      res.json({ message: "CPD record deleted successfully" });
    } catch (error: any) {
      console.error("Delete CPD Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/teachers/:id/career
// Add Career Progression record for a teacher
router.post(
  "/teachers/:id/career",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { previous_role, new_role, type, change_date, notes } = req.body;

    if (!isAuthorizedForPromotions(profile)) {
      return res.status(403).json({ message: "Forbidden: Only School Admins can log career events." });
    }

    try {
      // Validate teacher belongs to the school
      const { data: teacher, error: teacherError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("id", id)
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .single();

      if (teacherError || !teacher) {
        return res.status(404).json({ message: "Teacher not found in this school" });
      }

      const { data, error } = await supabaseAdmin
        .from("teacher_career_history")
        .insert({
          teacher_id: id,
          school_id: schoolId,
          previous_role: previous_role || null,
          new_role,
          type,
          change_date,
          notes: notes || null,
        })
        .select()
        .single();

      if (error) throw error;

      // Update current_role in profiles
      if (new_role) {
        await supabaseAdmin
          .from("profiles")
          .update({ current_role: new_role })
          .eq("id", id);
      }

      res.status(201).json({ message: "Career progression record added successfully", data });
    } catch (error: any) {
      console.error("Add Career History Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/teachers/:id/career/:careerId
// Delete a Career progression record
router.delete(
  "/teachers/:id/career/:careerId",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id, careerId } = req.params;

    if (!isAuthorizedForPromotions(profile)) {
      return res.status(403).json({ message: "Forbidden: Only School Admins can delete career events." });
    }

    try {
      const { error } = await supabaseAdmin
        .from("teacher_career_history")
        .delete()
        .eq("id", careerId)
        .eq("teacher_id", id)
        .eq("school_id", schoolId);

      if (error) throw error;

      res.json({ message: "Career progression record deleted successfully" });
    } catch (error: any) {
      console.error("Delete Career History Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/teachers/bulk-complete
// Bulk edit teacher profiles
router.post(
  "/teachers/bulk-complete",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { teacherIds, fields } = req.body;

    if (!Array.isArray(teacherIds) || teacherIds.length === 0) {
      return res.status(400).json({ message: "Invalid or empty teacherIds array" });
    }

    try {
      // Validate all teacherIds belong to this school and are teachers
      const { data: validTeachers, error: validateError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .in("id", teacherIds)
        .eq("school_id", schoolId)
        .eq("role", "teacher");

      if (validateError) throw validateError;
      const validIds = (validTeachers || []).map((t: any) => t.id);

      if (validIds.length === 0) {
        return res.status(400).json({ message: "No valid teachers found in this school with the provided IDs" });
      }

      // Build update fields object
      const updateObj: any = {
        updated_at: new Date()
      };

      const allowedFields = [
        "gender", "marital_status", "housing_status", "disability_status",
        "accommodation_provided", "highest_qualification", "institution_name",
        "completion_year", "field_of_study", "current_role", "location_type"
      ];

      allowedFields.forEach((field) => {
        if (fields[field] !== undefined && fields[field] !== null && String(fields[field]).trim() !== "") {
          if (field === "current_role") {
            if (isAuthorizedForPromotions(profile)) {
              updateObj[field] = fields[field];
            } else {
              console.log(`User ${profile.id} is not authorized to update current_role in bulk edit. Skipping.`);
            }
          } else if (field === "completion_year") {
            updateObj[field] = parseInt(fields[field], 10);
          } else {
            updateObj[field] = fields[field];
          }
        }
      });

      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update(updateObj)
        .in("id", validIds);

      if (updateError) throw updateError;

      res.json({ message: `Successfully updated ${validIds.length} teachers` });
    } catch (error: any) {
      console.error("Bulk Complete Teachers Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// --- ACADEMIC MANAGEMENT ENDPOINTS ---

// GET /api/school/recommendations/academic
router.get(
  "/recommendations/academic",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. Fetch subjects from other schools
      let subjectsQuery = supabaseAdmin
        .from("subjects")
        .select("name, code, department");
      
      if (schoolId) {
        subjectsQuery = subjectsQuery.neq("school_id", schoolId);
      }
      
      const { data: dbSubjects, error: subjectsError } = await subjectsQuery;
      if (subjectsError) throw subjectsError;

      // 2. Fetch departments from other schools
      let deptsQuery = supabaseAdmin
        .from("departments")
        .select("name");
      
      if (schoolId) {
        deptsQuery = deptsQuery.neq("school_id", schoolId);
      }
      
      const { data: dbDepts, error: deptsError } = await deptsQuery;
      if (deptsError) throw deptsError;

      // Default fallback data
      const defaultDepts = ['Languages', 'Mathematics', 'Science', 'Humanities', 'Business Studies', 'ICT', 'Expressive Arts'];
      const defaultSubjects = [
        { name: 'Mathematics', code: 'MATH', department: 'Mathematics' },
        { name: 'English Language', code: 'ENG', department: 'Languages' },
        { name: 'Biology', code: 'BIO', department: 'Science' },
        { name: 'Chemistry', code: 'CHEM', department: 'Science' },
        { name: 'Physics', code: 'PHYS', department: 'Science' },
        { name: 'Geography', code: 'GEOG', department: 'Humanities' },
        { name: 'History', code: 'HIST', department: 'Humanities' },
        { name: 'Computer Studies', code: 'COMP', department: 'ICT' },
        { name: 'Business Studies', code: 'BUS', department: 'Business Studies' },
        { name: 'Civic Education', code: 'CIVIC', department: 'Humanities' },
        { name: 'Religious Education', code: 'RE', department: 'Humanities' },
        { name: 'Commerce', code: 'COMM', department: 'Business Studies' }
      ];

      // Aggregate Departments
      const deptCounts: Record<string, number> = {};
      dbDepts?.forEach(d => {
        if (!d.name) return;
        const std = standardizeDepartmentName(d.name);
        deptCounts[std] = (deptCounts[std] || 0) + 1;
      });

      // Sort by popularity
      const sortedDbDepts = Object.keys(deptCounts).sort((a, b) => deptCounts[b] - deptCounts[a]);
      
      // Merge with default depts, keeping uniqueness
      const finalDepts = [...sortedDbDepts];
      defaultDepts.forEach(defDept => {
        const stdDef = standardizeDepartmentName(defDept);
        if (!finalDepts.some(d => standardizeDepartmentName(d) === stdDef)) {
          finalDepts.push(defDept);
        }
      });

      // Aggregate Subjects
      // Group by subject name to find most popular code & department
      const subjectGroups: Record<string, { name: string; codes: Record<string, number>; depts: Record<string, number>; totalCount: number }> = {};
      dbSubjects?.forEach(s => {
        if (!s.name) return;
        const stdName = standardizeSubjectName(s.name);
        if (!subjectGroups[stdName]) {
          subjectGroups[stdName] = {
            name: s.name,
            codes: {},
            depts: {},
            totalCount: 0
          };
        }
        subjectGroups[stdName].totalCount++;
        if (s.code) {
          const codeTrim = s.code.trim().toUpperCase();
          subjectGroups[stdName].codes[codeTrim] = (subjectGroups[stdName].codes[codeTrim] || 0) + 1;
        }
        if (s.department) {
          const deptStd = standardizeDepartmentName(s.department);
          subjectGroups[stdName].depts[deptStd] = (subjectGroups[stdName].depts[deptStd] || 0) + 1;
        }
      });

      // Map to list and sort by totalCount descending
      const sortedDbSubjects = Object.values(subjectGroups)
        .sort((a, b) => b.totalCount - a.totalCount)
        .map(group => {
          let bestCode = '';
          let maxCodeCount = 0;
          Object.entries(group.codes).forEach(([code, count]) => {
            if (count > maxCodeCount) {
              bestCode = code;
              maxCodeCount = count;
            }
          });

          let bestDept = '';
          let maxDeptCount = 0;
          Object.entries(group.depts).forEach(([dept, count]) => {
            if (count > maxDeptCount) {
              bestDept = dept;
              maxDeptCount = count;
            }
          });

          return {
            name: group.name,
            code: bestCode || null,
            department: bestDept || null
          };
        });

      // Merge with default subjects
      const finalSubjects = [...sortedDbSubjects];
      defaultSubjects.forEach(defSub => {
        const stdDefName = standardizeSubjectName(defSub.name);
        if (!finalSubjects.some(s => standardizeSubjectName(s.name) === stdDefName)) {
          finalSubjects.push({
            name: defSub.name,
            code: defSub.code,
            department: defSub.department
          });
        }
      });

      res.json({
        departments: finalDepts.slice(0, 15),
        subjects: finalSubjects.slice(0, 20)
      });
    } catch (error: any) {
      console.error("Get Academic Recommendations Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/departments
router.get(
  "/departments",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data: departments, error } = await supabaseAdmin
        .from("departments")
        .select("*, head_of_department:profiles!head_of_department_id(id, full_name)")
        .eq("school_id", schoolId)
        .order("name", { ascending: true });

      if (error) throw error;

      res.json(departments);
    } catch (error: any) {
      console.error("Get Departments Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/departments
router.post(
  "/departments",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { name, head_of_department_id } = req.body;

    if (!name || typeof name !== "string") {
      return res.status(400).json({ message: "Department name is required" });
    }

    // Standardize department name
    const formattedName = standardizeDepartmentName(name);

    try {
      // Check if already exists (case insensitive)
      const { data: existing } = await supabaseAdmin
        .from("departments")
        .select("id")
        .eq("school_id", schoolId)
        .ilike("name", formattedName)
        .maybeSingle();

      if (existing) {
        return res.status(400).json({ message: "Department already exists" });
      }

      const { data: newDept, error } = await supabaseAdmin
        .from("departments")
        .insert({
          school_id: schoolId,
          name: formattedName,
          head_of_department_id: head_of_department_id || null,
        })
        .select("*, head_of_department:profiles!head_of_department_id(id, full_name)")
        .single();

      if (error) throw error;

      res.status(201).json(newDept);
    } catch (error: any) {
      console.error("Create Department Error:", error);
      // Determine if a unique constraint error occurred and handle gracefully
      if (error.code === '23505') {
        return res.status(400).json({ message: "Department already exists" });
      }
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/departments/:id
router.put(
  "/departments/:id",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { name, head_of_department_id } = req.body;

    if (!name || typeof name !== "string") {
      return res.status(400).json({ message: "Department name is required" });
    }

    const formattedName = standardizeDepartmentName(name);

    try {
      // Check if another department with same name exists
      const { data: existing } = await supabaseAdmin
        .from("departments")
        .select("id")
        .eq("school_id", schoolId)
        .ilike("name", formattedName)
        .neq("id", id)
        .maybeSingle();

      if (existing) {
        return res.status(400).json({ message: "Another department with this name already exists" });
      }

      const { data: updatedDept, error } = await supabaseAdmin
        .from("departments")
        .update({ 
          name: formattedName,
          head_of_department_id: head_of_department_id || null,
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select("*, head_of_department:profiles!head_of_department_id(id, full_name)")
        .single();

      if (error) throw error;

      res.json(updatedDept);
    } catch (error: any) {
      console.error("Update Department Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/departments/bulk
router.post(
  "/departments/bulk",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { departments } = req.body;

    if (!departments || !Array.isArray(departments) || departments.length === 0) {
      return res.status(400).json({ message: "No departments provided" });
    }

    let importedCount = 0;
    let skippedCount = 0;
    const errors: { row: number; name: string; message: string }[] = [];

    for (let i = 0; i < departments.length; i++) {
      const dept = departments[i];
      try {
        if (!dept.name || typeof dept.name !== "string" || !dept.name.trim()) {
          throw new Error("Department name is required");
        }

        const formattedName = standardizeDepartmentName(dept.name);

        // Check if already exists
        const { data: existing } = await supabaseAdmin
          .from("departments")
          .select("id")
          .eq("school_id", schoolId)
          .ilike("name", formattedName)
          .maybeSingle();

        if (existing) {
          skippedCount++;
          continue;
        }

        const { error } = await supabaseAdmin
          .from("departments")
          .insert({ school_id: schoolId, name: formattedName });

        if (error) throw error;
        importedCount++;
      } catch (err: any) {
        errors.push({ row: i + 1, name: dept.name || "(empty)", message: err.message });
      }
    }

    res.json({ importedCount, skippedCount, errors });
  },
);

// DELETE /api/school/departments/:id
router.delete(
  "/departments/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("departments")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Department deleted successfully" });
    } catch (error: any) {
      console.error("Delete Department Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/subjects/bulk
router.post(
  "/subjects/bulk",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { subjects } = req.body;

    if (!subjects || !Array.isArray(subjects) || subjects.length === 0) {
      return res.status(400).json({ message: "No subjects provided" });
    }

    let importedCount = 0;
    let skippedCount = 0;
    const errors: { row: number; name: string; message: string }[] = [];

    for (let i = 0; i < subjects.length; i++) {
      const subj = subjects[i];
      try {
        if (!subj.name || typeof subj.name !== "string" || !subj.name.trim()) {
          throw new Error("Subject name is required");
        }

        const standardizedName = standardizeSubjectName(subj.name);
        const standardizedDept = subj.department ? standardizeDepartmentName(subj.department) : null;

        // Auto-create department if it does not exist
        if (standardizedDept) {
          const { data: existingDept, error: deptCheckError } = await supabaseAdmin
            .from("departments")
            .select("id")
            .eq("school_id", schoolId)
            .ilike("name", standardizedDept)
            .maybeSingle();

          if (deptCheckError) throw deptCheckError;

          if (!existingDept) {
            const { error: deptInsertError } = await supabaseAdmin
              .from("departments")
              .insert({
                school_id: schoolId,
                name: standardizedDept
              });
            if (deptInsertError) throw deptInsertError;
          }
        }

        // Check duplicate by name within school
        const { data: existing } = await supabaseAdmin
          .from("subjects")
          .select("id")
          .eq("school_id", schoolId)
          .ilike("name", standardizedName)
          .maybeSingle();

        if (existing) {
          skippedCount++;
          continue;
        }

        const { error } = await supabaseAdmin
          .from("subjects")
          .insert({
            school_id: schoolId,
            name: standardizedName,
            code: subj.code?.trim() || null,
            department: standardizedDept,
          });

        if (error) throw error;
        importedCount++;
      } catch (err: any) {
        errors.push({ row: i + 1, name: subj.name || "(empty)", message: err.message });
      }
    }

    res.json({ importedCount, skippedCount, errors });
  },
);

// POST /api/school/classes/bulk
router.post(
  "/classes/bulk",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classes } = req.body;

    if (!classes || !Array.isArray(classes) || classes.length === 0) {
      return res.status(400).json({ message: "No classes provided" });
    }

    let importedCount = 0;
    let skippedCount = 0;
    const errors: { row: number; name: string; message: string }[] = [];

    for (let i = 0; i < classes.length; i++) {
      const cls = classes[i];
      try {
        if (!cls.name || typeof cls.name !== "string" || !cls.name.trim()) {
          throw new Error("Class name is required");
        }

        const standardizedName = standardizeClassName(cls.name);

        // Check duplicate by name within school
        const { data: existing } = await supabaseAdmin
          .from("classes")
          .select("id")
          .eq("school_id", schoolId)
          .ilike("name", standardizedName)
          .maybeSingle();

        if (existing) {
          skippedCount++;
          continue;
        }

        const { error } = await supabaseAdmin
          .from("classes")
          .insert({
            school_id: schoolId,
            name: standardizedName,
            level: cls.level?.trim() || null,
            room: cls.room?.trim() || null,
            capacity: cls.capacity ? parseInt(cls.capacity) : 40,
          });

        if (error) throw error;
        importedCount++;
      } catch (err: any) {
        errors.push({ row: i + 1, name: cls.name || "(empty)", message: err.message });
      }
    }

    res.json({ importedCount, skippedCount, errors });
  },
);

// GET /api/school/subjects
router.get(
  "/subjects",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      let query = supabaseAdmin
        .from("subjects")
        .select("*, head:profiles!head_teacher_id(full_name)")
        .eq("school_id", schoolId)
        .order("name", { ascending: true });

      // Filter for teachers: only show subjects they teach or lead
      if (profile.role === "teacher") {
        // 1. Subjects they teach
        const { data: taughtSubjects, error: taughtError } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id")
          .eq("teacher_id", profile.id);

        if (taughtError)
          console.error("Error fetching taught subjects:", taughtError);

        const taughtSubjectIds =
          taughtSubjects?.map((s: any) => s.subject_id) || [];

        // 2. Subjects they are Head of Department for
        const { data: headSubjects, error: headError } = await supabaseAdmin
          .from("subjects")
          .select("id")
          .eq("head_teacher_id", profile.id);

        if (headError)
          console.error("Error fetching head subjects:", headError);

        const headSubjectIds = headSubjects?.map((s: any) => s.id) || [];

        // 3. Subjects in classes where they are Class Teacher
        // First get the classes they manage
        const { data: classTeacherClasses } = await supabaseAdmin
          .from("classes")
          .select("id")
          .eq("class_teacher_id", profile.id);

        const classTeacherClassIds =
          classTeacherClasses?.map((c: any) => c.id) || [];

        let classTeacherSubjectIds: string[] = [];
        if (classTeacherClassIds.length > 0) {
          const { data: classSubjects } = await supabaseAdmin
            .from("class_subjects")
            .select("subject_id")
            .in("class_id", classTeacherClassIds);

          classTeacherSubjectIds =
            classSubjects?.map((s: any) => s.subject_id) || [];
        }

        const allIds = Array.from(
          new Set([
            ...taughtSubjectIds,
            ...headSubjectIds,
            ...classTeacherSubjectIds,
          ]),
        );

        if (allIds.length > 0) {
          query = query.in("id", allIds);
        } else {
          return res.json([]);
        }
      }

      const { data: subjects, error } = await query;

      if (error) throw error;

      const formattedSubjects = subjects.map((subject: any) => ({
        id: subject.id,
        name: subject.name,
        department: subject.department || "",
        headTeacherId: subject.head_teacher_id,
        headTeacherName: subject.head?.full_name || "Unassigned",
        code: subject.code,
      }));

      res.json(formattedSubjects);
    } catch (error: any) {
      console.error("Get Subjects Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/subjects
router.post(
  "/subjects",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { name, department, headTeacherId, code } = req.body;

    try {
      const standardizedName = standardizeSubjectName(name);
      const standardizedDept = department ? standardizeDepartmentName(department) : null;
      const { data, error } = await supabaseAdmin
        .from("subjects")
        .insert({
          school_id: schoolId,
          name: standardizedName,
          department: standardizedDept,
          head_teacher_id: headTeacherId || null,
          code,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Subject Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/subjects/:id
router.put(
  "/subjects/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { name, department, headTeacherId, code } = req.body;

    try {
      const standardizedName = standardizeSubjectName(name);
      const standardizedDept = department ? standardizeDepartmentName(department) : null;
      const { data, error } = await supabaseAdmin
        .from("subjects")
        .update({
          name: standardizedName,
          department: standardizedDept,
          head_teacher_id: headTeacherId || null,
          code,
          // updated_at: new Date() // updated_at column might be missing
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Subject Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/subjects/:id
router.delete(
  "/subjects/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("subjects")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Subject deleted successfully" });
    } catch (error: any) {
      console.error("Delete Subject Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/classes
router.get(
  "/classes",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const search = req.query.search as string;

    try {
      let query = supabaseAdmin
        .from("classes")
        .select("*, teacher:class_teacher_id(full_name)", { count: 'exact' })
        .eq("school_id", schoolId);

      if (search) {
        query = query.or(`name.ilike.%${search}%,level.ilike.%${search}%`);
      }

      // Filter for teachers: only show classes they teach or are class teacher for
      if (profile.role === "teacher") {
        // 1. Classes where they teach a subject
        const { data: subjectClasses } = await supabaseAdmin
          .from("class_subjects")
          .select("class_id")
          .eq("teacher_id", profile.id);

        const subjectClassIds =
          subjectClasses?.map((c: any) => c.class_id) || [];

        // 2. Classes where they are Class Teacher
        const { data: teacherClasses } = await supabaseAdmin
          .from("classes")
          .select("id")
          .eq("class_teacher_id", profile.id);

        const teacherClassIds = teacherClasses?.map((c: any) => c.id) || [];

        const allIds = Array.from(
          new Set([...subjectClassIds, ...teacherClassIds]),
        );

        if (allIds.length > 0) {
          query = query.in("id", allIds);
        } else {
          return res.json({ data: [], metadata: { total: 0, page, pageSize: limit, totalPages: 0 } });
        }
      }

      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const { data: classes, error, count } = await query
        .order("name", { ascending: true })
        .range(from, to);

      if (error) throw error;

      // 1. Fetch enrollment counts for these classes
      const classIds = classes.map((c: any) => c.id);
      let enrollmentCounts: Record<string, number> = {};
      
      if (classIds.length > 0) {
        const currentYear = new Date().getFullYear().toString();
        const { data: enrollments, error: enrollError } = await supabaseAdmin
          .from('enrollments')
          .select('class_id')
          .in('class_id', classIds)
          .eq('status', 'Active')
          .eq('academic_year', currentYear);

        if (!enrollError && enrollments) {
          enrollments.forEach((e: any) => {
            enrollmentCounts[e.class_id] = (enrollmentCounts[e.class_id] || 0) + 1;
          });
        }
      }

      const formattedClasses = classes.map((cls: any) => ({
        id: cls.id,
        name: cls.name,
        level: cls.level,
        room: cls.room,
        capacity: cls.capacity, // Database hard limit if needed
        enrolledCount: enrollmentCounts[cls.id] || 0, // Dynamic calculation
        classTeacherId: cls.class_teacher_id,
        classTeacherName: cls.teacher?.full_name || "Unassigned",
      }));

      res.json({
        data: formattedClasses,
        metadata: {
          total: count || 0,
          page,
          pageSize: limit,
          totalPages: Math.ceil((count || 0) / limit)
        }
      });
    } catch (error: any) {
      console.error("Get Classes Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/classes/:id/students
router.get(
  "/classes/:id/students",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const classId = req.params.id;
    const { year } = req.query;
    const academicYear = year
      ? String(year)
      : new Date().getFullYear().toString();

    try {
      const { data: enrollments, error } = await supabaseAdmin
        .from("enrollments")
        .select("student_id, profiles(id, full_name, student_number)")
        .eq("class_id", classId)
        //.eq('school_id', schoolId) // enrollment has school_id, good to check
        .eq("academic_year", academicYear);

      if (error) throw error;

      const students = enrollments
        .map((e: any) => ({
          id: e.profiles.id,
          fullName: e.profiles.full_name,
          studentNumber: e.profiles.student_number || "",
        }))
        .sort((a: any, b: any) => a.fullName.localeCompare(b.fullName));

      res.json(students);
    } catch (error: any) {
      console.error("Get Class Students Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/classes
router.post(
  "/classes",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { name, level, room, capacity, classTeacherId } = req.body;

    try {
      const standardizedName = standardizeClassName(name);
      const { data, error } = await supabaseAdmin
        .from("classes")
        .insert({
          school_id: schoolId,
          name: standardizedName,
          level,
          room,
          capacity: capacity || 40,
          class_teacher_id: classTeacherId || null,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Class Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/classes/:id
router.put(
  "/classes/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { name, level, room, capacity, classTeacherId } = req.body;

    try {
      const standardizedName = standardizeClassName(name);
      const { data, error } = await supabaseAdmin
        .from("classes")
        .update({
          name: standardizedName,
          level,
          room,
          capacity,
          class_teacher_id: classTeacherId || null,
          // updated_at column missing in some deployments
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Class Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/classes/:id
router.delete(
  "/classes/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("classes")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Class deleted successfully" });
    } catch (error: any) {
      console.error("Delete Class Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/classes/:id/subjects
router.get(
  "/classes/:id/subjects",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      const { data, error } = await supabaseAdmin
        .from("class_subjects")
        .select(
          `
        id,
        subject_id,
        teacher_id,
        teacher_name,
        subjects(id, name, code, department),
        profiles(id, full_name)
      `,
        )
        .eq("class_id", id);

      if (error) {
        console.error("Get Class Subjects Error details:", error);
        throw error;
      }

      const subjects = groupClassSubjectAllocations(data || []);

      res.json(subjects);
    } catch (error: any) {
      console.error("Get Class Subjects Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/classes/:id/subjects/assign
// Assign or update a teacher for a subject in a class
router.post(
  "/classes/:id/subjects/assign",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const { id } = req.params;
    // classSubjectId: the specific class_subjects row to update (preferred)
    // subjectId: the subject's UUID (fallback — finds first matching row)
    const { subjectId, teacherId, classSubjectId } = req.body;

    if (!subjectId && !classSubjectId) {
      return res.status(400).json({ message: "Subject ID or Class Subject ID is required" });
    }

    try {
      const validTeacherId =
        teacherId && typeof teacherId === "string" && teacherId !== "unassigned" && teacherId.trim() !== ""
          ? teacherId.trim()
          : null;

      // Look up teacher's full name snapshot if a valid teacher is assigned
      let teacherName: string | null = null;
      if (validTeacherId) {
        const { data: teacherProfile } = await supabaseAdmin
          .from("profiles")
          .select("full_name")
          .eq("id", validTeacherId)
          .maybeSingle();
        teacherName = teacherProfile?.full_name || null;
      }

      // Explicit "add another teacher" path: append a new allocation instead of
      // overwriting the subject's existing teacher. A subject may legitimately
      // have several teachers (unique on class/subject/teacher).
      if (req.body?.addAllocation === true && subjectId) {
        if (!validTeacherId) {
          return res.status(400).json({ message: "Select a teacher to add." });
        }

        const { data: duplicate, error: duplicateError } = await supabaseAdmin
          .from("class_subjects")
          .select("*")
          .eq("class_id", id)
          .eq("subject_id", subjectId)
          .eq("teacher_id", validTeacherId)
          .maybeSingle();

        if (duplicateError) throw duplicateError;
        if (duplicate) {
          return res.json({
            ...duplicate,
            message: "Teacher is already assigned to this subject in this class.",
          });
        }

        // Reuse an existing unassigned slot rather than leaving a ghost row.
        const { data: unassigned, error: unassignedError } = await supabaseAdmin
          .from("class_subjects")
          .select("id")
          .eq("class_id", id)
          .eq("subject_id", subjectId)
          .is("teacher_id", null)
          .limit(1)
          .maybeSingle();

        if (unassignedError) throw unassignedError;

        if (unassigned) {
          const { data, error } = await supabaseAdmin
            .from("class_subjects")
            .update({ teacher_id: validTeacherId, teacher_name: teacherName })
            .eq("id", unassigned.id)
            .select()
            .maybeSingle();

          if (error) throw error;
          return res.json(data);
        }

        const { data, error } = await supabaseAdmin
          .from("class_subjects")
          .insert({
            class_id: id,
            subject_id: subjectId,
            teacher_id: validTeacherId,
            teacher_name: teacherName,
          })
          .select()
          .single();

        if (error) {
          if (error.code === "23505") {
            return res.status(400).json({
              message: "This teacher is already assigned to this subject in this class.",
            });
          }
          throw error;
        }

        return res.json(data);
      }

      let rowId: string | null = classSubjectId || null;

      if (!rowId && subjectId) {
        // Fallback: find first matching row by class_id + subject_id
        const { data: existing } = await supabaseAdmin
          .from("class_subjects")
          .select("id")
          .eq("class_id", id)
          .eq("subject_id", subjectId)
          .limit(1)
          .maybeSingle();
        rowId = existing?.id || null;
      }

      let result;
      if (rowId) {
        // If updating to a validTeacherId, check if another row for the same class and subject already has this teacher
        let targetSubjectId = subjectId;
        if (!targetSubjectId) {
          const { data: currentCs } = await supabaseAdmin
            .from("class_subjects")
            .select("subject_id")
            .eq("id", rowId)
            .maybeSingle();
          targetSubjectId = currentCs?.subject_id;
        }

        if (validTeacherId && targetSubjectId) {
          const { data: duplicate } = await supabaseAdmin
            .from("class_subjects")
            .select("id")
            .eq("class_id", id)
            .eq("subject_id", targetSubjectId)
            .eq("teacher_id", validTeacherId)
            .neq("id", rowId)
            .maybeSingle();

          if (duplicate) {
            // Teacher is already assigned to this subject on another row in this class.
            // Clean up the redundant duplicate row so the allocation remains clean.
            await supabaseAdmin
              .from("class_subjects")
              .delete()
              .eq("id", rowId);

            return res.json({
              id: duplicate.id,
              class_id: id,
              subject_id: targetSubjectId,
              teacher_id: validTeacherId,
              teacher_name: teacherName,
              message: "Teacher is already assigned to this subject in this class.",
            });
          }
        }

        // Update the specific class_subjects row by its primary key
        const updatePayload: Record<string, any> = { teacher_id: validTeacherId };
        updatePayload.teacher_name = teacherName;

        const { data, error } = await supabaseAdmin
          .from("class_subjects")
          .update(updatePayload)
          .eq("id", rowId)
          .select()
          .maybeSingle();

        if (error) {
          if (error.code === "23505") {
            return res.status(400).json({
              message: "This teacher is already assigned to this subject in this class.",
            });
          }
          throw error;
        }

        if (!data) {
          // If the row was not found by rowId, create assignment
          if (validTeacherId && subjectId) {
            const { data: duplicate } = await supabaseAdmin
              .from("class_subjects")
              .select("*")
              .eq("class_id", id)
              .eq("subject_id", subjectId)
              .eq("teacher_id", validTeacherId)
              .maybeSingle();

            if (duplicate) {
              return res.json(duplicate);
            }
          }

          const { data: inserted, error: insertError } = await supabaseAdmin
            .from("class_subjects")
            .insert({
              class_id: id,
              subject_id: subjectId,
              teacher_id: validTeacherId,
              teacher_name: teacherName,
            })
            .select()
            .single();

          if (insertError) {
            if (insertError.code === "23505") {
              return res.status(400).json({
                message: "This teacher is already assigned to this subject in this class.",
              });
            }
            throw insertError;
          }
          result = inserted;
        } else {
          result = data;
        }
      } else {
        // Create new assignment (subject not yet added to this class)
        if (validTeacherId && subjectId) {
          const { data: duplicate } = await supabaseAdmin
            .from("class_subjects")
            .select("*")
            .eq("class_id", id)
            .eq("subject_id", subjectId)
            .eq("teacher_id", validTeacherId)
            .maybeSingle();

          if (duplicate) {
            return res.json(duplicate);
          }
        }

        const { data, error } = await supabaseAdmin
          .from("class_subjects")
          .insert({
            class_id: id,
            subject_id: subjectId,
            teacher_id: validTeacherId,
            teacher_name: teacherName,
          })
          .select()
          .single();

        if (error) {
          if (error.code === "23505") {
            return res.status(400).json({
              message: "This teacher is already assigned to this subject in this class.",
            });
          }
          throw error;
        }
        result = data;
      }

      res.json(result);
    } catch (error: any) {
      console.error("Assign Subject Teacher Error:", error);
      res.status(500).json({ message: error.message || "Failed to update teacher assignment" });
    }
  },
);

// DELETE /api/school/classes/:id/subjects/:subjectId/assignments/:classSubjectId
// Removes one teacher allocation while preserving the subject when it has no other allocations.
router.delete(
  "/classes/:id/subjects/:subjectId/assignments/:classSubjectId",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const isSystemAdmin = profile.role === "system_admin" || profile.secondary_role === "system_admin";
    const { id: classId, subjectId, classSubjectId } = req.params;

    try {
      let classQuery = supabaseAdmin
        .from("classes")
        .select("id")
        .eq("id", classId);

      if (!isSystemAdmin) {
        classQuery = classQuery.eq("school_id", schoolId);
      }

      const { data: schoolClass, error: classError } = await classQuery.maybeSingle();

      if (classError) throw classError;
      if (!schoolClass) {
        return res.status(404).json({ message: "Class not found" });
      }

      const { data: allocation, error: allocationError } = await supabaseAdmin
        .from("class_subjects")
        .select("id, teacher_id")
        .eq("id", classSubjectId)
        .eq("class_id", classId)
        .eq("subject_id", subjectId)
        .maybeSingle();

      if (allocationError) throw allocationError;
      if (!allocation) {
        return res.status(404).json({ message: "Teacher assignment not found" });
      }
      if (!allocation.teacher_id) {
        return res.status(400).json({ message: "This subject already has no assigned teacher" });
      }

      const { data: subjectAllocations, error: allocationsError } = await supabaseAdmin
        .from("class_subjects")
        .select("id")
        .eq("class_id", classId)
        .eq("subject_id", subjectId);

      if (allocationsError) throw allocationsError;

      if ((subjectAllocations?.length || 0) <= 1) {
        const { error: updateError } = await supabaseAdmin
          .from("class_subjects")
          .update({ teacher_id: null, teacher_name: null })
          .eq("id", classSubjectId);

        if (updateError) throw updateError;
        return res.json({
          message: "Teacher removed; the subject remains available without an assigned teacher.",
          subjectRetained: true,
        });
      }

      const { error: deleteError } = await supabaseAdmin
        .from("class_subjects")
        .delete()
        .eq("id", classSubjectId);

      if (deleteError) throw deleteError;
      res.json({ message: "Teacher removed from subject", subjectRetained: true });
    } catch (error: any) {
      console.error("Remove Subject Teacher Error:", error);
      res.status(500).json({ message: error.message || "Failed to remove teacher assignment" });
    }
  },
);

// DELETE /api/school/classes/:id/subjects/:subjectId
router.delete(
  "/classes/:id/subjects/:subjectId",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const { id, subjectId } = req.params;
    try {
      const { error } = await supabaseAdmin
        .from("class_subjects")
        .delete()
        .eq("class_id", id)
        .eq("subject_id", subjectId);

      if (error) throw error;
      res.json({ message: "Subject removed from class" });
    } catch (error: any) {
      console.error("Remove Class Subject Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/classes/:id/subjects
// Bulk assign subjects to a class
router.post(
  "/classes/:id/subjects",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const { id: classId } = req.params;
    const { subjectIds } = req.body;

    if (!subjectIds || !Array.isArray(subjectIds)) {
      return res.status(400).json({ message: "subjectIds array is required" });
    }

    try {
      // 1. Get current assignments for this class
      const { data: currentAssignments, error: fetchError } = await supabaseAdmin
        .from("class_subjects")
        .select("subject_id")
        .eq("class_id", classId);

      if (fetchError) throw fetchError;

      const currentSubjectIds = currentAssignments?.map((a) => a.subject_id) || [];

      // 2. Identify subjects to remove and subjects to add
      const subjectsToRemove = currentSubjectIds.filter(
        (id) => !subjectIds.includes(id)
      );
      const subjectsToAdd = subjectIds.filter(
        (id) => !currentSubjectIds.includes(id)
      );

      // 3. Remove subjects no longer selected
      if (subjectsToRemove.length > 0) {
        const { error: deleteError } = await supabaseAdmin
          .from("class_subjects")
          .delete()
          .eq("class_id", classId)
          .in("subject_id", subjectsToRemove);

        if (deleteError) throw deleteError;
      }

      // 4. Add new subjects (without teacher assigned yet)
      if (subjectsToAdd.length > 0) {
        const newAssignments = subjectsToAdd.map((subjectId) => ({
          class_id: classId,
          subject_id: subjectId,
        }));

        // Plain insert is safe here: subjectsToAdd already excludes existing assignments.
        // Note: The old UNIQUE(class_id, subject_id) constraint was dropped in migration
        // 20260616000002 and replaced with UNIQUE(class_id, subject_id, teacher_id),
        // so an onConflict on just (class_id, subject_id) would fail.
        const { error: insertError } = await supabaseAdmin
          .from("class_subjects")
          .insert(newAssignments);

        if (insertError) {
          console.error("Insert Error:", insertError);
          throw insertError;
        }
      }

      res.json({ message: "Class subjects updated successfully" });
    } catch (error: any) {
      console.error("Update Class Subjects Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- FINANCE ENDPOINTS ---

// GET /api/school/finance
router.get(
  "/finance",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year } = req.query;

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;

    try {
      let query = supabaseAdmin
        .from("finance_records")
        .select("*", { count: 'exact' })
        .eq("school_id", schoolId);

      if (term) query = query.eq("term", term);
      if (academic_year) query = query.eq("academic_year", academic_year);

      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const { data: records, error, count } = await query
        .order("date", { ascending: false })
        .range(from, to);

      if (error) throw error;

      res.json({
        data: records,
        metadata: {
          total: count || 0,
          page,
          pageSize: limit,
          totalPages: Math.ceil((count || 0) / limit)
        }
      });
    } catch (error: any) {
      console.error("Get Finance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/finance
router.post(
  "/finance",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { category, amount, type, description, date, term, academicYear } =
      req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("finance_records")
        .insert({
          school_id: schoolId,
          category,
          amount,
          type,
          description,
          date: date || new Date().toISOString().split("T")[0],
          term,
          academic_year: academicYear,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Finance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/finance/:id
router.put(
  "/finance/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { category, amount, type, description, date, term, academicYear } =
      req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("finance_records")
        .update({
          category,
          amount,
          type,
          description,
          date,
          term,
          academic_year: academicYear,
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Finance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/finance/:id
router.delete(
  "/finance/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("finance_records")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Record deleted successfully" });
    } catch (error: any) {
      console.error("Delete Finance Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/finance/stats
router.get(
  "/finance/stats",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year } = req.query;

    try {
      let query = supabaseAdmin
        .from("finance_records")
        .select("amount, type, date")
        .eq("school_id", schoolId);

      if (term) query = query.eq("term", term);
      if (academic_year) query = query.eq("academic_year", academic_year);

      const { data: records, error } = await query;

      if (error) throw error;

      let totalRevenue = 0;
      let totalExpenses = 0;
      let monthlyRevenue = 0;
      let monthlyExpenses = 0;

      const currentMonth = new Date().getMonth();
      const currentYear = new Date().getFullYear();

      records.forEach((record: any) => {
        const amount = Number(record.amount);
        const recordDate = new Date(record.date);

        if (record.type === "income") {
          totalRevenue += amount;
          if (
            recordDate.getMonth() === currentMonth &&
            recordDate.getFullYear() === currentYear
          ) {
            monthlyRevenue += amount;
          }
        } else {
          totalExpenses += amount;
          if (
            recordDate.getMonth() === currentMonth &&
            recordDate.getFullYear() === currentYear
          ) {
            monthlyExpenses += amount;
          }
        }
      });

      res.json({
        totalRevenue,
        totalExpenses,
        netIncome: totalRevenue - totalExpenses,
        monthlyRevenue,
        monthlyExpenses,
      });
    } catch (error: any) {
      console.error("Get Finance Stats Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- REPORTS ENDPOINTS ---

// GET /api/school/reports
router.get(
  "/reports",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academicYear } = req.query;

    try {
      let query = supabaseAdmin
        .from("reports")
        .select("*, generated_by:generated_by(full_name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (academicYear) {
        query = query.eq("academic_year", academicYear);
      }

      if (term) {
        query = query.eq("term", term);
      }

      let reports;
      try {
        // Try with filters (which might use new columns)
        const { data, error } = await query;
        if (error) throw error;
        reports = data;
      } catch (e: any) {
        console.warn(
          "Fetching reports with filters failed, retrying without filters:",
          e.message,
        );
        // Fallback query without term/year filters
        const { data, error } = await supabaseAdmin
          .from("reports")
          .select("*, generated_by:generated_by(full_name)")
          .eq("school_id", schoolId)
          .order("created_at", { ascending: false });

        if (error) throw error;
        reports = data;
      }

      res.json(reports);
    } catch (error: any) {
      console.error("Get Reports Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/reports
router.post(
  "/reports",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const user = (req as any).user;
    const { title, type, description } = req.body;

    try {
      // Get current term/year
      const settings = await ensureSchoolSettings(schoolId);
      const academicYear =
        settings?.academic_year || new Date().getFullYear().toString();
      const term = settings?.current_term || "Term 1";

      // 1. Create Report Record
      const { data, error } = await supabaseAdmin
        .from("reports")
        .insert({
          school_id: schoolId,
          title,
          type,
          generated_by: user.id,
          status: "Ready", // Simulate instant generation
          file_url: null, // No actual file for now
          created_at: new Date(),
          academic_year: academicYear,
          term: term,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Report Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/reports/:id
router.delete(
  "/reports/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("reports")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Report deleted successfully" });
    } catch (error: any) {
      console.error("Delete Report Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/reports/live-stats
router.get(
  "/reports/live-stats",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year, examType } = req.query;
    
    // Fetch school type for grade-aware logic
    const { data: school } = await supabaseAdmin
      .from("schools")
      .select("school_type")
      .eq("id", schoolId)
      .single();
    const schoolType = school?.school_type || "Secondary";

    const isAdmin = ADMIN_ROLES.includes(profile.role) || (profile.secondary_role && ADMIN_ROLES.includes(profile.secondary_role));
    const isTeacher = (profile.role === 'teacher' || profile.secondary_role === 'teacher') && !isAdmin;

    let teacherClassIds: string[] = [];
    if (isTeacher) {
      const { data: tc } = await supabaseAdmin
        .from("class_subjects")
        .select("class_id")
        .eq("teacher_id", profile.id);
      teacherClassIds = Array.from(new Set(tc?.map(t => t.class_id) || []));
      
      if (teacherClassIds.length === 0) {
        return res.json({ summary: {}, performance: {}, finance: {} });
      }
    }

    try {
      // 1. Student & Staff Stats - FETCH ALL ROBUSTLY
      let schoolProfilesQuery = supabaseAdmin
        .from("profiles")
        .select(`
          id, 
          role, 
          gender, 
          enrollment_status, 
          full_name, 
          grade,
          department
        `)
        .eq("school_id", schoolId)
        .order("id"); // Deterministic order for fetchAll

      if (isTeacher) {
        const { data: enrollments } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .in("class_id", teacherClassIds);
        const studentIds = enrollments?.map(e => e.student_id) || [];
        if (studentIds.length > 0) {
          schoolProfilesQuery = schoolProfilesQuery.in("id", studentIds);
        } else {
          schoolProfilesQuery = schoolProfilesQuery.eq("id", "none"); 
        }
      }

      const schoolProfilesData = await fetchAll(schoolProfilesQuery);

      // 1.5 Fetch Enrollments separately for precise year mapping
      let enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select("student_id, class_id, classes!inner(name, school_id)")
        .eq("classes.school_id", schoolId);
      
      if (academic_year && academic_year !== "All") {
        enrollmentsQuery = enrollmentsQuery.eq("academic_year", academic_year);
      }
      
      const enrollmentsData = await fetchAll(enrollmentsQuery.order("id"));
      const studentClassMap = new Map();
      enrollmentsData?.forEach((e: any) => {
        studentClassMap.set(e.student_id, e.classes?.name || "Unassigned");
      });

      const studentProfileMap = new Map();
      schoolProfilesData?.forEach((p: any) => {
        if (p.role === "student") {
          studentProfileMap.set(p.id, p);
        }
      });

      // Fetch grading scales for label mapping
      const scalesQuery = supabaseAdmin
        .from("grading_scales")
        .select("grade, min_percentage, max_percentage, description")
        .eq("school_id", schoolId);
      
      const scales = await fetchAll(scalesQuery);

      // Fetch classes to map UUIDs to names
      const schoolClassesQuery = supabaseAdmin
        .from("classes")
        .select("id, name, school_id")
        .eq("school_id", schoolId)
        .order("id");
      
      const schoolClasses = await fetchAll(schoolClassesQuery);

      const classIdToName: any = {};
      const schoolClassIds: string[] = [];
      schoolClasses?.forEach((c: any) => {
        classIdToName[c.id] = c.name;
        schoolClassIds.push(c.id);
      });

      const classNameToId: any = {};
      schoolClasses?.forEach((c: any) => (classNameToId[c.name] = c.id));

      // Fetch class_subjects for teacher mapping
      const classTeacherMapQuery = supabaseAdmin
        .from("class_subjects")
        .select(`
          class_id,
          subject_id,
          teacher_id,
          profiles!teacher_id(full_name, id)
        `);
      
      const rawClassTeacherMap = await fetchAll(classTeacherMapQuery);
      
      // Filter manually to avoid PGRST200 join error
      const classTeacherMap = rawClassTeacherMap?.filter((ct: any) => schoolClassIds.includes(ct.class_id)) || [];

      const students =
        schoolProfilesData?.filter((p: any) => p.role === "student") || [];
      const staff =
        schoolProfilesData?.filter(
          (p: any) => p.role === "teacher" || p.role === "staff",
        ) || [];
      const totalStudents = students.length;
      const totalStaff = staff.length;

      const maleStudents = students.filter(
        (s: any) => s.gender?.toLowerCase() === "male",
      ).length;
      const femaleStudents = students.filter(
        (s: any) => s.gender?.toLowerCase() === "female",
      ).length;
      const otherGender = totalStudents - maleStudents - femaleStudents;

      // 2. Attendance Summary
      let attendanceQuery = supabaseAdmin
        .from("attendance")
        .select("status")
        .eq("school_id", schoolId);

      if (isTeacher) {
        attendanceQuery = attendanceQuery.in("class_id", teacherClassIds);
      }

      if (term && term !== "All") attendanceQuery = attendanceQuery.eq("term", term);
      if (academic_year && academic_year !== "All")
        attendanceQuery = attendanceQuery.eq("academic_year", academic_year);

      const attendance = await fetchAll(attendanceQuery);

      const present =
        attendance?.filter((a: any) => a.status === "present").length || 0;
      const absent =
        attendance?.filter((a: any) => a.status === "absent").length || 0;
      const late = attendance?.filter((a: any) => a.status === "late").length || 0;

      // 3. Academic Performance - ROBUST REAL-TIME DATA

      // Fetch grades from student_grades table (ONLY Submitted and Published)
      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select(`
          percentage,
          grade,
          student_id,
          term,
          academic_year,
          exam_type,
          status,
          subjects(name, department, id)
        `)
        .eq("school_id", schoolId)
        .in("status", ["Submitted", "Published"]);

      if (isTeacher) {
        // Fetch student IDs again if needed, or use the ones from profiles
        const studentIds = Array.from(studentProfileMap.keys());
        if (studentIds.length > 0) {
          gradesQuery = gradesQuery.in("student_id", studentIds);
        } else {
          gradesQuery = gradesQuery.eq("student_id", "none");
        }
      }

      if (term && term !== "All") gradesQuery = gradesQuery.eq("term", term);
      if (academic_year && academic_year !== "All") gradesQuery = academic_year === "All" ? gradesQuery : gradesQuery.eq("academic_year", academic_year);
      
      const grades = await fetchAll(gradesQuery.order("id"));

      // Map profiles to student_grades
      const mappedGrades = grades?.map((g: any) => ({
        ...g,
        profiles: studentProfileMap.get(g.student_id)
      })) || [];

      // Fetch graded assignment submissions for real-time analytics
      const realTimeSubmissionsQuery = supabaseAdmin
        .from("submissions")
        .select(`
          score,
          max_score,
          student_id,
          assignments!inner(id, type, subject_id, class_id, term, academic_year)
        `)
        .eq("status", "graded");
      
      const realTimeSubmissions = await fetchAll(realTimeSubmissionsQuery.order("id"));

      // Fetch subjects for real-time mapping
      const schoolSubjectsQuery = supabaseAdmin
        .from("subjects")
        .select("id, name, department")
        .eq("school_id", schoolId);
      
      const schoolSubjects = await fetchAll(schoolSubjectsQuery.order("id"));

      const submissionGrades = realTimeSubmissions
        ?.filter(s => {
          const a = s.assignments as any;
          const tMatch = !term || term === "All" || String(a.term).toLowerCase() === String(term).toLowerCase();
          const yMatch = !academic_year || academic_year === "All" || String(a.academic_year).toLowerCase() === String(academic_year).toLowerCase();
          const isOurSchool = studentProfileMap.has(s.student_id);
          return tMatch && yMatch && isOurSchool;
        })
        .map(s => {
          const a = s.assignments as any;
          const student = studentProfileMap.get(s.student_id);
          const studentGrade = (student?.grade || "").toLowerCase();
          const isG57 = isG57Class(studentGrade);
          
          const scale = 100;
          let percentage = s.max_score > 0 ? (s.score / s.max_score) * scale : 0;
          if (percentage > scale) percentage = scale;
          if (percentage < 0) percentage = 0;
          
          const studentProfile = studentProfileMap.get(s.student_id);
          const subject = schoolSubjects?.find(sub => sub.id === a.subject_id);
          
          return {
            percentage,
            student_id: s.student_id,
            term: a.term || term,
            academic_year: a.academic_year || academic_year,
            exam_type: a.type || "Assignment",
            profiles: studentProfile,
            subjects: subject || { id: a.subject_id, name: "Assignment", department: "General" }
          };
        }) || [];

      const combinedGrades = [...mappedGrades, ...submissionGrades];

      const filteredGrades = combinedGrades?.filter((g) => {
        // MUST ONLY BE FROM THIS SCHOOL
        if (!studentProfileMap.has(g.student_id)) return false;

        if (examType && examType !== "All") {
          const isMatch = String(g.exam_type).toLowerCase() === String(examType).toLowerCase();
          if (!isMatch) return false;
        }
        return true;
      }) || [];

      console.log(`[LiveStats] aggregated: ${grades?.length || 0} gradebook, ${submissionGrades.length} assignments. Total: ${filteredGrades.length}`);

      // Grouping and Aggregation
      const classData: any = {};
      const subjectData: any = {};
      const departmentData: any = {};
      const studentPerformance: any = {};
      const teacherPerformance: any = {};
      const genderPerformance: any = {
        male: { total: 0, count: 0, grades: {} },
        female: { total: 0, count: 0, grades: {} },
        other: { total: 0, count: 0, grades: {} },
      };
      const gradeDistribution: any = { school: {}, byClass: {}, bySubject: {} };

      const getGradeLabel = (pct: number, studentGrade: string = "") => {
        if (!scales || scales.length === 0) return "N/A";
        const scale = getGradingScaleForGrade(pct, studentGrade, schoolType, scales);
        return scale ? scale.description || scale.grade : "N/A";
      };
      filteredGrades.forEach((g: any) => {
        // Enforce maximum percentage based on grade level
        let percentage = Number(g.percentage) || 0;
        
        const studentGrade = (g.profiles?.grade || "").toLowerCase();
        const isG57 = isG57Class(studentGrade);
        
        const maxAllowed = 100;
        if (percentage > maxAllowed) percentage = maxAllowed;
        if (percentage < 0) percentage = 0;

        // Skip absent students from all aggregated performance metrics
        if (g.grade === "ABSENT") return;
        
        const studentGradeLabel = g.profiles?.grade || "";
        const gradeLabel = getGradeLabel(percentage, studentGradeLabel);

        gradeDistribution.school[gradeLabel] = (gradeDistribution.school[gradeLabel] || 0) + 1;

        const gender = (g.profiles?.gender || "other").toLowerCase();
        const targetGender = gender === "male" || gender === "female" ? gender : "other";
        genderPerformance[targetGender].total += percentage;
        genderPerformance[targetGender].count += 1;
        genderPerformance[targetGender].grades[gradeLabel] = (genderPerformance[targetGender].grades[gradeLabel] || 0) + 1;

        const className = studentClassMap.get(g.student_id) || "Unassigned";
        if (!classData[className]) classData[className] = { total: 0, count: 0 };
        classData[className].total += percentage;
        classData[className].count += 1;

        if (!gradeDistribution.byClass[className]) gradeDistribution.byClass[className] = {};
        gradeDistribution.byClass[className][gradeLabel] = (gradeDistribution.byClass[className][gradeLabel] || 0) + 1;

        const subjectName = g.subjects?.name || "Unknown";
        if (!subjectData[subjectName]) subjectData[subjectName] = { total: 0, count: 0, id: g.subjects?.id };
        subjectData[subjectName].total += percentage;
        subjectData[subjectName].count += 1;

        if (!gradeDistribution.bySubject[subjectName]) gradeDistribution.bySubject[subjectName] = {};
        gradeDistribution.bySubject[subjectName][gradeLabel] = (gradeDistribution.bySubject[subjectName][gradeLabel] || 0) + 1;

        const deptName = g.subjects?.department || "General";
        if (!departmentData[deptName]) departmentData[deptName] = { total: 0, count: 0 };
        departmentData[deptName].total += percentage;
        departmentData[deptName].count += 1;

        const studentId = g.student_id;
        if (studentId) {
          if (!studentPerformance[studentId]) {
            studentPerformance[studentId] = {
              id: studentId,
              name: g.profiles?.full_name || "Unknown Student",
              class: className,
              total: 0,
              count: 0,
            };
          }
          studentPerformance[studentId].total += percentage;
          studentPerformance[studentId].count += 1;
        }

        const teacherMatch = classTeacherMap?.find(m => m.classes?.name === className && m.subject_id === g.subjects?.id);
        if (teacherMatch && teacherMatch.teacher_id) {
          const tId = teacherMatch.teacher_id;
          if (!teacherPerformance[tId]) {
            teacherPerformance[tId] = {
              id: tId,
              name: teacherMatch.profiles?.full_name || "Unknown Teacher",
              total: 0,
              count: 0,
              grades: {},
              details: { classes: new Set(), subjects: new Set(), breakdown: {} }
            };
          }
          teacherPerformance[tId].total += percentage;
          teacherPerformance[tId].count += 1;
          teacherPerformance[tId].grades[gradeLabel] = (teacherPerformance[tId].grades[gradeLabel] || 0) + 1;
          teacherPerformance[tId].details.classes.add(className);
          teacherPerformance[tId].details.subjects.add(subjectName);
          const detailKey = `${className} - ${subjectName}`;
          if (!teacherPerformance[tId].details.breakdown[detailKey]) teacherPerformance[tId].details.breakdown[detailKey] = { total: 0, count: 0 };
          teacherPerformance[tId].details.breakdown[detailKey].total += percentage;
          teacherPerformance[tId].details.breakdown[detailKey].count += 1;
        }
      });

      const studentStats = Object.values(studentPerformance)
        .map((s: any) => ({ ...s, average: Math.round(s.total / s.count) }))
        .sort((a: any, b: any) => b.average - a.average);

      const topStudents = studentStats.filter((s) => s.average >= 70).slice(0, 10);
      const lowStudents = [...studentStats].reverse().slice(0, 10);

      const performanceByClass = Object.entries(classData)
        .map(([name, stats]: any) => ({ name, average: Math.round(stats.total / stats.count) }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const performanceBySubject = Object.entries(subjectData)
        .map(([name, stats]: any) => ({ name, average: Math.round(stats.total / stats.count) }))
        .sort((a, b) => b.average - a.average)
        .slice(0, 10);

      const performanceByDept = Object.entries(departmentData)
        .map(([name, stats]: any) => ({ name, average: Math.round(stats.total / stats.count) }))
        .sort((a, b) => b.average - a.average);

      const teacherStats = Object.values(teacherPerformance)
        .map((t: any) => ({
          ...t,
          average: Math.round(t.total / t.count),
          workload: {
            classesCount: t.details.classes.size,
            subjectsCount: t.details.subjects.size,
            classes: Array.from(t.details.classes),
            subjects: Array.from(t.details.subjects)
          },
          breakdown: Object.entries(t.details.breakdown).map(([key, stats]: any) => ({
            name: key,
            average: Math.round(stats.total / stats.count),
            count: stats.count
          })).sort((a, b) => b.average - a.average)
        }))
        .sort((a: any, b: any) => b.average - a.average);

      // Subject rankings by class
      const subjectRankingsByClass: any = {};
      Object.keys(gradeDistribution.byClass).forEach((cls) => {
        const clsGrades = filteredGrades.filter(
          (g) => (studentClassMap.get(g.student_id) || "Unassigned") === cls,
        );
        const clsSubjects: any = {};
        clsGrades.forEach((g) => {
          const sName = g.subjects?.name || "Unknown";
          if (!clsSubjects[sName]) clsSubjects[sName] = { total: 0, count: 0 };
          let percentage = Number(g.percentage) || 0;
          if (percentage > 100) percentage = 100;
          if (percentage < 0) percentage = 0;
          clsSubjects[sName].total += percentage;
          clsSubjects[sName].count += 1;
        });

        subjectRankingsByClass[cls] = Object.entries(clsSubjects)
          .map(([name, stats]: any) => ({
            name,
            average: Math.round(stats.total / stats.count),
          }))
          .sort((a, b) => b.average - a.average);
      });

      // 4. Financial Summary
      let financeQuery = supabaseAdmin
        .from("finance_records")
        .select("amount, type, category, date, term, academic_year")
        .eq("school_id", schoolId);

      if (term) financeQuery = financeQuery.eq("term", term);
      if (academic_year)
        financeQuery = financeQuery.eq("academic_year", academic_year);

      const { data: finance } = await financeQuery;

      const incomeRecords = finance?.filter((f) => f.type === "income") || [];
      const expenseRecords = finance?.filter((f) => f.type === "expense") || [];

      const totalIncome = incomeRecords.reduce(
        (sum, f) => sum + (f.amount || 0),
        0,
      );
      const totalExpense = expenseRecords.reduce(
        (sum, f) => sum + (f.amount || 0),
        0,
      );

      const incomeByCategory: any = {};
      incomeRecords.forEach((r) => {
        incomeByCategory[r.category] =
          (incomeByCategory[r.category] || 0) + (r.amount || 0);
      });

      const expenseByCategory: any = {};
      expenseRecords.forEach((r) => {
        expenseByCategory[r.category] =
          (expenseByCategory[r.category] || 0) + (r.amount || 0);
      });

      // 5. Staff Metrics
      const teachers = staff.filter((s) => s.role === "teacher");
      const nonTeaching = staff.filter((s) => s.role !== "teacher");

      const { data: teacherProfiles } = await supabaseAdmin
        .from("profiles")
        .select("department")
        .eq("school_id", schoolId)
        .eq("role", "teacher");

      const teacherDepts: any = {};
      teacherProfiles?.forEach((p) => {
        const dept = p.department || "General";
        teacherDepts[dept] = (teacherDepts[dept] || 0) + 1;
      });

      res.json({
        summary: {
          totalStudents,
          totalStaff,
          totalTeachers: teachers.length,
          attendanceRate: attendance?.length
            ? Math.round((present / attendance.length) * 100)
            : 0,
          averageGrade: filteredGrades.length
            ? Math.round(
                filteredGrades.reduce(
                  (sum, g) => {
                    let p = Number(g.percentage) || 0;
                    if (p > 100) p = 100;
                    if (p < 0) p = 0;
                    return sum + p;
                  },
                  0,
                ) / filteredGrades.length,
              )
            : 0,
          netBalance: totalIncome - totalExpense,
        },
        demographics: [
          { name: "Male", value: maleStudents },
          { name: "Female", value: femaleStudents },
          { name: "Other", value: otherGender },
        ],
        attendance: [
          { name: "Present", value: present },
          { name: "Absent", value: absent },
          { name: "Late", value: late },
        ],
        performance: {
          byClass: performanceByClass,
          bySubject: performanceBySubject,
          byDepartment: performanceByDept,
          topStudents,
          lowStudents,
          teacherPerformance: teacherStats,
          gradeDistribution,
          subjectRankingsByClass,
          genderPerformance: Object.entries(genderPerformance).map(([name, stats]: any) => ({
            name: name.charAt(0).toUpperCase() + name.slice(1),
            average: stats.count > 0 ? Math.round(stats.total / stats.count) : 0,
            count: stats.count,
            grades: stats.grades
          })),
        },
        finance: {
          overview: [
            { name: "Income", amount: totalIncome },
            { name: "Expense", amount: totalExpense },
          ],
          incomeBreakdown: Object.entries(incomeByCategory).map(
            ([name, value]) => ({ name, value }),
          ),
          expenseBreakdown: Object.entries(expenseByCategory).map(
            ([name, value]) => ({ name, value }),
          ),
        },
        staff: {
          distribution: [
            { name: "Teaching", value: teachers.length },
            { name: "Non-Teaching", value: nonTeaching.length },
          ],
          departments: Object.entries(teacherDepts).map(([name, value]) => ({
            name,
            value,
          })),
        },
      });
    } catch (error: any) {
      console.error("Live Stats Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/reports/academic-support
router.get(
  "/reports/academic-support",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year, examType, page = 1, limit = 50 } = req.query;

    try {
      // 1. Fetch Students
      const studentsQuery = supabaseAdmin
        .from("profiles")
        .select(`id, full_name`)
        .eq("school_id", schoolId)
        .eq("role", "student")
        .order("id");
      
      const allStudents = await fetchAll(studentsQuery);
      
      // 1.5 Fetch Enrollments for year mapping
      let enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select("student_id, class_id, classes(name)")
        .eq("academic_year", academic_year || new Date().getFullYear().toString());
      
      const enrollmentsData = await fetchAll(enrollmentsQuery.order("id"));
      const studentClassMap = new Map();
      enrollmentsData?.forEach((e: any) => {
        studentClassMap.set(e.student_id, e.classes?.name || "Unassigned");
      });

      const studentProfileMap = new Map();
      allStudents?.forEach((p: any) => studentProfileMap.set(p.id, p));

      // 2. Fetch Grades
      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select(`id, percentage, student_id, term, academic_year, exam_type, status`)
        .eq("school_id", schoolId)
        .in("status", ["Submitted", "Published"])
        .order("id", { ascending: true });

      if (term && term !== "All") gradesQuery = gradesQuery.eq("term", term);
      if (academic_year && academic_year !== "All") gradesQuery = gradesQuery.eq("academic_year", academic_year);
      if (examType && examType !== "All") gradesQuery = gradesQuery.eq("exam_type", examType);

      const grades = await fetchAll(gradesQuery);

      // 3. Calculate Averages
      const studentPerformance: any = {};
      grades?.forEach((g: any) => {
        if (!studentProfileMap.has(g.student_id)) return;
        
        const className = studentClassMap.get(g.student_id) || "Unassigned";
        const isG57 = isG57Class(className);
        
        const maxAllowed = 100;
        let percentage = Number(g.percentage) || 0;
        if (percentage > maxAllowed) percentage = maxAllowed;
        if (percentage < 0) percentage = 0;

        if (!studentPerformance[g.student_id]) {
          const profile = studentProfileMap.get(g.student_id);

          studentPerformance[g.student_id] = {
            id: g.student_id,
            name: profile.full_name,
            class: className,
            total: 0,
            count: 0,
            isG57
          };
        }
        studentPerformance[g.student_id].total += percentage;
        studentPerformance[g.student_id].count += 1;
      });

      // 4. Filter and Group
      const supportList = Object.values(studentPerformance)
        .map((s: any) => {
          const avg = s.count > 0 ? s.total / s.count : 0;
          const maxMark = 100;
          const pct = avg;
          return { ...s, average: Math.round(avg), percentage: pct };
        })
        .filter((s: any) => s.percentage < 50)
        .sort((a: any, b: any) => a.average - b.average);

      const totalRecords = supportList.length;
      const startIndex = (Number(page) - 1) * Number(limit);
      const paginatedData = supportList.slice(startIndex, startIndex + Number(limit));

      res.json({
        data: paginatedData,
        metadata: {
          total: totalRecords,
          page: Number(page),
          limit: Number(limit),
          totalPages: Math.ceil(totalRecords / Number(limit))
        }
      });
    } catch (error: any) {
      console.error("Academic Support Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/reports/results-analysis
router.get(
  "/reports/results-analysis",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year, examType, gradeLevel, classId, subjectId } = req.query;
    
    // Fetch school type and test types for grade-aware logic
    const { data: school } = await supabaseAdmin
      .from("schools")
      .select("*")
      .eq("id", schoolId)
      .single();
    const schoolType = school?.school_type || "Secondary";
    const activeTestTypes = school?.test_types_enabled ? (school?.test_types || []) : [];
    const finalScoreMode = school?.final_score_mode === 'latest' ? 'latest' : 'average';

    const isAdmin = ADMIN_ROLES.includes(profile.role) || (profile.secondary_role && ADMIN_ROLES.includes(profile.secondary_role));
    const isTeacher = (profile.role === 'teacher' || profile.secondary_role === 'teacher') && !isAdmin;

    let teacherClassIds: string[] = [];
    if (isTeacher) {
      const { data: tc } = await supabaseAdmin
        .from("class_subjects")
        .select("class_id")
        .eq("teacher_id", profile.id);
      teacherClassIds = Array.from(new Set(tc?.map(t => t.class_id) || []));
      
      if (teacherClassIds.length === 0) {
        return res.json({ scales: [], analysis: [] });
      }
    }

    try {
      // 1. Fetch Grading Scales (Custom Scale)
      const { data: scales, error: scalesError } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      if (scalesError) throw scalesError;

      // 2. Fetch Subjects
      let teacherSubjectIds: string[] = [];
      if (isTeacher) {
        const { data: ts } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id")
          .eq("teacher_id", profile.id);
        teacherSubjectIds = Array.from(new Set(ts?.map(t => t.subject_id) || []));
        
        if (teacherSubjectIds.length === 0) {
          return res.json({ scales, analysis: [] });
        }
      }

      let subjectsQuery = supabaseAdmin
        .from("subjects")
        .select("*")
        .eq("school_id", schoolId);

      if (subjectId && String(subjectId).toLowerCase() !== "all") {
        subjectsQuery = subjectsQuery.eq("id", subjectId);
      } else if (isTeacher) {
        subjectsQuery = subjectsQuery.in("id", teacherSubjectIds);
      }

      const { data: subjects, error: subjectsError } = await subjectsQuery.order("name", { ascending: true });

      if (subjectsError) throw subjectsError;

      // 3. Fetch Students (Filtered by Grade Level if provided)
      let studentsQuery = supabaseAdmin
        .from("profiles")
        .select("id, gender, grade")
        .eq("school_id", schoolId)
        .eq("role", "student");

      if (gradeLevel && String(gradeLevel).toLowerCase() !== "all") {
        studentsQuery = studentsQuery.ilike("grade", `%${gradeLevel}%`);
      }
      
      let enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select("student_id, class_id")
        .eq("academic_year", academic_year || new Date().getFullYear().toString());

      if (classId && String(classId).toLowerCase() !== "all") {
        enrollmentsQuery = enrollmentsQuery.eq("class_id", classId);
      } else if (isTeacher) {
        enrollmentsQuery = enrollmentsQuery.in("class_id", teacherClassIds);
      }

      const enrollmentData = await fetchAll(enrollmentsQuery);
      const classStudentIds = enrollmentData?.map(e => e.student_id) || [];
      
      if ((classId && String(classId).toLowerCase() !== "all") || isTeacher) {
        if (classStudentIds.length === 0) {
          return res.json({ scales, analysis: [] });
        }
        studentsQuery = studentsQuery.in("id", classStudentIds);
      }

      const studentsData = await fetchAll(studentsQuery);

      if (!studentsData || studentsData.length === 0) {
        return res.json({ scales, analysis: [] });
      }

      const studentMap = new Map();
      studentsData.forEach((s: any) => {
        studentMap.set(s.id, {
          gender: (s.gender || "Other").toLowerCase(),
          grade: s.grade || "",
        });
      });

      const studentIds = Array.from(studentMap.keys());

      // 4. Fetch Grades (Fetch all for school and filter in-memory to avoid URI length issues)
      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select("student_id, subject_id, percentage, grade, test_type, exam_type")
        .eq("school_id", schoolId)
        .in("status", ["Submitted", "Published"]);

      if (term && term !== "All") gradesQuery = gradesQuery.eq("term", term);
      if (academic_year && academic_year !== "All") gradesQuery = gradesQuery.eq("academic_year", academic_year);
      if (examType && examType !== "All") gradesQuery = gradesQuery.eq("exam_type", examType);

      const allGrades = await fetchAll(gradesQuery.order("id"));
      const studentIdsSet = new Set(studentIds);
      let gradesData = allGrades.filter((g: any) => studentIdsSet.has(g.student_id));

      if (examType && examType !== "All") {
        if (activeTestTypes.length === 0) {
          gradesData = gradesData.filter((g: any) => g.exam_type === examType);
        } else {
          // In schools with active test types, grades may be labeled as exam_type='Term',
          // exam_type=examType, or have test_type populated. Keep all matching records.
          gradesData = gradesData.filter((g: any) =>
            g.exam_type === examType ||
            g.exam_type === 'Term' ||
            (g.test_type && g.test_type !== '' && g.test_type !== 'none')
          );
        }
      }

      // Group and resolve final percentages/grades (handling missing tests as ABSENT)
      const groupedGradesMap = new Map<string, any[]>();
      gradesData.forEach((g: any) => {
        const key = `${g.student_id}|${g.subject_id}`;
        if (!groupedGradesMap.has(key)) {
          groupedGradesMap.set(key, []);
        }
        groupedGradesMap.get(key)!.push(g);
      });

      const processedGradesList: any[] = [];
      for (const [key, subjectGrades] of groupedGradesMap.entries()) {
        const [studentId, subjectId] = key.split('|');
        let percentage: number | null = null;
        let gradeStr = 'ABSENT';

        if (activeTestTypes.length > 0) {
          const scores = activeTestTypes
            .map((tt: string) => {
              const matched = subjectGrades.find((g: any) =>
                (g.test_type && String(g.test_type).trim().toLowerCase() === String(tt).trim().toLowerCase()) ||
                (g.exam_type && String(g.exam_type).trim().toLowerCase() === String(tt).trim().toLowerCase())
              );
              return matched?.percentage;
            })
            .filter((t: any) => t !== null && t !== undefined && t !== '' && !isNaN(Number(t)))
            .map(Number);

          if (scores.length > 0) {
            percentage = finalScoreMode === 'latest'
              ? scores[scores.length - 1]
              : scores.reduce((sum: number, s: number) => sum + s, 0) / scores.length;
            gradeStr = 'PASSED';
          } else {
            // Check if there is a standalone grade for this subject
            const fallbackMatch = subjectGrades.find((g: any) =>
              g.percentage !== null && g.percentage !== undefined && g.percentage !== '' && !isNaN(Number(g.percentage))
            );
            if (fallbackMatch) {
              percentage = Number(fallbackMatch.percentage);
              gradeStr = fallbackMatch.grade || 'PASSED';
            } else {
              percentage = null;
              gradeStr = 'ABSENT';
            }
          }
        } else {
          // Standard / no test types:
          let match = subjectGrades.find((g: any) =>
            (!examType || examType === 'All' || g.exam_type === examType) &&
            (!g.test_type || g.test_type === '' || g.test_type === 'none')
          );
          if (match && match.percentage !== null && match.percentage !== undefined && match.percentage !== '' && !isNaN(Number(match.percentage))) {
            percentage = Number(match.percentage);
            gradeStr = match.grade;
          } else {
            // Fallback to average of any valid test scores
            const scores = subjectGrades
              .filter((g: any) => g.percentage !== null && g.percentage !== undefined && g.percentage !== '' && !isNaN(Number(g.percentage)))
              .map((g: any) => Number(g.percentage));
            if (scores.length > 0) {
              percentage = scores.reduce((sum, s) => sum + Number(s), 0) / scores.length;
              gradeStr = 'PASSED';
            }
          }
        }

        processedGradesList.push({
          student_id: studentId,
          subject_id: subjectId,
          percentage: percentage,
          grade: percentage === null ? 'ABSENT' : gradeStr
        });
      }

      // Determine default section
      const targetSection = resolveClassSection(
        gradeLevel && gradeLevel !== "all" ? String(gradeLevel) : (schoolType || ""),
        schoolType
      );
      const effectiveScales = (scales && scales.length > 0) ? scales : getDefaultScalesForSection(targetSection);

      const SECONDARY_EQUIVALENTS: Record<string, string> = {
        'ONE': '1', 'TWO': '2', 'THREE': '3', 'FOUR': '4', 'FIVE': '5',
        'SIX': '6', 'SEVEN': '7', 'EIGHT': '8', 'NINE': '9',
        '1': 'One', '2': 'Two', '3': 'Three', '4': 'Four', '5': 'Five',
        '6': 'Six', '7': 'Seven', '8': 'Eight', '9': 'Nine',
      };

      const normalizeGender = (rawGender: any): 'male' | 'female' | 'other' => {
        if (!rawGender) return 'other';
        const g = String(rawGender).toLowerCase().trim();
        if (g === 'male' || g === 'm' || g === 'boy') return 'male';
        if (g === 'female' || g === 'f' || g === 'girl') return 'female';
        return 'other';
      };

      // 5. Initialize Analysis
      const analysis: Record<string, any> = {};
      subjects.forEach((subj) => {
        analysis[subj.id] = {
          subjectName: subj.name,
          subjectCode: subj.code,
          reg: { f: 0, m: 0, tot: 0 },
          wrote: { f: 0, m: 0, tot: 0 },
          abs: { f: 0, m: 0, tot: 0 },
          grades: {},
          totalPasses: { f: 0, m: 0, tot: 0 },
          percentagePass: { f: 0, m: 0, tot: 0 },
          totalFails: { f: 0, m: 0, tot: 0 },
          percentageFail: { f: 0, m: 0, tot: 0 }
        };
        effectiveScales.forEach((scale: any) => {
          analysis[subj.id].grades[scale.grade] = { f: 0, m: 0, tot: 0 };
        });
      });

      // 6. Map Enrollments to track which subjects are offered to which students
      // Filtering by school_id via profile join to avoid large studentIds list
      let allEnrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select("student_id, class_id, profiles!inner(school_id)")
        .eq("profiles.school_id", schoolId)
        .eq("academic_year", academic_year || new Date().getFullYear().toString());
      const allEnrollments = await fetchAll(allEnrollmentsQuery);

      const enrollments = allEnrollments?.filter((e: any) => studentIdsSet.has(e.student_id)) || [];

      const studentClassMap = new Map();
      enrollments?.forEach(e => studentClassMap.set(e.student_id, e.class_id));

      const relevantClassIds = Array.from(new Set(enrollments?.map(e => e.class_id).filter(Boolean) || []));
      
      let classSubjectsQuery = supabaseAdmin
        .from("class_subjects")
        .select("class_id, subject_id");
      
      if (relevantClassIds.length > 0) {
        classSubjectsQuery = classSubjectsQuery.in("class_id", relevantClassIds);
      }
      
      const classSubjects = await fetchAll(classSubjectsQuery.order("class_id"));

      const classToSubjects = new Map();
      classSubjects?.forEach(cs => {
        if (!classToSubjects.has(cs.class_id)) classToSubjects.set(cs.class_id, new Set());
        classToSubjects.get(cs.class_id).add(cs.subject_id);
      });

      // 7. Calculate Counts
      studentsData.forEach((s: any) => {
        const gender = normalizeGender(s.gender);
        const classId = studentClassMap.get(s.id);
        const offeredSubjects = classId ? classToSubjects.get(classId) : null;

        subjects.forEach((subj) => {
          const hasGrade = gradesData?.some(g => g.student_id === s.id && g.subject_id === subj.id);
          const isOffered = offeredSubjects?.has(subj.id);

          if (isOffered || hasGrade) {
            analysis[subj.id].reg.tot++;
            if (gender === 'male') analysis[subj.id].reg.m++;
            else if (gender === 'female') analysis[subj.id].reg.f++;
          }
        });
      });

      processedGradesList.forEach((g: any) => {
        const student = studentMap.get(g.student_id);
        if (!student || !analysis[g.subject_id]) return;

        const gender = normalizeGender(student.gender);
        const percentage = Number(g.percentage) || 0;
        
        // Skip students who were absent for this specific subject
        if (g.grade === "ABSENT") return;
        
        analysis[g.subject_id].wrote.tot++;
        if (gender === 'male') analysis[g.subject_id].wrote.m++;
        else if (gender === 'female') analysis[g.subject_id].wrote.f++;

        const studentGrade = student.grade || "";
        const scale = getGradingScaleForGrade(percentage, studentGrade, schoolType, effectiveScales);
        if (scale) {
          let gradeKey = scale.grade;
          if (!analysis[g.subject_id].grades[gradeKey]) {
            const altKey = SECONDARY_EQUIVALENTS[String(scale.grade).toUpperCase().trim()];
            if (altKey && analysis[g.subject_id].grades[altKey]) {
              gradeKey = altKey;
            } else {
              analysis[g.subject_id].grades[gradeKey] = { f: 0, m: 0, tot: 0 };
            }
          }

          analysis[g.subject_id].grades[gradeKey].tot++;
          if (gender === 'male') analysis[g.subject_id].grades[gradeKey].m++;
          else if (gender === 'female') analysis[g.subject_id].grades[gradeKey].f++;

          // Comprehensive fail detection across secondary, primary, and preschool
          const gradeStrUpper = String(scale.grade).toUpperCase().trim();
          const descLower = (scale.description || '').toLowerCase();
          const failKeywords = ['fail', 'unsatisfactory', 'average below', 'emerging'];
          const failGrades = ['9', 'NINE', 'U9', 'U', 'F', 'E', 'D BLUE'];

          const isFail = failKeywords.some(kw => descLower.includes(kw)) || failGrades.includes(gradeStrUpper);
          
          if (!isFail) {
             analysis[g.subject_id].totalPasses.tot++;
             if (gender === 'male') analysis[g.subject_id].totalPasses.m++;
             else if (gender === 'female') analysis[g.subject_id].totalPasses.f++;
          } else {
             analysis[g.subject_id].totalFails.tot++;
             if (gender === 'male') analysis[g.subject_id].totalFails.m++;
             else if (gender === 'female') analysis[g.subject_id].totalFails.f++;
          }
        }
      });

      // Final processing
      const resultAnalysis = Object.values(analysis)
        .filter((a: any) => a.reg.tot > 0)
        .map(a => {
          a.abs.tot = Math.max(0, a.reg.tot - a.wrote.tot);
          a.abs.f = Math.max(0, a.reg.f - a.wrote.f);
          a.abs.m = Math.max(0, a.reg.m - a.wrote.m);
          a.percentagePass.tot = a.wrote.tot > 0 ? Math.round((a.totalPasses.tot / a.wrote.tot) * 100) : 0;
          a.percentagePass.f = a.wrote.f > 0 ? Math.round((a.totalPasses.f / a.wrote.f) * 100) : 0;
          a.percentagePass.m = a.wrote.m > 0 ? Math.round((a.totalPasses.m / a.wrote.m) * 100) : 0;
          a.percentageFail.tot = a.wrote.tot > 0 ? Math.round((a.totalFails.tot / a.wrote.tot) * 100) : 0;
          a.percentageFail.f = a.wrote.f > 0 ? Math.round((a.totalFails.f / a.wrote.f) * 100) : 0;
          a.percentageFail.m = a.wrote.m > 0 ? Math.round((a.totalFails.m / a.wrote.m) * 100) : 0;
          return a;
        });

      // Refine scales for the response to keep headers clean and section-relevant
      let refinedScales = effectiveScales;
      if (gradeLevel && gradeLevel !== "all") {
        const gradeStr = String(gradeLevel).toLowerCase().includes("grade") ? String(gradeLevel) : `Grade ${gradeLevel}`;
        const section = resolveClassSection(gradeStr, schoolType);
        const sectionScales = filterScalesForSection(effectiveScales, section);
        refinedScales = sectionScales.length > 0 ? sectionScales : getDefaultScalesForSection(section);
      } else {
        const generalSection = resolveClassSection(schoolType || "secondary", schoolType);
        const sectionScales = filterScalesForSection(effectiveScales, generalSection);
        if (sectionScales.length > 0) {
          refinedScales = sectionScales;
        }
      }

      // Deduplicate refinedScales by grade string to prevent repeated columns
      const seenGrades = new Set<string>();
      refinedScales = refinedScales.filter((s: any) => {
        const key = String(s.grade).trim().toUpperCase();
        if (seenGrades.has(key)) return false;
        seenGrades.add(key);
        return true;
      });

      let genderComposition = school?.gender_composition;
      if (!genderComposition) {
        const nameLower = (school?.name || '').toLowerCase();
        if (/\bboys\b/.test(nameLower)) {
          genderComposition = 'Boys only';
        } else if (/\bgirls\b/.test(nameLower)) {
          genderComposition = 'Girls only';
        } else {
          genderComposition = 'Co-educational';
        }
      }

      // Calculate overall student-level performance summary
      const studentAverages = new Map<string, { sum: number; count: number; gender: string; studentGrade: string }>();
      processedGradesList.forEach((g: any) => {
        if (g.percentage !== null && g.percentage !== undefined && g.percentage !== '' && !isNaN(Number(g.percentage)) && g.grade !== 'ABSENT') {
          const student = studentMap.get(g.student_id);
          if (student) {
            if (!studentAverages.has(g.student_id)) {
              studentAverages.set(g.student_id, {
                sum: 0,
                count: 0,
                gender: normalizeGender(student.gender),
                studentGrade: student.grade || ''
              });
            }
            const sa = studentAverages.get(g.student_id)!;
            sa.sum += Number(g.percentage);
            sa.count++;
          }
        }
      });

      const studentSummary = {
        totalEnrolled: studentsData.length,
        totalAssessed: studentAverages.size,
        overallDistinctions: { f: 0, m: 0, tot: 0 },
        overallMerits: { f: 0, m: 0, tot: 0 },
        overallCredits: { f: 0, m: 0, tot: 0 },
        overallPasses: { f: 0, m: 0, tot: 0 },
        overallFails: { f: 0, m: 0, tot: 0 }
      };

      studentAverages.forEach(sa => {
        const avg = sa.sum / sa.count;
        const scale = getGradingScaleForGrade(avg, sa.studentGrade, schoolType, effectiveScales);
        const gradeKey = String(scale?.grade || '').toUpperCase().trim();
        const descLower = (scale?.description || '').toLowerCase();
        
        const isDistinction = descLower.includes('distinction') || ['1', '2', 'ONE', 'TWO', 'A+', 'A'].includes(gradeKey);
        const isMerit = descLower.includes('merit') || ['3', '4', 'THREE', 'FOUR', 'B+'].includes(gradeKey);
        const isCredit = descLower.includes('credit') || ['5', '6', 'FIVE', 'SIX', 'B'].includes(gradeKey);
        const isFail = descLower.includes('fail') || descLower.includes('unsatisfactory') || ['9', 'NINE', 'U9', 'U', 'F'].includes(gradeKey);

        const target = isDistinction ? studentSummary.overallDistinctions :
                       isMerit ? studentSummary.overallMerits :
                       isCredit ? studentSummary.overallCredits :
                       isFail ? studentSummary.overallFails :
                       studentSummary.overallPasses;

        target.tot++;
        if (sa.gender === 'male') target.m++;
        else if (sa.gender === 'female') target.f++;
      });

      res.json({ 
        scales: refinedScales, 
        analysis: resultAnalysis, 
        studentSummary,
        schoolName: school?.name,
        genderComposition 
      });
    } catch (error: any) {
      console.error("Results Analysis Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/reports/master-scoresheet
router.get(
  "/reports/master-scoresheet",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { term, academic_year, examType, classId, gradeLevel, subjectId } = req.query;

    const isAdmin = ADMIN_ROLES.includes(profile.role) || (profile.secondary_role && ADMIN_ROLES.includes(profile.secondary_role));
    const isTeacher = (profile.role === 'teacher' || profile.secondary_role === 'teacher') && !isAdmin;

    let teacherClassIds: string[] = [];
    if (isTeacher) {
      const { data: tc } = await supabaseAdmin
        .from("class_subjects")
        .select("class_id")
        .eq("teacher_id", profile.id);
      teacherClassIds = Array.from(new Set(tc?.map(t => t.class_id) || []));
      
      if (teacherClassIds.length === 0) {
        return res.json({ subjects: [], students: [], metadata: { total: 0, page: 1, pageSize: 50, totalPages: 0 }, scales: [] });
      }
    }
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const isExport = req.query.export === "true";

    if (!term || !academic_year || !examType) {
      return res.status(400).json({ message: "Term, Academic Year, and Exam Type are required" });
    }

    try {
      // 0. Fetch Grading Scales
      const { data: scales } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      // Grading configuration — read the full row so a not-yet-migrated
      // `final_score_mode` column simply reads as undefined (defaults to average).
      const { data: schoolConfig } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();
      const activeTestTypes: string[] = schoolConfig?.test_types_enabled
        ? (schoolConfig?.test_types || [])
        : [];
      const finalScoreMode: "average" | "latest" =
        schoolConfig?.final_score_mode === "latest" ? "latest" : "average";

      // 1. Fetch ALL Students enrolled in this school for the selected year
      const enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select(`
          student_id,
          class_id,
          classes(name),
          profiles!inner(id, full_name, student_number, grade, enrollment_status)
        `)
        .eq("profiles.school_id", schoolId)
        .eq("academic_year", academic_year)
        .eq("profiles.role", "student")
        .eq("profiles.enrollment_status", "Active");

      const enrollmentsData = await fetchAll(enrollmentsQuery);
      
      const studentsData = enrollmentsData.map((e: any) => ({
        ...e.profiles,
        enrollments: [{ class_id: e.class_id, classes: e.classes }]
      }));

      // 2. Filter students by class if requested
      let filteredStudents = studentsData;
      if (classId && classId !== "all") {
        filteredStudents = studentsData.filter((s: any) => {
          const enrollment = s.enrollments?.[0];
          return enrollment?.class_id === classId;
        });
      } else if (isTeacher) {
        filteredStudents = studentsData.filter((s: any) => {
          const enrollment = s.enrollments?.[0];
          return teacherClassIds.includes(enrollment?.class_id);
        });
      }

      if (gradeLevel && gradeLevel !== "all") {
        filteredStudents = filteredStudents.filter((s: any) => {
           // Handle cases where grade is stored differently
           return s.grade === gradeLevel || s.grade === `Grade ${gradeLevel}`;
        });
      }

      const totalStudents = filteredStudents.length;
      if (totalStudents === 0) {
        return res.json({ subjects: [], students: [], metadata: { total: 0, page, pageSize: limit, totalPages: 0 } });
      }

      const studentIdsSet = new Set(filteredStudents.map((s: any) => s.id));

      // 3. One efficient query to fetch ALL grades for the school/term/exam
      // Joining subjects(name) to get header information in one pass
      const gradesQuery = supabaseAdmin
        .from("student_grades")
        .select(`
          id,
          percentage,
          grade,
          student_id,
          subject_id,
          test_type,
          exam_type,
          subjects(name, code)
        `)
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academic_year)
        .eq("exam_type", examType)
        .in("status", ["Submitted", "Published"])
        .order("id", { ascending: true });

      let allGradesData = await fetchAll(gradesQuery);

      let teacherSubjectIds: string[] = [];
      if (isTeacher) {
        const { data: ts } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id")
          .eq("teacher_id", profile.id);
        teacherSubjectIds = Array.from(new Set(ts?.map(t => t.subject_id) || []));
      }

      if (subjectId && subjectId !== "all") {
        allGradesData = allGradesData.filter((g: any) => g.subject_id === subjectId);
      } else if (isTeacher) {
        allGradesData = allGradesData.filter((g: any) => teacherSubjectIds.includes(g.subject_id));
      }

      // 4. In-memory data aggregation
      // Group every grade row per student|subject first. A subject may hold one
      // row per test (Test 1/2/3), so we resolve a single final per subject
      // instead of letting the last-entered test overwrite the cell.
      const subjectMap = new Map();
      const byStudentSubject = new Map<string, Map<string, any[]>>();

      allGradesData.forEach((g: any) => {
        if (!studentIdsSet.has(g.student_id)) return;
        if (g.subjects) {
          subjectMap.set(g.subject_id, g.subjects.name);
        }
        if (!byStudentSubject.has(g.student_id)) {
          byStudentSubject.set(g.student_id, new Map());
        }
        const subjects = byStudentSubject.get(g.student_id)!;
        if (!subjects.has(g.subject_id)) subjects.set(g.subject_id, []);
        subjects.get(g.subject_id)!.push(g);
      });

      const isActiveTestRow = (row: any) => {
        const testType = String(row.test_type || "").trim();
        const examTypeVal = String(row.exam_type || "").trim();
        return activeTestTypes.some((t) => t === testType || t === examTypeVal);
      };

      // Resolve the final percentage for all rows of one subject.
      const resolveSubjectFinal = (rows: any[]): number | null => {
        const valid = rows.filter(
          (r) =>
            r.grade !== "ABSENT" &&
            r.percentage !== null &&
            r.percentage !== undefined &&
            r.percentage !== "" &&
            !isNaN(Number(r.percentage)),
        );
        if (valid.length === 0) return null;

        if (activeTestTypes.length > 0) {
          const activeRows = valid.filter(isActiveTestRow);
          const pool = activeRows.length > 0 ? activeRows : valid;
          if (finalScoreMode === "latest") {
            // Rows are ordered by id ascending, so the last active test is the latest sat.
            return Number(pool[pool.length - 1].percentage);
          }
          const sum = pool.reduce((acc, r) => acc + Number(r.percentage), 0);
          return sum / pool.length;
        }

        // No nested test types configured: prefer a plain exam grade, else average.
        const plain = valid.find((r) => !r.test_type || r.test_type === "none");
        if (plain) return Number(plain.percentage);
        const sum = valid.reduce((acc, r) => acc + Number(r.percentage), 0);
        return sum / valid.length;
      };

      const studentPerformanceMap = new Map<
        string,
        { total: number; count: number; grades: Record<string, number> }
      >();

      byStudentSubject.forEach((subjects, studentId) => {
        const grades: Record<string, number> = {};
        let total = 0;
        let count = 0;
        subjects.forEach((rows, subjectId) => {
          const finalPct = resolveSubjectFinal(rows);
          if (finalPct === null) return;
          const rounded = Math.round(finalPct * 10) / 10;
          grades[subjectId] = rounded;
          total += rounded;
          count += 1;
        });
        studentPerformanceMap.set(studentId, { total, count, grades });
      });

      // 5. Build the Score Sheet Matrix and calculate global ranks
      const subjectsHeaders = Array.from(subjectMap.entries()).map(([id, name]) => ({ id, name }));
      const fullScoreSheet = filteredStudents.map((s: any) => {
        const perf = studentPerformanceMap.get(s.id) || { total: 0, count: 0, grades: {} };
        const enrollment = s.enrollments?.[0];
        const className = enrollment?.classes?.name || s.grade || "Unassigned";

        return {
          id: s.id,
          name: s.full_name,
          studentNumber: s.student_number,
          className: className,
          grades: perf.grades,
          total: Math.round(perf.total),
          average: perf.count > 0 ? Math.round((perf.total / perf.count) * 10) / 10 : 0,
          participationCount: perf.count
        };
      });

      // Sort results by average globally to determine correct rank
      fullScoreSheet.sort((a, b) => b.average - a.average);
      fullScoreSheet.forEach((s: any, idx) => {
        s.rank = idx + 1;
      });

      // 6. Paginate or serve full export
      const paginatedStudents = isExport ? fullScoreSheet : fullScoreSheet.slice((page - 1) * limit, page * limit);

      res.json({
        subjects: subjectsHeaders,
        students: paginatedStudents,
        metadata: {
          total: totalStudents,
          page: isExport ? 1 : page,
          pageSize: isExport ? totalStudents : limit,
          totalPages: isExport ? 1 : Math.ceil(totalStudents / limit)
        },
        scales: scales || []
      });
    } catch (error: any) {
      console.error("Master Score Sheet Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- ANNOUNCEMENT ENDPOINTS ---

// GET /api/school/announcements
router.get(
  "/announcements",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;

    if (!schoolId) {
      console.warn(
        `[Announcements] No school ID found for user ${profile?.id}`,
      );
      return res.json([]);
    }

    console.log(
      `[Announcements] Fetching for School ID: ${schoolId}, User: ${profile.id}, Role: ${profile.role}`,
    );

    try {
      const { data, error } = await supabaseAdmin
        .from("announcements")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("[Announcements] DB Error:", error);
        throw error;
      }

      console.log(`[Announcements] Found ${data?.length || 0} announcements`);
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Announcements Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/announcements
router.post(
  "/announcements",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;
    const user = (req as any).user;
    const { title, content, priority } = req.body;

    if (!schoolId) {
      return res
        .status(400)
        .json({ message: "School ID not found in profile" });
    }

    try {
      const { data, error } = await supabaseAdmin
        .from("announcements")
        .insert({
          school_id: schoolId,
          title,
          content,
          author: profile.full_name || user.email,
          date: new Date().toISOString().split("T")[0],
          priority: priority || "Normal",
        })
        .select()
        .single();

      if (error) throw error;
      invalidateDashboardCache(schoolId);
      res.status(201).json(data);

      // Async email sending to all valid teacher emails
      (async () => {
        try {
          const { data: teachers, error: teachersError } = await supabaseAdmin
            .from("profiles")
            .select("email, full_name")
            .eq("school_id", schoolId)
            .or("role.eq.teacher,secondary_role.eq.teacher");

          if (teachersError) {
            console.error("[Announcements Email] DB Error fetching teachers:", teachersError);
            return;
          }

          const teacherEmails = teachers
            ?.map((t: any) => t.email?.trim())
            .filter((email: any) => email && email.includes("@") && email.includes(".")) || [];

          if (teacherEmails.length > 0) {
            console.log(`[Announcements Email] Queueing emails to ${teacherEmails.length} teachers`);
            await Promise.allSettled(
              teacherEmails.map((email: string) => {
                const htmlBody = `
                  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #333; line-height: 1.6;">
                    <div style="background-color: #4f46e5; color: white; padding: 20px; border-radius: 8px 8px 0 0;">
                      <h1 style="margin: 0; font-size: 20px;">School Announcement</h1>
                      <p style="margin: 5px 0 0 0; opacity: 0.9;">Priority: ${data.priority || 'Normal'}</p>
                    </div>
                    <div style="padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px; background-color: #f9fafb;">
                      <h2 style="margin-top: 0; color: #111827;">${data.title}</h2>
                      <div style="white-space: pre-wrap; color: #4b5563; font-size: 15px; margin-bottom: 20px;">
                        ${data.content}
                      </div>
                      <hr style="margin: 20px 0; border: 0; border-top: 1px solid #e5e7eb;" />
                      <p style="margin: 0; font-size: 12px; color: #9ca3af;">
                        Posted by: <strong>${data.author}</strong> on ${data.date}
                      </p>
                    </div>
                  </div>
                `;

                return sendEmail({
                  to: email,
                  subject: `[School Announcement] ${data.title}`,
                  html: htmlBody,
                  text: `School Announcement: ${data.title}\n\nPriority: ${data.priority || 'Normal'}\n\n${data.content}\n\nPosted by: ${data.author} on ${data.date}`,
                });
              })
            );
            console.log(`[Announcements Email] Sent emails to ${teacherEmails.length} teachers`);
          }

          // Notify system admins about the new announcement
          const { data: school } = await supabaseAdmin
            .from("schools")
            .select("name")
            .eq("id", schoolId)
            .single();
          const schoolName = school?.name || "Unknown School";

          await notifySystemAdmins(
            `[MUCHI Admin] New Announcement Posted - ${schoolName}`,
            `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                <h2>New Announcement Posted</h2>
                <p><strong>School:</strong> ${schoolName}</p>
                <p><strong>Title:</strong> ${data.title}</p>
                <p><strong>Priority:</strong> ${data.priority || 'Normal'}</p>
                <p><strong>Author:</strong> ${data.author}</p>
                <p><strong>Content:</strong></p>
                <div style="background-color: #f3f4f6; padding: 15px; border-radius: 6px; white-space: pre-wrap;">
                  ${data.content}
                </div>
                <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
              </div>
            `,
            `New Announcement Posted\n\nSchool: ${schoolName}\nTitle: ${data.title}\nPriority: ${data.priority || 'Normal'}\nAuthor: ${data.author}\nContent:\n${data.content}\nTime: ${new Date().toLocaleString()}`
          );
        } catch (emailErr) {
          console.error("[Announcements Email] Async email sending/notification failed:", emailErr);
        }
      })();
    } catch (error: any) {
      console.error("Create Announcement Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/announcements/:id
router.delete(
  "/announcements/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id || profile.schools?.id;
    const { id } = req.params;

    if (!schoolId) {
      return res
        .status(400)
        .json({ message: "School ID not found in profile" });
    }

    try {
      const { error } = await supabaseAdmin
        .from("announcements")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      invalidateDashboardCache(schoolId);
      res.json({ message: "Announcement deleted successfully" });
    } catch (error: any) {
      console.error("Delete Announcement Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- CALENDAR ENDPOINTS ---

// GET /api/school/calendar
router.get(
  "/calendar",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data: events, error } = await supabaseAdmin
        .from("calendar_events")
        .select("*")
        .eq("school_id", schoolId)
        .order("date", { ascending: true });

      if (error) throw error;
      res.json(events);
    } catch (error: any) {
      console.error("Get Calendar Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/calendar
router.post(
  "/calendar",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const user = (req as any).user;
    const { title, description, date, time, type, location } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("calendar_events")
        .insert({
          school_id: schoolId,
          title,
          description,
          date,
          time,
          type,
          location,
          created_by: user.id,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Calendar Event Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/calendar/:id
router.put(
  "/calendar/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { title, description, date, time, type, location } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("calendar_events")
        .update({
          title,
          description,
          date,
          time,
          type,
          location,
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Calendar Event Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/calendar/:id
router.delete(
  "/calendar/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("calendar_events")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Event deleted successfully" });
    } catch (error: any) {
      console.error("Delete Calendar Event Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- SETTINGS ENDPOINTS ---

// POST /api/school/upload-asset
router.post(
  "/upload-asset",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { fileName, fileData, contentType } = req.body;

    if (!fileName || !fileData) {
      return res.status(400).json({ message: "Missing file data" });
    }

    try {
      // Convert base64 to buffer if it's a data URL, otherwise assume it's just base64
      const base64Data = fileData.includes(",")
        ? fileData.split(",")[1]
        : fileData;
      const buffer = Buffer.from(base64Data, "base64");

      // Ensure the filename is prefixed with schoolId for isolation
      const finalFileName = fileName.startsWith(schoolId)
        ? fileName
        : `${schoolId}/${fileName}`;

      const { data, error } = await supabaseAdmin.storage
        .from("school-assets")
        .upload(finalFileName, buffer, {
          contentType: contentType || "image/png",
          upsert: true,
        });

      if (error) throw error;

      const {
        data: { publicUrl },
      } = supabaseAdmin.storage
        .from("school-assets")
        .getPublicUrl(finalFileName);

      res.json({ publicUrl });
    } catch (error: any) {
      console.error("Upload Asset Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/settings
// Allow teachers and students to read settings too (for academic year context)
router.get(
  "/settings",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // Use ensureSchoolSettings to get (and optionally init) settings
      const school = await ensureSchoolSettings(schoolId);

      if (!school) {
        return res.status(404).json({ message: "School settings not found" });
      }

      let applyMinistryCalendar = true;
      try {
        const { data: sysSetting } = await supabaseAdmin
          .from('system_settings')
          .select('value')
          .eq('key', 'gov_apply_ministry_calendar_to_school_terms')
          .maybeSingle();
        if (sysSetting && (sysSetting.value === 'false' || sysSetting.value === 'disabled')) {
          applyMinistryCalendar = false;
        }
      } catch (err) {}

      res.json({
        ...school,
        apply_ministry_calendar_enabled: applyMinistryCalendar
      });
    } catch (error: any) {
      console.error("Get School Settings Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// Fields that are printed on (or otherwise change the layout of) report cards.
// When any of these change we must rebuild the cached cards and pre-built PDFs.
const REPORT_CARD_AFFECTING_FIELDS = [
  "name", "address", "email", "phone", "website",
  "logo_url", "signature_url", "seal_url", "coat_of_arms_url",
  "school_type", "headteacher_name", "headteacher_title",
  "show_teacher_on_report_card", "simplified_assessment_mode",
  "test_types", "test_types_enabled", "final_score_mode",
  "compulsory_subjects_primary", "compulsory_subjects_secondary",
] as const;

function reportCardFieldsChanged(before: any, after: any): boolean {
  if (!before || !after) return false;
  const norm = (value: any) => (value === undefined ? null : value);
  return REPORT_CARD_AFFECTING_FIELDS.some((field) => {
    const a = norm(before[field]);
    const b = norm(after[field]);
    if (a === b) return false;
    if (a && b && typeof a === "object" && typeof b === "object") {
      return JSON.stringify(a) !== JSON.stringify(b);
    }
    return true;
  });
}

// PUT /api/school/settings
router.put(
  "/settings",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const {
      name,
      academic_year,
      current_term,
      final_grade,
      exam_types,
      test_types,
      test_types_enabled,
      active_test_type,
      final_score_mode,
      compulsory_subjects_primary,
      compulsory_subjects_secondary,
      email,
      phone,
      address,
      province,
      district,
      website,
      signature_url,
      seal_url,
      coat_of_arms_url,
      logo_url,
      school_type,
      headteacher_name,
      headteacher_title,
      category,
      country,
      location_type,
      boarding_status,
      gender_composition,
      ict_name,
      ict_email,
      ict_phone,
      show_teacher_on_report_card,
      enable_tuckshop,
      simplified_assessment_mode,
    } = req.body;

    try {
      // Get previous settings to compare completion
      const { data: oldSchool } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();

      const calculateCompletion = (schoolObj: any) => {
        if (!schoolObj) return 0;
        const fields = [
          "name", "school_type", "academic_year", "current_term", "email", "phone",
          "province", "district", "logo_url", "headteacher_name", "signature_url",
          "ict_name", "ict_email", "ict_phone", "boarding_status", "gender_composition"
        ];
        let filledCount = 0;
        fields.forEach(key => {
          const value = schoolObj[key];
          if (value && typeof value === 'string' && value.trim() !== '') {
            filledCount++;
          }
        });
        return fields.length > 0 ? Math.round((filledCount / fields.length) * 100) : 100;
      };

      const oldPercent = calculateCompletion(oldSchool);

      const stdPrimary = Array.isArray(compulsory_subjects_primary)
        ? compulsory_subjects_primary.map((s: string) => standardizeSubjectName(s))
        : undefined;
      const stdSecondary = Array.isArray(compulsory_subjects_secondary)
        ? compulsory_subjects_secondary.map((s: string) => standardizeSubjectName(s))
        : undefined;

      let applyMinistryCalendar = true;
      try {
        const { data: sysSetting } = await supabaseAdmin
          .from('system_settings')
          .select('value')
          .eq('key', 'gov_apply_ministry_calendar_to_school_terms')
          .maybeSingle();
        if (sysSetting && (sysSetting.value === 'false' || sysSetting.value === 'disabled')) {
          applyMinistryCalendar = false;
        }
      } catch (err) {}

      const updatePayload: any = {
        name,
        final_grade:
          final_grade === undefined ? undefined : normalizeFinalGrade(final_grade),
        exam_types: ["Mid Term", "End of Term"],
        test_types,
        test_types_enabled,
        active_test_type,
        final_score_mode:
          final_score_mode === undefined
            ? undefined
            : (final_score_mode === "latest" ? "latest" : "average"),
        compulsory_subjects_primary: stdPrimary,
        compulsory_subjects_secondary: stdSecondary,
        email,
        phone,
        address,
        province,
        district,
        website,
        signature_url,
        seal_url,
        logo_url,
        coat_of_arms_url,
        school_type,
        headteacher_name,
        headteacher_title,
        category,
        country,
        location_type,
        boarding_status: (boarding_status && boarding_status.trim() !== '') ? boarding_status : null,
        gender_composition: (gender_composition && gender_composition.trim() !== '') ? gender_composition : null,
        ict_name,
        ict_email,
        ict_phone,
        show_teacher_on_report_card:
          show_teacher_on_report_card === undefined
            ? undefined
            : Boolean(show_teacher_on_report_card),
        enable_tuckshop:
          enable_tuckshop === undefined
            ? undefined
            : Boolean(enable_tuckshop),
        simplified_assessment_mode:
          simplified_assessment_mode === undefined
            ? undefined
            : Boolean(simplified_assessment_mode),
        updated_at: new Date(),
      };

      if (!applyMinistryCalendar) {
        if (academic_year !== undefined) updatePayload.academic_year = academic_year;
        if (current_term !== undefined) updatePayload.current_term = current_term;
      }

      const { data, error } = await supabaseAdmin
        .from("schools")
        .update(updatePayload)
        .eq("id", schoolId)
        .select()
        .single();

      if (error) throw error;

      promotionSummaryCache.delete(schoolId);
      graduationCandidatesCache.delete(schoolId);
      
      // Feature request: apply coat of arms to all schools globally if it was updated
      if (coat_of_arms_url !== undefined) {
        await supabaseAdmin
          .from("schools")
          .update({ coat_of_arms_url }); // updates all rows
      }
      
      res.json(data);

      // Report cards embed a snapshot of the school row plus a build-time date.
      // If any report-card-visible field changed, rebuild the cached cards and
      // pre-built PDFs so printed copies no longer show the stale data/date stamp.
      if (reportCardFieldsChanged(oldSchool, data)) {
        refreshSchoolReportCards(schoolId)
          .then((result) =>
            console.log(
              `[SchoolSettings] Refreshed report cards for ${schoolId} ` +
                `(cache rows cleared: ${result.clearedCacheRows}, PDFs removed: ${result.removedPdfs})`,
            ),
          )
          .catch((err) =>
            console.error(`[SchoolSettings] Report-card refresh failed for ${schoolId}:`, err.message),
          );
      }

      const newPercent = calculateCompletion(data);
      const transitionedToComplete = oldPercent < 90 && newPercent >= 90;

      // Notify system admins asynchronously
      (async () => {
        try {
          if (transitionedToComplete) {
            await notifySystemAdmins(
              `[MUCHI Onboarding] School Mandatory Onboarding Upload Completed - ${data.name}`,
              `
                <div style="font-family: Arial, sans-serif; padding: 24px; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
                  <div style="background: #10b981; padding: 20px; border-radius: 8px 8px 0 0; text-align: center; color: white;">
                    <h2 style="margin: 0; font-size: 22px;">✅ Mandatory Data Upload Completed</h2>
                    <p style="margin: 4px 0 0; opacity: 0.9;">School Onboarding Settings are now fully set up!</p>
                  </div>
                  <div style="padding: 20px; font-size: 14px; line-height: 1.6;">
                    <p>Dear System Admin,</p>
                    <p>The school <strong>${data.name}</strong> has successfully completed its mandatory profile onboarding setup details (completion progress: <strong>${newPercent}%</strong>).</p>
                    
                    <h3 style="border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; color: #0f172a; margin-top: 24px;">School Details</h3>
                    <table style="width: 100%; font-size: 13px; margin-top: 8px; border-collapse: collapse;">
                      <tr><td style="padding: 6px 0; font-weight: bold; width: 140px; color: #64748b;">School Name:</td><td style="color: #0f172a;">${data.name}</td></tr>
                      <tr><td style="padding: 6px 0; font-weight: bold; color: #64748b;">School Type:</td><td style="color: #0f172a;">${data.school_type || 'N/A'}</td></tr>
                      <tr><td style="padding: 6px 0; font-weight: bold; color: #64748b;">Headteacher:</td><td style="color: #0f172a;">${data.headteacher_name || 'N/A'}</td></tr>
                      <tr><td style="padding: 6px 0; font-weight: bold; color: #64748b;">Province:</td><td style="color: #0f172a;">${data.province || 'N/A'}</td></tr>
                      <tr><td style="padding: 6px 0; font-weight: bold; color: #64748b;">District:</td><td style="color: #0f172a;">${data.district || 'N/A'}</td></tr>
                      <tr><td style="padding: 6px 0; font-weight: bold; color: #64748b;">ICT Contact:</td><td style="color: #0f172a;">${data.ict_name || 'N/A'} (${data.ict_phone || 'N/A'})</td></tr>
                    </table>
                    
                    <div style="margin-top: 24px; padding: 12px; background: #f8fafc; border-left: 4px solid #10b981; border-radius: 4px; font-size: 13px; color: #475569;">
                      <strong>Action Taken:</strong> School onboarding requirements have been verified. System access restrictions for this school are now removed.
                    </div>
                  </div>
                  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
                  <div style="text-align: center; color: #64748b; font-size: 11px;">
                    Sent automatically by MUCHI System Admin Alerts.
                  </div>
                </div>
              `,
              `School Mandatory Onboarding Upload Completed\n\nSchool: ${data.name}\nProgress: ${newPercent}%\nSchool Type: ${data.school_type || 'N/A'}\nHeadteacher: ${data.headteacher_name || 'N/A'}\nProvince: ${data.province || 'N/A'}\nDistrict: ${data.district || 'N/A'}\nICT Contact: ${data.ict_name || 'N/A'} (${data.ict_phone || 'N/A'})`
            );
          } else {
            await notifySystemAdmins(
              `[MUCHI Admin] School Profile Completed/Updated - ${data.name}`,
              `
                <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.6;">
                  <h2>School Profile Onboarding Settings Saved</h2>
                  <p><strong>School Name:</strong> ${data.name}</p>
                  <p><strong>Headteacher Name:</strong> ${data.headteacher_name || 'N/A'}</p>
                  <p><strong>Province:</strong> ${data.province || 'N/A'}</p>
                  <p><strong>District:</strong> ${data.district || 'N/A'}</p>
                  <p><strong>Location:</strong> ${data.location_type || 'N/A'}</p>
                  <p><strong>Boarding Status:</strong> ${data.boarding_status || 'N/A'}</p>
                  <p><strong>School Type:</strong> ${data.school_type || 'N/A'}</p>
                  <p><strong>Updated By Profile ID:</strong> ${profile.id} (${profile.full_name})</p>
                  <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
                </div>
              `,
              `School Profile Onboarding Settings Saved\n\nSchool Name: ${data.name}\nHeadteacher Name: ${data.headteacher_name || 'N/A'}\nProvince: ${data.province || 'N/A'}\nDistrict: ${data.district || 'N/A'}\nLocation: ${data.location_type || 'N/A'}\nBoarding Status: ${data.boarding_status || 'N/A'}\nSchool Type: ${data.school_type || 'N/A'}\nUpdated By Profile ID: ${profile.id} (${profile.full_name})\nTime: ${new Date().toLocaleString()}`
            );
          }
        } catch (err) {
          console.error("Failed to notify system admins about school settings update:", err);
        }
      })();
    } catch (error: any) {
      console.error("Update School Settings Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/ministry-calendar
router.get(
  "/ministry-calendar",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    try {
      const { data, error } = await supabaseAdmin
        .from("ministry_calendar")
        .select("*")
        .order("start_date", { ascending: true });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Ministry Calendar Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- NOTIFICATIONS ENDPOINTS ---

// GET /api/school/notifications
router.get(
  "/notifications",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const user = (req as any).user;

    try {
      const { data: notifications, error } = await supabaseAdmin
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;
      res.json(notifications);
    } catch (error: any) {
      console.error("Get Notifications Error:", error);
      res.status(500).json({ message: error.message, stack: error.stack });
    }
  },
);

// PUT /api/school/notifications/:id/read
router.put(
  "/notifications/:id/read",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const user = (req as any).user;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id)
        .eq("user_id", user.id);

      if (error) throw error;
      res.json({ success: true });
    } catch (error: any) {
      console.error("Mark Notification Read Error:", error);
      res.status(500).json({ message: error.message, stack: error.stack });
    }
  },
);

// --- SEARCH ENDPOINT ---

// GET /api/school/search
router.get(
  "/search",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const query = req.query.q as string;

    if (!query || query.length < 2) {
      return res.json({ students: [], teachers: [] });
    }

    try {
      // Search students
      const { data: students } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, role, grade")
        .eq("school_id", schoolId)
        .eq("role", "student")
        .ilike("full_name", `%${query}%`)
        .limit(5);

      // Search teachers
      const { data: teachers } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, role, subject")
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .ilike("full_name", `%${query}%`)
        .limit(5);

      res.json({
        students: students || [],
        teachers: teachers || [],
      });
    } catch (error: any) {
      console.error("Search Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- GRADING SYSTEM ENDPOINTS ---

// GET /api/school/grading-scales
router.get(
  "/grading-scales",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = resolveProfileSchoolId(profile, res);
    if (!schoolId) return;

    try {
      const data = await fetchGradingScalesForSchool(schoolId);
      res.json(data);
    } catch (error: any) {
      console.error("Get Grading Scales Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/grading-scales
router.post(
  "/grading-scales",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = resolveProfileSchoolId(profile, res);
    if (!schoolId) return;
    const { grade, min_percentage, max_percentage, description, section } = req.body;

    try {
      const minPct = Math.round(Number(min_percentage));
      const maxPct = Math.round(Number(max_percentage));
      if (!grade?.trim()) {
        return res.status(400).json({ message: "Grade label is required." });
      }
      if (Number.isNaN(minPct) || Number.isNaN(maxPct)) {
        return res.status(400).json({ message: "Min and max marks must be valid numbers." });
      }

      const { data, error } = await supabaseAdmin
        .from("grading_scales")
        .insert({
          school_id: schoolId,
          grade: grade.trim(),
          min_percentage: minPct,
          max_percentage: maxPct,
          description: description || null,
          section: section || "secondary",
        })
        .select()
        .single();

      if (error) {
        if (error.code === "23505") {
          return res.status(409).json({
            message:
              "A grading scale with this grade already exists for this section. Edit the existing row or choose a different grade label.",
          });
        }
        throw error;
      }
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Grading Scale Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/grading-scales/:id
router.put(
  "/grading-scales/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = resolveProfileSchoolId(profile, res);
    if (!schoolId) return;
    const { id } = req.params;
    const { grade, min_percentage, max_percentage, description, section } = req.body;

    try {
      const minPct = Math.round(Number(min_percentage));
      const maxPct = Math.round(Number(max_percentage));
      if (!grade?.trim()) {
        return res.status(400).json({ message: "Grade label is required." });
      }
      if (Number.isNaN(minPct) || Number.isNaN(maxPct)) {
        return res.status(400).json({ message: "Min and max marks must be valid numbers." });
      }

      const { data: existing } = await supabaseAdmin
        .from("grading_scales")
        .select("id")
        .eq("id", id)
        .eq("school_id", schoolId)
        .maybeSingle();

      if (!existing) {
        return res.status(404).json({
          message: "Grading scale not found for your school.",
        });
      }

      const { data, error } = await supabaseAdmin
        .from("grading_scales")
        .update({
          grade: grade.trim(),
          min_percentage: minPct,
          max_percentage: maxPct,
          description: description || null,
          section: section || "secondary",
          updated_at: new Date(),
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) {
        if (error.code === "23505") {
          return res.status(409).json({
            message:
              "A grading scale with this grade already exists for this section. Edit the existing row or choose a different grade label.",
          });
        }
        throw error;
      }
      res.json(data);
    } catch (error: any) {
      console.error("Update Grading Scale Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/grading-scales/:id
router.delete(
  "/grading-scales/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = resolveProfileSchoolId(profile, res);
    if (!schoolId) return;
    const { id } = req.params;

    try {
      const { data: deleted, error } = await supabaseAdmin
        .from("grading_scales")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId)
        .select("id");

      if (error) throw error;
      if (!deleted?.length) {
        return res.status(404).json({
          message: "Grading scale not found for your school.",
        });
      }
      res.json({ message: "Grading scale deleted successfully" });
    } catch (error: any) {
      console.error("Delete Grading Scale Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/grading-weights
router.get(
  "/grading-weights",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("grading_weights")
        .select("*")
        .eq("school_id", schoolId)
        .order("weight_percentage", { ascending: false });

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Get Grading Weights Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/grading-weights
router.post(
  "/grading-weights",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { assessment_type, weight_percentage } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("grading_weights")
        .insert({
          school_id: schoolId,
          assessment_type,
          weight_percentage,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Grading Weight Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/grading-weights/:id
router.put(
  "/grading-weights/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { assessment_type, weight_percentage } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("grading_weights")
        .update({
          assessment_type,
          weight_percentage,
          updated_at: new Date(),
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Grading Weight Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/grading-weights/:id
router.delete(
  "/grading-weights/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("grading_weights")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Grading weight deleted successfully" });
    } catch (error: any) {
      console.error("Delete Grading Weight Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/grades/readiness
// Get unpublished grades for readiness report
router.get(
  "/grades/readiness",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { classId, subjectId, term, examType, academicYear } =
      req.query as Record<string, string>;

    if (!term || !examType || !academicYear) {
      return res
        .status(400)
        .json({ message: "Term, Exam Type and Academic Year are required" });
    }

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    try {
      // 1. Get target class IDs for this school
      let targetClassIds: string[] = [];
      if (classId && classId !== "all") {
        targetClassIds = [classId];
      } else {
        const schoolClassesQuery = supabaseAdmin
          .from("classes")
          .select("id")
          .eq("school_id", schoolId);
        const schoolClasses = await fetchAll(schoolClassesQuery);
        targetClassIds = (schoolClasses || []).map((c: any) => c.id);
      }

      if (targetClassIds.length === 0) return res.json([]);

      // 2. Get enrolled students per class
      const enrollmentsQuery = supabaseAdmin
        .from("enrollments")
        .select(
          "student_id, class_id, profiles!enrollments_student_id_fkey(full_name), classes(name)",
        )
        .in("class_id", targetClassIds)
        .eq("status", "Active");

      const enrollments = await fetchAll(enrollmentsQuery);

      if (!enrollments || enrollments.length === 0) return res.json([]);

      // 3. Get subjects assigned to each class (via class_subjects)
      let classSubjectsQuery = supabaseAdmin
        .from("class_subjects")
        .select(
          `
        class_id,
        subject_id,
        teacher_id,
        subjects(name, code, head_teacher_id)
      `,
        )
        .in("class_id", targetClassIds);

      if (subjectId && subjectId !== "all") {
        classSubjectsQuery = classSubjectsQuery.eq("subject_id", subjectId);
      }

      const classSubjectRows = await fetchAll(classSubjectsQuery);

      if (!classSubjectRows || classSubjectRows.length === 0) {
        // No subjects assigned to classes — nothing to check
        return res.json([]);
      }

      // Collect all teacher IDs from class_subjects.teacher_id AND subjects.head_teacher_id as fallback
      // Also look up from assignments table which teacher made assignments for this class+subject
      const assignmentTeacherRowsQuery = supabaseAdmin
        .from("assignments")
        .select("class_id, subject_id, teacher_id")
        .in("class_id", targetClassIds)
        .not("teacher_id", "is", null);

      const assignmentTeacherRows = await fetchAll(assignmentTeacherRowsQuery);

      // Build a map: "classId-subjectId" -> teacher_id, from assignments
      const assignmentTeacherMap = new Map<string, string>();
      for (const a of assignmentTeacherRows || []) {
        const k = `${a.class_id}-${a.subject_id}`;
        if (!assignmentTeacherMap.has(k))
          assignmentTeacherMap.set(k, a.teacher_id);
      }

      // Collect all unique teacher IDs (from class_subjects.teacher_id, head_teacher_id, and assignments)
      const allTeacherIds = [
        ...new Set([
          ...classSubjectRows.map((cs: any) => cs.teacher_id).filter(Boolean),
          ...classSubjectRows
            .map((cs: any) => {
              // Handle both single object and array returned by Supabase
              const subject = Array.isArray(cs.subjects)
                ? cs.subjects[0]
                : cs.subjects;
              return subject?.head_teacher_id;
            })
            .filter(Boolean),
          ...Array.from(assignmentTeacherMap.values()),
        ]),
      ];

      const teacherMap = new Map<string, string>();
      if (allTeacherIds.length > 0) {
        const teachersQuery = supabaseAdmin
          .from("profiles")
          .select("id, full_name")
          .in("id", allTeacherIds);
        const teachers = await fetchAll(teachersQuery);
        (teachers || []).forEach((t: any) => teacherMap.set(t.id, t.full_name));
      }

      // Get school settings for test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const activeTestTypes = isTestTypesEnabled ? (school?.test_types || []) : [];

      // 4. Fetch all grades for these students in the term
      const studentIds = [
        ...new Set(enrollments.map((e: any) => e.student_id)),
      ];
      let gradesQuery = supabaseAdmin
        .from("student_grades")
        .select("id, student_id, subject_id, status, exam_type, test_type")
        .eq("school_id", schoolId)
        .eq("term", term)
        .eq("academic_year", academicYear)
        .order("id", { ascending: true });

      if (classId && classId !== "all") {
        gradesQuery = gradesQuery.in("student_id", studentIds);
      }

      if (subjectId && subjectId !== "all") {
        gradesQuery = gradesQuery.eq("subject_id", subjectId);
      }
      const allGrades = await fetchAll(gradesQuery);

      // Build a map of existing grades: studentId-subjectId -> array of grades
      const studentSubjectGradesMap = new Map<string, any[]>();
      for (const g of allGrades || []) {
        const key = `${g.student_id}-${g.subject_id}`;
        if (!studentSubjectGradesMap.has(key)) {
          studentSubjectGradesMap.set(key, []);
        }
        studentSubjectGradesMap.get(key)!.push(g);
      }

      // 5. Build a lookup of class → subject rows
      const classSubjectMap = new Map<string, any[]>();
      for (const cs of classSubjectRows) {
        if (!classSubjectMap.has(cs.class_id))
          classSubjectMap.set(cs.class_id, []);
        classSubjectMap.get(cs.class_id)!.push(cs);
      }

      // 6. For each enrollment × subject, check if Published grade exists
      const missing: any[] = [];
      for (const enrollment of enrollments) {
        const subjects = classSubjectMap.get(enrollment.class_id) || [];
        for (const cs of subjects) {
          const key = `${enrollment.student_id}-${cs.subject_id}`;
          const existingGrades = studentSubjectGradesMap.get(key) || [];
          const subject = Array.isArray(cs.subjects)
            ? cs.subjects[0]
            : cs.subjects;

          const getTeacherName = () => {
            return (
              teacherMap.get(cs.teacher_id) ||
              teacherMap.get(
                assignmentTeacherMap.get(
                  `${enrollment.class_id}-${cs.subject_id}`,
                ) || "",
              ) ||
              teacherMap.get(subject?.head_teacher_id) ||
              "Unassigned"
            );
          };

          if (isTestTypesEnabled && activeTestTypes.length > 0) {
            const testsToCheck = activeTestTypes.includes(examType)
              ? [examType]
              : activeTestTypes;

            // Check for each target test type
            const missingTests: string[] = [];
            let hasDraft = false;

            for (const testType of testsToCheck) {
              const gradeForTest = existingGrades.find(
                (g) =>
                  (g.test_type || "").trim() === testType.trim() ||
                  (g.exam_type || "").trim() === testType.trim()
              );

              if (!gradeForTest || !["Published", "Submitted"].includes(gradeForTest.status)) {
                missingTests.push(testType);
                if (gradeForTest?.status === "Draft") {
                  hasDraft = true;
                }
              }
            }

            if (missingTests.length > 0) {
              missing.push({
                studentId: enrollment.student_id,
                studentName:
                  (enrollment as any).profiles?.full_name || "Unknown Student",
                className: (enrollment as any).classes?.name || "Unknown Class",
                subjectId: cs.subject_id,
                subjectName: `${subject?.name || "Unknown Subject"} (${missingTests.join(", ")})`,
                subjectCode: subject?.code || "",
                teacherName: getTeacherName(),
                status: hasDraft ? "Draft" : "Not Entered",
              });
            }
          } else {
            // Standard/no test types configuration:
            // Check for matching examType (e.g. End of Term) with no test type
            const gradeForExam = existingGrades.find(
              (g) =>
                g.exam_type === examType &&
                (!g.test_type || g.test_type === "" || g.test_type === "none")
            );

            if (!gradeForExam || !["Published", "Submitted"].includes(gradeForExam.status)) {
              missing.push({
                studentId: enrollment.student_id,
                studentName:
                  (enrollment as any).profiles?.full_name || "Unknown Student",
                className: (enrollment as any).classes?.name || "Unknown Class",
                subjectId: cs.subject_id,
                subjectName: subject?.name || "Unknown Subject",
                subjectCode: subject?.code || "",
                teacherName: getTeacherName(),
                status: gradeForExam ? (gradeForExam.status || "Draft") : "Not Entered",
              });
            }
          }
        }
      }

      res.json(missing);
    } catch (error: any) {
      console.error("Grades Readiness Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/grades/calculate
// Calculate grades for a class/term
router.post(
  "/grades/calculate",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const {
      classId,
      subjectId,
      term,
      examType,
      academicYear,
      skipCalculation,
      force,
    } = req.body;

    if (!term || !examType || !academicYear) {
      return res
        .status(400)
        .json({ message: "Term, Exam Type and Academic Year are required" });
    }

    try {
      // Get school settings for test types configuration
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("test_types_enabled, test_types")
        .eq("id", schoolId)
        .single();
      const isTestTypesEnabled = !!school?.test_types_enabled;
      const activeTestTypes = isTestTypesEnabled ? (school?.test_types || []) : [];

      // PRE-CHECK: Block calculation if any grades are not yet published
      // We run the identical checking logic as the /grades/readiness endpoint
      let targetClassIds: string[] = [];
      if (classId && classId !== "all") {
        targetClassIds = [classId];
      } else {
        const { data: schoolClasses } = await supabaseAdmin
          .from("classes")
          .select("id")
          .eq("school_id", schoolId);
        targetClassIds = (schoolClasses || []).map((c: any) => c.id);
      }

      let studentIds: string[] = [];
      let allEnrollments: any[] = [];

      if (targetClassIds.length > 0) {
        // 1. Get enrolled students
        const enrollmentsQuery = supabaseAdmin
          .from("enrollments")
          .select(
            "student_id, class_id, profiles!enrollments_student_id_fkey(full_name), classes(name)",
          )
          .in("class_id", targetClassIds)
          .eq("status", "Active");

        const enrollments = await fetchAll(enrollmentsQuery);

        if (enrollments && enrollments.length > 0) {
          allEnrollments = enrollments;
          studentIds = enrollments.map((e: any) => e.student_id);

          // 2. Get class subjects
          let classSubjectRowsQuery = supabaseAdmin
            .from("class_subjects")
            .select(
              `
              class_id,
              subject_id,
              teacher_id,
              subjects(name, code, head_teacher_id)
            `,
            )
            .in("class_id", targetClassIds);

          if (subjectId && subjectId !== "all") {
            classSubjectRowsQuery = classSubjectRowsQuery.eq(
              "subject_id",
              subjectId,
            );
          }
          const classSubjectRows = await fetchAll(classSubjectRowsQuery);

          if (classSubjectRows && classSubjectRows.length > 0) {
            // 3. Collect teacher IDs
            const assignmentTeacherRowsQuery = supabaseAdmin
              .from("assignments")
              .select("class_id, subject_id, teacher_id")
              .in("class_id", targetClassIds)
              .not("teacher_id", "is", null);

            const assignmentTeacherRows = await fetchAll(assignmentTeacherRowsQuery);

            const assignmentTeacherMap = new Map<string, string>();
            for (const a of assignmentTeacherRows || []) {
              assignmentTeacherMap.set(
                `${a.class_id}-${a.subject_id}`,
                a.teacher_id,
              );
            }

            const allTeacherIds = [
              ...new Set([
                ...classSubjectRows
                  .map((cs: any) => cs.teacher_id)
                  .filter(Boolean),
                ...classSubjectRows
                  .map((cs: any) => {
                    const subject = Array.isArray(cs.subjects)
                      ? cs.subjects[0]
                      : cs.subjects;
                    return subject?.head_teacher_id;
                  })
                  .filter(Boolean),
                ...Array.from(assignmentTeacherMap.values()),
              ]),
            ];

            const teacherMap = new Map<string, string>();
            if (allTeacherIds.length > 0) {
              const teachersQuery = supabaseAdmin
                .from("profiles")
                .select("id, full_name")
                .in("id", allTeacherIds);
              const teachers = await fetchAll(teachersQuery);
              (teachers || []).forEach((t: any) =>
                teacherMap.set(t.id, t.full_name),
              );
            }

            // 4. Fetch all Published & Draft grades
            let gradesQuery = supabaseAdmin
              .from("student_grades")
              .select("id, student_id, subject_id, status, exam_type, test_type")
              .eq("school_id", schoolId)
              .eq("term", term)
              .eq("academic_year", academicYear)
              .order("id", { ascending: true });

            if (classId && classId !== "all") {
              gradesQuery = gradesQuery.in("student_id", studentIds);
            }

            if (subjectId && subjectId !== "all") {
              gradesQuery = gradesQuery.eq("subject_id", subjectId);
            }
            const allGrades = await fetchAll(gradesQuery);

            // Build a map of existing grades: studentId-subjectId -> array of grades
            const studentSubjectGradesMap = new Map<string, any[]>();
            for (const g of allGrades || []) {
              const key = `${g.student_id}-${g.subject_id}`;
              if (!studentSubjectGradesMap.has(key)) {
                studentSubjectGradesMap.set(key, []);
              }
              studentSubjectGradesMap.get(key)!.push(g);
            }

            // 5. Find missing grades
            const classSubjectMap = new Map<string, any[]>();
            for (const cs of classSubjectRows) {
              if (!classSubjectMap.has(cs.class_id))
                classSubjectMap.set(cs.class_id, []);
              classSubjectMap.get(cs.class_id)!.push(cs);
            }

            const missing: any[] = [];
            for (const enrollment of allEnrollments) {
              const subjects = classSubjectMap.get(enrollment.class_id) || [];
              for (const cs of subjects) {
                const key = `${enrollment.student_id}-${cs.subject_id}`;
                const existingGrades = studentSubjectGradesMap.get(key) || [];
                const subject = Array.isArray(cs.subjects)
                  ? cs.subjects[0]
                  : cs.subjects;

                const getTeacherName = () => {
                  return (
                    teacherMap.get(cs.teacher_id) ||
                    teacherMap.get(
                      assignmentTeacherMap.get(
                        `${enrollment.class_id}-${cs.subject_id}`,
                      ) || "",
                    ) ||
                    teacherMap.get(subject?.head_teacher_id) ||
                    "Unassigned"
                  );
                };

                if (isTestTypesEnabled && activeTestTypes.length > 0) {
                  const testsToCheck = activeTestTypes.includes(examType)
                    ? [examType]
                    : activeTestTypes;

                  // Check for each active test type
                  const missingTests: string[] = [];
                  let hasDraft = false;

                  for (const testType of testsToCheck) {
                    const gradeForTest = existingGrades.find(
                      (g) =>
                        (g.test_type || "").trim() === testType.trim() ||
                        (g.exam_type || "").trim() === testType.trim()
                    );

                    if (!gradeForTest || !["Published", "Submitted"].includes(gradeForTest.status)) {
                      missingTests.push(testType);
                      if (gradeForTest?.status === "Draft") {
                        hasDraft = true;
                      }
                    }
                  }

                  if (missingTests.length > 0) {
                    missing.push({
                      studentId: enrollment.student_id,
                      studentName:
                        (enrollment as any).profiles?.full_name || "Unknown Student",
                      className: (enrollment as any).classes?.name || "Unknown Class",
                      subjectId: cs.subject_id,
                      subjectName: `${subject?.name || "Unknown Subject"} (${missingTests.join(", ")})`,
                      subjectCode: subject?.code || "",
                      teacherName: getTeacherName(),
                      status: hasDraft ? "Draft" : "Not Entered",
                    });
                  }
                } else {
                  // Standard/no test types configuration:
                  // Check for matching examType (e.g. End of Term) with no test type
                  const gradeForExam = existingGrades.find(
                    (g) =>
                      g.exam_type === examType &&
                      (!g.test_type || g.test_type === "" || g.test_type === "none")
                  );

                  if (!gradeForExam || !["Published", "Submitted"].includes(gradeForExam.status)) {
                    missing.push({
                      studentId: enrollment.student_id,
                      studentName:
                        (enrollment as any).profiles?.full_name || "Unknown Student",
                      className: (enrollment as any).classes?.name || "Unknown Class",
                      subjectId: cs.subject_id,
                      subjectName: subject?.name || "Unknown Subject",
                      subjectCode: subject?.code || "",
                      teacherName: getTeacherName(),
                      status: gradeForExam ? (gradeForExam.status || "Draft") : "Not Entered",
                    });
                  }
                }
              }
            }

            if (missing.length > 0 && !force) {
              return res.status(400).json({
                message: `Cannot calculate grades: ${missing.length} grade record(s) have not been published by teachers yet.`,
                unpublished: missing,
              });
            }
          }
        }
      }

      console.log(
        `[Grading] Calculating grades for Class: ${classId}, Subject: ${subjectId || "All"}, Term: ${term}, Skip Calculation: ${!!skipCalculation}`,
      );

      // 1. Get Grading Scales (always needed)
      const { data: scales, error: scalesError } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      if (scalesError) throw scalesError;
      if (!scales || scales.length === 0) {
        return res
          .status(400)
          .json({ message: "No grading scales defined for this school" });
      }

      const gradesToUpsert: any[] = [];

      if (skipCalculation) {
        // PATH 2: Use Direct Marks - Re-verify letter grades from existing student_grades records
        let gradesQuery = supabaseAdmin
          .from("student_grades")
          .select("*")
          .eq("school_id", schoolId)
          .eq("term", term)
          .eq("academic_year", academicYear);

        if (isTestTypesEnabled && activeTestTypes.includes(examType)) {
          gradesQuery = gradesQuery.eq("test_type", examType).eq("exam_type", "Term");
        } else {
          gradesQuery = gradesQuery.eq("exam_type", examType);
        }

        if (subjectId && subjectId !== "all") {
          gradesQuery = gradesQuery.eq("subject_id", subjectId);
        }
        if (classId && classId !== "all" && studentIds.length > 0) {
          gradesQuery = gradesQuery.in("student_id", studentIds);
        }

        const existingGrades = await fetchAll(gradesQuery);
        if (!existingGrades || existingGrades.length === 0) {
          return res
            .status(400)
            .json({
              message:
                "No grades found in the gradebook to finalize. Please ensure teachers have saved their grades.",
            });
        }

        const { data: schoolRow } = await supabaseAdmin
          .from("schools")
          .select("school_type")
          .eq("id", schoolId)
          .single();
        const schoolTypeForCalc = schoolRow?.school_type || "";

        let classNameForCalc = "";
        if (classId && classId !== "all") {
          const { data: classRow } = await supabaseAdmin
            .from("classes")
            .select("name")
            .eq("id", classId)
            .single();
          classNameForCalc = classRow?.name || "";
        }
        const classSectionForCalc = resolveClassSection(
          classNameForCalc,
          schoolTypeForCalc,
        );

        for (const g of existingGrades) {
          const roundedPercentage = Math.round(g.percentage || 0);
          const gradeScale = resolveGradingScale(scales, classSectionForCalc, {
            storedPercentage: roundedPercentage,
          });

          gradesToUpsert.push({
            ...g,
            grade: gradeScale.grade,
            percentage: roundedPercentage,
            calculated_at: new Date().toISOString(),
          });
        }
      } else {
        // PATH 1: Traditional Assignment Calculation
        // 1. Get Grading Weights
        const { data: weights, error: weightsError } = await supabaseAdmin
          .from("grading_weights")
          .select("*")
          .eq("school_id", schoolId);

        if (weightsError) throw weightsError;
        if (!weights || weights.length === 0) {
          return res
            .status(400)
            .json({
              message:
                'No grading weights defined for this school. Use "Direct Mark Entry" or define weights.',
            });
        }

        // 3. Get Students in Class(es)
        if (studentIds.length === 0) {
          const enrollmentsQuery2 = supabaseAdmin
            .from("enrollments")
            .select("student_id")
            .eq("status", "Active");

          let eq2 = enrollmentsQuery2;
          if (classId && classId !== "all") {
            eq2 = eq2.eq("class_id", classId);
          } else if (targetClassIds.length > 0) {
            eq2 = eq2.in("class_id", targetClassIds);
          }

          const enrollments2 = await fetchAll(eq2);
          studentIds = (enrollments2 || []).map((e: any) => e.student_id);
        }

        if (studentIds.length === 0) {
          return res.status(400).json({ message: "No active students found" });
        }

        // 4. Get Assignments & Submissions
        // Filter assignments by class(es) and optionally subject
        let assignmentsQuery = supabaseAdmin
          .from("assignments")
          .select("id, type, subject_id, class_id"); // Ensure class_id is selected for cross-referencing if needed

        if (classId && classId !== "all") {
          assignmentsQuery = assignmentsQuery.eq("class_id", classId);
        }

        if (subjectId && subjectId !== "all") {
          assignmentsQuery = assignmentsQuery.eq("subject_id", subjectId);
        }

        const { data: assignments, error: assignError } =
          await assignmentsQuery;
        if (assignError) throw assignError;

        if (!assignments || assignments.length === 0) {
          return res
            .status(400)
            .json({
              message:
                "No assignments found for calculation. Please ensure assignments are created for this class and subject.",
            });
        }

        const assignmentIds = assignments.map((a: any) => a.id);
        const assignmentMap = new Map(assignments.map((a: any) => [a.id, a]));

        // Fetch submissions for these assignments and students
        const { data: submissions, error: subError } = await supabaseAdmin
          .from("submissions")
          .select("student_id, assignment_id, score, max_score")
          .in("assignment_id", assignmentIds)
          .in("student_id", studentIds)
          .not("score", "is", null);

        if (subError) throw subError;

        // 5. Calculate Grades per Student per Subject
        // If subjectId is not provided, we might need to group by subject.
        // For simplicity, let's assume if subjectId is missing, we calculate for ALL subjects in the class assignments.

        // Group assignments by Subject
        const assignmentsBySubject = new Map<string | null, any[]>();
        assignments.forEach((a: any) => {
          const sId = a.subject_id || null;
          if (!assignmentsBySubject.has(sId)) {
            assignmentsBySubject.set(sId, []);
          }
          assignmentsBySubject.get(sId)?.push(a);
        });

        const { data: schoolRowCalc } = await supabaseAdmin
          .from("schools")
          .select("school_type")
          .eq("id", schoolId)
          .single();
        let classNameForWeightedCalc = "";
        if (classId && classId !== "all") {
          const { data: classRowCalc } = await supabaseAdmin
            .from("classes")
            .select("name")
            .eq("id", classId)
            .single();
          classNameForWeightedCalc = classRowCalc?.name || "";
        }
        const weightedCalcSection = resolveClassSection(
          classNameForWeightedCalc,
          schoolRowCalc?.school_type || "",
        );

        // Iterate over each subject found in assignments
        for (const [
          subjId,
          subjAssignments,
        ] of assignmentsBySubject.entries()) {
          // For each student
          for (const studentId of studentIds) {
            let totalWeightedScore = 0;
            let totalWeightUsed = 0;

            // Group student's submissions for this subject by Type
            const studentSubmissions =
              submissions?.filter(
                (s: any) =>
                  s.student_id === studentId &&
                  subjAssignments.some((a: any) => a.id === s.assignment_id),
              ) || [];

            // Calculate score for each weight category (e.g. Homework, Exam)
            for (const weight of weights) {
              const typeAssignments = subjAssignments.filter(
                (a: any) => a.type === weight.assessment_type,
              );

              if (typeAssignments.length === 0) continue; // No assignments of this type

              let typeTotalScore = 0;
              let typeMaxScore = 0;

              typeAssignments.forEach((a: any) => {
                const sub = studentSubmissions.find(
                  (s: any) => s.assignment_id === a.id,
                );
                if (sub) {
                  typeTotalScore += sub.score || 0;
                  typeMaxScore += sub.max_score || 100;
                }
              });

              if (typeMaxScore > 0) {
                const typePercentage = (typeTotalScore / typeMaxScore) * 100;
                totalWeightedScore +=
                  typePercentage * (weight.weight_percentage / 100);
                totalWeightUsed += weight.weight_percentage;
              }
            }

            // Normalize if weights don't add up to 100 (optional, but good for partial terms)
            // If we want strict 100%, we might leave it. But usually safe to normalize.
            let finalPercentage = 0;
            if (totalWeightUsed > 0) {
              finalPercentage = (totalWeightedScore / totalWeightUsed) * 100;
            }

            const roundedPercentage = Math.round(finalPercentage);
            const gradeScale = resolveGradingScale(scales, weightedCalcSection, {
              storedPercentage: roundedPercentage,
            });
            const letterGrade = gradeScale.grade;

            gradesToUpsert.push({
              school_id: schoolId,
              student_id: studentId,
              subject_id: subjId,
              term,
              exam_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? "Term" : examType,
              test_type: (isTestTypesEnabled && activeTestTypes.includes(examType)) ? examType : "",
              academic_year: academicYear,
              grade: letterGrade,
              percentage: roundedPercentage,
              calculated_at: new Date().toISOString(),
            });
          }
        }
      }

      // 6. Upsert Grades
      if (gradesToUpsert.length > 0) {
        const { error: upsertError } = await supabaseAdmin
          .from("student_grades")
          .upsert(gradesToUpsert, {
            onConflict:
              "student_id, subject_id, term, academic_year, exam_type, test_type",
          });

        if (upsertError) throw upsertError;
      }

      res.json({
        message: "Grades calculated successfully",
        count: gradesToUpsert.length,
        details: gradesToUpsert.map((g) => ({
          student: g.student_id,
          subject: g.subject_id,
          grade: g.grade,
        })),
      });
    } catch (error: any) {
      console.error("Calculate Grades Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/grading-weights/:id
router.delete(
  "/grading-weights/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("grading_weights")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Grading weight deleted successfully" });
    } catch (error: any) {
      console.error("Delete Grading Weight Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- TIMETABLE ENDPOINTS ---

// GET /api/school/timetables
router.get(
  "/timetables",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { class_id, teacher_id, academic_year, term } = req.query;

    try {
      // Determine context (default to current settings if not provided)
      let targetYear = academic_year as string;
      let targetTerm = term as string;

      if (!targetYear || !targetTerm) {
        const settings = await ensureSchoolSettings(schoolId);
        if (settings) {
          targetYear = targetYear || settings.academic_year;
          targetTerm = targetTerm || settings.current_term;
        }
      }

      let query = supabaseAdmin
        .from("timetables")
        .select(
          `
        *,
        class:classes!class_id(name),
        subject:subjects!subject_id(name, code),
        teacher:profiles!teacher_id(full_name)
      `,
        )
        .eq("school_id", schoolId);

      if (class_id) query = query.eq("class_id", class_id);
      if (teacher_id) query = query.eq("teacher_id", teacher_id);

      // Filter by academic year and term if resolved
      if (targetYear) query = query.eq("academic_year", targetYear);
      if (targetTerm) query = query.eq("term", targetTerm);

      const { data, error } = await query
        .order("day_of_week")
        .order("start_time");

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Get Timetables Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/timetables
router.post(
  "/timetables",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const {
      day_of_week,
      start_time,
      end_time,
      class_id,
      subject_id,
      teacher_id,
      room,
      academic_year,
      term,
    } = req.body;

    try {
      // Basic validation
      if (
        !day_of_week ||
        !start_time ||
        !end_time ||
        !class_id ||
        !subject_id
      ) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      // Determine context
      let targetYear = academic_year;
      let targetTerm = term;

      if (!targetYear || !targetTerm) {
        const settings = await ensureSchoolSettings(schoolId);
        if (settings) {
          targetYear = targetYear || settings.academic_year;
          targetTerm = targetTerm || settings.current_term;
        }
      }

      // Ensure we have a context
      if (!targetYear || !targetTerm) {
        return res
          .status(400)
          .json({
            message:
              "Academic year and term could not be determined. Please configure school settings.",
          });
      }

      // Check for conflicts (simple overlap check)
      // 1. Same class, overlapping time
      // 2. Same teacher, overlapping time (if teacher assigned)
      // 3. Same room, overlapping time (if room assigned)

      // For now, let's just create it and let the UI handle visual conflict detection or add strict checks later

      const { data, error } = await supabaseAdmin
        .from("timetables")
        .insert({
          school_id: schoolId,
          day_of_week,
          start_time,
          end_time,
          class_id,
          subject_id,
          teacher_id: teacher_id || null,
          room,
          academic_year: targetYear,
          term: targetTerm,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Timetable Entry Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// PUT /api/school/timetables/:id
router.put(
  "/timetables/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const {
      day_of_week,
      start_time,
      end_time,
      class_id,
      subject_id,
      teacher_id,
      room,
      academic_year,
      term,
    } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("timetables")
        .update({
          day_of_week,
          start_time,
          end_time,
          class_id,
          subject_id,
          teacher_id: teacher_id || null,
          room,
          academic_year, // Optional update
          term, // Optional update
          updated_at: new Date(),
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Timetable Entry Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/timetables/:id
router.delete(
  "/timetables/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("timetables")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Timetable entry deleted successfully" });
    } catch (error: any) {
      console.error("Delete Timetable Entry Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// --- ADMIN MANAGEMENT ENDPOINTS ---

// GET /api/school/admins
router.get(
  "/admins",
  requireSchoolRole(ADMIN_ROLES), // Allow all admin roles to view the team
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. Fetch profiles
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, role, secondary_role, created_at")
        .eq("school_id", schoolId)
        .in("role", ADMIN_ROLES)
        .order("full_name", { ascending: true });

      if (profileError) throw profileError;

      // 2. Fetch all users from auth to get emails
      // Note: In a production environment with many users, this should be optimized
      // or email should be synced to the profiles table.
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.listUsers();
      if (authError) throw authError;

      const users = authData.users || [];

      // 3. Merge emails into profiles
      const adminsWithEmail = profiles.map((p) => {
        const authUser = users.find((u: any) => u.id === p.id);
        return {
          ...p,
          email: authUser?.email || "Unknown",
        };
      });

      res.json(adminsWithEmail);
    } catch (error: any) {
      console.error("Get Admins Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// GET /api/school/class-subjects/allocation-options
// Provides Subject Name (Class Name) options for selection
router.get(
  "/class-subjects/allocation-options",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // Fetch class subjects with related join data
      const { data, error } = await supabaseAdmin
        .from("class_subjects")
        .select(`
          id,
          class:classes!inner(name, school_id),
          subject:subjects!inner(name)
        `)
        .eq("class.school_id", schoolId);

      if (error) throw error;

      const options = data.map((item: any) => ({
        value: item.id,
        label: `${item.subject?.name || 'Unknown'} (${item.class?.name || 'Unknown Class'})`,
      }));

      res.json(options);
    } catch (error: any) {
      console.error("Fetch Class Subject Options Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/admins
router.post(
  "/admins",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { full_name, email, password } = req.body;

    if (!full_name || !email || !password) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    try {
      // 1. Create Auth User
      const { data: authData, error: authError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name,
            role: req.body.role || "school_admin",
            school_id: schoolId,
          },
        });

      if (authError) throw authError;
      if (!authData.user) throw new Error("Failed to create user");

      // 2. Ensure Profile is correct
      const { error: profileError } = await supabaseAdmin
        .from("profiles")
        .upsert({
          id: authData.user.id,
          role: req.body.role || "school_admin",
          school_id: schoolId,
          full_name,
          email,
        });

      if (profileError) {
        // Rollback auth user
        await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
        throw profileError;
      }

      res
        .status(201)
        .json({ message: "Admin created successfully", user: authData.user });
    } catch (error: any) {
      console.error("Create Admin Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// DELETE /api/school/admins/:id
router.delete(
  "/admins/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    // Prevent deleting yourself
    if (id === profile.id) {
      return res
        .status(400)
        .json({ message: "You cannot delete your own account" });
    }

    try {
      // Verify target is a school admin in the same school
      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (targetError || !target) {
        return res.status(404).json({ message: "Admin not found" });
      }

      if (!ADMIN_ROLES.includes(target.role)) {
        return res
          .status(400)
          .json({ message: "Target user is not an administrator" });
      }

      // Delete from Auth
      const { error: deleteError } =
        await supabaseAdmin.auth.admin.deleteUser(id);

      if (deleteError) throw deleteError;

      // Ensure profile is deleted
      await supabaseAdmin.from("profiles").delete().eq("id", id);

      res.json({ message: "Admin deleted successfully" });
    } catch (error: any) {
      console.error("Delete Admin Error:", error);
      res.status(500).json({ message: error.message });
    }
  },
);

// POST /api/school/admins/:id/reset-password
router.post(
  "/admins/:id/reset-password",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters long" });
    }

    try {
      // 1. Verify target is an admin in the same school
      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (targetError || !target) {
        return res.status(404).json({ message: "Admin not found" });
      }

      if (!ADMIN_ROLES.includes(target.role)) {
        return res.status(400).json({ message: "Target user is not an administrator" });
      }

      // 2. Update password in Supabase Auth
      const { error: resetError } = await supabaseAdmin.auth.admin.updateUserById(
        id,
        { password: newPassword }
      );

      if (resetError) throw resetError;

      res.json({ message: "Password reset successfully" });
    } catch (error: any) {
      console.error("Reset Admin Password Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/admins/:id/assign-teacher
// Assign teacher role to an existing school admin
router.post(
  "/admins/:id/assign-teacher",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // 1. Verify target is an admin in the same school
      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role, secondary_role")
        .eq("id", id)
        .eq("school_id", schoolId)
        .single();

      if (targetError || !target) {
        return res.status(404).json({ message: "Admin not found" });
      }

      if (!ADMIN_ROLES.includes(target.role)) {
        return res.status(400).json({ message: "Target user is not an administrator" });
      }

      // 2. Check if they already have teacher role
      if (target.secondary_role === "teacher") {
        return res.status(400).json({ message: "User already has teacher role" });
      }

      // 3. Update the profile
      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update({
          secondary_role: "teacher",
          updated_at: new Date().toISOString()
        })
        .eq("id", id);

      if (updateError) throw updateError;

      res.json({ message: "Teacher role assigned successfully" });
    } catch (error: any) {
      console.error("Assign Teacher Role Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/grades/anomalies
// Fetch all grades > 100% across the entire school
router.get(
  "/grades/anomalies",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const anomaliesQuery = supabaseAdmin
        .from("student_grades")
        .select(`
          id,
          student_id,
          subject_id,
          percentage,
          grade,
          term,
          exam_type,
          academic_year,
          subjects(name)
        `)
        .eq("school_id", schoolId)
        .gt("percentage", 100)
        .order("academic_year", { ascending: false })
        .order("term", { ascending: false });

      const anomalies = await fetchAll(anomaliesQuery);
      
      const studentIds = [...new Set(anomalies.map((a: any) => a.student_id))];
      let profilesMap: Record<string, any> = {};
      let enrollmentsMap: Record<string, any> = {};
      
      if (studentIds.length > 0) {
        // Chunk studentIds to avoid 1000 limit
        const chunkSize = 800;
        for (let i = 0; i < studentIds.length; i += chunkSize) {
          const chunk = studentIds.slice(i, i + chunkSize);
          
          // Profiles
          const { data: profilesData } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, student_number")
            .in("id", chunk);
            
          if (profilesData) {
            profilesData.forEach((p: any) => {
              profilesMap[p.id] = p;
            });
          }
          
          // Enrollments
          const { data: enrollmentsData } = await supabaseAdmin
            .from("enrollments")
            .select("student_id, academic_year, class_id, classes(name)")
            .in("student_id", chunk)
            .eq("status", "Active");
            
          if (enrollmentsData) {
            enrollmentsData.forEach((e: any) => {
              enrollmentsMap[`${e.student_id}_${e.academic_year}`] = e;
              enrollmentsMap[`${e.student_id}`] = e; // fallback
            });
          }
        }
      }
      
      const classIds = [...new Set(Object.values(enrollmentsMap).map((e: any) => e.class_id).filter(Boolean))];
      const subjectIds = [...new Set(anomalies.map((a: any) => a.subject_id).filter(Boolean))];
      let teacherMap: Record<string, string> = {};
      
      if (classIds.length > 0 && subjectIds.length > 0) {
        // Chunk class_ids if needed, but typically < 800 classes
        const { data: classSubjectsData } = await supabaseAdmin
          .from("class_subjects")
          .select("class_id, subject_id, teacher_id")
          .in("class_id", classIds)
          .in("subject_id", subjectIds);
          
        if (classSubjectsData && classSubjectsData.length > 0) {
          const teacherIds = [...new Set(classSubjectsData.map((cs: any) => cs.teacher_id).filter(Boolean))];
          let teacherProfilesMap: Record<string, string> = {};
          
          if (teacherIds.length > 0) {
             const { data: teacherProfiles } = await supabaseAdmin
               .from("profiles")
               .select("id, full_name")
               .in("id", teacherIds);
               
             if (teacherProfiles) {
               teacherProfiles.forEach((tp: any) => {
                 teacherProfilesMap[tp.id] = tp.full_name;
               });
             }
          }
          
          classSubjectsData.forEach((cs: any) => {
             if (cs.teacher_id && teacherProfilesMap[cs.teacher_id]) {
               teacherMap[`${cs.class_id}_${cs.subject_id}`] = teacherProfilesMap[cs.teacher_id];
             }
          });
        }
      }
      
      const formatted = anomalies.map((a: any) => {
        const enrollment = enrollmentsMap[`${a.student_id}_${a.academic_year}`] || enrollmentsMap[`${a.student_id}`];
        const classId = enrollment?.class_id;
        const className = enrollment?.classes?.name || 'Unknown Class';
        const teacherName = (classId && a.subject_id) ? teacherMap[`${classId}_${a.subject_id}`] || 'Unassigned' : 'Unknown Teacher';

        return {
          id: a.id,
          studentId: a.student_id,
          classId: classId,
          studentName: profilesMap[a.student_id]?.full_name || 'Unknown',
          studentNumber: profilesMap[a.student_id]?.student_number || 'Unknown',
          subject: a.subjects?.name || 'Unknown',
          term: a.term,
          examType: a.exam_type,
          academicYear: a.academic_year,
          percentage: a.percentage,
          grade: a.grade,
          className,
          teacherName
        };
      }).filter((a: any) => {
        // Dynamic threshold check
        const className = (a.className || "").toLowerCase();
        const isG57Grade = isG57Class(className);
        const threshold = isG57Grade ? 150 : 100;
        return a.percentage > threshold;
      });

      res.json(formatted);
    } catch (error: any) {
      console.error("Fetch Grade Anomalies Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/grades/clean-classes
// Fetch all classes that have zero grade anomalies (no scores > 100)
router.get(
  "/grades/clean-classes",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. Get all classes in the school
      const { data: allClasses, error: classesError } = await supabaseAdmin
        .from("classes")
        .select("id, name")
        .eq("school_id", schoolId);

      if (classesError) throw classesError;
      if (!allClasses || allClasses.length === 0) return res.json([]);

      // 2. Get all anomalies
      const anomaliesQuery = supabaseAdmin
        .from("student_grades")
        .select("student_id, academic_year")
        .eq("school_id", schoolId)
        .gt("percentage", 100);

      const anomalies = await fetchAll(anomaliesQuery);
      
      // 3. If no anomalies at all, all classes are clean
      if (anomalies.length === 0) {
        return res.json(allClasses);
      }

      // 4. Get enrollments for students with anomalies to find their classes
      const studentIds = [...new Set(anomalies.map((a: any) => a.student_id))];
      let anomalousClassIds = new Set<string>();

      if (studentIds.length > 0) {
        const chunkSize = 800;
        for (let i = 0; i < studentIds.length; i += chunkSize) {
          const chunk = studentIds.slice(i, i + chunkSize);
          const { data: enrollmentsData } = await supabaseAdmin
            .from("enrollments")
            .select("class_id")
            .in("student_id", chunk)
            .eq("status", "Active");
            
          if (enrollmentsData) {
            enrollmentsData.forEach((e: any) => {
              if (e.class_id) anomalousClassIds.add(e.class_id);
            });
          }
        }
      }

      // 5. Filter out classes that have anomalies
      const cleanClasses = allClasses.filter(c => !anomalousClassIds.has(c.id));
      
      res.json(cleanClasses);
    } catch (error: any) {
      console.error("Fetch Clean Classes Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/setup/claim-reward
// Claims the 100% setup completion reward for a school
router.post(
  "/setup/claim-reward",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. Fetch school details
      const { data: school, error: schoolErr } = await supabaseAdmin
        .from("schools")
        .select("id, name, setup_reward_claimed")
        .eq("id", schoolId)
        .single();

      if (schoolErr || !school) {
        return res.status(404).json({ message: "School not found" });
      }

      if (school.setup_reward_claimed) {
        return res.status(400).json({ message: "Reward has already been claimed for this school." });
      }

      // 2. Count setup items to verify 100% completion
      // A. Classes count
      const { data: classesData } = await supabaseAdmin
        .from("classes")
        .select("id")
        .eq("school_id", schoolId);
      const classesCount = classesData?.length || 0;
      const classIds = classesData?.map((c: any) => c.id) || [];

      // B. Subjects count
      const { count: subjectsCount } = await supabaseAdmin
        .from("subjects")
        .select("id", { count: 'exact', head: true })
        .eq("school_id", schoolId);

      // C. Teacher allocations count
      let allocationsCount = 0;
      if (classIds.length > 0) {
        const { count: allocations } = await supabaseAdmin
          .from("class_subjects")
          .select("id", { count: 'exact', head: true })
          .in("class_id", classIds)
          .not("teacher_id", 'is', null);
        allocationsCount = allocations || 0;
      }

      const isComplete = classesCount >= 5 && (subjectsCount || 0) >= 5 && allocationsCount >= 10;
      if (!isComplete) {
        return res.status(400).json({ 
          message: "Setup is not 100% complete. Please ensure you have at least 5 classes, 5 subjects, and 10 teacher subject allocations." 
        });
      }

      // 3. Fetch default reward days from system settings
      const { data: settingsData } = await supabaseAdmin
        .from("system_settings")
        .select("value")
        .eq("key", "setup_completion_reward_days")
        .maybeSingle();

      const rewardDays = parseInt(settingsData?.value || "30") || 30;

      // 4. Check if school has an active license
      const { data: activeLicenses } = await supabaseAdmin
        .from("school_licenses")
        .select("*")
        .eq("school_id", schoolId)
        .eq("status", 'active')
        .gt("end_date", new Date().toISOString())
        .order("end_date", { ascending: false });

      if (activeLicenses && activeLicenses.length > 0) {
        // Extend active license's end date by rewardDays!
        const license = activeLicenses[0];
        const newEndDate = new Date(license.end_date);
        newEndDate.setDate(newEndDate.getDate() + rewardDays);

        const { error: licenseUpdateErr } = await supabaseAdmin
          .from("school_licenses")
          .update({ end_date: newEndDate.toISOString() })
          .eq("id", license.id);

        if (licenseUpdateErr) throw licenseUpdateErr;
      }

      // 5. Update school status
      const { error: schoolUpdateErr } = await supabaseAdmin
        .from("schools")
        .update({
          setup_reward_claimed: true,
          setup_reward_days_applied: rewardDays
        })
        .eq("id", schoolId);

      if (schoolUpdateErr) throw schoolUpdateErr;

      res.json({
        success: true,
        message: `Congratulations! ${rewardDays} free days of usage have been successfully added to your school account.`,
        rewardDays
      });
    } catch (error: any) {
      console.error("Claim Reward Error:", error);
      res.status(500).json({ message: error.message || "Failed to claim setup reward." });
    }
  }
);

// --- ACCOMMODATION / BOARDING MODULE ROUTES ---

// GET /api/school/accommodation/blocks
router.get(
  "/accommodation/blocks",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("accommodation_blocks")
        .select("*")
        .eq("school_id", schoolId)
        .order("name", { ascending: true });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Blocks Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/accommodation/blocks
router.post(
  "/accommodation/blocks",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { name, gender_policy } = req.body;

    if (!name || !gender_policy) {
      return res.status(400).json({ message: "Name and gender policy are required" });
    }

    try {
      const { data, error } = await supabaseAdmin
        .from("accommodation_blocks")
        .insert({
          school_id: schoolId,
          name,
          gender_policy,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Block Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/accommodation/blocks/:id
router.put(
  "/accommodation/blocks/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { name, gender_policy } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("accommodation_blocks")
        .update({ name, gender_policy, updated_at: new Date() })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Block Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/accommodation/blocks/:id
router.delete(
  "/accommodation/blocks/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("accommodation_blocks")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Block deleted successfully" });
    } catch (error: any) {
      console.error("Delete Block Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/accommodation/rooms
router.get(
  "/accommodation/rooms",
  requireSchoolRole([...ADMIN_ROLES, "teacher", "student"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // Fetch rooms in blocks that belong to the school
      const { data: blocks } = await supabaseAdmin
        .from("accommodation_blocks")
        .select("id")
        .eq("school_id", schoolId);
      
      const blockIds = blocks?.map(b => b.id) || [];

      if (blockIds.length === 0) {
        return res.json([]);
      }

      const { data, error } = await supabaseAdmin
        .from("accommodation_rooms")
        .select("*, accommodation_blocks(name, gender_policy)")
        .in("block_id", blockIds)
        .order("room_number", { ascending: true });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Rooms Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/accommodation/rooms
router.post(
  "/accommodation/rooms",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { block_id, room_number, capacity } = req.body;

    if (!block_id || !room_number || !capacity) {
      return res.status(400).json({ message: "Block, room number, and capacity are required" });
    }

    try {
      // Verify block belongs to the school
      const { data: block } = await supabaseAdmin
        .from("accommodation_blocks")
        .select("school_id")
        .eq("id", block_id)
        .eq("school_id", schoolId)
        .maybeSingle();

      if (!block) {
        return res.status(403).json({ message: "Unauthorized or block not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("accommodation_rooms")
        .insert({
          block_id,
          room_number,
          capacity: parseInt(capacity),
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Room Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/accommodation/rooms/:id
router.put(
  "/accommodation/rooms/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { room_number, capacity } = req.body;

    try {
      // Verify room belongs to school block
      const { data: roomCheck } = await supabaseAdmin
        .from("accommodation_rooms")
        .select("*, accommodation_blocks(school_id)")
        .eq("id", id)
        .single();

      if (!roomCheck || roomCheck.accommodation_blocks?.school_id !== schoolId) {
        return res.status(403).json({ message: "Unauthorized or room not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("accommodation_rooms")
        .update({
          room_number,
          capacity: parseInt(capacity),
          updated_at: new Date()
        })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Room Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/accommodation/rooms/:id
router.delete(
  "/accommodation/rooms/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // Verify room belongs to school block
      const { data: roomCheck } = await supabaseAdmin
        .from("accommodation_rooms")
        .select("*, accommodation_blocks(school_id)")
        .eq("id", id)
        .single();

      if (!roomCheck || roomCheck.accommodation_blocks?.school_id !== schoolId) {
        return res.status(403).json({ message: "Unauthorized or room not found" });
      }

      const { error } = await supabaseAdmin
        .from("accommodation_rooms")
        .delete()
        .eq("id", id);

      if (error) throw error;
      res.json({ message: "Room deleted successfully" });
    } catch (error: any) {
      console.error("Delete Room Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/accommodation/allocations
router.get(
  "/accommodation/allocations",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // Fetch rooms in blocks that belong to the school
      const { data: blocks } = await supabaseAdmin
        .from("accommodation_blocks")
        .select("id")
        .eq("school_id", schoolId);
      
      const blockIds = blocks?.map(b => b.id) || [];

      if (blockIds.length === 0) {
        return res.json([]);
      }

      const { data: rooms } = await supabaseAdmin
        .from("accommodation_rooms")
        .select("id")
        .in("block_id", blockIds);

      const roomIds = rooms?.map(r => r.id) || [];

      if (roomIds.length === 0) {
        return res.json([]);
      }

      const { data, error } = await supabaseAdmin
        .from("accommodation_allocations")
        .select("*, student:profiles(id, full_name, gender, grade, boarding_type), room:accommodation_rooms(id, room_number, block:accommodation_blocks(name, gender_policy))")
        .in("room_id", roomIds)
        .eq("status", "Active")
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Allocations Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/accommodation/allocations
router.post(
  "/accommodation/allocations",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { student_id, room_id, academic_year } = req.body;

    if (!student_id || !room_id || !academic_year) {
      return res.status(400).json({ message: "Student, room, and academic year are required" });
    }

    try {
      // 1. Verify student belongs to this school
      const { data: student } = await supabaseAdmin
        .from("profiles")
        .select("id, school_id, gender")
        .eq("id", student_id)
        .single();

      if (!student || student.school_id !== schoolId) {
        return res.status(403).json({ message: "Student not found or unauthorized" });
      }

      // 2. Verify room exists and check capacity
      const { data: room } = await supabaseAdmin
        .from("accommodation_rooms")
        .select("*, accommodation_blocks(school_id, gender_policy)")
        .eq("id", room_id)
        .single();

      if (!room || room.accommodation_blocks?.school_id !== schoolId) {
        return res.status(403).json({ message: "Room not found or unauthorized" });
      }

      // 3. Verify room gender policy aligns with student gender
      const roomGenderPolicy = room.accommodation_blocks.gender_policy;
      if (roomGenderPolicy !== 'Mixed' && roomGenderPolicy !== student.gender) {
        return res.status(400).json({ message: `Cannot allocate ${student.gender} student to a ${roomGenderPolicy} block.` });
      }

      // 4. Check occupied capacity
      const { count: currentOccupants } = await supabaseAdmin
        .from("accommodation_allocations")
        .select("id", { count: "exact", head: true })
        .eq("room_id", room_id)
        .eq("status", "Active");

      if ((currentOccupants || 0) >= room.capacity) {
        return res.status(400).json({ message: "Room is already at full capacity" });
      }

      // 5. Ensure student is marked as 'Boarder'
      await supabaseAdmin
        .from("profiles")
        .update({ boarding_type: "Boarder" })
        .eq("id", student_id);

      // 6. Create the allocation (upserting to deactivate previous active allocation in the same year)
      // First, vacate any active allocations for this student in this academic year
      await supabaseAdmin
        .from("accommodation_allocations")
        .update({ status: "Vacated", updated_at: new Date() })
        .eq("student_id", student_id)
        .eq("academic_year", academic_year)
        .eq("status", "Active");

      const { data, error } = await supabaseAdmin
        .from("accommodation_allocations")
        .insert({
          student_id,
          room_id,
          academic_year,
          status: "Active",
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Allocation Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/accommodation/allocations/:id (Vacate)
router.delete(
  "/accommodation/allocations/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      // Verify allocation belongs to school
      const { data: allocation } = await supabaseAdmin
        .from("accommodation_allocations")
        .select("*, accommodation_rooms(block_id, accommodation_blocks(school_id))")
        .eq("id", id)
        .single();

      if (!allocation || allocation.accommodation_rooms?.accommodation_blocks?.school_id !== schoolId) {
        return res.status(403).json({ message: "Unauthorized or allocation not found" });
      }

      // Deactivate allocation
      const { data, error } = await supabaseAdmin
        .from("accommodation_allocations")
        .update({ status: "Vacated", updated_at: new Date() })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Vacate Allocation Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/accommodation/applications
router.get(
  "/accommodation/applications",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("accommodation_applications")
        .select("*, student:profiles(id, full_name, gender, grade, boarding_type), preferred_block:accommodation_blocks(name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Applications Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/accommodation/applications/:id
router.put(
  "/accommodation/applications/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ message: "Status is required" });
    }

    try {
      const { data: application } = await supabaseAdmin
        .from("accommodation_applications")
        .select("school_id, student_id")
        .eq("id", id)
        .single();

      if (!application || application.school_id !== schoolId) {
        return res.status(403).json({ message: "Unauthorized or application not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("accommodation_applications")
        .update({ status, updated_at: new Date() })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;

      // If approved, verify that student's boarding_type is set to 'Boarder'
      if (status === 'Approved') {
        await supabaseAdmin
          .from("profiles")
          .update({ boarding_type: "Boarder" })
          .eq("id", application.student_id);
      }

      res.json(data);
    } catch (error: any) {
      console.error("Update Application Status Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/accommodation/stats
router.get(
  "/accommodation/stats",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      // 1. School settings for gender policies
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("boarding_status, gender_composition, name, province, district")
        .eq("id", schoolId)
        .single();

      // 2. Total Boarders from profiles
      const { data: boarders } = await supabaseAdmin
        .from("profiles")
        .select("id, gender")
        .eq("school_id", schoolId)
        .eq("role", "student")
        .eq("boarding_type", "Boarder");

      const totalBoarders = boarders?.length || 0;
      const maleBoarders = boarders?.filter(b => b.gender === 'Male').length || 0;
      const femaleBoarders = boarders?.filter(b => b.gender === 'Female').length || 0;

      // 3. Blocks & Rooms capacities
      const { data: blocks } = await supabaseAdmin
        .from("accommodation_blocks")
        .select("id, gender_policy")
        .eq("school_id", schoolId);

      const blockIds = blocks?.map(b => b.id) || [];

      let totalCapacity = 0;
      let maleCapacity = 0;
      let femaleCapacity = 0;

      let occupiedBeds = 0;
      let maleOccupied = 0;
      let femaleOccupied = 0;

      if (blockIds.length > 0) {
        const { data: rooms } = await supabaseAdmin
          .from("accommodation_rooms")
          .select("id, capacity, block_id, accommodation_blocks(gender_policy)")
          .in("block_id", blockIds);

        rooms?.forEach((r: any) => {
          totalCapacity += r.capacity;
          const policy = r.accommodation_blocks?.gender_policy;
          if (policy === 'Male') maleCapacity += r.capacity;
          else if (policy === 'Female') femaleCapacity += r.capacity;
          else {
            // Mixed block - divide equally or assign to policy
            maleCapacity += Math.ceil(r.capacity / 2);
            femaleCapacity += Math.floor(r.capacity / 2);
          }
        });

        // Occupied beds
        const roomIds = rooms?.map(r => r.id) || [];
        if (roomIds.length > 0) {
          const { data: allocations } = await supabaseAdmin
            .from("accommodation_allocations")
            .select("id, student:profiles(gender)")
            .in("room_id", roomIds)
            .eq("status", "Active");

          occupiedBeds = allocations?.length || 0;
          allocations?.forEach((a: any) => {
            if (a.student?.gender === 'Male') maleOccupied++;
            else if (a.student?.gender === 'Female') femaleOccupied++;
          });
        }
      }

      const vacantBeds = totalCapacity - occupiedBeds;
      const shortage = totalBoarders > totalCapacity ? totalBoarders - totalCapacity : 0;

      res.json({
        schoolName: school?.name || '',
        boardingStatus: school?.boarding_status ?? null,
        genderComposition: school?.gender_composition ?? null,
        totalBoarders,
        maleBoarders,
        femaleBoarders,
        totalCapacity,
        maleCapacity,
        femaleCapacity,
        occupiedBeds,
        maleOccupied,
        femaleOccupied,
        vacantBeds,
        vacantMale: Math.max(0, maleCapacity - maleOccupied),
        vacantFemale: Math.max(0, femaleCapacity - femaleOccupied),
        shortage,
        shortageSeverity: shortage > 10 ? 'Critical' : shortage > 0 ? 'Warning' : 'Stable'
      });
    } catch (error: any) {
      console.error("Get Accommodation Stats Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/accommodation/notify-shortage
router.post(
  "/accommodation/notify-shortage",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { totalBoarders, totalCapacity, shortage } = req.body;

    try {
      const { data: school } = await supabaseAdmin
        .from("schools")
        .select("name, district, province")
        .eq("id", schoolId)
        .single();

      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }

      // Find all government profiles
      const { data: govProfiles } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .or("role.eq.government,secondary_role.eq.government");

      if (govProfiles && govProfiles.length > 0) {
        const notifications = govProfiles.map(gp => ({
          user_id: gp.id,
          title: `Critical Accommodation Shortage at ${school.name}`,
          message: `School ${school.name} (${school.district}, ${school.province}) has reported a critical shortage of student accommodation. Total boarders: ${totalBoarders}, Bed Capacity: ${totalCapacity}. Shortage: ${shortage} beds.`,
          type: "alert"
        }));

        const { error } = await supabaseAdmin
          .from("notifications")
          .insert(notifications);

        if (error) throw error;
      }

      res.json({ success: true, message: "Critical shortage notification sent to the government portal." });
    } catch (error: any) {
      console.error("Notify Shortage Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/accommodation/students
router.get(
  "/accommodation/students",
  requireSchoolRole([...ADMIN_ROLES, "teacher"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, gender, grade, boarding_type")
        .eq("school_id", schoolId)
        .eq("role", "student")
        .order("full_name", { ascending: true });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Accommodation Students Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/leaves
// Fetch all leaves requested by teachers for the school
router.get(
  "/leaves",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("teacher_leaves")
        .select(`
          *,
          teacher:profiles!teacher_leaves_teacher_id_fkey(full_name, email, staff_number)
        `)
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Leaves Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/leaves/:id
// Approve or Reject a teacher's leave request
router.put(
  "/leaves/:id",
  requireSchoolRole(ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const adminId = profile.id;
    const { id } = req.params;
    const { status, admin_notes } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("teacher_leaves")
        .update({
          status,
          admin_notes,
          reviewed_by: adminId,
          reviewed_at: new Date().toISOString()
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json({ message: `Leave request status updated to ${status}`, data });
    } catch (error: any) {
      console.error("Update Leave Status Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

export const schoolAdminRouter = router;
