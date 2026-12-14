import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import * as XLSX from 'xlsx';
import { Upload, FileSpreadsheet, CheckCircle2, Loader2, Download, AlertCircle, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { standardizeSubjectName, standardizeClassName, standardizeDepartmentName } from '@shared/name-standardization';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ImportedDepartment {
  name: string;
}

interface ImportedSubject {
  name: string;
  code: string;
  department: string;
}

interface ImportedClass {
  name: string;
  level: string;
  room: string;
  capacity: string;
}

interface ImportResult {
  importedCount: number;
  skippedCount: number;
  errors: { row: number; name: string; message: string }[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function findValue(row: any, keys: string[]): string {
  const key = Object.keys(row).find(k =>
    keys.some(pk => k.toLowerCase().trim() === pk.toLowerCase().trim())
  );
  return key ? String(row[key] ?? '') : '';
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const primaryButton = "h-9 bg-[color:var(--sa-accent)] px-4 font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineButton = "border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const tableHead = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const tableCell = "px-4 py-2.5";

// ─── Result Banner ─────────────────────────────────────────────────────────────

function ResultBanner({ result }: { result: ImportResult | null }) {
  if (!result) return null;
  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-start gap-2.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
        <div>
          <p className="text-sm font-medium text-[color:var(--sa-text)]">Import complete</p>
          <p className="mt-0.5 text-sm tabular-nums text-[color:var(--sa-text-2)]">
            {result.importedCount} imported · {result.skippedCount} skipped (already existed)
          </p>
        </div>
      </div>

      {result.errors.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-3">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-negative)]" strokeWidth={1.5} />
          <div>
            <p className="text-sm font-medium text-[color:var(--sa-text)]">{result.errors.length} rows failed</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[color:var(--sa-text-2)]">
              {result.errors.map((e, i) => (
                <li key={i}>Row {e.row} "{e.name}": {e.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Generic Upload Box ───────────────────────────────────────────────────────

function UploadBox({ id, file, onFileChange }: { id: string; file: File | null; onFileChange: (f: File) => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-6">
      <FileSpreadsheet className="mb-3 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
      <p className="text-sm font-medium text-[color:var(--sa-text)]">Select an Excel file</p>
      <p className="mt-1 text-xs text-[color:var(--sa-text-3)]">Excel files (.xlsx, .xls)</p>
      <Input
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        id={id}
        onChange={e => { const f = e.target.files?.[0]; if (f) onFileChange(f); }}
      />
      <Button variant="outline" size="sm" className={`mt-4 h-8 text-xs ${outlineButton}`} onClick={() => document.getElementById(id)?.click()}>
        Select file
      </Button>
      {file && (
        <div className="mt-3 flex items-center gap-1.5 text-xs text-[color:var(--sa-positive)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} /> {file.name}
        </div>
      )}
    </div>
  );
}

// ─── Departments Panel ────────────────────────────────────────────────────────

function DepartmentsPanel({ onSuccess }: { onSuccess: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportedDepartment[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const { toast } = useToast();

  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { 'Department Name': 'Science' },
      { 'Department Name': 'Mathematics' },
      { 'Department Name': 'Languages' },
      { 'Department Name': 'Humanities' },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Departments');
    XLSX.writeFile(wb, 'Departments_Import_Template.xlsx');
  };

  const parse = (f: File) => {
    setFile(f);
    setResult(null);
    const reader = new FileReader();
    reader.onload = e => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const wb = XLSX.read(data, { type: 'array' });
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      setPreview(
        rows
          .map(r => ({ name: standardizeDepartmentName(findValue(r, ['Department Name', 'Name', 'Department'])) }))
          .filter(d => d.name)
      );
    };
    reader.readAsArrayBuffer(f);
  };

  const upload = async () => {
    if (!preview.length) return;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');
      const json = await syncFetch('/api/school/departments/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({ departments: preview }),
      });

      if (json.offline) {
        toast({ title: 'Offline Mode', description: 'Departments batch queued for sync.' });
      } else {
        toast({ title: 'Import Done', description: `${json.importedCount} departments imported.` });
      }
      setResult(json);
      if (json.importedCount > 0 || json.offline) onSuccess();
      setPreview([]);
      setFile(null);
    } catch (err: any) {
      toast({ title: 'Import Failed', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={downloadTemplate} className={`h-8 text-xs ${outlineButton}`}>
          <Download className="mr-2 h-4 w-4" strokeWidth={1.5} /> Template
        </Button>
      </div>
      <UploadBox id="dept-upload" file={file} onFileChange={parse} />

      {preview.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">Preview — {preview.length} department{preview.length !== 1 ? 's' : ''}</span>
            <Button size="sm" onClick={upload} disabled={loading} className={`h-8 text-xs ${primaryButton}`}>
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />Importing...</> : <><Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />Import</>}
            </Button>
          </div>
          <div className={`max-h-64 overflow-auto ${quietCard}`}>
            <Table>
              <TableHeader className="bg-[color:var(--sa-card)]"><TableRow className="border-[color:var(--sa-hairline)]"><TableHead className={tableHead}>Department name</TableHead></TableRow></TableHeader>
              <TableBody>
                {preview.map((d, i) => (
                  <TableRow key={i} className="border-[color:var(--sa-hairline)]"><TableCell className={`${tableCell} text-sm font-medium text-[color:var(--sa-text)]`}>{d.name}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <ResultBanner result={result} />
    </div>
  );
}

// ─── Subjects Panel ───────────────────────────────────────────────────────────

function SubjectsPanel({ onSuccess }: { onSuccess: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportedSubject[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const { toast } = useToast();

  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { 'Subject Name': 'Mathematics', 'Code': 'MAT101', 'Department': 'Mathematics' },
      { 'Subject Name': 'Biology', 'Code': 'BIO101', 'Department': 'Science' },
      { 'Subject Name': 'English Language', 'Code': 'ENG101', 'Department': 'Languages' },
      { 'Subject Name': 'History', 'Code': 'HIS101', 'Department': 'Humanities' },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Subjects');
    XLSX.writeFile(wb, 'Subjects_Import_Template.xlsx');
  };

  const parse = (f: File) => {
    setFile(f);
    setResult(null);
    const reader = new FileReader();
    reader.onload = e => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const wb = XLSX.read(data, { type: 'array' });
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      setPreview(
        rows
          .map(r => ({
            name: standardizeSubjectName(findValue(r, ['Subject Name', 'Name', 'Subject'])),
            code: findValue(r, ['Code', 'Subject Code']),
            department: standardizeDepartmentName(findValue(r, ['Department', 'Dept', 'Faculty'])),
          }))
          .filter(s => s.name)
      );
    };
    reader.readAsArrayBuffer(f);
  };

  const upload = async () => {
    if (!preview.length) return;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');
      const json = await syncFetch('/api/school/subjects/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({ subjects: preview }),
      });

      if (json.offline) {
        toast({ title: 'Offline Mode', description: 'Subjects batch queued for sync.' });
      } else {
        toast({ title: 'Import Done', description: `${json.importedCount} subjects imported.` });
      }
      setResult(json);
      if (json.importedCount > 0 || json.offline) onSuccess();
      setPreview([]);
      setFile(null);
    } catch (err: any) {
      toast({ title: 'Import Failed', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={downloadTemplate} className={`h-8 text-xs ${outlineButton}`}>
          <Download className="mr-2 h-4 w-4" strokeWidth={1.5} /> Template
        </Button>
      </div>
      <UploadBox id="subj-upload" file={file} onFileChange={parse} />

      {preview.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">Preview — {preview.length} subject{preview.length !== 1 ? 's' : ''}</span>
            <Button size="sm" onClick={upload} disabled={loading} className={`h-8 text-xs ${primaryButton}`}>
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />Importing...</> : <><Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />Import</>}
            </Button>
          </div>
          <div className={`max-h-64 overflow-auto ${quietCard}`}>
            <Table>
              <TableHeader className="bg-[color:var(--sa-card)]">
                <TableRow className="border-[color:var(--sa-hairline)]">
                  <TableHead className={tableHead}>Subject name</TableHead>
                  <TableHead className={tableHead}>Code</TableHead>
                  <TableHead className={tableHead}>Department</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.map((s, i) => (
                  <TableRow key={i} className="border-[color:var(--sa-hairline)]">
                    <TableCell className={`${tableCell} text-sm font-medium text-[color:var(--sa-text)]`}>{s.name}</TableCell>
                    <TableCell className={`${tableCell} text-sm tabular-nums text-[color:var(--sa-text-2)]`}>{s.code || <span className="text-xs text-[color:var(--sa-text-3)]">—</span>}</TableCell>
                    <TableCell className={`${tableCell} text-sm text-[color:var(--sa-text-2)]`}>{s.department || <span className="text-xs text-[color:var(--sa-text-3)]">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <ResultBanner result={result} />
    </div>
  );
}

// ─── Classes Panel ────────────────────────────────────────────────────────────

function ClassesPanel({ onSuccess }: { onSuccess: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportedClass[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const { toast } = useToast();

  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { 'Class Name': 'Grade 8A', 'Level': '8', 'Room': '101', 'Capacity': 40 },
      { 'Class Name': 'Grade 8B', 'Level': '8', 'Room': '102', 'Capacity': 40 },
      { 'Class Name': 'Grade 9A', 'Level': '9', 'Room': '201', 'Capacity': 35 },
      { 'Class Name': 'Grade 10 Science', 'Level': '10', 'Room': '301', 'Capacity': 30 },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Classes');
    XLSX.writeFile(wb, 'Classes_Import_Template.xlsx');
  };

  const parse = (f: File) => {
    setFile(f);
    setResult(null);
    const reader = new FileReader();
    reader.onload = e => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const wb = XLSX.read(data, { type: 'array' });
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      setPreview(
        rows
          .map(r => ({
            name: standardizeClassName(findValue(r, ['Class Name', 'Name', 'Class'])),
            level: findValue(r, ['Level', 'Grade Level', 'Year']),
            room: findValue(r, ['Room', 'Room Number', 'Classroom']),
            capacity: findValue(r, ['Capacity', 'Max Students', 'Size']),
          }))
          .filter(c => c.name)
      );
    };
    reader.readAsArrayBuffer(f);
  };

  const upload = async () => {
    if (!preview.length) return;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');
      const json = await syncFetch('/api/school/classes/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({ classes: preview }),
      });

      if (json.offline) {
        toast({ title: 'Offline Mode', description: 'Classes batch queued for sync.' });
      } else {
        toast({ title: 'Import Done', description: `${json.importedCount} classes imported.` });
      }
      setResult(json);
      if (json.importedCount > 0 || json.offline) onSuccess();
      setPreview([]);
      setFile(null);
    } catch (err: any) {
      toast({ title: 'Import Failed', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={downloadTemplate} className={`h-8 text-xs ${outlineButton}`}>
          <Download className="mr-2 h-4 w-4" strokeWidth={1.5} /> Template
        </Button>
      </div>
      <UploadBox id="class-upload" file={file} onFileChange={parse} />

      {preview.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium tabular-nums text-[color:var(--sa-text)]">Preview — {preview.length} class{preview.length !== 1 ? 'es' : ''}</span>
            <Button size="sm" onClick={upload} disabled={loading} className={`h-8 text-xs ${primaryButton}`}>
              {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />Importing...</> : <><Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />Import</>}
            </Button>
          </div>
          <div className={`max-h-64 overflow-auto ${quietCard}`}>
            <Table>
              <TableHeader className="bg-[color:var(--sa-card)]">
                <TableRow className="border-[color:var(--sa-hairline)]">
                  <TableHead className={tableHead}>Class name</TableHead>
                  <TableHead className={tableHead}>Level</TableHead>
                  <TableHead className={tableHead}>Room</TableHead>
                  <TableHead className={`${tableHead} text-right`}>Capacity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.map((c, i) => (
                  <TableRow key={i} className="border-[color:var(--sa-hairline)]">
                    <TableCell className={`${tableCell} text-sm font-medium text-[color:var(--sa-text)]`}>{c.name}</TableCell>
                    <TableCell className={`${tableCell} text-sm tabular-nums text-[color:var(--sa-text-2)]`}>{c.level || <span className="text-xs text-[color:var(--sa-text-3)]">—</span>}</TableCell>
                    <TableCell className={`${tableCell} text-sm text-[color:var(--sa-text-2)]`}>{c.room || <span className="text-xs text-[color:var(--sa-text-3)]">—</span>}</TableCell>
                    <TableCell className={`${tableCell} text-right text-sm tabular-nums text-[color:var(--sa-text-2)]`}>{c.capacity || '40'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <ResultBanner result={result} />
    </div>
  );
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export default function BulkAcademicImport({
  onImportSuccess,
  defaultTab = 'departments',
}: {
  onImportSuccess: () => void;
  defaultTab?: 'departments' | 'subjects' | 'classes';
}) {
  return (
    <Card className={`w-full ${quietCard}`}>
      <CardHeader className="border-b border-[color:var(--sa-hairline)] px-5 pb-4 pt-5">
        <CardTitle className="sa-register-rule inline-block self-start text-lg font-medium text-[color:var(--sa-text)]">Bulk academic import</CardTitle>
        <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
          Upload Excel files to import departments, subjects or classes in bulk.
          <span className="mt-2 block text-xs text-[color:var(--sa-text-3)]">
            Tip: import departments first, then subjects, then classes for best results.
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-5">
        <Tabs defaultValue={defaultTab}>
          <TabsList className="mb-4 h-10 w-full justify-start rounded-lg bg-[color:var(--sa-raised)] p-1">
            <TabsTrigger value="departments" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Departments</TabsTrigger>
            <TabsTrigger value="subjects" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Subjects</TabsTrigger>
            <TabsTrigger value="classes" className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">Classes</TabsTrigger>
          </TabsList>
          <TabsContent value="departments" className="mt-0">
            <DepartmentsPanel onSuccess={onImportSuccess} />
          </TabsContent>
          <TabsContent value="subjects" className="mt-0">
            <SubjectsPanel onSuccess={onImportSuccess} />
          </TabsContent>
          <TabsContent value="classes" className="mt-0">
            <ClassesPanel onSuccess={onImportSuccess} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
