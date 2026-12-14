import React, { useState } from 'react';
import { 
  Download, 
  FileText, 
  FileSpreadsheet, 
  Table as TableIcon, 
  Calendar, 
  BookOpen, 
  GraduationCap,
  Loader2,
  CheckCircle2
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
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { syncFetch } from '@/lib/syncService';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { cn } from "@/lib/utils";

interface ExportModalProps {
  term: string;
  year: string;
  examType: string;
  classId: string;
  className: string;
  gradeLevel?: string;
  gradeName?: string;
  subjectId?: string;
  subjectName?: string;
  schoolName: string;
  disabled?: boolean;
}

type ExportFormat = 'excel' | 'pdf' | 'csv';

export default function ExportMasterSheetModal({ 
  term, 
  year, 
  examType, 
  classId, 
  className,
  gradeLevel,
  gradeName,
  subjectId,
  subjectName,
  schoolName,
  disabled 
}: ExportModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('excel');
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
        classId,
        gradeLevel: gradeLevel || "all",
        subjectId: subjectId || "all",
        export: "true"
      });

      const res = await syncFetch(`/api/school/reports/master-scoresheet?${queryParams.toString()}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
        cacheKey: `export-cache-${term}-${year}-${examType}-${classId}-${gradeLevel}-${subjectId}`
      });

      if (!res.students || res.students.length === 0) {
        throw new Error("No student records found to export.");
      }

      if (selectedFormat === 'excel') await exportToExcel(res);
      else if (selectedFormat === 'pdf') await exportToPDF(res);
      else if (selectedFormat === 'csv') await exportToCSV(res);

      toast({
        title: "Export successful",
        description: `Your ${selectedFormat.toUpperCase()} file has been generated.`,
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

  const exportToExcel = async (data: any) => {
    const { subjects, students } = data;
    
    // 1. Prepare Headers
    const headers = ["Rank", "Student Name", "Class", ...subjects.map((s: any) => s.name), "Total", "Average (%)"];
    
    // 2. Prepare Data Rows
    const rows = students.map((s: any) => [
      s.rank,
      s.name,
      s.className,
      ...subjects.map((sub: any) => s.grades[sub.id] !== undefined ? s.grades[sub.id] : "-"),
      s.total,
      s.average
    ]);

    // 3. Create Workbook
    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Master Score Sheet");

    // 4. Basic Styling (using SheetJS standard properties)
    const wscols = [
      { wch: 6 }, // Rank
      { wch: 30 }, // Name
      { wch: 15 }, // Class
      ...subjects.map(() => ({ wch: 10 })), // Subjects
      { wch: 8 }, // Total
      { wch: 10 } // Average
    ];
    worksheet['!cols'] = wscols;

    const fileName = `Master_Score_Sheet_${term}_${year}_${examType.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(workbook, fileName);

    // Add Grading Scale Sheet
    if (data.scales && data.scales.length > 0) {
      const scaleHeaders = ["Grade", "Min %", "Max %", "Points", "Description"];
      const scaleRows = data.scales.map((s: any) => [
        s.grade, 
        s.min_percentage, 
        s.max_percentage, 
        s.points || "-", 
        s.description || "-"
      ]);
      const scaleSheet = XLSX.utils.aoa_to_sheet([scaleHeaders, ...scaleRows]);
      XLSX.utils.book_append_sheet(workbook, scaleSheet, "Grading Scale");
      
      // Save again with the new sheet if possible, or just re-save
      XLSX.writeFile(workbook, fileName);
    }
  };

  const exportToPDF = async (data: any) => {
    const { subjects, students } = data;
    const doc = new jsPDF({ orientation: 'landscape' });
    
    const getGradePDFInfo = (pct: number) => {
      const scales = data.scales || [];
      const scale = scales.find((s: any) => pct >= s.min_percentage && pct <= s.max_percentage);
      
      if (scale) {
        const desc = (scale.description || "").toLowerCase();
        if (desc.includes('distinction')) return { label: scale.grade, color: [16, 185, 129] };
        if (desc.includes('merit')) return { label: scale.grade, color: [37, 99, 235] };
        if (desc.includes('credit')) return { label: scale.grade, color: [79, 70, 229] };
        if (desc.includes('pass')) return { label: scale.grade, color: [249, 115, 22] };
        if (desc.includes('fail')) return { label: scale.grade, color: [239, 68, 68] };
        return { label: scale.grade, color: [100, 116, 139] };
      }
      return { label: 'N/A', color: [150, 150, 150] };
    };

    const tableColumn = ["Rank", "Student Name", "Class", ...subjects.map((s: any) => s.name), "Avg (%)"];
    
    const tableRows = students.map((s: any) => {
      const avgInfo = getGradePDFInfo(s.average);
      return [
        `#${s.rank}`,
        [s.name, s.studentNumber || ""],
        s.className,
        ...subjects.map((sub: any) => {
          const score = s.grades[sub.id];
          if (score === undefined) return "-";
          const info = getGradePDFInfo(score);
          return [`${score}%`, info.label];
        }),
        [`${s.average}%`, avgInfo.label]
      ];
    });

    const addHeader = (doc: any) => {
      // School Info (Left)
      doc.setFont(undefined, 'bold');
      doc.setFontSize(22);
      doc.setTextColor(40);
      doc.text(schoolName || "SCHOOL MASTER SCORE SHEET", 14, 18);
      
      doc.setFont(undefined, 'normal');
      doc.setFontSize(10);
      doc.setTextColor(100);
      const metaStr = `${term} | ${year} | ${examType} | Class: ${className}`;
      doc.text(metaStr, 14, 25);
      doc.text(`Generated on ${new Date().toLocaleString()}`, 14, 30);

      // Performance Summary (Right)
      const stats = {
        distinction: students.filter((s: any) => s.average >= 75).length,
        merit: students.filter((s: any) => s.average >= 60 && s.average < 75).length,
        credit: students.filter((s: any) => s.average >= 50 && s.average < 60).length,
        pass: students.filter((s: any) => s.average >= 40 && s.average < 50).length,
        fail: students.filter((s: any) => s.average < 40).length,
      };

      const startX = 220;
      doc.setFontSize(9);
      doc.setTextColor(40);
      doc.setFont(undefined, 'bold');
      doc.text("PERFORMANCE SUMMARY", startX, 15);
      
      doc.setFont(undefined, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(80);
      
      const summaryItems = [
        { label: "High Achievers:", value: students.filter((s: any) => s.average >= 75).length },
        { label: "Passing:", value: students.filter((s: any) => s.average >= 40).length },
        { label: "Under-performing:", value: students.filter((s: any) => s.average < 40).length },
      ];

      summaryItems.forEach((item, index) => {
        const y = 20 + (index * 3.5);
        doc.text(item.label, startX, y);
        doc.setFont(undefined, 'bold');
        doc.text(item.value.toString(), startX + 25, y);
        doc.setFont(undefined, 'normal');
      });
      
      doc.setLineWidth(0.3);
      doc.line(14, 38, 282, 38);
    };

    const totalCols = tableColumn.length;
    let fontSize = totalCols > 20 ? 6 : totalCols > 15 ? 7 : totalCols > 10 ? 8 : 9;

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 42,
      theme: 'grid',
      styles: { 
        fontSize: fontSize, 
        cellPadding: 2,
        lineWidth: 0.05,
        lineColor: [220, 220, 220],
        valign: 'middle',
        halign: 'center',
        minCellHeight: 12
      },
      headStyles: { fillColor: [79, 70, 229], textColor: 255, halign: 'center', fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 12, fontStyle: 'bold', textColor: [100, 116, 139] }, // Rank (#)
        1: { cellWidth: 45, halign: 'left', fontStyle: 'bold' }, // Student Name
        2: { cellWidth: 18 }, // Class
      },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const isScoreColumn = data.column.index >= 3;
          if (isScoreColumn && Array.isArray(data.cell.raw)) {
             // Suppress default text so we can draw custom badges in didDrawCell
             data.cell.text = [];
          }
        }
      },
      didDrawCell: (data) => {
        if (data.section === 'body') {
          const isScoreColumn = data.column.index >= 3;
          if (isScoreColumn && Array.isArray(data.cell.raw)) {
            const [scoreStr, label] = data.cell.raw;
            if (scoreStr === "-") {
              // Draw simple hyphen for missing grades
              doc.setTextColor(200, 200, 200);
              doc.setFontSize(fontSize);
              doc.text("-", data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, { align: 'center' });
              return;
            }

            const score = parseFloat(scoreStr.replace('%', ''));
            const info = getGradePDFInfo(score);
            const { x, y, width, height } = data.cell;

            // 1. Draw Percentage (Top)
            doc.setFont(undefined, 'bold');
            doc.setFontSize(fontSize);
            doc.setTextColor(info.color[0], info.color[1], info.color[2]);
            doc.text(scoreStr, x + width / 2, y + 4.5, { align: 'center' });

            // 2. Draw Badge Background (Bottom)
            const badgeW = width * 0.85;
            const badgeH = 3.5;
            const badgeX = x + (width - badgeW) / 2;
            const badgeY = y + 6;
            
            doc.setFillColor(info.color[0], info.color[1], info.color[2]);
            // doc.roundedRect is available in standard jsPDF
            (doc as any).roundedRect(badgeX, badgeY, badgeW, badgeH, 1, 1, 'F');

            // 3. Draw Grade Label (Inside Badge)
            doc.setFont(undefined, 'bold');
            doc.setFontSize(fontSize - 3); // Smaller for badge
            doc.setTextColor(255, 255, 255);
            doc.text(label, x + width / 2, badgeY + 2.5, { align: 'center' });
          }
        }
      },
      didDrawPage: (data) => {
        if (data.pageNumber === 1) addHeader(doc);
        const pageSize = doc.internal.pageSize;
        const pageHeight = pageSize.height || pageSize.getHeight();
        doc.setFontSize(8);
        doc.setTextColor(150);
        doc.text("MUCHI LMS - Official Academic Score Sheet", 14, pageHeight - 10);
        doc.text(`Page ${data.pageNumber}`, pageSize.width - 25, pageHeight - 10);
      },
    });

    // Add Grading Scale Legend at the end of PDF
    const finalY = (doc as any).lastAutoTable.finalY + 15;
    const pageHeight = doc.internal.pageSize.height;
    
    // Add new page if legend won't fit
    if (finalY + 30 > pageHeight) {
      doc.addPage();
      addHeader(doc);
    }

    const legendY = finalY + 10 > pageHeight ? 45 : finalY;
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(40);
    doc.text("ACADEMIC GRADING SCALE LEGEND", 14, legendY);

    const grades = (data.scales || []).map((s: any) => {
       const desc = (s.description || "").toLowerCase();
       let color = [100, 116, 139];
       if (desc.includes('distinction')) color = [16, 185, 129];
       else if (desc.includes('merit')) color = [37, 99, 235];
       else if (desc.includes('credit')) color = [79, 70, 229];
       else if (desc.includes('pass')) color = [249, 115, 22];
       else if (desc.includes('fail')) color = [239, 68, 68];
       
       return { 
         label: s.grade, 
         range: `${s.min_percentage}% - ${s.max_percentage}%`, 
         color 
       };
    });

    grades.forEach((g, index) => {
      const gx = 14 + (index * 55);
      const gy = legendY + 8;
      
      // Draw Color Badge
      doc.setFillColor(g.color[0], g.color[1], g.color[2]);
      (doc as any).roundedRect(gx, gy, 12, 5, 1, 1, 'F');
      
      doc.setFontSize(7);
      doc.setTextColor(255, 255, 255);
      doc.setFont(undefined, 'bold');
      doc.text(g.label, gx + 6, gy + 3.5, { align: 'center' });
      
      doc.setTextColor(80);
      doc.setFontSize(8);
      doc.setFont(undefined, 'normal');
      doc.text(g.range, gx + 15, gy + 3.5);
    });

    doc.save(`Master_Sheet_${term}_${year}.pdf`);
  };

  const exportToCSV = async (data: any) => {
    const { subjects, students } = data;
    const headers = ["Rank", "Name", "Class", ...subjects.map((s: any) => s.name), "Total", "Average"];
    const rows = students.map((s: any) => [
      s.rank,
      `"${s.name}"`,
      `"${s.className}"`,
      ...subjects.map((sub: any) => s.grades[sub.id] !== undefined ? s.grades[sub.id] : "-"),
      s.total,
      s.average
    ]);
    
    const csvContent = "data:text/csv;charset=utf-8," 
      + headers.join(",") + "\n"
      + rows.map(r => r.join(",")).join("\n");
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Master_Score_Sheet_${term}_${year}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button 
          variant="outline" 
          className="h-9 w-full border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium text-[color:var(--sa-text)] shadow-none hover:bg-[color:var(--sa-raised)] md:w-auto sa-ease"
          disabled={disabled}
        >
          <Download className="h-4 w-4" strokeWidth={1.5} />
          Download report
        </Button>
      </DialogTrigger>
      <DialogContent className="overflow-hidden border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-0 shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:max-w-[550px]">
        <DialogHeader className="p-6 pb-0">
          <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">Download master sheet</DialogTitle>
          <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">
            Select your preferred file format for the master score sheet.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 p-6">
          {/* Metadata Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <GraduationCap className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Target grade</p>
                <p className="truncate text-sm font-medium text-[color:var(--sa-text)]">{gradeName || 'All grades'}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <GraduationCap className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Target class</p>
                <p className="truncate text-sm font-medium text-[color:var(--sa-text)]">{className || 'Entire school'}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <BookOpen className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Target subject</p>
                <p className="truncate text-sm font-medium text-[color:var(--sa-text)]">{subjectName || 'All subjects'}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Calendar className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Academic period</p>
                <p className="truncate text-sm font-medium tabular-nums text-[color:var(--sa-text)]">{term} {year}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <BookOpen className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Assessment</p>
                <p className="truncate text-sm font-medium text-[color:var(--sa-text)]">{examType}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--sa-text-3)]">Status</p>
                <p className="flex items-center gap-1.5 text-sm font-medium text-[color:var(--sa-positive)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                  Finalized
                </p>
              </div>
            </div>
          </div>

          {/* Format Selection */}
          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => setSelectedFormat('excel')}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-lg border p-4 sa-ease",
                selectedFormat === 'excel'
                  ? "border-[color:var(--sa-accent)] bg-[color:var(--sa-raised)]"
                  : "border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-raised)]"
              )}
            >
              <FileSpreadsheet
                className={cn(
                  "h-4 w-4",
                  selectedFormat === 'excel' ? "text-[color:var(--sa-accent-text)]" : "text-[color:var(--sa-text-3)]"
                )}
                strokeWidth={1.5}
              />
              <span className={cn(
                "text-xs font-medium",
                selectedFormat === 'excel' ? "text-[color:var(--sa-text)]" : "text-[color:var(--sa-text-2)]"
              )}>Excel</span>
            </button>

            <button
              onClick={() => setSelectedFormat('pdf')}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-lg border p-4 sa-ease",
                selectedFormat === 'pdf'
                  ? "border-[color:var(--sa-accent)] bg-[color:var(--sa-raised)]"
                  : "border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-raised)]"
              )}
            >
              <FileText
                className={cn(
                  "h-4 w-4",
                  selectedFormat === 'pdf' ? "text-[color:var(--sa-accent-text)]" : "text-[color:var(--sa-text-3)]"
                )}
                strokeWidth={1.5}
              />
              <span className={cn(
                "text-xs font-medium",
                selectedFormat === 'pdf' ? "text-[color:var(--sa-text)]" : "text-[color:var(--sa-text-2)]"
              )}>PDF</span>
            </button>

            <button
              onClick={() => setSelectedFormat('csv')}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-lg border p-4 sa-ease",
                selectedFormat === 'csv'
                  ? "border-[color:var(--sa-accent)] bg-[color:var(--sa-raised)]"
                  : "border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-raised)]"
              )}
            >
              <TableIcon
                className={cn(
                  "h-4 w-4",
                  selectedFormat === 'csv' ? "text-[color:var(--sa-accent-text)]" : "text-[color:var(--sa-text-3)]"
                )}
                strokeWidth={1.5}
              />
              <span className={cn(
                "text-xs font-medium",
                selectedFormat === 'csv' ? "text-[color:var(--sa-text)]" : "text-[color:var(--sa-text-2)]"
              )}>CSV</span>
            </button>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-6 sm:gap-2">
          <Button 
            variant="outline" 
            onClick={() => setIsOpen(false)}
            disabled={isGenerating}
            className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm font-medium shadow-none hover:bg-[color:var(--sa-raised)] sa-ease"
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
                Processing
              </>
            ) : (
              <>
                Confirm and download
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
