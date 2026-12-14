import React, { useState, useEffect } from 'react';
import {
  Bell,
  Menu,
  X,
  Search,
  LogOut,
  User,
  Settings,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Info,
  CheckCircle,
  XCircle,
  GraduationCap
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import ThemeToggle from '@/components/navigation/ThemeToggle';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { Notification } from '@shared/api';
import { useToast } from "@/components/ui/use-toast";
import { syncFetch } from '@/lib/syncService';
import { OfflineIndicator } from '@/components/navigation/OfflineIndicator';
import { getSubdomainUrl } from '@/lib/subdomain';

interface SchoolAdminNavbarProps {
  isSidebarOpen: boolean;
  setIsSidebarOpen: (isOpen: boolean) => void;
  activeTab: string;
  setActiveTab?: (tab: string) => void;
  onSelectStudent?: (id: string | null) => void;
  onSelectTeacher?: (id: string | null) => void;
  onLogout: () => void;
}

export default function SchoolAdminNavbar({
  isSidebarOpen,
  setIsSidebarOpen,
  activeTab,
  setActiveTab,
  onSelectStudent,
  onSelectTeacher,
  onLogout
}: SchoolAdminNavbarProps) {
  const [user, setUser] = useState<{
    firstName: string;
    lastName: string;
    role: string;
    secondaryRole?: string | null;
    email: string;
    profileImage?: string;
    schoolName?: string;
  } | null>(null);

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    students: any[],
    teachers: any[]
  }>({ students: [], teachers: [] });
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const { toast } = useToast();

  useEffect(() => {
    fetchUserProfile();
    fetchNotifications();
  }, []);

  const fetchUserProfile = async () => {
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) return;

      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .single();

      if (error) throw error;

      if (profile) {
        const names = (profile.full_name || 'Admin User').split(' ');
        setUser({
          firstName: names[0],
          lastName: names.length > 1 ? names.slice(1).join(' ') : '',
          role: profile.role || 'School Admin',
          secondaryRole: profile.secondary_role,
          email: authUser.email || '',
          profileImage: profile.avatar_url,
          schoolName: profile.school?.name
        });
      }
    } catch (error) {
      console.error('Error fetching profile:', error);
    }
  };

  const fetchNotifications = async () => {
    setIsLoadingNotifications(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch('/api/school/notifications', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: 'school-notifications'
      });

      setNotifications(data || []);
      setUnreadCount((data || []).filter((n: Notification) => !n.is_read).length);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setIsLoadingNotifications(false);
    }
  };

  const markAsRead = async (id: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const result = await syncFetch(`/api/school/notifications/${id}/read`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));

      if (result.offline) {
        toast({ title: "Offline mode", description: "Notification mark-as-read queued for sync." });
      }
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length < 2) {
      setSearchResults({ students: [], teachers: [] });
      setIsSearchOpen(false);
      return;
    }

    setIsSearchOpen(true);
    setIsSearching(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const data = await syncFetch(`/api/school/search?q=${encodeURIComponent(query)}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        },
        cacheKey: `school-search-${query}`
      });

      if (data) {
        setSearchResults(data);
      }
    } catch (error) {
      console.error('Search error:', error);
    } finally {
      setIsSearching(false);
    }
  };

  const getPageTitle = (tab: string) => {
    switch (tab) {
      case 'dashboard': return 'Dashboard';
      case 'students': return 'Student management';
      case 'teachers': return 'Teacher management';
      case 'academics': return 'Academics and results';
      case 'finance': return 'Financial overview';
      case 'reports': return 'Academic performance';
      case 'calendar': return 'School calendar';
      case 'ministry-calendar': return 'Ministry calendar';
      case 'settings': return 'System settings';
      case 'gradebook': return 'Gradebook';
      case 'fees': return 'School fees';
      case 'feeding_program': return 'Feeding program';
      case 'tuckshop': return 'Tuckshop';
      case 'accommodation': return 'Accommodation';
      case 'website': return 'Website';
      case 'data-audit': return 'Data audit';
      case 'leaves': return 'Leave requests';
      case 'applications': return 'Applications';
      default: return 'Dashboard';
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'warning': return <AlertTriangle className="h-4 w-4 text-amber-600" strokeWidth={1.5} />;
      case 'error': return <XCircle className="h-4 w-4 text-[color:var(--sa-negative)]" strokeWidth={1.5} />;
      case 'success': return <CheckCircle className="h-4 w-4 text-[color:var(--sa-positive)]" strokeWidth={1.5} />;
      default: return <Info className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />;
    }
  };

  const displayUser = user || {
    firstName: 'Admin',
    lastName: 'User',
    role: 'Loading',
    secondaryRole: null,
    email: '',
    profileImage: undefined
  };

  return (
    <header className="bg-[color:var(--sa-card)] border-b border-[color:var(--sa-hairline)] sticky top-0 z-50">
      <div className="px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Wordmark and school context */}
          <div className="flex items-center gap-2 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-9 w-9 shrink-0 text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              aria-label={isSidebarOpen ? 'Close navigation' : 'Open navigation'}
            >
              {isSidebarOpen ? <X className="h-[18px] w-[18px]" strokeWidth={1.5} /> : <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} />}
            </Button>
            <div className="hidden sm:flex items-center gap-2.5 min-w-0">
              <GraduationCap className="h-[18px] w-[18px] shrink-0 text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[15px] font-semibold text-[color:var(--sa-text)]">MUCHI</span>
                <span className="text-xs text-[color:var(--sa-text-3)] truncate max-w-[160px]">
                  {displayUser.schoolName || 'School administration'}
                </span>
              </div>
            </div>

            <div className="hidden md:flex items-center ml-2 pl-4 border-l border-[color:var(--sa-hairline)]">
              <span className="sa-register-rule text-sm font-medium text-[color:var(--sa-text)]">
                {getPageTitle(activeTab)}
              </span>
            </div>
          </div>

          {/* Search */}
          <div className="hidden md:flex flex-1 max-w-sm mx-4">
            <Popover open={isSearchOpen} onOpenChange={setIsSearchOpen}>
              <PopoverTrigger asChild>
                <div className="relative w-full">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <Input
                    type="search"
                    placeholder="Search"
                    className="h-9 w-full pl-9 rounded-lg bg-[color:var(--sa-raised)] border-[color:var(--sa-hairline)] text-sm text-[color:var(--sa-text)] placeholder:text-[color:var(--sa-text-3)] focus-visible:ring-2 focus-visible:ring-[color:var(--sa-accent)] focus-visible:ring-offset-0"
                    value={searchQuery}
                    onChange={(e) => handleSearch(e.target.value)}
                  />
                </div>
              </PopoverTrigger>
              <PopoverContent
                className="w-[320px] md:w-[360px] p-0 bg-[color:var(--sa-card)] border-[color:var(--sa-hairline)]"
                align="start"
                onOpenAutoFocus={(e) => e.preventDefault()}
                onCloseAutoFocus={(e) => e.preventDefault()}
              >
                <div className="px-3 py-2.5 border-b border-[color:var(--sa-hairline)]">
                  <p className="text-xs font-medium text-[color:var(--sa-text-3)]">Search results</p>
                </div>
                <div className="max-h-[300px] overflow-y-auto py-1">
                  {isSearching ? (
                    <div className="p-4 flex justify-center">
                      <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-text-3)]" />
                    </div>
                  ) : searchResults.students.length === 0 && searchResults.teachers.length === 0 ? (
                    <div className="px-3 py-6 text-center text-sm text-[color:var(--sa-text-3)]">
                      No results found
                    </div>
                  ) : (
                    <>
                      {searchResults.students.length > 0 && (
                        <div className="py-1">
                          <p className="px-3 py-1 text-xs font-medium text-[color:var(--sa-text-3)]">Students</p>
                          {searchResults.students.map(student => (
                            <button
                              key={student.id}
                              type="button"
                              className="w-full px-3 h-9 text-left flex justify-between items-center gap-3 hover:bg-[color:var(--sa-raised)] sa-ease"
                              onClick={() => {
                                if (setActiveTab) setActiveTab('students');
                                if (onSelectStudent) onSelectStudent(student.id);
                                setIsSearchOpen(false);
                                setSearchQuery('');
                              }}
                            >
                              <span className="text-sm text-[color:var(--sa-text)] truncate">{student.full_name}</span>
                              <span className="text-xs text-[color:var(--sa-text-3)] tabular-nums shrink-0">{student.grade}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.teachers.length > 0 && (
                        <div className="py-1">
                          <p className="px-3 py-1 text-xs font-medium text-[color:var(--sa-text-3)]">Teachers</p>
                          {searchResults.teachers.map(teacher => (
                            <button
                              key={teacher.id}
                              type="button"
                              className="w-full px-3 h-9 text-left flex justify-between items-center gap-3 hover:bg-[color:var(--sa-raised)] sa-ease"
                              onClick={() => {
                                if (setActiveTab) setActiveTab('teachers');
                                if (onSelectTeacher) onSelectTeacher(teacher.id);
                                setIsSearchOpen(false);
                                setSearchQuery('');
                              }}
                            >
                              <span className="text-sm text-[color:var(--sa-text)] truncate">{teacher.full_name}</span>
                              <span className="text-xs text-[color:var(--sa-text-3)] shrink-0">{teacher.subject}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* User tools */}
          <div className="flex items-center gap-1 sm:gap-2">
            <div className="hidden sm:block">
              <OfflineIndicator />
            </div>

            <div className="hidden sm:block">
              <ThemeToggle />
            </div>

            {/* Notifications */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-9 w-9 text-[color:var(--sa-text-2)] hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)] sa-ease"
                  aria-label="Notifications"
                >
                  <Bell className="h-[18px] w-[18px]" strokeWidth={1.5} />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 h-1.5 w-1.5 bg-[color:var(--sa-negative)] rounded-full" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-80 max-h-[400px] overflow-y-auto bg-[color:var(--sa-card)] border-[color:var(--sa-hairline)]"
              >
                <DropdownMenuLabel className="flex justify-between items-center px-3 py-2 text-sm font-medium text-[color:var(--sa-text)]">
                  <span>Notifications</span>
                  {unreadCount > 0 && (
                    <span className="text-xs font-normal text-[color:var(--sa-text-3)] tabular-nums">{unreadCount} new</span>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-[color:var(--sa-hairline)]" />
                {isLoadingNotifications ? (
                  <div className="p-4 flex justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-text-3)]" />
                  </div>
                ) : notifications.length > 0 ? (
                  <div className="grid gap-0.5 p-1">
                    {notifications.map((notification) => (
                      <DropdownMenuItem
                        key={notification.id}
                        className={cn(
                          "cursor-pointer flex flex-col items-start gap-1 p-2.5 rounded-lg sa-ease",
                          !notification.is_read ? "bg-[color:var(--sa-raised)]" : ""
                        )}
                        onClick={() => markAsRead(notification.id)}
                      >
                        <div className="flex w-full items-start gap-2">
                          <span className="mt-0.5 shrink-0">{getNotificationIcon(notification.type)}</span>
                          <div className="flex-1 min-w-0 space-y-1">
                            <p className="text-sm font-medium leading-snug text-[color:var(--sa-text)]">
                              {notification.title}
                            </p>
                            <p className="text-xs text-[color:var(--sa-text-2)] line-clamp-2">
                              {notification.message}
                            </p>
                            <p className="text-xs text-[color:var(--sa-text-3)] tabular-nums">
                              {new Date(notification.created_at).toLocaleString()}
                            </p>
                          </div>
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-8 text-center text-sm text-[color:var(--sa-text-3)] flex flex-col items-center gap-2">
                    <Bell className="h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <span>No notifications</span>
                  </div>
                )}
                <DropdownMenuSeparator className="bg-[color:var(--sa-hairline)]" />
                <DropdownMenuItem className="w-full cursor-pointer justify-center text-sm font-medium text-[color:var(--sa-accent-text)]">
                  View all notifications
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Profile */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="flex items-center gap-2 h-9 px-2 hover:bg-[color:var(--sa-raised)] sa-ease"
                >
                  <Avatar className="h-8 w-8 border border-[color:var(--sa-hairline)]">
                    <AvatarImage src={displayUser.profileImage} />
                    <AvatarFallback className="text-xs">{displayUser.firstName[0]}{displayUser.lastName ? displayUser.lastName[0] : ''}</AvatarFallback>
                  </Avatar>
                  <div className="hidden sm:block text-left leading-tight">
                    <p className="text-sm font-medium text-[color:var(--sa-text)]">
                      {displayUser.firstName} {displayUser.lastName}
                    </p>
                    <p className="text-xs text-[color:var(--sa-text-3)] mt-0.5">
                      {displayUser.role}
                    </p>
                  </div>
                  <ChevronDown className="h-4 w-4 text-[color:var(--sa-text-3)] hidden sm:block" strokeWidth={1.5} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 bg-[color:var(--sa-card)] border-[color:var(--sa-hairline)]"
              >
                <DropdownMenuLabel className="text-xs font-medium text-[color:var(--sa-text-3)]">My account</DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-[color:var(--sa-hairline)]" />
                <DropdownMenuItem
                  className="cursor-pointer text-sm text-[color:var(--sa-text)] focus:bg-[color:var(--sa-raised)]"
                  onClick={() => setActiveTab && setActiveTab('profile')}
                >
                  <User className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <span>Profile</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer text-sm text-[color:var(--sa-text)] focus:bg-[color:var(--sa-raised)]"
                  onClick={() => setActiveTab && setActiveTab('settings')}
                >
                  <Settings className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <span>Settings</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="bg-[color:var(--sa-hairline)]" />
                <DropdownMenuItem
                  className="cursor-pointer text-sm text-[color:var(--sa-text)] focus:bg-[color:var(--sa-raised)]"
                  onClick={() => {
                    window.location.href = getSubdomainUrl('teacher');
                  }}
                >
                  <GraduationCap className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                  <span>Switch to teacher portal</span>
                </DropdownMenuItem>

                <div className="sm:hidden px-2 py-1.5 flex items-center justify-between">
                  <div className="flex items-center text-sm text-[color:var(--sa-text)]">
                    <Settings className="mr-2 h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <span>Dark mode</span>
                  </div>
                  <ThemeToggle />
                </div>
                <DropdownMenuSeparator className="bg-[color:var(--sa-hairline)]" />
                <DropdownMenuItem
                  onClick={onLogout}
                  className="cursor-pointer text-sm text-[color:var(--sa-negative)] focus:text-[color:var(--sa-negative)] focus:bg-[color:var(--sa-raised)]"
                >
                  <LogOut className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  <span>Log out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </header>
  );
}
