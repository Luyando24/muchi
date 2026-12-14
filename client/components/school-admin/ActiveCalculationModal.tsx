import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/components/ui/use-toast';
import {
  Loader2,
  CheckCircle2,
  Clock,
  Zap,
  RefreshCw,
  Building2,
  Layers,
  Activity,
  Check,
  FileText,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface ActiveWorkerProgressData {
  isCalculating: boolean;
  currentSchoolId: string | null;
  currentSchoolName: string | null;
  currentClassLabel: string | null;
  queuedSchoolsCount: number;
  isCompilingPdf?: boolean;
  activePdfSchoolId?: string | null;
  activePdfClassLabel?: string | null;
  priorityQueue?: {
    position: number;
    schoolId: string;
    schoolName: string;
    isNext: boolean;
  }[];
  schools?: {
    id: string;
    name: string;
    isCurrent: boolean;
    isPrioritized: boolean;
    priorityPosition: number | null;
    isNextPriority: boolean;
  }[];
  activeSchoolStatus: {
    schoolId: string;
    schoolName: string;
    isSameSchool?: boolean;
    totalClasses: number;
    calculatedClasses: number;
    remainingClasses: number;
    progressPercentage: number;
    isCompleted: boolean;
    isCurrentlyCalculating: boolean;
    currentClassLabel: string | null;
    estimatedTimeText: string;
    // PDF build process metrics
    totalPdfs?: number;
    builtPdfs?: number;
    remainingPdfs?: number;
    pdfProgressPercentage?: number;
    isPdfCompleted?: boolean;
    isCurrentlyBuildingPdf?: boolean;
    activePdfLabel?: string | null;
    estPdfTimeText?: string;
    terms: {
      term: string;
      academicYear: string;
      totalClasses: number;
      calculatedClasses: number;
      remainingClasses: number;
      classes: {
        classId: string;
        className: string;
        examType: string;
        isCalculated: boolean;
        isPdfReady?: boolean;
        cachedAt: string | null;
        studentCount: number;
      }[];
    }[];
  } | null;
}

interface ActiveCalculationModalProps {
  isOpen: boolean;
  onClose: () => void;
  endpointUrl?: string; // default '/api/school/results/active-worker-progress'
  onPrioritized?: () => void;
}

export default function ActiveCalculationModal({
  isOpen,
  onClose,
  endpointUrl = '/api/school/results/active-worker-progress',
  onPrioritized,
}: ActiveCalculationModalProps) {
  const [data, setData] = useState<ActiveWorkerProgressData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSettingPriority, setIsSettingPriority] = useState(false);
  const { toast } = useToast();

  const fetchProgress = async () => {
    try {
      setIsLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch(endpointUrl, {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Failed to fetch active worker progress:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSetPriority = async () => {
    try {
      setIsSettingPriority(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch('/api/school/results/prioritize-precompute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({}),
      });

      if (res.ok) {
        toast({
          title: 'Next priority set',
          description: 'Your school is now #1 next in line for calculation and PDF compilation.',
        });
        await fetchProgress();
        onPrioritized?.();
      } else {
        toast({
          title: 'Priority update failed',
          description: 'Could not prioritize the school at this moment.',
          variant: 'destructive',
        });
      }
    } catch (err) {
      console.error('Error setting priority:', err);
      toast({
        title: 'Network Error',
        description: 'Failed to communicate with calculation service.',
        variant: 'destructive',
      });
    } finally {
      setIsSettingPriority(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchProgress();
      const interval = setInterval(() => {
        if (document.visibilityState === 'visible') fetchProgress();
      }, 10000);
      return () => clearInterval(interval);
    }
  }, [isOpen, endpointUrl]);

  const activeStatus = data?.activeSchoolStatus;
  const isCalculating = data?.isCalculating || !!data?.currentSchoolName;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] gap-0 overflow-y-auto rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-0 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
        {/* Header */}
        <div className="border-b border-[color:var(--sa-hairline)] p-6 pb-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Activity className="mt-1 h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
              <div>
                <DialogTitle className="flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                  Real-time calculation progress
                  {isCalculating && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-positive)]" />
                  )}
                </DialogTitle>
                <DialogDescription className="mt-1 text-xs text-[color:var(--sa-text-3)]">
                  Live background worker stream calculating student scores, rankings and report cards
                </DialogDescription>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchProgress}
              disabled={isLoading}
              className="h-8 gap-1.5 border-[color:var(--sa-hairline)] text-xs font-medium shadow-none"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-6 p-6">
          {!isCalculating && !activeStatus ? (
            <div className="rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-4 py-12 text-center">
              <CheckCircle2 className="mx-auto h-5 w-5 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
              <h3 className="mt-3 text-sm font-medium text-[color:var(--sa-text)]">Calculation worker idle</h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-[color:var(--sa-text-3)]">
                All submitted classes and school report cards across the system are currently up to date.
              </p>
            </div>
          ) : (
            <>
              {/* Active School Card */}
              <div className="space-y-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                        Active school
                      </span>
                      {data?.queuedSchoolsCount ? (
                        <span className="text-xs text-[color:var(--sa-text-3)]">
                          {data.queuedSchoolsCount} more schools queued
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-2 flex items-center gap-2 text-base font-medium text-[color:var(--sa-text)]">
                      <Building2 className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                      {data?.currentSchoolName || activeStatus?.schoolName || 'Active School'}
                    </h3>
                  </div>

                  {data?.currentClassLabel && (
                    <div className="flex items-center gap-2.5 self-start rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-3 py-2 sm:self-auto">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                      <div className="text-left">
                        <div className="text-xs text-[color:var(--sa-text-3)]">Computing class</div>
                        <div className="max-w-[220px] truncate text-xs font-medium text-[color:var(--sa-text)]">
                          {data.currentClassLabel}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Stage 1: Calculation Progress bar */}
                {activeStatus && (
                  <div className="space-y-2 border-t border-[color:var(--sa-hairline)] pt-4">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[color:var(--sa-text-2)]">
                        Stage 1: Scores and rankings ({activeStatus.calculatedClasses} of {activeStatus.totalClasses} classes calculated)
                      </span>
                      <span className="font-medium tabular-nums text-[color:var(--sa-accent-text)]">
                        {activeStatus.progressPercentage}%
                      </span>
                    </div>
                    <Progress value={activeStatus.progressPercentage} className="h-2 bg-[color:var(--sa-raised)] [&>div]:bg-[color:var(--sa-accent)]" />
                    <div className="flex items-center justify-between gap-3 pt-0.5 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                      <span>{activeStatus.remainingClasses} classes remaining</span>
                      <span>Est: {activeStatus.estimatedTimeText}</span>
                    </div>
                  </div>
                )}

                {/* Stage 2: Background PDF Compilation bar */}
                {activeStatus && (
                  <div className="space-y-2 border-t border-[color:var(--sa-hairline)] pt-4">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[color:var(--sa-text-2)]">
                        <span>Stage 2: Pre-built PDFs ({activeStatus.builtPdfs ?? 0} of {activeStatus.totalClasses} compiled)</span>
                        {(activeStatus.isCurrentlyBuildingPdf || data?.isCompilingPdf) && (
                          <span className="flex items-center gap-1 text-xs text-[color:var(--sa-text-3)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} /> Compiling: {activeStatus.activePdfLabel || data?.activePdfClassLabel}
                          </span>
                        )}
                      </div>
                      <span className="font-medium tabular-nums text-[color:var(--sa-text-2)]">
                        {activeStatus.pdfProgressPercentage ?? 0}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--sa-raised)]">
                      <div
                        className={`sa-ease h-full rounded-full ${
                          activeStatus.isPdfCompleted ? 'bg-[color:var(--sa-positive)]' : 'bg-[color:var(--sa-accent)]'
                        }`}
                        style={{ width: `${activeStatus.pdfProgressPercentage ?? 0}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-0.5 text-xs tabular-nums text-[color:var(--sa-text-3)]">
                      <span>{activeStatus.remainingPdfs ?? 0} PDFs remaining</span>
                      <span>Est: {activeStatus.estPdfTimeText || 'Calculating…'}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Priority Queue & Next Priority Controller */}
              <div className="space-y-4 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-5">
                <div className="flex flex-col justify-between gap-2 border-b border-[color:var(--sa-hairline)] pb-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <div>
                      <h4 className="text-sm font-medium text-[color:var(--sa-text)]">
                        Calculation and PDF priority queue
                      </h4>
                      <p className="text-xs text-[color:var(--sa-text-3)]">
                        Schools scheduled to calculate and build PDFs immediately next in line
                      </p>
                    </div>
                  </div>
                  {data?.priorityQueue && data.priorityQueue.length > 0 && (
                    <span className="inline-flex items-center self-start rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2.5 py-1 text-xs tabular-nums text-[color:var(--sa-text-2)] sm:self-auto">
                      {data.priorityQueue.length} {data.priorityQueue.length === 1 ? 'school' : 'schools'} queued
                    </span>
                  )}
                </div>

                {/* Current #1 Next Priority Banner */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-medium text-[color:var(--sa-text-3)]">
                      #1 next in line
                    </span>
                    <span className="text-xs font-medium text-[color:var(--sa-text)]">
                      {data?.priorityQueue && data.priorityQueue.length > 0
                        ? data.priorityQueue[0].schoolName
                        : 'Default queue order (no manual priority set)'}
                    </span>
                  </div>
                  {data?.priorityQueue && data.priorityQueue.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-accent-text)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--sa-accent)]" />
                      Next up
                    </span>
                  )}
                </div>

                {/* Prioritize Action for User's School */}
                <div className="flex flex-col items-center justify-between gap-3 border-t border-[color:var(--sa-hairline)] pt-4 sm:flex-row">
                  <p className="text-xs text-[color:var(--sa-text-3)]">
                    Need your school's report cards immediately? Prioritize your school as #1 next in line.
                  </p>
                  <Button
                    onClick={handleSetPriority}
                    disabled={isSettingPriority || activeStatus?.isSameSchool}
                    className="h-9 w-full shrink-0 gap-1.5 bg-[color:var(--sa-accent)] text-xs font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease sm:w-auto"
                  >
                    {isSettingPriority ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Zap className="h-4 w-4" strokeWidth={1.5} />
                    )}
                    {activeStatus?.isSameSchool ? 'Your school is currently active' : 'Prioritize my school'}
                  </Button>
                </div>
              </div>

              {/* Class by Class Checklist for the Active School */}
              {activeStatus && activeStatus.terms && activeStatus.terms.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-3)]">
                      <Layers className="h-4 w-4" strokeWidth={1.5} />
                      Class breakdown for {activeStatus.schoolName}
                    </h4>
                    <span className="text-xs text-[color:var(--sa-text-3)]">
                      Updates every 10 seconds
                    </span>
                  </div>

                  <div className="max-h-[300px] space-y-3 overflow-y-auto pr-1">
                    {activeStatus.terms.map((termGroup) => (
                      <div
                        key={`${termGroup.term}-${termGroup.academicYear}`}
                        className="space-y-2.5 rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4"
                      >
                        <div className="flex items-center justify-between gap-3 border-b border-[color:var(--sa-hairline)] pb-2 text-xs">
                          <span className="font-medium text-[color:var(--sa-text)]">
                            {termGroup.term} ({termGroup.academicYear})
                          </span>
                          <span className="tabular-nums text-[color:var(--sa-text-3)]">
                            {termGroup.calculatedClasses} / {termGroup.totalClasses} calculated
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {termGroup.classes.map((cls) => {
                            const isBeingComputedNow = data?.currentClassLabel?.includes(cls.className);

                            return (
                              <div
                                key={`${cls.classId}-${cls.examType}`}
                                className={`sa-ease flex items-center justify-between rounded-lg border p-2 text-xs ${
                                  cls.isCalculated
                                    ? 'border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] text-[color:var(--sa-text)]'
                                    : isBeingComputedNow
                                    ? 'border-[color:var(--sa-accent)]/30 bg-[color:var(--sa-accent)]/5 text-[color:var(--sa-text)]'
                                    : 'border-[color:var(--sa-hairline)] bg-transparent text-[color:var(--sa-text-3)]'
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate pr-2">
                                  {cls.isCalculated ? (
                                    <Check className="h-4 w-4 shrink-0 text-[color:var(--sa-positive)]" strokeWidth={1.5} />
                                  ) : isBeingComputedNow ? (
                                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
                                  ) : (
                                    <Clock className="h-4 w-4 shrink-0 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                  )}
                                  <span className="truncate font-medium">{cls.className}</span>
                                  <span className="shrink-0 text-xs text-[color:var(--sa-text-3)]">({cls.examType})</span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {cls.isPdfReady && (
                                    <span className="rounded border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-1.5 py-0.5 text-xs text-[color:var(--sa-text-2)]">
                                      PDF
                                    </span>
                                  )}
                                  <span className="text-xs font-medium">
                                    {cls.isCalculated ? 'Ready' : isBeingComputedNow ? 'Calculating' : 'Waiting'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-4">
          <Button onClick={onClose} variant="outline" size="sm" className="h-9 border-[color:var(--sa-hairline)] text-sm font-medium shadow-none">
            Close monitor
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
