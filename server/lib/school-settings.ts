
import { supabaseAdmin } from './supabase.js';
import { inferDefaultFinalGrade } from '../../shared/final-grade.js';

// Helper to ensure settings exist (auto-set logic)
export async function ensureSchoolSettings(schoolId: string) {
  let { data: school, error } = await supabaseAdmin
    .from('schools')
    .select('*')
    .eq('id', schoolId)
    .single();

  if (error || !school) return null;

  let updated = false;
  const updates: any = {};

  let expectedYear = school.academic_year;
  let expectedTerm = school.current_term;

  // Check if Ministry Calendar auto-sync is enabled system-wide
  let syncEnabled = true;
  try {
    const { data: sysSetting } = await supabaseAdmin
      .from('system_settings')
      .select('value')
      .eq('key', 'gov_apply_ministry_calendar_to_school_terms')
      .maybeSingle();
    if (sysSetting && (sysSetting.value === 'false' || sysSetting.value === 'disabled')) {
      syncEnabled = false;
    }
  } catch (err) {
    // Default to true if setting query fails
  }

  if (syncEnabled) {
    try {
      const today = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Lusaka' }).split(' ')[0];
      let { data: termData, error: termError } = await supabaseAdmin
        .from('ministry_calendar')
        .select('*')
        .eq('type', 'Term')
        .lte('start_date', today)
        .order('start_date', { ascending: false })
        .limit(1);

      if (termError) throw termError;

      if (!termData || termData.length === 0) {
        const { data: fallbackTerm, error: fallbackError } = await supabaseAdmin
          .from('ministry_calendar')
          .select('*')
          .eq('type', 'Term')
          .order('start_date', { ascending: true })
          .limit(1);
        
        if (!fallbackError && fallbackTerm && fallbackTerm.length > 0) {
          termData = fallbackTerm;
        }
      }

      if (termData && termData.length > 0) {
        expectedYear = termData[0].year;
        expectedTerm = termData[0].name;
      }
    } catch (err) {
      console.error('Failed to sync school settings with ministry calendar:', err);
    }
  } else {
    try {
      const { data: activeYearSetting } = await supabaseAdmin
        .from('system_settings')
        .select('value')
        .eq('key', 'gov_active_academic_year')
        .maybeSingle();
      const { data: activeTermSetting } = await supabaseAdmin
        .from('system_settings')
        .select('value')
        .eq('key', 'gov_active_term')
        .maybeSingle();

      if (activeYearSetting?.value) {
        expectedYear = activeYearSetting.value;
      }
      if (activeTermSetting?.value) {
        expectedTerm = activeTermSetting.value;
      }
    } catch (err) {}
  }

  if (!expectedYear) {
    expectedYear = new Date().getFullYear().toString();
  }
  if (!expectedTerm) {
    expectedTerm = 'Term 1';
  }

  if (school.academic_year !== expectedYear) {
    updates.academic_year = expectedYear;
    updated = true;
  }

  if (school.current_term !== expectedTerm) {
    updates.current_term = expectedTerm;
    updated = true;
  }

  // Never overwrite an admin-configured list. Schools may add, remove or reorder
  // exam/test types, and the previous "exactly two defaults" check rewrote the
  // row on every request (silent config loss + continuous writes).
  if (!Array.isArray(school.exam_types) || school.exam_types.length === 0) {
    updates.exam_types = ['Mid Term', 'End of Term'];
    updated = true;
  }

  if (!Array.isArray(school.test_types)) {
    updates.test_types = ['Test 1', 'Test 2', 'Test 3'];
    updated = true;
  }

  if (school.test_types_enabled === undefined || school.test_types_enabled === null) {
    updates.test_types_enabled = true;
    updated = true;
  }

  if (school.simplified_assessment_mode === undefined || school.simplified_assessment_mode === null) {
    updates.simplified_assessment_mode = true;
    updated = true;
  }

  if (!school.final_grade) {
    try {
      const { data: classRows } = await supabaseAdmin
        .from('classes')
        .select('name, level')
        .eq('school_id', schoolId);
      updates.final_grade = inferDefaultFinalGrade(classRows || []);
      updated = true;
    } catch (err) {
      console.error('Failed to infer default final grade:', err);
    }
  }

  if (school.school_type == null) {
    updates.school_type = 'Secondary';
    updated = true;
  }

  // Empty arrays are a deliberate admin choice (no compulsory subjects) and must
  // be preserved; only seed the column when it has never been set.
  if (school.compulsory_subjects_secondary == null) {
    updates.compulsory_subjects_secondary = ['English'];
    updated = true;
  }

  if (school.compulsory_subjects_primary == null) {
    updates.compulsory_subjects_primary = ['Special Paper 1', 'Special Paper 2'];
    updated = true;
  }

  if (updated) {
    const { data: updatedSchool, error: updateError } = await supabaseAdmin
      .from('schools')
      .update(updates)
      .eq('id', schoolId)
      .select()
      .single();
    
    if (!updateError && updatedSchool) {
      return updatedSchool;
    }
  }

  return school;
}
