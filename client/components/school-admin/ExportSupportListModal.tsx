import React, { useState } from 'react';
import { 
  Download, 
  FileText, 
  Loader2,
  AlertCircle,
  Users
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface ExportSupportListProps {
  term: string;
  year: string;
  examType: string;
  schoolName: string;
  disabled?: boolean;
}

export default function ExportSupportListModal({ 
  term, 
  year, 
  examType, 
  schoolName,
  disabled 
}: ExportSupportListProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const { toast } = useToast();

  const handleExport = async () => {
    setIsGenerating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const queryParams = new URLSearchParams({
        term,
        academic_year: year,
        examType,
        limit: "1000" // Fetch a large enough batch for export
      });

      const res = await syncFetch(`/api/school/reports/academic-support?${queryParams.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `export-support-${term}-${year}-${examType}`
      });

      if (!res.data || res.data.length === 0) {
        throw new Error("No students found requiring academic support.");
      }

      await exportToPDF(res.data);

      toast({
        title: "Export successful",
        description: `Academic support list has been generated.`,
      });
      setIsOpen(false);
    } catch (error: any) {
      console.error("Export Error:", error);
      toast({
        title: "Export failed",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const exportToPDF = async (students: any[]) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.width;
    const margin = 14;
    
    // Group by class
    const groupedByClass: Record<string, any[]> = {};
    students.forEach(s => {
      if (!groupedByClass[s.class]) groupedByClass[s.class] = [];
      groupedByClass[s.class].push(s);
    });

    const addHeader = (doc: any) => {
      doc.setFillColor(239, 68, 68); // Red 500
      doc.rect(0, 0, pageWidth, 40, 'F');
      
      doc.setTextColor(255, 255, 255);
      doc.setFont(undefined, 'bold');
      doc.setFontSize(20);
      doc.text(schoolName.toUpperCase(), margin, 18);
      
      doc.setFontSize(10);
      doc.setFont(undefined, 'normal');
      doc.text("ACADEMIC SUPPORT & INTERVENTION LIST", margin, 25);
      
      doc.setFillColor(255, 255, 255, 0.2);
      doc.roundedRect(margin, 28, pageWidth - (margin * 2), 8, 1, 1, 'F');
      doc.setFontSize(8);
      const metaStr = `TERM: ${term} | YEAR: ${year} | ASSESSMENT: ${examType} | TARGET: BELOW 50%`;
      doc.text(metaStr, margin + 4, 33.5);
    };

    addHeader(doc);

    let currentY = 50;

    Object.entries(groupedByClass).sort(([a], [b]) => a.localeCompare(b)).forEach(([className, classStudents], idx) => {
      if (currentY > 250) {
        doc.addPage();
        addHeader(doc);
        currentY = 50;
      }

      doc.setFontSize(12);
      doc.setFont(undefined, 'bold');
      doc.setTextColor(30, 41, 59);
      doc.text(`Class: ${className}`, margin, currentY);
      
      autoTable(doc, {
        head: [["Student Name", "Average Score", "Status"]],
        body: classStudents.map(s => [
          s.name,
          `${s.average}%`,
          s.average < 40 ? "CRITICAL" : "AT RISK"
        ]),
        startY: currentY + 4,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [51, 65, 85], textColor: 255 },
        columnStyles: {
          1: { halign: 'center', fontStyle: 'bold' },
          2: { halign: 'center', fontStyle: 'bold' }
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            if (data.cell.text[0] === 'CRITICAL') {
              data.cell.styles.textColor = [239, 68, 68];
            } else {
              data.cell.styles.textColor = [245, 158, 11];
            }
          }
        }
      });

      currentY = (doc as any).lastAutoTable.finalY + 15;
    });

    const pageCount = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin - 20, doc.internal.pageSize.height - 10);
      doc.text("CONFIDENTIAL - FOR ACADEMIC INTERVENTION ONLY", margin, doc.internal.pageSize.height - 10);
    }

    doc.save(`Academic_Support_List_${term}_${year}.pdf`);
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button 
          variant="outline" 
          size="sm"
          className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-text-2)] shadow-none hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
          disabled={disabled}
        >
          <Download className="h-4 w-4" strokeWidth={1.5} />
          Export support list
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px] border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
        <DialogHeader>
          <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Export support list</DialogTitle>
          <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
            Download a PDF report of all students performing below 50%, grouped by their respective classes.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2">
          <div className="space-y-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="text-[color:var(--sa-text-3)]">Academic year</span>
              <span className="font-medium tabular-nums text-[color:var(--sa-text)]">{year}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="text-[color:var(--sa-text-3)]">Current term</span>
              <span className="font-medium text-[color:var(--sa-text)]">{term}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="text-[color:var(--sa-text-3)]">Assessment</span>
              <span className="font-medium text-[color:var(--sa-text)]">{examType}</span>
            </div>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="ghost"
            onClick={() => setIsOpen(false)}
            className="h-9 text-sm font-medium text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
          >
            Cancel
          </Button>
          <Button 
            onClick={handleExport}
            disabled={isGenerating}
            className="h-9 bg-[color:var(--sa-accent)] px-4 text-sm font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                Generating
              </>
            ) : (
              "Download PDF"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
