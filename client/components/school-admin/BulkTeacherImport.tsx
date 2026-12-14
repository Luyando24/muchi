import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import * as XLSX from 'xlsx';
import { Upload, FileSpreadsheet, AlertCircle, Check, Loader2, Download } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Progress } from "@/components/ui/progress";
import { syncFetch } from '@/lib/syncService';

interface ImportedTeacher {
  name: string;
  email: string;
  phone: string;
  department?: string;
  subjects?: string[];
  classes?: string[];
  status: 'Pending' | 'Success' | 'Error' | 'Duplicate';
  message?: string;
  forceCreate?: boolean;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const primaryButton = "h-9 bg-[color:var(--sa-accent)] px-4 font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineButton = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const tableHead = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";
const chip = "rounded-md border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-1.5 py-0.5 text-xs font-normal text-[color:var(--sa-text-2)]";

export default function BulkTeacherImport({ onImportSuccess }: { onImportSuccess: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<ImportedTeacher[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const downloadTemplate = () => {
    const template = [
      { 'Full Name': 'John Smith', 'Email': 'john.smith@school.com', 'Phone': '0971234567', 'Department': 'Science', 'Classes': 'Grade 10A, Grade 11B', 'Subjects': 'Biology, Chemistry' },
      { 'Full Name': 'Jane Doe', 'Email': 'jane.doe@school.com', 'Phone': '0967654321', 'Department': 'Mathematics', 'Classes': 'Grade 8A, Grade 9B', 'Subjects': 'Algebra, Geometry' },
      { 'Full Name': 'Robert Brown', 'Email': 'robert.b@school.com', 'Phone': '0955123456', 'Department': '', 'Classes': '', 'Subjects': '' },
      { 'Full Name': 'Alice White', 'Email': 'alice.w@school.com', 'Phone': '0944987654', 'Department': 'Humanities', 'Classes': 'Grade 10A', 'Subjects': 'History, Geography' },
    ];
    
    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Teachers Template");
    XLSX.writeFile(wb, "Teacher_Import_Template.xlsx");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      parseExcel(selectedFile);
    }
  };

  const parseExcel = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(sheet);
        
        if (jsonData.length === 0) {
            toast({
                title: "Empty File",
                description: "The uploaded file contains no data.",
                variant: "destructive"
            });
            return;
        }

        const teachers: ImportedTeacher[] = jsonData.map((row: any) => {
          const findValue = (possibleKeys: string[]) => {
            const rowKeys = Object.keys(row);
            const key = rowKeys.find(k => {
                const normalizedK = k.toLowerCase().trim().replace(/[\s_-]/g, '');
                return possibleKeys.some(pk => {
                    const normalizedPk = pk.toLowerCase().trim().replace(/[\s_-]/g, '');
                    return normalizedK === normalizedPk || normalizedK.includes(normalizedPk);
                });
            });
            return key ? row[key] : '';
          };

          const rawSubjects = findValue(['Subjects', 'Subject List', 'Teaching Subjects']);
          const subjects = typeof rawSubjects === 'string' 
            ? rawSubjects.split(',').map(s => s.trim()).filter(Boolean)
            : [];

          const rawClasses = findValue(['Classes', 'Class', 'Class List', 'Teaching Classes']);
          const classes = typeof rawClasses === 'string'
            ? rawClasses.split(',').map(c => c.trim()).filter(Boolean)
            : [];

          return {
            name: String(findValue(['Name', 'Teacher Name', 'Full Name']) || '').trim(),
            email: String(findValue(['Email', 'Email Address', 'Mail']) || '').trim(),
            phone: String(findValue(['Phone', 'Phone Number', 'Telephone', 'Contact']) || '').trim(),
            department: String(findValue(['Department', 'Dept', 'Faculty']) || '').trim() || undefined,
            subjects: subjects.length > 0 ? subjects : undefined,
            classes: classes.length > 0 ? classes : undefined,
            status: 'Pending' as const
          };
        }).filter((t: ImportedTeacher) => t.name && String(t.name).trim() !== '');

        setPreviewData(teachers);
      } catch (error) {
        console.error("Error parsing Excel:", error);
        toast({
            title: "Parse Error",
            description: "Failed to parse the Excel file. Please ensure it's a valid format.",
            variant: "destructive"
        });
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleImport = async () => {
    if (previewData.length === 0) return;
    setIsImporting(true);
    setImportProgress(0);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        toast({ title: "Authentication Error", description: "Please login again.", variant: "destructive" });
        setIsImporting(false);
        return;
    }

    const BATCH_SIZE = 10;
    const totalTeachers = previewData.length;
    let successCount = 0;
    let errorCount = 0;

    let duplicateCount = 0;
    const updatedData = [...previewData];

    // Filter down to rows we want to send (Pending or ones with forceCreate set)
    const teachersToSend = updatedData.map((t, idx) => ({ ...t, originalIndex: idx }))
      .filter(t => t.status === 'Pending' || (t.status === 'Duplicate' && t.forceCreate));

    if (teachersToSend.length === 0) {
      setIsImporting(false);
      return;
    }

    const totalToSend = teachersToSend.length;

    for (let i = 0; i < totalToSend; i += BATCH_SIZE) {
        const batch = teachersToSend.slice(i, i + BATCH_SIZE);
        const batchPayload = batch.map(({ originalIndex, ...rest }) => rest);
        
        try {
            const result = await syncFetch('/api/school/teachers/bulk', {
                method: 'POST',
                forceSync: true, // Always send directly — never queue bulk imports offline
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ teachers: batchPayload })
            });

            successCount += result.importedCount || 0;
            
            if (result.results && Array.isArray(result.results)) {
                result.results.forEach((res: any, resIndex: number) => {
                    const originalIndex = batch[resIndex]?.originalIndex;
                    if (originalIndex !== undefined && updatedData[originalIndex]) {
                        updatedData[originalIndex].status = res.status;
                        updatedData[originalIndex].message = res.message;
                        if (res.status === 'Error') {
                            errorCount++;
                        } else if (res.status === 'Duplicate') {
                            duplicateCount++;
                        }
                    }
                });
            } else {
                batch.forEach((b) => {
                    updatedData[b.originalIndex].status = 'Success';
                });
            }
        } catch (error: any) {
            console.error(`Batch import error:`, error);
            errorCount += batch.length;
            batch.forEach((b) => {
                updatedData[b.originalIndex].status = 'Error';
                updatedData[b.originalIndex].message = error.message;
            });
        }

        const currentProgress = Math.min(Math.round(((i + batch.length) / totalToSend) * 100), 100);
        setImportProgress(currentProgress);
    }

    setIsImporting(false);
    setPreviewData(updatedData);

    if (errorCount === 0 && duplicateCount === 0) {
        toast({
            title: "Import Successful",
            description: `Successfully imported ${successCount} teachers.`,
        });
        onImportSuccess();
        setFile(null);
        setPreviewData([]);
        // Auto refresh page to show fresh data
        setTimeout(() => {
            window.location.reload();
        }, 1000);
    } else {
        toast({
            title: "Import Finished with Remarks",
            description: `Imported ${successCount} teachers. ${errorCount} failed. ${duplicateCount} potential duplicates found requiring review.`,
            variant: duplicateCount > 0 ? 'default' : 'destructive'
        });
        // Update lists in background for successfully imported rows
        onImportSuccess();
    }
  };

  const displayData = previewData.slice(0, 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <Upload className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
          <div>
            <h3 className="text-base font-medium text-[color:var(--sa-text)]">Upload Excel file</h3>
            <p className="mt-1 text-sm text-[color:var(--sa-text-3)]">Supported formats: .xlsx, .xls</p>
          </div>
        </div>
        <div className="flex w-full gap-2 md:w-auto">
          <Button variant="outline" onClick={downloadTemplate} className={`flex-1 md:flex-none ${outlineButton}`}>
            <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />
            Template
          </Button>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".xlsx, .xls"
            className="hidden"
          />
          <Button onClick={() => fileInputRef.current?.click()} className={`flex-1 md:flex-none ${primaryButton}`}>
            {file ? 'Change file' : 'Select file'}
          </Button>
        </div>
      </div>

      {file && previewData.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
                <h4 className="sa-register-rule inline-block text-lg font-medium text-[color:var(--sa-text)]">Preview data</h4>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                    Found {previewData.length} teachers. {previewData.length > 100 ? 'Showing first 100 rows.' : ''}
                </p>
            </div>
            <Button
                onClick={handleImport}
                disabled={isImporting}
                className={primaryButton}
            >
                {isImporting ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} />
                        Importing... {importProgress}%
                    </>
                ) : (
                    <>
                        <FileSpreadsheet className="mr-2 h-4 w-4" strokeWidth={1.5} />
                        Start import
                    </>
                )}
            </Button>
          </div>

          {isImporting && (
                <div className="space-y-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                    <div className="flex items-end justify-between gap-4">
                        <p className="text-sm font-medium text-[color:var(--sa-text)]">Importing teachers</p>
                        <p className="text-xs font-medium tabular-nums text-[color:var(--sa-text-2)]">
                            {Math.min(Math.floor((importProgress / 100) * previewData.length), previewData.length)} / {previewData.length}
                        </p>
                    </div>
                    <Progress value={importProgress} className="h-1.5 bg-[color:var(--sa-card)] [&>div]:bg-[color:var(--sa-accent)]" />
                    <p className="text-center text-xs text-[color:var(--sa-text-3)]">
                        Processing batch... please stay on this page until completion.
                    </p>
                </div>
            )}

          <Card className={`max-h-[400px] overflow-auto ${quietCard}`}>
            <CardContent className="p-0">
                <Table>
                    <TableHeader className="sticky top-0 z-10 bg-[color:var(--sa-card)]">
                        <TableRow className="border-[color:var(--sa-hairline)] hover:bg-transparent">
                            <TableHead className={tableHead}>Name</TableHead>
                            <TableHead className={tableHead}>Email</TableHead>
                            <TableHead className={tableHead}>Phone</TableHead>
                            <TableHead className={tableHead}>Department</TableHead>
                            <TableHead className={tableHead}>Classes</TableHead>
                            <TableHead className={tableHead}>Subjects</TableHead>
                            <TableHead className={tableHead}>Status</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {displayData.map((teacher, index) => (
                            <TableRow key={index} className="border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)] sa-ease">
                                <TableCell className="px-4 py-2.5 text-sm font-medium text-[color:var(--sa-text)]">{teacher.name}</TableCell>
                                <TableCell className="px-4 py-2.5 text-xs text-[color:var(--sa-text-3)]">
                                  {teacher.email || <span className="text-[color:var(--sa-text-3)]">Auto-generated</span>}
                                </TableCell>
                                <TableCell className="px-4 py-2.5 text-xs tabular-nums text-[color:var(--sa-text-2)]">{teacher.phone || 'N/A'}</TableCell>
                                <TableCell className="px-4 py-2.5 text-sm text-[color:var(--sa-text-2)]">{teacher.department || '-'}</TableCell>
                                <TableCell className="px-4 py-2.5">
                                    <div className="flex flex-wrap gap-1">
                                        {teacher.classes && teacher.classes.map((c, i) => (
                                            <Badge key={i} variant="outline" className={chip}>{c}</Badge>
                                        ))}
                                        {!teacher.classes && <span className="text-sm text-[color:var(--sa-text-3)]">-</span>}
                                    </div>
                                </TableCell>
                                <TableCell className="px-4 py-2.5">
                                    <div className="flex flex-wrap gap-1">
                                        {teacher.subjects && teacher.subjects.map((s, i) => (
                                            <Badge key={i} variant="outline" className={chip}>{s}</Badge>
                                        ))}
                                        {!teacher.subjects && <span className="text-sm text-[color:var(--sa-text-3)]">-</span>}
                                    </div>
                                </TableCell>
                                <TableCell className="px-4 py-2.5">
                                     {teacher.status === 'Success' && <Check className="h-4 w-4 text-[color:var(--sa-positive)]" strokeWidth={1.5} />}
                                     {teacher.status === 'Duplicate' && (
                                         <div className="flex flex-col items-start gap-1.5">
                                             <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                                                 <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                                                 <span className="text-xs font-medium">Potential duplicate</span>
                                             </div>
                                             <span className="block max-w-[180px] text-xs leading-tight text-[color:var(--sa-text-3)]">{teacher.message}</span>
                                             <Button 
                                                 size="sm" 
                                                 variant="outline" 
                                                 className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2.5 text-xs font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
                                                 onClick={() => {
                                                     const updated = [...previewData];
                                                     const indexInPreview = previewData.indexOf(teacher);
                                                     if (indexInPreview !== -1) {
                                                         updated[indexInPreview] = {
                                                             ...updated[indexInPreview],
                                                             forceCreate: true,
                                                             status: 'Pending'
                                                         };
                                                         setPreviewData(updated);
                                                     }
                                                 }}
                                             >
                                                 Approve and import
                                             </Button>
                                         </div>
                                     )}
                                     {teacher.status === 'Error' && (
                                         <div className="flex items-start gap-1.5 text-[color:var(--sa-negative)]">
                                             <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                                             <span className="max-w-[160px] break-words text-xs leading-tight" title={teacher.message}>{teacher.message || 'Request failed'}</span>
                                         </div>
                                     )}
                                     {teacher.status === 'Pending' && <span className="text-xs text-[color:var(--sa-text-3)]">Pending</span>}
                                 </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </CardContent>
          </Card>

          {previewData.length > 100 && (
                <p className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] py-2 text-center text-xs tabular-nums text-[color:var(--sa-text-3)]">
                   And {previewData.length - 100} more teachers...
                </p>
            )}

          <Alert className="rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text-2)] [&>svg]:text-[color:var(--sa-text-3)]">
                <AlertCircle className="h-4 w-4" strokeWidth={1.5} />
                <AlertTitle className="text-sm font-medium text-[color:var(--sa-text)]">Note</AlertTitle>
                <AlertDescription className="text-sm text-[color:var(--sa-text-2)]">
                    Teachers with missing emails will have one auto-generated based on their staff number.
                    A temporary simple password will be created for each new teacher.
                </AlertDescription>
          </Alert>
        </div>
      )}
    </div>
  );
}
