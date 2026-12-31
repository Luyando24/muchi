import React from 'react';
import { MessageSquare } from 'lucide-react';

export default function FloatingAdvisorChat({ sharedData }: { sharedData?: any }) {
  const handleOpenAdvisor = () => {
    const isSubdomain = window.location.hostname.startsWith('system.');
    const path = isSubdomain ? '/business-advisor' : '/system-admin/business-advisor';
    const url = `${window.location.origin}${path}`;
    window.open(url, '_blank');
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      <button
        onClick={handleOpenAdvisor}
        className="h-12 w-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.14)] transition-colors hover:bg-primary/90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        title="Open business advisor in a new tab"
      >
        <MessageSquare className="h-[18px] w-[18px]" strokeWidth={1.5} />
      </button>
    </div>
  );
}
