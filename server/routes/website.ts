import { Router, Request, Response } from "express";
import { supabaseAdmin } from "../lib/supabase.js";
import {
  buildSubjectTeacherMap,
  formatTeacherDisplayName,
} from "../lib/teacher-utils.js";
import { requireSchoolRole, getClassRankings } from "./school.js";
import { rateLimiter } from "../middleware/rateLimiter.js";

const router = Router();

// --- PUBLIC WEBSITE ENDPOINTS ---

// GET /api/school/public-website-content
router.get(
  "/public-website-content",
  rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }),
  async (req: Request, res: Response) => {
    const { schoolSlug } = req.query;

    if (!schoolSlug) {
      return res.status(400).json({ message: "schoolSlug is required" });
    }

    try {
      // First get school ID from slug
      const { data: school, error: schoolError } = await supabaseAdmin
        .from("schools")
        .select("id")
        .eq("slug", schoolSlug)
        .single();

      if (schoolError || !school) {
        return res.status(404).json({ message: "School not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("website_content")
        .select("*")
        .eq("school_id", school.id)
        .maybeSingle();

      if (error) throw error;
      res.json(data || {});
    } catch (error: any) {
      console.error("Get Public Website Content Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/public-blog-posts
router.get(
  "/public-blog-posts",
  rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }),
  async (req: Request, res: Response) => {
    const { schoolSlug } = req.query;

    if (!schoolSlug) {
      return res.status(400).json({ message: "schoolSlug is required" });
    }

    try {
      // First get school ID from slug
      const { data: school, error: schoolError } = await supabaseAdmin
        .from("schools")
        .select("id")
        .eq("slug", schoolSlug)
        .single();

      if (schoolError || !school) {
        return res.status(404).json({ message: "School not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("blog_posts")
        .select("*, profiles(full_name)")
        .eq("school_id", school.id)
        .eq("status", "Published")
        .order("published_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Public Blog Posts Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// --- WEBSITE CONTENT ENDPOINTS ---

// GET /api/school/website-content
router.get(
  "/website-content",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("website_content")
        .select("*")
        .eq("school_id", schoolId)
        .maybeSingle();

      if (error) throw error;
      res.json(data || {});
    } catch (error: any) {
      console.error("Get Website Content Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/website-content
router.put(
  "/website-content",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { 
      hero_title, hero_subtitle, hero_image_url, 
      about_text, contact_email, contact_phone, 
      address, facebook_url, twitter_url, 
      instagram_url, linkedin_url,
      admissions_open, admissions_title,
      admissions_text, apply_button_text,
      admission_form_fields, admission_required_documents
    } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("website_content")
        .upsert({
          school_id: schoolId,
          hero_title,
          hero_subtitle,
          hero_image_url,
          about_text,
          contact_email,
          contact_phone,
          address,
          facebook_url,
          twitter_url,
          instagram_url,
          linkedin_url,
          admissions_open,
          admissions_title,
          admissions_text,
          apply_button_text,
          admission_form_fields,
          admission_required_documents,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Website Content Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// --- BLOG POSTS ENDPOINTS ---

// GET /api/school/blog-posts
router.get(
  "/blog-posts",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("blog_posts")
        .select("*, profiles(full_name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Blog Posts Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/blog-posts
router.post(
  "/blog-posts",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { title, content, excerpt, cover_image_url, status } = req.body;

    if (!title || !content) {
      return res.status(400).json({ message: "Title and Content are required" });
    }

    try {
      // Generate slug from title
      const slug = title
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-");

      const { data, error } = await supabaseAdmin
        .from("blog_posts")
        .insert({
          school_id: schoolId,
          author_id: profile.id,
          title,
          slug,
          content,
          excerpt,
          cover_image_url,
          status: status || "Draft",
          published_at: status === "Published" ? new Date().toISOString() : null,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Blog Post Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/blog-posts/:id
router.put(
  "/blog-posts/:id",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { title, content, excerpt, cover_image_url, status } = req.body;

    try {
      const updateData: any = {
        title,
        content,
        excerpt,
        cover_image_url,
        status,
        updated_at: new Date().toISOString(),
      };

      if (status === "Published") {
        updateData.published_at = new Date().toISOString();
      }

      if (title) {
        updateData.slug = title
          .toLowerCase()
          .replace(/[^\w\s-]/g, "")
          .replace(/\s+/g, "-");
      }

      const { data, error } = await supabaseAdmin
        .from("blog_posts")
        .update(updateData)
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Blog Post Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/blog-posts/:id
router.delete(
  "/blog-posts/:id",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("blog_posts")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Blog post deleted successfully" });
    } catch (error: any) {
      console.error("Delete Blog Post Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// --- TENDER ENDPOINTS ---

// GET /api/school/public-tenders
router.get(
  "/public-tenders",
  rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }),
  async (req: Request, res: Response) => {
    const { schoolSlug } = req.query;

    if (!schoolSlug) {
      return res.status(400).json({ message: "schoolSlug is required" });
    }

    try {
      const { data: school, error: schoolError } = await supabaseAdmin
        .from("schools")
        .select("id")
        .eq("slug", schoolSlug)
        .single();

      if (schoolError || !school) {
        return res.status(404).json({ message: "School not found" });
      }

      const { data, error } = await supabaseAdmin
        .from("school_tenders")
        .select("*")
        .eq("school_id", school.id)
        .eq("status", "Open")
        .order("deadline", { ascending: true });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Public Tenders Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/tenders
router.get(
  "/tenders",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;

    try {
      const { data, error } = await supabaseAdmin
        .from("school_tenders")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      res.json(data || []);
    } catch (error: any) {
      console.error("Get Tenders Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// POST /api/school/tenders
router.post(
  "/tenders",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { title, description, category, deadline, contact_info, document_url, status } = req.body;

    if (!title || !description || !category || !deadline) {
      return res.status(400).json({ message: "Required fields missing" });
    }

    try {
      const { data, error } = await supabaseAdmin
        .from("school_tenders")
        .insert({
          school_id: schoolId,
          created_by: profile.id,
          title,
          description,
          category,
          deadline,
          contact_info,
          document_url,
          status: status || "Open"
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (error: any) {
      console.error("Create Tender Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// PUT /api/school/tenders/:id
router.put(
  "/tenders/:id",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;
    const { title, description, category, deadline, contact_info, document_url, status } = req.body;

    try {
      const { data, error } = await supabaseAdmin
        .from("school_tenders")
        .update({
          title,
          description,
          category,
          deadline,
          contact_info,
          document_url,
          status,
          updated_at: new Date().toISOString()
        })
        .eq("id", id)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (error) throw error;
      res.json(data);
    } catch (error: any) {
      console.error("Update Tender Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// DELETE /api/school/tenders/:id
router.delete(
  "/tenders/:id",
  requireSchoolRole(["school_admin", "content_manager"]),
  async (req: Request, res: Response) => {
    const profile = (req as any).profile;
    const schoolId = profile.school_id;
    const { id } = req.params;

    try {
      const { error } = await supabaseAdmin
        .from("school_tenders")
        .delete()
        .eq("id", id)
        .eq("school_id", schoolId);

      if (error) throw error;
      res.json({ message: "Tender deleted successfully" });
    } catch (error: any) {
      console.error("Delete Tender Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

// GET /api/school/public-verify-results
router.get(
  "/public-verify-results",
  rateLimiter({ windowMs: 15 * 60 * 1000, max: 20 }),
  async (req: Request, res: Response) => {
    const { studentNumber, term, academicYear, examType: requestedExamType } = req.query;

    if (!studentNumber || !term || !academicYear) {
      return res.status(400).json({ message: "Student Number, term, and academic year are required" });
    }

    try {
      // 1. Find profile by student number
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("student_number", studentNumber)
        .eq("role", "student")
        .limit(1);

      if (profileError || !profiles || profiles.length === 0) {
        return res.status(404).json({ message: "Student not found or invalid student number." });
      }

      const profile = profiles[0];
      const studentId = profile.id;
      const schoolId = profile.school_id;

      // 2. Fetch school details
      const { data: school, error: schoolError } = await supabaseAdmin
        .from("schools")
        .select("*")
        .eq("id", schoolId)
        .single();

      // 3. Fetch grading scale
      const { data: gradingScale } = await supabaseAdmin
        .from("grading_scales")
        .select("*")
        .eq("school_id", schoolId)
        .order("min_percentage", { ascending: false });

      // 4. Fetch grades for the student, term, and academic year
      const query = supabaseAdmin
        .from("student_grades")
        .select(`
          *,
          subjects(id, name, code, department)
        `)
        .eq("student_id", studentId)
        .eq("academic_year", academicYear)
        .eq("term", term);

      const { data: rawGrades, error: gradesError } = await query;

      if (gradesError) throw gradesError;

      // 5. Build Class name and subject teacher map (using enrollments)
      const { data: enrollment } = await supabaseAdmin
        .from("enrollments")
        .select("*, classes(id, name, class_teacher_id, class_teacher_name, teacher:class_teacher_id(full_name))")
        .eq("student_id", studentId)
        .eq("status", "Active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const classId = (enrollment?.classes as any)?.id || null;

      let subjectTeacherMap = new Map<string, string | null>();
      let classSubjects: any[] = [];
      if (classId) {
        const { data: classSubjectRows } = await supabaseAdmin
          .from("class_subjects")
          .select("subject_id, teacher_name, subjects(id, name, code, department), profiles(id, full_name)")
          .eq("class_id", classId);

        classSubjects = classSubjectRows || [];
        subjectTeacherMap = buildSubjectTeacherMap(classSubjects);
      }

      // Resolve the requested exam type the same way the report-card endpoint does.
      // When the portal does not specify one, prefer End of Term, otherwise use
      // whatever exam type the recorded standard grades carry.
      const requestedExam = typeof requestedExamType === "string" ? requestedExamType.trim() : "";
      let resolvedExamType = requestedExam;
      if (!resolvedExamType) {
        const standardExamTypes = (rawGrades || [])
          .filter((g: any) => !g.test_type || g.test_type === "none")
          .map((g: any) => g.exam_type)
          .filter((t: any) => t && !["Test 1", "Test 2", "Test 3"].includes(t));
        resolvedExamType = standardExamTypes.includes("End of Term")
          ? "End of Term"
          : (standardExamTypes[0] || "End of Term");
      }

      // Keep test rows alongside the selected exam type, mirroring the report-card
      // preview/print endpoint so test averages are computed from every test.
      const filteredGrades = (rawGrades || []).filter((g: any) => {
        if (!resolvedExamType) return true;
        if (g.exam_type === resolvedExamType) return true;
        if (g.test_type && g.test_type !== "" && g.test_type !== "none") return true;
        if (["Test 1", "Test 2", "Test 3"].includes(g.exam_type)) return true;
        if (g.exam_type === "Term") return true;
        return false;
      });

      // Deduplicate by subject + exam_type + test_type (same key as report-card),
      // keeping the most recently calculated duplicate.
      const gradesMap = new Map<string, any>();
      if (filteredGrades.length > 0) {
        const sortedGrades = [...filteredGrades].sort((a, b) => {
          const timeA = new Date(a.calculated_at || a.created_at).getTime();
          const timeB = new Date(b.calculated_at || b.created_at).getTime();
          return timeB - timeA;
        });

        for (const grade of sortedGrades) {
          const subId = grade.subject_id || grade.subjects?.id || grade.subjects?.code;
          if (!subId) continue;
          const key = `${subId}-${grade.exam_type}-${grade.test_type || ""}`;
          if (!gradesMap.has(key)) {
            gradesMap.set(key, grade);
          }
        }
      }

      const gradesBySubject = new Map<string, any[]>();
      for (const grade of gradesMap.values()) {
        const subId = grade.subject_id || grade.subjects?.id;
        if (!subId) continue;
        if (!gradesBySubject.has(subId)) {
          gradesBySubject.set(subId, []);
        }
        gradesBySubject.get(subId)!.push(grade);
      }

      // Merge all class subjects so the portal matches the report-card preview:
      // recorded subjects carry every test row and subjects without grades render
      // as placeholders rather than disappearing.
      const grades: any[] = [];
      const addGradeWithTeacher = (grade: any, teacherName: string | null) => {
        const resolvedTeacher = teacherName ?? subjectTeacherMap.get(grade.subject_id) ?? null;
        grades.push({
          ...grade,
          subjects: grade.subjects
            ? { ...grade.subjects, teacherName: resolvedTeacher }
            : grade.subjects,
        });
      };

      const processedSubjectIds = new Set<string>();
      for (const cs of classSubjects) {
        const subject = cs.subjects;
        if (!subject?.id) continue;
        processedSubjectIds.add(subject.id);
        const teacherName = subjectTeacherMap.get(subject.id) || null;
        const subjectGrades = gradesBySubject.get(subject.id) || [];
        if (subjectGrades.length > 0) {
          subjectGrades.forEach((g) => addGradeWithTeacher(g, teacherName));
        } else {
          grades.push({
            id: `missing-${subject.id}`,
            student_id: studentId,
            subject_id: subject.id,
            subjects: { ...subject, teacherName },
            percentage: null,
            grade: "ABSENT",
            remarks: "Not Recorded",
            term,
            exam_type: resolvedExamType,
            test_type: "",
            academic_year: academicYear,
          });
        }
      }

      // Preserve any recorded grades for subjects not present in class_subjects.
      for (const [subId, subjectGrades] of gradesBySubject.entries()) {
        if (!processedSubjectIds.has(subId)) {
          subjectGrades.forEach((g) => addGradeWithTeacher(g, null));
        }
      }

      // Resolve one final percentage per subject exactly like the report card.
      const schoolTestTypes = school?.test_types_enabled
        ? (Array.isArray(school?.test_types) && school.test_types.length > 0
            ? school.test_types
            : ["Test 1", "Test 2", "Test 3"])
        : [];
      const finalScoreMode = school?.final_score_mode === "latest" ? "latest" : "average";

      const resolveSubjectPercentage = (subjectGrades: any[]): number | null => {
        const getTestScore = (testType: string): number | null => {
          const match = subjectGrades.find(
            (g: any) =>
              (g.test_type === testType || g.exam_type === testType) &&
              g.percentage !== null &&
              g.percentage !== undefined &&
              g.percentage !== "",
          );
          return match ? Number(match.percentage) : null;
        };

        const examRow = subjectGrades.find((g: any) => {
          const hasTestType = g.test_type && g.test_type !== "" && g.test_type !== "none";
          if (hasTestType) return false;
          return g.exam_type === resolvedExamType || g.exam_type === "Term";
        });
        if (examRow && examRow.percentage !== null && examRow.percentage !== undefined && examRow.percentage !== "") {
          return Number(examRow.percentage);
        }

        if (schoolTestTypes.length > 0) {
          const scores = schoolTestTypes
            .map((tt: string) => getTestScore(tt))
            .filter((score: number | null) => score !== null) as number[];
          if (scores.length > 0) {
            return finalScoreMode === "latest"
              ? scores[scores.length - 1]
              : parseFloat((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1));
          }
        }

        const fallback = subjectGrades
          .map((g: any) =>
            g.percentage !== null && g.percentage !== undefined && g.percentage !== ""
              ? Number(g.percentage)
              : null,
          )
          .filter((v: number | null) => v !== null) as number[];
        if (fallback.length > 0) {
          return parseFloat((fallback.reduce((a, b) => a + b, 0) / fallback.length).toFixed(1));
        }
        return null;
      };

      const termResults = [];
      if (gradesMap.size > 0) {
        const subjectPercentages = Array.from(gradesBySubject.values())
          .map((subjectGrades) => resolveSubjectPercentage(subjectGrades))
          .filter((pct): pct is number => pct !== null);
        const avg = subjectPercentages.length > 0
          ? (subjectPercentages.reduce((sum, pct) => sum + pct, 0) / subjectPercentages.length).toFixed(1)
          : 0;

        termResults.push({
          term: term,
          academicYear: academicYear,
          average: avg,
          examType: resolvedExamType,
          grades: grades,
        });
      }

      // 6. Compute class rankings, average and published keys using the same logic
      // as the report-card endpoint so portal and print/preview agree.
      let position = 0;
      let totalStudents = 0;
      let classAverage = 0;
      let classGradesKeys: string[] = [];

      if (classId) {
        const rankingsData = await getClassRankings(
          classId,
          term as string,
          resolvedExamType,
          academicYear as string,
        );
        position = rankingsData.rankings[studentId] || 0;
        totalStudents = rankingsData.totalStudents;
        classAverage = rankingsData.classAverage;

        const { data: classEnrollments } = await supabaseAdmin
          .from("enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year", academicYear as string);

        const classStudentIds = classEnrollments?.map((e: any) => e.student_id) || [];
        if (classStudentIds.length > 0) {
          const { data: classGrades } = await supabaseAdmin
            .from("student_grades")
            .select("subject_id, exam_type, test_type")
            .in("student_id", classStudentIds)
            .eq("term", term as string)
            .eq("academic_year", academicYear as string)
            .not("percentage", "is", null);

          if (classGrades) {
            classGradesKeys = Array.from(
              new Set(
                classGrades.map(
                  (g: any) => `${g.subject_id}-${g.exam_type}-${g.test_type || ""}`,
                ),
              ),
            );
          }
        }
      }

      const normalizedStudent = {
        id: profile.id,
        firstName: profile.first_name || profile.firstName || profile.full_name?.split(' ')[0],
        lastName: profile.last_name || profile.lastName || profile.full_name?.split(' ').slice(1).join(' '),
        name: profile.full_name,
        studentNumber: profile.student_number || 'N/A',
        class: (enrollment?.classes as any)?.name || 'Unassigned',
        classTeacherName: formatTeacherDisplayName(
          (enrollment?.classes as any)?.class_teacher_name || (enrollment?.classes as any)?.teacher?.full_name,
        ),

        avatarUrl: profile.avatar_url || profile.avatarUrl,
        position,
        totalStudents,
        classAverage,
      };

      const response = {
        student: normalizedStudent,
        school: school,
        gradingScale: gradingScale || [],
        termResults: termResults,
        classGradesKeys,
        examType: resolvedExamType,
        assignedSubjects: []
      };

      res.json(response);
    } catch (error: any) {
      console.error("Public Verify Results Error:", error);
      res.status(500).json({ message: error.message });
    }
  }
);

export const websiteRouter = router;
