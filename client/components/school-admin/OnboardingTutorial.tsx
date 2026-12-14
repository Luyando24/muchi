import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  CheckCircle2, 
  Users, 
  GraduationCap, 
  Settings, 
  Globe, 
  LayoutDashboard,
  ArrowRight,
  Sparkles,
  Play,
  FileSpreadsheet,
  BookOpen
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';

interface Step {
  title: string;
  description: string;
  icon: any;
  targetId?: string;
  tab?: string;
}

const steps: Step[] = [
  {
    title: "Welcome to MUCHI",
    description: "We are glad to have your institution on board. This quick tour will help you set up your school for success.",
    icon: LayoutDashboard,
    tab: "dashboard"
  },
  {
    title: "Import students",
    description: "Start by adding your students. Open the Students tab to bulk import your student body from an Excel file.",
    icon: Users,
    targetId: "sidebar-students",
    tab: "students"
  },
  {
    title: "Manage teachers",
    description: "Add your teaching staff and assign them to subjects and classes in the Teachers module.",
    icon: GraduationCap,
    targetId: "sidebar-teachers",
    tab: "teachers"
  },
  {
    title: "Academics and results",
    description: "Set up your academic structure. Manage subjects, grading scales and examination results to keep track of student performance.",
    icon: BookOpen,
    targetId: "sidebar-academics",
    tab: "academics"
  },
  {
    title: "Institutional branding",
    description: "Go to Settings to add your school logo, motto and contact details for official reports.",
    icon: Settings,
    targetId: "sidebar-settings",
    tab: "settings"
  },
  {
    title: "Your school website",
    description: "Every school on MUCHI gets its own public website. Use the Website tab to manage your public presence.",
    icon: Globe,
    targetId: "sidebar-website",
    tab: "website"
  }
];

interface OnboardingTutorialProps {
  onComplete: () => void;
  onStepChange?: (tab: string) => void;
  userId: string;
}

export default function OnboardingTutorial({ onComplete, onStepChange, userId }: OnboardingTutorialProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [isFinishing, setIsFinishing] = useState(false);
  const [coords, setCoords] = useState<{ x: number, y: number, w: number, h: number, centered: boolean }>({ x: 0, y: 0, w: 0, h: 0, centered: true });

  const calculatePosition = () => {
    const activeStep = steps[currentStep];
    if (!activeStep.targetId) {
      setCoords({ x: 0, y: 0, w: 0, h: 0, centered: true });
      return;
    }

    const element = document.getElementById(activeStep.targetId);
    if (element) {
      const rect = element.getBoundingClientRect();
      const isMobile = window.innerWidth < 1024;

      if (isMobile) {
        setCoords({ x: rect.left, y: rect.top, w: rect.width, h: rect.height, centered: true });
      } else {
        setCoords({ 
          x: rect.left, 
          y: rect.top, 
          w: rect.width,
          h: rect.height,
          centered: false 
        });
      }
    } else {
      setCoords({ x: 0, y: 0, w: 0, h: 0, centered: true });
    }
  };

  useEffect(() => {
    const timer = setTimeout(calculatePosition, 400); 
    window.addEventListener('resize', calculatePosition);
    window.addEventListener('scroll', calculatePosition, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', calculatePosition);
      window.removeEventListener('scroll', calculatePosition, true);
    };
  }, [currentStep]);

  const handleNext = async () => {
    if (currentStep < steps.length - 1) {
      const nextStepIndex = currentStep + 1;
      setCurrentStep(nextStepIndex);
      
      if (onStepChange && steps[nextStepIndex].tab) {
        onStepChange(steps[nextStepIndex].tab!);
      }
    } else {
      setIsFinishing(true);
      try {
        const { error } = await supabase
          .from('profiles')
          .update({ has_completed_onboarding: true })
          .eq('id', userId);
        
        if (error) throw error;
        
        if (onStepChange) onStepChange('dashboard');
        onComplete();
      } catch (error) {
        console.error('Error completing onboarding:', error);
        if (onStepChange) onStepChange('dashboard');
        onComplete();
      }
    }
  };

  const activeStep = steps[currentStep];

  const modalHeightEstimate = 500; 
  const margin = 20;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  
  const clampedY = coords.centered 
    ? vh / 2 
    : Math.max(
        modalHeightEstimate / 2 + margin,
        Math.min(
          coords.y + coords.h / 2,
          vh - modalHeightEstimate / 2 - margin
        )
      );

  const cardX = coords.centered ? '50%' : (coords.x + coords.w + 40);
  const cardY = clampedY;
  const arrowYOffset = !coords.centered ? (coords.y + coords.h / 2) - clampedY : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
      {/* 
          SVG Mask System for 100% Clarity 
          We use an SVG mask to define the 'hole'. 
          The hole is black (transparent in mask) and the rest is white (opaque in mask).
      */}
      <svg className="absolute inset-0 h-full w-full">
        <defs>
          <mask id="spotlight-mask">
            {/* The white part covers the whole screen (showing the overlay) */}
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {/* The black part creates the transparency (the 'hole') */}
            {!coords.centered && (
              <motion.rect
                initial={false}
                animate={{
                  x: coords.x - 12,
                  y: coords.y - 12,
                  width: coords.w + 24,
                  height: coords.h + 24,
                }}
                rx="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect 
          x="0" 
          y="0" 
          width="100%" 
          height="100%" 
          fill="rgba(17, 24, 39, 0.6)" 
          mask="url(#spotlight-mask)"
        />
      </svg>

      {/* Pointer to the highlighted item */}
      {!coords.centered && (
        <motion.div
          initial={false}
          animate={{
            top: coords.y + coords.h / 2,
            left: coords.x + coords.w + 15,
          }}
          className="pointer-events-none absolute z-[102] flex h-8 w-8 -translate-y-1/2 items-center justify-center"
        >
          <div className="h-3 w-3 rounded-full border-2 border-[color:var(--sa-card)] bg-[color:var(--sa-accent)]" />
        </motion.div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0 }}
          animate={{ 
            opacity: 1,
            left: cardX,
            top: cardY,
            translateX: coords.centered ? '-50%' : '0%',
            translateY: '-50%'
          }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto fixed z-[103] w-full max-w-sm"
        >
          <Card className="relative flex max-h-[calc(100vh-40px)] flex-col overflow-hidden rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            {!coords.centered && (
              <div 
                style={{ top: `calc(50% + ${arrowYOffset}px)` }}
                className="absolute left-[-8px] z-10 h-4 w-4 -translate-y-1/2 rotate-45 border-b border-l border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)]" 
              />
            )}
            
            <div className="h-1 w-full bg-[color:var(--sa-raised)]">
              <motion.div 
                className="h-full bg-[color:var(--sa-accent)]"
                initial={{ width: 0 }}
                animate={{ width: `${((currentStep + 1) / steps.length) * 100}%` }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              />
            </div>
            
            <CardHeader className="relative px-5 pb-3 pt-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <activeStep.icon className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                <span className="text-xs font-medium tabular-nums text-[color:var(--sa-text-3)]">
                  Step {currentStep + 1} of {steps.length}
                </span>
              </div>
              
              <CardTitle className="sa-register-rule inline-block self-start text-lg font-medium text-[color:var(--sa-text)]">
                {activeStep.title}
              </CardTitle>
            </CardHeader>
            
            <CardContent className="space-y-5 overflow-y-auto px-5 pb-5">
              <CardDescription className="text-sm leading-relaxed text-[color:var(--sa-text-2)]">
                {activeStep.description}
              </CardDescription>
              
              <Button 
                onClick={handleNext}
                className="h-9 w-full bg-[color:var(--sa-accent)] font-medium text-white shadow-none hover:bg-[color:var(--sa-accent)]/90 sa-ease"
                disabled={isFinishing}
              >
                {isFinishing ? (
                  "Almost there..."
                ) : currentStep === steps.length - 1 ? (
                  "Launch portal"
                ) : (
                  <>Continue <ArrowRight className="ml-2 h-4 w-4" strokeWidth={1.5} /></>
                )}
              </Button>
              
              {currentStep === 0 && (
                <div className="flex items-center justify-center gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] py-2 text-xs font-medium text-[color:var(--sa-text-2)]">
                  Mandatory institution setup
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
