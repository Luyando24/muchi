import React, { useState, useRef } from 'react';
import { Upload, FileSpreadsheet, Download, Check, AlertCircle, Loader2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { syncFetch } from '@/lib/syncService';

interface ImportedStudent {
  name: string;
  email?: string;
  grade: string;
  gender: string;
  guardian?: string;
  status: 'Pending' | 'Success' | 'Error' | 'Duplicate';
  message?: string;
  forceCreate?: boolean;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const primaryButton = "h-9 bg-[color:var(--sa-accent)] px-4 font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease";
const outlineButton = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease";
const tableHead = "h-9 px-4 text-xs font-medium text-[color:var(--sa-text-3)]";

export default function BulkStudentImport({ onImportSuccess }: { onImportSuccess: () => void }) {
    const [file, setFile] = useState<File | null>(null);
    const [previewData, setPreviewData] = useState<ImportedStudent[]>([]);
    const [isImporting, setIsImporting] = useState(false);
    const [importProgress, setImportProgress] = useState(0);
    const [currentBatch, setCurrentBatch] = useState(0);
    const [totalBatches, setTotalBatches] = useState(0);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { toast } = useToast();

    const downloadTemplate = () => {
        const template = [
            { 'Full Name': 'John Doe', 'Email Address': 'john.doe@example.com', 'Grade': 'Grade 10', 'Gender': 'Male', 'Guardian': 'Jane Doe' },
            { 'Full Name': 'Jane Smith', 'Email Address': '', 'Grade': 'Grade 11', 'Gender': 'Female', 'Guardian': 'Robert Smith' },
        ];
        const ws = XLSX.utils.json_to_sheet(template);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Template");
        XLSX.writeFile(wb, "student_import_template.xlsx");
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
                        description: "No data found in the uploaded file.",
                        variant: "destructive"
                    });
                    return;
                }

                const normalizeGender = (val: string): string => {
                    const v = String(val).toLowerCase().trim();
                    if (v.startsWith('m')) return 'Male';
                    if (v.startsWith('f')) return 'Female';
                    if (v === 'other' || v === 'o' || v.includes('other')) return 'Other';
                    // Default to 'Male' if we can't decide, or keep original for debugging if not sure?
                    // Actually, the database is STRICT. So we should pick one or return as-is to see the error.
                    // Let's be smart: if it's 'm'/'f' or contains 'boy'/'girl'/'man'/'woman'
                    if (v.includes('boy') || v.includes('man')) return 'Male';
                    if (v.includes('girl') || (v.includes('woman') && !v.includes('man'))) return 'Female';
                    
                    return val.charAt(0).toUpperCase() + val.slice(1).toLowerCase(); // Try Capital Case
                };

                const students: ImportedStudent[] = jsonData.map((row: any) => {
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

                    const rawGender = String(findValue(['Gender', 'Sex', 'Gender Identity', 'M/F']) || '');
                    const rawGrade = String(findValue(['Grade', 'Class', 'Level', 'Form', 'Grade Level', 'Year Group']) || '');

                    return {
                        name: String(findValue(['Name', 'Student Name', 'Full Name', 'Student']) || '').trim(),
                        email: String(findValue(['Email', 'Email Address', 'Mail']) || '').trim(),
                        grade: rawGrade.trim(),
                        gender: normalizeGender(rawGender),
                        guardian: String(findValue(['Guardian', 'Parent', 'Next of Kin', 'Sponsor']) || '').trim(),
                        status: 'Pending' as const
                    };
                }).filter((s: ImportedStudent) => s.name && String(s.name).trim() !== '');

                setPreviewData(students);
            } catch (error) {
                toast({
                    title: "Error",
                    description: "Failed to parse excel file.",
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
            setIsImporting(false);
            return;
        }

        // 5 students per batch keeps each server call to ~20s, safely under
        // Vercel's 300s function timeout (75 students = 15 small calls instead of 1 giant one).
        const BATCH_SIZE = 5;
        let successCount = 0;
        let errorCount = 0;
        let duplicateCount = 0;
        const updatedData = [...previewData];

        // Filter down to rows we want to send (Pending or ones with forceCreate set)
        const studentsToSend = updatedData.map((s, idx) => ({ ...s, originalIndex: idx }))
          .filter(s => s.status === 'Pending' || (s.status === 'Duplicate' && s.forceCreate));

        if (studentsToSend.length === 0) {
          setIsImporting(false);
          return;
        }

        const totalToSend = studentsToSend.length;
        const numBatches = Math.ceil(totalToSend / BATCH_SIZE);
        setCurrentBatch(0);
        setTotalBatches(numBatches);

        for (let i = 0; i < totalToSend; i += BATCH_SIZE) {
            const batchIndex = Math.floor(i / BATCH_SIZE) + 1;
            const batch = studentsToSend.slice(i, i + BATCH_SIZE);
            const batchPayload = batch.map(({ originalIndex, ...rest }) => rest);
            setCurrentBatch(batchIndex);
            
            try {
                const result = await syncFetch('/api/school/students/bulk', {
                    method: 'POST',
                    forceSync: true, // Always send directly — never queue bulk imports offline
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${session.access_token}`
                    },
                    body: JSON.stringify({ students: batchPayload })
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
                console.error(`[BulkImport] Batch ${batchIndex} error:`, error);
                errorCount += batch.length;
                batch.forEach((b) => {
                    updatedData[b.originalIndex].status = 'Error';
                    updatedData[b.originalIndex].message = error.message || 'Request failed';
                });
            }

            const currentProgress = Math.min(Math.round(((i + batch.length) / totalToSend) * 100), 100);
            setImportProgress(currentProgress);
            // Update the table live so the user sees rows turning green/red as they complete
            setPreviewData([...updatedData]);

            // Brief pause between batches to avoid overwhelming Supabase Auth rate limits
            if (i + BATCH_SIZE < totalToSend) {
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        }

        setIsImporting(false);
        setPreviewData(updatedData);

        if (errorCount === 0 && duplicateCount === 0) {
            toast({
                title: "Import Successful",
                description: `Successfully imported ${successCount} students.`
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
                description: `Imported ${successCount} students. ${errorCount} failed. ${duplicateCount} potential duplicates found requiring review.`,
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
                        <p className="mt-1 text-sm text-[color:var(--sa-text-3)]">Supported formats: .xlsx, .xls, .csv</p>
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
                        accept=".xlsx, .xls, .csv"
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
                                Found {previewData.length} students. {previewData.length > 100 ? 'Showing first 100 rows.' : ''}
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
                                <p className="text-sm font-medium text-[color:var(--sa-text)]">Importing students</p>
                                <p className="text-xs font-medium tabular-nums text-[color:var(--sa-text-2)]">
                                    {Math.min(Math.floor((importProgress / 100) * previewData.length), previewData.length)} / {previewData.length}
                                </p>
                            </div>
                            <Progress value={importProgress} className="h-1.5 bg-[color:var(--sa-card)] [&>div]:bg-[color:var(--sa-accent)]" />
                            <p className="text-center text-xs text-[color:var(--sa-text-3)]">
                                {totalBatches > 0 ? `Batch ${currentBatch} of ${totalBatches} — ` : ''}Processing... please stay on this page until completion.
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
                                        <TableHead className={tableHead}>Grade</TableHead>
                                        <TableHead className={tableHead}>Gender</TableHead>
                                        <TableHead className={tableHead}>Guardian</TableHead>
                                        <TableHead className={tableHead}>Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {displayData.map((student, index) => (
                                        <TableRow key={index} className="border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)] sa-ease">
                                            <TableCell className="px-4 py-2.5 text-sm font-medium text-[color:var(--sa-text)]">{student.name}</TableCell>
                                            <TableCell className="px-4 py-2.5 text-xs text-[color:var(--sa-text-3)]">
                                              {student.email || <span className="text-[color:var(--sa-text-3)]">Auto-generated</span>}
                                            </TableCell>
                                            <TableCell className="px-4 py-2.5 text-sm text-[color:var(--sa-text-2)]">{student.grade}</TableCell>
                                            <TableCell className="px-4 py-2.5 text-sm text-[color:var(--sa-text-2)]">{student.gender}</TableCell>
                                            <TableCell className="px-4 py-2.5 text-sm text-[color:var(--sa-text-2)]">{student.guardian}</TableCell>
                                            <TableCell className="px-4 py-2.5">
                                                {student.status === 'Success' && <Check className="h-4 w-4 text-[color:var(--sa-positive)]" strokeWidth={1.5} />}
                                                {student.status === 'Duplicate' && (
                                                    <div className="flex flex-col items-start gap-1.5">
                                                        <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                                                            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                                                            <span className="text-xs font-medium">Potential duplicate</span>
                                                        </div>
                                                        <span className="block max-w-[180px] text-xs leading-tight text-[color:var(--sa-text-3)]">{student.message}</span>
                                                        <Button 
                                                            size="sm" 
                                                            variant="outline" 
                                                            className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2.5 text-xs font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
                                                            onClick={() => {
                                                                const updated = [...previewData];
                                                                const indexInPreview = previewData.indexOf(student);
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
                                                {student.status === 'Error' && (
                                                    <div className="flex items-start gap-1.5 text-[color:var(--sa-negative)]">
                                                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                                                        <span className="max-w-[160px] break-words text-xs leading-tight" title={student.message}>{student.message || 'Request failed'}</span>
                                                    </div>
                                                )}
                                                {student.status === 'Pending' && <span className="text-xs text-[color:var(--sa-text-3)]">Pending</span>}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                    
                    {previewData.length > 100 && (
                        <p className="rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] py-2 text-center text-xs tabular-nums text-[color:var(--sa-text-3)]">
                           And {previewData.length - 100} more students...
                        </p>
                    )}

                    <Alert className="rounded-lg border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text-2)] [&>svg]:text-[color:var(--sa-text-3)]">
                        <AlertCircle className="h-4 w-4" strokeWidth={1.5} />
                        <AlertTitle className="text-sm font-medium text-[color:var(--sa-text)]">Note</AlertTitle>
                        <AlertDescription className="text-sm text-[color:var(--sa-text-2)]">
                            Students with missing emails will have one auto-generated based on their student number.
                            A temporary simple password will be created for each new student.
                        </AlertDescription>
                    </Alert>
                </div>
            )}
        </div>
    );
}
