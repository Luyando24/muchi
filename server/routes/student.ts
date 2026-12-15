
import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireActiveLicense } from '../middleware/license.js';
import {
  buildSubjectTeacherMap,
  formatTeacherDisplayName,
} from '../lib/teacher-utils.js';

const router = Router();

// Middleware to verify Student Role
const requireStudent = async (req: Request, res: Response, next: any) => {
  const token = req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Unauthorized: No token provided' });
  }

  try {
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({ message: 'Unauthorized: Invalid token' });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('*, schools(name, id)')
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({ message: 'Forbidden: Profile not found' });
    }

    if (profile.role !== 'student') {
      return res.status(403).json({ message: 'Forbidden: Requires student role' });
    }

    (req as any).user = user;
    (req as any).profile = profile;

    // Check for active license
    await requireActiveLicense(req, res, next);
  } catch (error) {
    console.error('Auth Middleware Error:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

// GET /api/student/dashboard
// Returns overview stats
router.get('/dashboard', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;
  const schoolId = profile.school_id;

  try {
    // 1. Fetch Attendance
    const { data: attendance } = await supabaseAdmin
      .from('attendance')
      .select('status')
      .eq('student_id', studentId);

    let attendanceRate = 100;
    let daysPresent = 0;
    let daysAbsent = 0;

    if (attendance && attendance.length > 0) {
      daysPresent = attendance.filter(a => a.status === 'present').length;
      daysAbsent = attendance.filter(a => a.status === 'absent').length;
      attendanceRate = Math.round((daysPresent / attendance.length) * 100);
    }

    // 3. Pending Assignments
    const { data: assignments } = await supabaseAdmin
      .from('submissions')
      .select('status')
      .eq('student_id', studentId)
      .eq('status', 'pending');

    const pendingCount = assignments?.length || 0;

    // 4. Calculate Performance Status (Ethical alternative to Rank)
    let performanceStatus = 'N/A';
    let termAverage = 0;

    // Get student's current class
    const { data: enrollment } = await supabaseAdmin
      .from('enrollments')
      .select('class_id')
      .eq('student_id', studentId)
      .eq('status', 'Active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (enrollment) {
      // Get latest term/year for this student
      const { data: latestGrade } = await supabaseAdmin
        .from('student_grades')
        .select('academic_year, term')
        .eq('student_id', studentId)
        .order('academic_year', { ascending: false })
        .order('term', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestGrade) {
        // Get grades for THIS student only
        const { data: studentGrades } = await supabaseAdmin
          .from('student_grades')
          .select('percentage')
          .eq('student_id', studentId)
          .eq('academic_year', latestGrade.academic_year)
          .eq('term', latestGrade.term);

        if (studentGrades && studentGrades.length > 0) {
          const total = studentGrades.reduce((sum, g) => sum + (g.percentage || 0), 0);
          termAverage = Math.round(total / studentGrades.length);

          if (termAverage >= 75) performanceStatus = "Outstanding";
          else if (termAverage >= 65) performanceStatus = "Very Good";
          else if (termAverage >= 55) performanceStatus = "Good";
          else if (termAverage >= 45) performanceStatus = "Satisfactory";
          else performanceStatus = "Needs Improvement";
        }
      }
    }

    res.json({
      attendance: {
        overall: attendanceRate,
        present: daysPresent,
        absent: daysAbsent
      },
      pendingTasks: pendingCount,
      performance: performanceStatus,
      average: termAverage
    });

  } catch (error: any) {
    console.error('Dashboard Error:', error);
    res.status(500).json({ message: error.message });
  }
});

// GET /api/student/assignments
router.get('/assignments', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;

  try {
    // Get student's class
    const { data: enrollment } = await supabaseAdmin
      .from('enrollments')
      .select('class_id')
      .eq('student_id', studentId)
      .single();

    if (!enrollment) {
      return res.json([]); // No class = no assignments
    }

    // Get assignments for class
    const { data: assignments, error } = await supabaseAdmin
      .from('assignments')
      .select(`
        *,
        subjects(name)
      `)
      .eq('class_id', enrollment.class_id)
      .order('due_date', { ascending: true });

    if (error) throw error;

    // Get submissions for these assignments to check status
    const { data: submissions } = await supabaseAdmin
      .from('submissions')
      .select('assignment_id, status, grade')
      .eq('student_id', studentId);

    const submissionMap = new Map(submissions?.map(s => [s.assignment_id, s]));

    const result = assignments.map(a => ({
      id: a.id,
      title: a.title,
      subject: a.subjects?.name || 'General',
      dueDate: a.due_date,
      type: a.type,
      category: a.category,
      assignmentNumber: a.assignment_number,
      status: (submissionMap.get(a.id) as any)?.status || 'pending',
      grade: (submissionMap.get(a.id) as any)?.grade
    }));

    res.json(result);
  } catch (error: any) {
    console.error('Assignments Error:', error);
    res.status(500).json({ message: error.message });
  }
});

// GET /api/student/:id/portal-data
// Consolidated endpoint for student portal
router.get('/:id/portal-data', requireStudent, async (req: Request, res: Response) => {
  const { id } = req.params;
  const profile = (req as any).profile;

  // Security check: Ensure student is accessing their own data
  if (profile.id !== id) {
    return res.status(403).json({ message: 'Forbidden: You can only access your own data' });
  }

  const schoolId = profile.school_id;

  try {
    // 1. Fetch School Details & Settings
    const { data: school } = await supabaseAdmin
      .from('schools')
      .select('*')
      .eq('id', schoolId)
      .single();

    // 2. Fetch Student Class & Details
    const { data: enrollment } = await supabaseAdmin
      .from('enrollments')
      .select('class_id, classes(name, class_teacher_id, class_teacher_name, teacher:class_teacher_id(full_name))')
      .eq('student_id', id)
      .eq('status', 'Active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const className = enrollment?.classes?.name || 'Not Assigned';
    const classTeacherName = formatTeacherDisplayName(
      (enrollment?.classes as any)?.class_teacher_name || (enrollment?.classes as any)?.teacher?.full_name,
    );

    // 2b. Fetch Assigned Subjects (via class_subjects)
    let assignedSubjects: any[] = [];
    let subjectTeacherMap = new Map<string, string | null>();
    if (enrollment?.class_id) {
      const { data: classSubjects } = await supabaseAdmin
        .from('class_subjects')
        .select('subject_id, teacher_name, subjects(id, name, code, department), profiles(id, full_name)')
        .eq('class_id', enrollment.class_id);

      subjectTeacherMap = buildSubjectTeacherMap(classSubjects || []);
      
      assignedSubjects = classSubjects?.map(cs => ({
        id: cs.subjects?.id,
        name: cs.subjects?.name,
        code: cs.subjects?.code,
        department: cs.subjects?.department,
        teacherName: subjectTeacherMap.get(cs.subject_id) || null,
      })).filter(s => s.id) || [];
    }


    // 3. Fetch Grading Scale
    const { data: gradingScale } = await supabaseAdmin
      .from('grading_scales')
      .select('*')
      .eq('school_id', schoolId);

    // 4. Fetch Student Grades (All history)
    const { data: grades } = await supabaseAdmin
      .from('student_grades')
      .select(`
        *,
        subjects(id, name, code, department)
      `)
      .eq('student_id', id)
      .order('academic_year', { ascending: false })
      .order('term', { ascending: false });

    // 5. Group Grades by Term
    const resultsMap = new Map();

    if (grades) {
      grades.forEach((grade: any) => {
        const key = `${grade.academic_year}-T${grade.term}`;
        if (!resultsMap.has(key)) {
          resultsMap.set(key, {
            term: grade.term,
            academicYear: grade.academic_year,
            grades: []
          });
        }
        const teacherName = subjectTeacherMap.get(grade.subject_id) || null;
        resultsMap.get(key).grades.push({
          ...grade,
          subjects: grade.subjects
            ? { ...grade.subjects, teacherName }
            : grade.subjects,
        });
      });
    }

    // Calculate averages for each term
    const results = Array.from(resultsMap.values()).map(termResult => {
      const total = termResult.grades.reduce((sum: number, g: any) => sum + (g.percentage || 0), 0);
      const avg = termResult.grades.length > 0 ? (total / termResult.grades.length).toFixed(1) : 0;
      return {
        ...termResult,
        average: avg
      };
    });

    // 6. Fetch Attendance
    const { data: attendance } = await supabaseAdmin
      .from('attendance')
      .select('date, status, remarks')
      .eq('student_id', id)
      .order('date', { ascending: false });

    // Ensure profile data is normalized before sending
    // Database returns snake_case, frontend expects camelCase or snake_case
    // We'll provide both to be safe
    const normalizedStudent = {
      ...profile,
      firstName: profile.first_name || profile.firstName,
      lastName: profile.last_name || profile.lastName,
      studentNumber: profile.student_number || profile.studentNumber,
      avatarUrl: profile.avatar_url || profile.avatarUrl,
      class: className,
      classTeacherName,
    };

    res.json({
      student: normalizedStudent,
      school,
      gradingScale,
      results,
      attendance: attendance || [],
      assignedSubjects
    });

  } catch (error: any) {
    console.error('Portal Data Error:', error);
    res.status(500).json({ message: error.message });
  }
});


// POST /api/student/assignments/:id/submit
router.post('/assignments/:id/submit', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;
  const { id } = req.params;
  const { file_url, comments } = req.body;

  try {
    // Check if assignment exists and is for student's class
    // We can skip strict class check for now if we trust the ID, but better to check
    // For now, just upsert submission

    const { data, error } = await supabaseAdmin
      .from('submissions')
      .upsert({
        assignment_id: id,
        student_id: studentId,
        file_url,
        content: comments,
        submitted_at: new Date().toISOString(),
        status: 'submitted'
      })
      .select()
      .single();

    if (error) throw error;

    res.json(data);
  } catch (error: any) {
    console.error('Submission Error:', error);
    res.status(500).json({ message: error.message });
  }
});

// GET /api/student/grades
router.get('/grades', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;
  const schoolId = profile.school_id;

  try {
    // 1. Fetch School Details (for branding)
    const { data: school, error: schoolError } = await supabaseAdmin
      .from('schools')
      .select('*')
      .eq('id', schoolId)
      .single();

    if (schoolError) console.error('Error fetching school:', schoolError);

    // 2. Fetch Grading Scale
    const { data: gradingScale, error: scaleError } = await supabaseAdmin
      .from('grading_scales')
      .select('*')
      .eq('school_id', schoolId)
      .order('min_percentage', { ascending: false });

    if (scaleError) console.error('Error fetching grading scale:', scaleError);

    // 3. Fetch Student Class (Enrollment)
    const { data: enrollment, error: enrollmentError } = await supabaseAdmin
      .from('enrollments')
      .select('*, classes(name)')
      .eq('student_id', studentId)
      .eq('status', 'Active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (enrollmentError) console.error('Error fetching enrollment:', enrollmentError);

    // 4. Fetch Grades - only Published grades for student view
    const { data: rawGrades, error: gradesError } = await supabaseAdmin
      .from('student_grades')
      .select(`
        *,
        subjects(name, code, department)
      `)
      .eq('student_id', studentId)
      .eq('status', 'Published')
      .order('academic_year', { ascending: false })
      .order('term', { ascending: false });

    if (gradesError) throw gradesError;

    // Remove duplicates: key by (year, term, subject code) to handle multiple subject rows with same code
    const gradesMap = new Map<string, any>();
    if (rawGrades && rawGrades.length > 0) {
      const sortedGrades = [...rawGrades].sort((a, b) => {
        if (a.academic_year !== b.academic_year) return b.academic_year.localeCompare(a.academic_year);
        if (a.term !== b.term) return b.term.localeCompare(a.term);
        const timeA = new Date(a.calculated_at || a.created_at).getTime();
        const timeB = new Date(b.calculated_at || b.created_at).getTime();
        return timeB - timeA;  // newest first
      });

      for (const grade of sortedGrades) {
        // Key by year + term + subject + exam/test so separate tests for the
        // same subject are preserved and only true duplicates collapse.
        const subjectId = grade.subject_id || grade.subjects?.id || grade.subjects?.code;
        const key = `${grade.academic_year}-${grade.term}-${subjectId}-${grade.exam_type || ''}-${grade.test_type || ''}`;
        if (!gradesMap.has(key)) {
          gradesMap.set(key, grade);
        }
      }
    }
    const grades = Array.from(gradesMap.values());

    // Re-sort after deduplication so grouping works correctly
    grades.sort((a, b) => {
      if (a.academic_year !== b.academic_year) return b.academic_year.localeCompare(a.academic_year);
      return b.term.localeCompare(a.term);
    });

    // 5. Group by Term/Year
    const termResults: any[] = [];
    let currentGroup: any = null;

    // Since the query is sorted by year desc, term desc, we can just iterate and group
    for (const grade of grades) {
      if (!currentGroup || currentGroup.term !== grade.term || currentGroup.academicYear !== grade.academic_year) {
        if (currentGroup) {
          termResults.push(currentGroup);
        }
        currentGroup = {
          term: grade.term,
          academicYear: grade.academic_year,
          grades: []
        };
      }
      currentGroup.grades.push(grade);
    }
    if (currentGroup) {
      termResults.push(currentGroup);
    }

    // Construct final response
    const response = {
      student: {
        name: profile.full_name,
        studentNumber: profile.student_number || 'N/A',
        class: enrollment?.classes?.name || 'Unassigned'
      },
      school: school,
      gradingScale: gradingScale || [],
      termResults: termResults
    };

    res.json(response);
  } catch (error: any) {
    console.error('Grades Error:', error);
    res.status(500).json({ message: error.message });
  }
});

// GET /api/student/subjects
router.get('/subjects', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;

  try {
    // 1. Try to fetch from student_subjects junction table
    const { data: studentSubjects, error: ssError } = await supabaseAdmin
      .from('student_subjects')
      .select('subject_id, subjects(id, name, code, department)')
      .eq('student_id', studentId);

    if (ssError) {
      // If table doesn't exist (42P01) or other error, fallback to class subjects
      if (ssError.code !== '42P01') console.warn('Error fetching student_subjects:', ssError);
      throw new Error('Fallback to class subjects');
    }

    if (studentSubjects && studentSubjects.length > 0) {
      const subjects = studentSubjects.map((ss: any) => ({
        id: ss.subjects?.id,
        name: ss.subjects?.name,
        code: ss.subjects?.code,
        department: ss.subjects?.department
      })).filter((s: any) => s.id); // Filter out nulls
      return res.json(subjects);
    }

    // 2. Fallback: If no student-specific subjects found, try class subjects
    throw new Error('No student subjects found, trying class subjects');

  } catch (fallback) {
    // Fallback logic: Get class -> class_subjects
    try {
      const { data: enrollment } = await supabaseAdmin
        .from('enrollments')
        .select('class_id')
        .eq('student_id', studentId)
        .eq('status', 'Active')
        .maybeSingle();

      if (!enrollment || !enrollment.class_id) {
        return res.json([]); // No class, no subjects
      }

      const { data: classSubjects, error: csError } = await supabaseAdmin
        .from('class_subjects')
        .select('subject_id, subjects(id, name, code, department)')
        .eq('class_id', enrollment.class_id);

      if (csError) throw csError;

      const subjects = classSubjects.map((cs: any) => ({
        id: cs.subjects?.id,
        name: cs.subjects?.name,
        code: cs.subjects?.code,
        department: cs.subjects?.department
      })).filter((s: any) => s.id);

      res.json(subjects);
    } catch (error: any) {
      console.error('Get Student Subjects Error:', error);
      res.status(500).json({ message: error.message });
    }
  }
});

// GET /api/student/attendance
router.get('/attendance', requireStudent, async (req: Request, res: Response) => {
  const profile = (req as any).profile;
  const studentId = profile.id;

  try {
    const { data: attendance, error } = await supabaseAdmin
      .from('attendance')
      .select('*')
      .eq('student_id', studentId)
      .order('date', { ascending: false });

    if (error) throw error;

    // Calculate stats
    const total = attendance.length;
    const present = attendance.filter(a => a.status === 'present').length;
    const absent = attendance.filter(a => a.status === 'absent').length;
    const late = attendance.filter(a => a.status === 'late').length;

    // Calculate this month's stats
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const thisMonthRecords = attendance.filter(a => {
      const recordDate = new Date(a.date);
      return recordDate.getMonth() === currentMonth && recordDate.getFullYear() === currentYear;
    });

    const thisMonthTotal = thisMonthRecords.length;
    const thisMonthPresent = thisMonthRecords.filter(a => a.status === 'present').length;
    const thisMonthPercentage = thisMonthTotal > 0 ? Math.round((thisMonthPresent / thisMonthTotal) * 100) : 100;

    res.json({
      records: attendance,
      stats: {
        total,
        present,
        absent,
        late,
        percentage: total > 0 ? Math.round((present / total) * 100) : 100,
        thisMonthPercentage
      }
    });
  } catch (error: any) {
    console.error('Attendance Error:', error);
    res.status(500).json({ message: error.message });
  }
});

export const studentRouter = router;
