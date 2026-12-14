
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from "@/lib/utils";
import { filterScalesForSection } from '@shared/gradingScale';

interface JuniorReportCardProps {
  data: {
    student: any;
    grades: any[];
    gradingScale: any[];
    school: any;
  };
  term?: string;
  examType?: string;
  academicYear?: string;
  className?: string;
  selectedTestType?: string;
  visibleTestTypes?: string[];
}

export const JuniorReportCard: React.FC<JuniorReportCardProps> = ({
  data,
  term = 'Term 1',
  examType = 'Term',
  academicYear = new Date().getFullYear().toString(),
  className = '',
  selectedTestType,
  visibleTestTypes,
}) => {
  const { student, grades, school } = data;

  const schoolTestTypes = school?.test_types_enabled
    ? (school?.test_types && school.test_types.length > 0 ? school.test_types : ['Test 1', 'Test 2', 'Test 3'])
    : [];
  const finalScoreMode = school?.final_score_mode === 'latest' ? 'latest' : 'average';

  const effectiveTestType = (selectedTestType && selectedTestType !== 'all')
    ? selectedTestType
    : (['Test 1', 'Test 2', 'Test 3'].includes(examType)
        ? examType
        : (schoolTestTypes.includes(examType) ? examType : 'all'));

  const isSingleTest = effectiveTestType !== 'all';

  // Group grades by subject
  const subjectGrades = grades.reduce((acc: any, curr: any) => {
    const subjectName = curr.subjects?.name || curr.subjectName || "Unknown";
    if (!acc[subjectName]) {
      acc[subjectName] = {
        name: subjectName,
        test1: '-',
        test2: '-',
        test3: '-',
        tests: {} as Record<string, any>,
        avMarks: '-',
        marksScored: '-',
        outOf: '100',
        colour: '-',
        percentage: null,
        teacherName: curr.subjects?.teacherName || null
      };
    }

    const sub = acc[subjectName];
    const type = curr.exam_type || curr.examType;
    const tType = curr.test_type || curr.testType || '';
    const score = (curr.percentage !== null && curr.percentage !== undefined && curr.percentage !== '') ? Number(curr.percentage) : null;

    if (tType && score !== null) sub.tests[tType] = score;
    if (type && score !== null) sub.tests[type] = score;

    if (tType === 'Test 1' || type === 'Test 1') sub.test1 = score;
    else if (tType === 'Test 2' || type === 'Test 2') sub.test2 = score;
    else if (tType === 'Test 3' || type === 'Test 3') sub.test3 = score;
    else if (type === 'End of Term' || type === 'Final Exam' || type === 'Term') {
      sub.mainExam = score;
    }

    return acc;
  }, {});

  const subjectsList = Object.values(subjectGrades).map((sub: any) => {
    if (isSingleTest) {
      let singleScore = sub.tests[effectiveTestType];
      if (singleScore === undefined || singleScore === null) {
        const lower = effectiveTestType.trim().toLowerCase();
        for (const [k, v] of Object.entries(sub.tests || {})) {
          if (k.trim().toLowerCase() === lower && v !== null && v !== undefined) {
            singleScore = v;
            break;
          }
        }
      }
      if (singleScore === undefined || singleScore === null) {
        singleScore = effectiveTestType === 'Test 1' ? sub.test1 :
          effectiveTestType === 'Test 2' ? sub.test2 :
          effectiveTestType === 'Test 3' ? sub.test3 : null;
      }
      const numeric = singleScore !== '-' && singleScore !== null && singleScore !== undefined ? Number(singleScore) : null;
      return {
        ...sub,
        percentage: numeric,
        marksScored: numeric !== null ? numeric : '-',
        avMarks: numeric !== null ? numeric : '-',
      };
    }

    // Combined / All tests mode
    const hasVisibleFilter = visibleTestTypes && visibleTestTypes.length > 0;
    const testList = ['Test 1', 'Test 2', 'Test 3'].filter(t => !hasVisibleFilter || visibleTestTypes.includes(t));
    const testValues = testList.map(t => {
      if (t === 'Test 1') return sub.test1;
      if (t === 'Test 2') return sub.test2;
      if (t === 'Test 3') return sub.test3;
      return sub.tests[t];
    }).filter(v => v !== '-' && v !== null && v !== undefined);

    let finalPct: number | null = null;
    if (finalScoreMode === 'latest' && testValues.length > 0) {
      finalPct = Number(testValues[testValues.length - 1]);
    } else if (sub.mainExam !== undefined && sub.mainExam !== null) {
      finalPct = Number(sub.mainExam);
    } else if (testValues.length > 0) {
      const avg = testValues.reduce((a: any, b: any) => Number(a) + Number(b), 0) / testValues.length;
      finalPct = Math.round(avg);
    }

    return {
      ...sub,
      percentage: finalPct,
      marksScored: finalPct !== null ? finalPct : '-',
      avMarks: finalPct !== null ? finalPct : '-',
    };
  });

  // Helper to get color label and matching scale
  const getScaleInfo = (percentage: any) => {
    const p = parseFloat(percentage);
    if (isNaN(p)) return { label: '-', description: '' };
    
    // Priority 1: Use provided grading scales from DB
    if (data.gradingScale && data.gradingScale.length > 0) {
      const filteredScales = filterScalesForSection(data.gradingScale, 'lower_primary');
      const match = filteredScales.find(s => p >= s.min_percentage && p <= s.max_percentage);
      if (match) {
        // Map common labels to color standard if they match or use the grade name
        const grade = match.grade.toUpperCase();
        let label = grade;
        if (grade.includes('RED')) label = 'RED';
        else if (grade.includes('ORANGE')) label = 'ORANGE';
        else if (grade.includes('YELLOW')) label = 'YELLOW';
        else if (grade.includes('BLUE')) label = 'BLUE';
        
        return { label, description: match.description || '' };
      }
    }

    // Priority 2: Fallback to standard Zambia G1-4 categories
    if (p >= 75) return { label: 'RED', description: 'Excellent' };
    if (p >= 60) return { label: 'ORANGE', description: 'Very Good' };
    if (p >= 50) return { label: 'YELLOW', description: 'Good' };
    return { label: 'BLUE', description: 'Average Below' };
  };

  const getPerformanceColor = (label: string) => {
    const l = label.toUpperCase();
    if (l.includes('RED')) return 'bg-red-500 text-white';
    if (l.includes('ORANGE')) return 'bg-orange-500 text-white';
    if (l.includes('YELLOW')) return 'bg-yellow-400 text-black';
    if (l.includes('BLUE')) return 'bg-blue-500 text-white';
    return 'bg-slate-100 text-slate-600';
  };

  const showTest1 = !isSingleTest && (!visibleTestTypes || visibleTestTypes.length === 0 || visibleTestTypes.includes('Test 1'));
  const showTest2 = !isSingleTest && (!visibleTestTypes || visibleTestTypes.length === 0 || visibleTestTypes.includes('Test 2'));
  const showTest3 = !isSingleTest && (!visibleTestTypes || visibleTestTypes.length === 0 || visibleTestTypes.includes('Test 3'));
  const totalCols = (isSingleTest ? 6 : 5 + (showTest1 ? 1 : 0) + (showTest2 ? 1 : 0) + (showTest3 ? 1 : 0)) + (school?.show_teacher_on_report_card ? 1 : 0);

  return (
    <div className={cn("max-w-4xl mx-auto p-8 bg-white shadow-lg border border-slate-200 print:shadow-none print:border-none print:p-0", className)}>
      {/* Header */}
      <div className="flex justify-between items-start mb-8 border-b-2 border-black pb-4">
        <div className="flex gap-4">
          {school?.logo_url && (
            <img src={school.logo_url} alt="Logo" className="h-20 w-20 object-contain" />
          )}
          <div>
            <h1 className="text-2xl font-bold text-black uppercase">{school?.name}</h1>
            <p className="text-sm text-slate-600">{school?.address}</p>
            <p className="text-sm text-slate-600">{school?.phone} | {school?.email}</p>
          </div>
        </div>
        <div className="text-right">
          <div className="inline-block border-2 border-black p-2 bg-slate-50">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Progress Report</p>
            <h2 className="text-xl font-black">GRADES 1 - 4</h2>
          </div>
        </div>
      </div>

      {/* Student Info Grid */}
      <div className="grid grid-cols-2 gap-y-4 mb-8 text-sm">
        <div className="flex border-b border-dotted border-black pb-1 mr-4">
          <span className="font-bold mr-2 uppercase w-32">Grade:</span>
          <span className="flex-1">{student.className || student.grade || student.class || student.gradeName}</span>
        </div>
        <div className="flex border-b border-dotted border-black pb-1">
          <span className="font-bold mr-2 uppercase w-20">Term:</span>
          <span className="flex-1">{isSingleTest ? `${term} - ${effectiveTestType}` : (grades[0]?.term || term || 'ONE')}</span>
        </div>
        <div className="flex border-b border-dotted border-black pb-1 mr-4">
          <span className="font-bold mr-2 uppercase w-32">Year:</span>
          <span className="flex-1">{academicYear || grades[0]?.academic_year || new Date().getFullYear()}</span>
        </div>
        <div className="flex border-b border-dotted border-black pb-1">
          <span className="font-bold mr-2 uppercase w-20">Name:</span>
          <span className="flex-1 font-bold">{student.full_name || student.name}</span>
        </div>
        {school?.show_teacher_on_report_card && student.classTeacherName && (
          <div className="flex border-b border-dotted border-black pb-1 mr-4">
            <span className="font-bold mr-2 uppercase w-32">Teacher:</span>
            <span className="flex-1 font-bold">{student.classTeacherName}</span>
          </div>
        )}
      </div>

      {/* Results Table */}
      <div className="mb-8 overflow-hidden border-2 border-black">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-slate-100 border-b-2 border-black">
              <th className="border-r border-black p-2 text-left text-xs font-black uppercase w-8">#</th>
              <th className="border-r border-black p-2 text-left text-xs font-black uppercase">Subject</th>
              {isSingleTest ? (
                <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-24">{effectiveTestType} %</th>
              ) : (
                <>
                  {showTest1 && <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16">Test 1</th>}
                  {showTest2 && <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16">Test 2</th>}
                  {showTest3 && <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16">Test 3</th>}
                  <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16">AV Marks</th>
                </>
              )}
              <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16 whitespace-pre-wrap">Marks Scored</th>
              <th className="border-r border-black p-2 text-center text-xs font-black uppercase w-16">Out Of</th>
              <th className={cn("text-center text-xs font-black uppercase w-20", school?.show_teacher_on_report_card ? "border-r border-black p-2" : "p-2")}>Colour</th>
              {school?.show_teacher_on_report_card && (
                <th className="p-2 text-center text-xs font-black uppercase w-28">Teacher</th>
              )}
            </tr>
          </thead>
          <tbody>
            {subjectsList.map((subject: any, idx) => {
              const scaleInfo = getScaleInfo(subject.percentage);
              return (
                <tr key={idx} className="border-b border-black last:border-0 hover:bg-slate-50 transition-colors">
                  <td className="border-r border-black p-2 text-center text-xs font-bold">{idx + 1}</td>
                  <td className="border-r border-black p-2 text-xs font-bold uppercase">
                    <div className="flex flex-row items-baseline gap-1.5 flex-wrap">
                      <span>{subject.name}</span>
                    </div>
                  </td>
                  {isSingleTest ? (
                    <td className="border-r border-black p-2 text-center text-sm font-bold">
                      {subject.percentage !== null ? `${subject.percentage}%` : '-'}
                    </td>
                  ) : (
                    <>
                      {showTest1 && <td className="border-r border-black p-2 text-center text-sm">{subject.test1 ?? '-'}</td>}
                      {showTest2 && <td className="border-r border-black p-2 text-center text-sm">{subject.test2 ?? '-'}</td>}
                      {showTest3 && <td className="border-r border-black p-2 text-center text-sm">{subject.test3 ?? '-'}</td>}
                      <td className="border-r border-black p-2 text-center text-sm">{subject.avMarks ?? '-'}</td>
                    </>
                  )}
                  <td className="border-r border-black p-2 text-center text-sm font-bold">{subject.marksScored ?? '-'}</td>
                  <td className="border-r border-black p-2 text-center text-sm">{subject.outOf || '100'}</td>
                  <td className={cn(
                    "text-center text-[10px] font-black tracking-tight",
                    school?.show_teacher_on_report_card ? "border-r border-black p-2" : "p-2",
                    getPerformanceColor(scaleInfo.label)
                  )}>
                    {scaleInfo.label}
                  </td>
                  {school?.show_teacher_on_report_card && (
                    <td className="p-2 text-center text-xs font-semibold capitalize italic">
                      {subject.teacherName || '-'}
                    </td>
                  )}
                </tr>
              );
            })}
            {subjectsList.length === 0 && (
              <tr>
                <td colSpan={totalCols} className="p-12 text-center text-slate-400 italic">No academic data found for this term.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Grading Key */}
      <div className="mb-8 grid grid-cols-4 gap-2">
        <div className="border border-black p-2 flex items-center justify-between">
          <span className="text-[10px] font-bold">RED: EXCELLENT (75-100%)</span>
          <div className="w-3 h-3 bg-red-500 border border-black"></div>
        </div>
        <div className="border border-black p-2 flex items-center justify-between">
          <span className="text-[10px] font-bold">ORANGE: VERY GOOD (60-74%)</span>
          <div className="w-3 h-3 bg-orange-500 border border-black"></div>
        </div>
        <div className="border border-black p-2 flex items-center justify-between">
          <span className="text-[10px] font-bold">YELLOW: GOOD (50-59%)</span>
          <div className="w-3 h-3 bg-yellow-400 border border-black"></div>
        </div>
        <div className="border border-black p-2 flex items-center justify-between">
          <span className="text-[10px] font-bold">BLUE: AVERAGE (BELOW 50%)</span>
          <div className="w-3 h-3 bg-blue-500 border border-black"></div>
        </div>
      </div>

      {/* Comments Section */}
      <div className="space-y-6">
        <div>
          <p className="text-xs font-black uppercase mb-1 flex items-center gap-2">
            <span className="bg-black text-white px-1 py-0.5">01</span> Class Teacher's Comments
          </p>
          <div className="border-b-2 border-black min-h-[40px] italic text-sm pt-2">
            {student.teacher_comment || "Good results, keep it up."}
          </div>
        </div>
        <div>
          <p className="text-xs font-black uppercase mb-1 flex items-center gap-2">
            <span className="bg-black text-white px-1 py-0.5">02</span> Head Teacher's Comments
          </p>
          <div className="border-b-2 border-black min-h-[40px] italic text-sm pt-2">
            {student.head_teacher_comment || "Great work display."}
          </div>
        </div>
        <div>
          <p className="text-xs font-black uppercase mb-1 flex items-center gap-2">
            <span className="bg-black text-white px-1 py-0.5">03</span> Support Plan
          </p>
          <div className="border-b-2 border-black min-h-[40px] italic text-sm pt-2">
            {student.support_plan || "Continue working hard in all subjects."}
          </div>
        </div>
      </div>

      {/* Footer / Signatures */}
      <div className="mt-12 pt-8 flex justify-between items-center text-xs font-bold border-t border-slate-200">
        <div className="text-center w-48">
          <div className="border-b border-black mb-1 h-8"></div>
          <p>CLASS TEACHER SIGN</p>
        </div>
        <div className="text-center w-48">
          <div className="border-b border-black mb-1 h-8 flex items-end justify-center">
            {school?.signature_url && <img src={school.signature_url} className="h-10" alt="Sign" />}
          </div>
          <p>HEAD TEACHER SIGN</p>
        </div>
        <div className="text-center w-48">
          <div className="border-b border-black mb-1 h-8 flex items-end justify-center">
             {school?.seal_url && <img src={school.seal_url} className="h-12" alt="Seal" />}
          </div>
          <p>SCHOOL STAMP</p>
        </div>
      </div>
    </div>
  );
};
