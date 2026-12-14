import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Download, Printer, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import { ReportCardContent } from '@/components/shared/ReportCardContent';
import { useToast } from '@/hooks/use-toast';

interface ReportCardProps {
  studentId: string;
  term: string;
  examType: string;
  academicYear: string;
  initialTestType?: string;
}

export default function ReportCardPreview({ studentId, term, examType, academicYear, initialTestType }: ReportCardProps) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPdfReady, setIsPdfReady] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [selectedTestType, setSelectedTestType] = useState<string>(initialTestType || 'all');
  const [visibleTestTypes, setVisibleTestTypes] = useState<string[]>(['Test 1', 'Test 2', 'Test 3']);
  const { toast } = useToast();

  const schoolTestTypes = data?.school?.test_types && data.school.test_types.length > 0
    ? data.school.test_types
    : ['Test 1', 'Test 2', 'Test 3'];

  useEffect(() => {
    const fetchReport = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        const reportData = await syncFetch(`/api/school/results/report-card/${studentId}?term=${encodeURIComponent(term)}&examType=${encodeURIComponent(examType)}&academicYear=${encodeURIComponent(academicYear)}`, {
          headers: {
            'Authorization': `Bearer ${session.access_token}`
          },
          cacheKey: `school-report-card-${studentId}-${term}-${examType}-${academicYear}`
        });

        setData(reportData);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    if (studentId && term && examType && academicYear) {
      fetchReport();
    }
  }, [studentId, term, examType, academicYear]);

  // Set document title for PDF filename so when printing/saving as PDF, default filename is clean
  useEffect(() => {
    if (data?.student?.name) {
      const originalTitle = document.title;
      const studentName = (data.student.name || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_');
      const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
      document.title = `${studentName}_Report_Card_${term.replace(/\s+/g, '_')}${testSuffix}_${academicYear}`;
      return () => {
        document.title = originalTitle;
      };
    }
  }, [data, term, academicYear, selectedTestType]);

  // Poll class pre-built PDF readiness status
  const classId = data?.student?.classId;
  useEffect(() => {
    if (!classId || !term || !examType || !academicYear) return;

    let cancelled = false;
    const checkPdfStatus = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || cancelled) return;

        const query = new URLSearchParams({
          classId,
          term,
          examType,
          academicYear,
        });
        if (selectedTestType && selectedTestType !== 'all') {
          query.set('testType', selectedTestType);
        }

        const res = await fetch(`/api/school/results/class-pdf-status?${query.toString()}`, {
          headers: { 'Authorization': `Bearer ${session.access_token}` }
        });

        if (res.ok && !cancelled) {
          const result = await res.json();
          setIsPdfReady(!!result?.ready);
        }
      } catch {
        if (!cancelled) setIsPdfReady(false);
      }
    };

    checkPdfStatus();
    const interval = setInterval(checkPdfStatus, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [classId, term, examType, academicYear, selectedTestType]);

  const handlePrint = () => {
    if (!data) return;
    const originalTitle = document.title;
    const studentName = (data.student.name || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_');
    const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
    document.title = `${studentName}_Report_Card_${term.replace(/\s+/g, '_')}${testSuffix}_${academicYear}`;
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 1000);
  };

  const handleDownloadPdf = async () => {
    if (!classId) return;
    setIsDownloading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const query = new URLSearchParams({
        classId,
        term,
        examType,
        academicYear,
      });
      if (selectedTestType && selectedTestType !== 'all') {
        query.set('testType', selectedTestType);
      }

      const res = await fetch(`/api/school/results/download-class-pdf?${query.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'PDF not ready on server yet.');
      }

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      const cleanClassName = (data?.student?.class || 'Class').replace(/[^a-zA-Z0-9_-]/g, '_');
      const testSuffix = selectedTestType && selectedTestType !== 'all' ? `_${selectedTestType.replace(/\s+/g, '_')}` : '';
      a.download = `Report_Cards_${cleanClassName}_${term}${testSuffix}_${examType}_${academicYear}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);

      toast({
        title: "PDF downloaded",
        description: "Pre-compiled vector PDF downloaded directly from server.",
      });
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: err.message || "Failed to download pre-built PDF.",
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} /></div>;
  }

  if (error) {
    return <div className="p-4 text-sm text-[color:var(--sa-negative)]">Error: {error}</div>;
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      {/* On-Screen Version */}
      <div className="print:hidden space-y-4">
        {/* Test Type Selector Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[color:var(--sa-text-3)]">Test type to display</span>
            <Select value={selectedTestType} onValueChange={setSelectedTestType}>
              <SelectTrigger className="h-8 w-56 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs">
                <SelectValue placeholder="All tests (combined)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs font-medium">All tests (combined / term)</SelectItem>
                {schoolTestTypes.map((t: string) => (
                  <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="default"
              size="sm"
              onClick={handlePrint}
              className="h-8 gap-1.5 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
            >
              <Printer className="h-4 w-4" strokeWidth={1.5} />
              Print report card
            </Button>
          </div>
        </div>

        <ReportCardContent
          data={data}
          term={term}
          examType={examType}
          academicYear={academicYear}
          selectedTestType={selectedTestType}
          visibleTestTypes={visibleTestTypes}
        />

        {/* Export & Print Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--sa-hairline)] pt-4">
          {/* Background Pre-built Class PDF Status / Download */}
          <div className="flex items-center gap-2">
            {isPdfReady ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={isDownloading}
                className="h-8 gap-1.5 border-[color:var(--sa-hairline)] text-xs font-medium text-[color:var(--sa-positive)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-positive)] sa-ease"
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Download className="h-4 w-4" strokeWidth={1.5} />
                )}
                Download pre-built class PDF
              </Button>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-1.5 text-xs text-[color:var(--sa-text-2)]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <span>Pre-built PDF compiling in background</span>
              </div>
            )}
          </div>

          {/* Immediate Individual Print Button - Always available */}
          <div className="flex items-center gap-2">
            <Button
              variant="default"
              size="sm"
              onClick={handlePrint}
              className="h-8 gap-1.5 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
            >
              <Printer className="h-4 w-4" strokeWidth={1.5} />
              Print report card
            </Button>
          </div>
        </div>
      </div>

      {/* Print-Only Portal Version - Rendered directly to body to bypass modal/dialog layout constraints */}
      {createPortal(
        <div className="print-portal">
          <style>
            {`
              @media screen {
                .print-portal { display: none !important; }
              }
              @media print {
                @page { 
                  size: A4; 
                  margin: 8mm; 
                }
                body { 
                  background: white !important; 
                  margin: 0 !important; 
                  padding: 0 !important; 
                }
                body:not(.headless-pdf-render) > *:not(.print-portal) { 
                  display: none !important; 
                }
                .print-portal {
                  display: block !important;
                  position: static !important;
                  width: 100% !important;
                  background: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  visibility: visible !important;
                }
                .print-portal * {
                  visibility: visible !important;
                }
              }
            `}
          </style>
          <ReportCardContent
            data={data}
            term={term}
            examType={examType}
            academicYear={academicYear}
            selectedTestType={selectedTestType}
            visibleTestTypes={visibleTestTypes}
            className="border-none shadow-none w-full max-w-none print:w-full print:max-w-none !bg-white !text-black" 
          />
        </div>,
        document.body
      )}
    </div>
  );
}
