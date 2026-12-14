import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileText, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useToast } from "@/components/ui/use-toast";
import { syncFetch } from '@/lib/syncService';
import { supabase } from '@/lib/supabase';

interface Anomaly {
  id: string;
  studentName: string;
  studentNumber: string;
  subject: string;
  term: string;
  examType: string;
  academicYear: string;
  percentage: number;
  grade: string;
  className?: string;
  teacherName?: string;
}

interface CleanClass {
  id: string;
  name: string;
  academic_year: string;
}

export function GradeAnomalies() {
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [cleanClasses, setCleanClasses] = useState<CleanClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("anomalies");
  const { toast } = useToast();

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No authorization token");

      const [anomaliesData, cleanClassesData] = await Promise.all([
        syncFetch('/api/school/grades/anomalies', {
          headers: { 'Authorization': `Bearer ${session.access_token}` }
        }),
        syncFetch('/api/school/grades/clean-classes', {
          headers: { 'Authorization': `Bearer ${session.access_token}` }
        })
      ]);

      setAnomalies(anomaliesData || []);
      setCleanClasses(cleanClassesData || []);
    } catch (error) {
      console.error("Failed to fetch data:", error);
      toast({
        title: "Error",
        description: "Failed to load audit data.",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const reportContent = (
    <Card className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
      <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-5 print:block print:pb-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-4 w-4 text-[color:var(--sa-negative)] print:hidden" strokeWidth={1.5} />
            <div>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Anomalous grades report</CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                Scores exceeding the valid section threshold
              </CardDescription>
            </div>
          </div>
          {anomalies.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)] print:hidden">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              {anomalies.length} issue{anomalies.length !== 1 ? 's' : ''} detected
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-[color:var(--sa-text-3)]">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
            <p className="text-sm">Scanning database for anomalies...</p>
          </div>
        ) : anomalies.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-[color:var(--sa-text-3)]">
            <CheckCircle2 className="h-5 w-5 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
            <h3 className="text-sm font-medium text-[color:var(--sa-text)]">No anomalies detected</h3>
            <p className="text-sm text-[color:var(--sa-text-3)]">All recorded grades are within the valid range.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-[color:var(--sa-card)] [&_tr]:border-b [&_tr]:border-[color:var(--sa-hairline)]">
                <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Student</TableHead>
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Class</TableHead>
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Subject</TableHead>
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Teacher</TableHead>
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Period</TableHead>
                  <TableHead className="text-right text-xs font-medium text-[color:var(--sa-text-3)]">Recorded score</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {anomalies.map((anomaly) => (
                  <TableRow key={anomaly.id} className="border-b border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]/60 sa-ease">
                    <TableCell className="py-3 text-sm font-medium text-[color:var(--sa-text)]">{anomaly.studentName}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{anomaly.className || '-'}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{anomaly.subject}</TableCell>
                    <TableCell className="py-3 text-sm text-[color:var(--sa-text-2)]">{anomaly.teacherName || '-'}</TableCell>
                    <TableCell className="py-3 text-sm tabular-nums text-[color:var(--sa-text-2)]">
                      {anomaly.term} - {anomaly.examType} ({anomaly.academicYear})
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      <span className="inline-flex items-center rounded-md border border-[color:var(--sa-negative)]/30 bg-[color:var(--sa-negative)]/5 px-2 py-0.5 text-sm font-medium tabular-nums text-[color:var(--sa-negative)]">
                        {anomaly.percentage}%
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );

  const cleanClassesContent = (
    <Card className="rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none">
      <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-5 print:block print:pb-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-4 w-4 text-[color:var(--sa-positive)] print:hidden" strokeWidth={1.5} />
            <div>
              <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Clean classes</CardTitle>
              <CardDescription className="text-sm text-[color:var(--sa-text-3)]">
                Classes with no grade anomalies detected
              </CardDescription>
            </div>
          </div>
          {cleanClasses.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)] print:hidden">
              <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
              {cleanClasses.length} class{cleanClasses.length !== 1 ? 'es' : ''} clean
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-[color:var(--sa-text-3)]">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
            <p className="text-sm">Scanning database for clean classes...</p>
          </div>
        ) : cleanClasses.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-[color:var(--sa-text-3)]">
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
            <h3 className="text-sm font-medium text-[color:var(--sa-text)]">No clean classes found</h3>
            <p className="text-sm text-[color:var(--sa-text-3)]">All classes currently have at least one grade anomaly.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-[color:var(--sa-card)] [&_tr]:border-b [&_tr]:border-[color:var(--sa-hairline)]">
                <TableRow className="border-b border-[color:var(--sa-hairline)] hover:bg-transparent">
                  <TableHead className="text-xs font-medium text-[color:var(--sa-text-3)]">Class name</TableHead>
                  <TableHead className="text-right text-xs font-medium text-[color:var(--sa-text-3)]">Academic year</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cleanClasses.map((cleanClass) => (
                  <TableRow key={cleanClass.id} className="border-b border-[color:var(--sa-hairline)] hover:bg-[color:var(--sa-raised)]/60 sa-ease">
                    <TableCell className="py-3 text-sm font-medium text-[color:var(--sa-text)]">{cleanClass.name}</TableCell>
                    <TableCell className="py-3 text-right text-sm tabular-nums text-[color:var(--sa-text-2)]">{cleanClass.academic_year || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Data audit</h2>
            <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Review and manage anomalous grades across the school.</p>
          </div>
          <Button onClick={handlePrint} disabled={loading} className="h-9 gap-2 bg-[color:var(--sa-accent)] text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease">
            <FileText className="h-4 w-4" strokeWidth={1.5} />
            Export PDF
          </Button>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="mb-6 h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
            <TabsTrigger value="anomalies" className="sa-ease flex gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.5} />
              Anomalies ({anomalies.length})
            </TabsTrigger>
            <TabsTrigger value="clean" className="sa-ease flex gap-2 rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none">
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
              Clean classes ({cleanClasses.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="anomalies" className="mt-0">
            {reportContent}
          </TabsContent>
          <TabsContent value="clean" className="mt-0">
            {cleanClassesContent}
          </TabsContent>
        </Tabs>
      </div>

      {typeof document !== 'undefined' && ReactDOM.createPortal(
        <div className="print-portal">
          <div className="max-w-full p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-medium text-[color:var(--sa-text)]">Data audit</h2>
              <p className="mt-1 text-sm text-[color:var(--sa-text-2)]">
                {activeTab === 'anomalies' 
                  ? 'Anomalous grades across the school.'
                  : 'Classes with no grade anomalies detected.'}
              </p>
            </div>
            {activeTab === 'anomalies' ? reportContent : cleanClassesContent}
          </div>
          <style dangerouslySetInnerHTML={{__html: `
            @media print {
              /* Ensure table prints completely across multiple pages */
              table { page-break-inside: auto; }
              tr { page-break-inside: avoid; page-break-after: auto; }
              thead { display: table-header-group; }
              tfoot { display: table-footer-group; }
              .shadow-sm { box-shadow: none !important; }
              .border-slate-200 { border-color: #e2e8f0 !important; }
              .print-portal {
                --sa-card: #ffffff;
                --sa-raised: #f8fafc;
                --sa-text: #111827;
                --sa-text-2: #4b5565;
                --sa-text-3: #6b7487;
                --sa-hairline: #e2e8f0;
                --sa-accent: #1d4ed8;
                --sa-accent-text: #1d4ed8;
                --sa-negative: #dc2626;
                --sa-positive: #16a34a;
              }
            }
          `}} />
        </div>,
        document.body
      )}
    </>
  );
}