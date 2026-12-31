import React, { useState, useEffect } from 'react';
import { 
  Bell, 
  Menu, 
  Search, 
  LogOut, 
  User, 
  Settings, 
  HelpCircle,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Info,
  CheckCircle,
  X,
  XCircle,
  Building,
  Users,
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
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { Notification } from '@shared/api';
import { useToast } from "@/components/ui/use-toast";
import { OfflineIndicator } from '@/components/navigation/OfflineIndicator';

interface SystemAdminNavbarProps {
  isSidebarOpen: boolean;
  setIsSidebarOpen: (isOpen: boolean) => void;
  activeTab: string;
  setActiveTab?: (tab: string) => void;
  onLogout: () => void;
}

export default function SystemAdminNavbar({
  isSidebarOpen,
  setIsSidebarOpen,
  activeTab,
  setActiveTab,
  onLogout
}: SystemAdminNavbarProps) {
  const [user, setUser] = useState<{
    firstName: string;
    lastName: string;
    role: string;
    email: string;
    profileImage?: string;
  } | null>(null);

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    schools: any[],
    users: any[]
  }>({ schools: [], users: [] });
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
        // Split full name if possible
        const names = (profile.full_name || 'System Admin').split(' ');
        setUser({
          firstName: names[0],
          lastName: names.length > 1 ? names.slice(1).join(' ') : '',
          role: 'System Administrator',
          email: authUser.email || '',
          profileImage: profile.avatar_url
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

      const response = await fetch('/api/admin/notifications', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) throw new Error('Failed to fetch notifications');
      
      const data: Notification[] = await response.json();
      setNotifications(data);
      setUnreadCount(data.filter(n => !n.is_read).length);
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

      await fetch(`/api/admin/notifications/${id}/read`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length < 2) {
      setSearchResults({ schools: [], users: [] });
      setIsSearchOpen(false);
      return;
    }

    setIsSearchOpen(true);
    setIsSearching(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch(`/api/admin/search?q=${encodeURIComponent(query)}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setSearchResults(data);
      }
    } catch (error) {
      console.error('Search error:', error);
    } finally {
      setIsSearching(false);
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'warning': return <AlertTriangle className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.5} />;
      case 'error': return <XCircle className="h-4 w-4 text-destructive shrink-0" strokeWidth={1.5} />;
      case 'success': return <CheckCircle className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.5} />;
      default: return <Info className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.5} />;
    }
  };

  const pageLabels: Record<string, string> = {
    'dashboard': 'Dashboard',
    'schools': 'Schools management',
    'prospects': 'Prospects & CRM',
    'finances': 'Business finances',
    'business-advisor': 'Business advisor',
    'users': 'User directory',
    'infrastructure': 'Infrastructure',
    'settings': 'Global settings',
    'security': 'Security & access',
    'database': 'Database',
    'logs': 'System logs',
  };

  // Fallback user if loading
  const displayUser = user || {
    firstName: 'System',
    lastName: 'Admin',
    role: 'Loading...',
    email: '',
    profileImage: undefined
  };

  return (
    <header className="bg-background border-b border-border sticky top-0 z-50">
      <div className="px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo and Portal Name */}
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="sm"
              className="lg:hidden"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            >
              {isSidebarOpen ? <X className="h-[18px] w-[18px]" strokeWidth={1.5} /> : <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} />}
            </Button>
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-[18px] w-[18px] text-primary" strokeWidth={1.5} />
              <h1 className="text-[17px] font-medium leading-none text-foreground">
                MUCHI System Admin
              </h1>
            </div>
            {/* Breadcrumb */}
            <div className="hidden md:flex items-center text-sm text-muted-foreground ml-4 border-l pl-4 border-border">
              <span className="font-medium text-foreground">{pageLabels[activeTab] || activeTab}</span>
            </div>
          </div>

          {/* Search Bar (Center) */}
          <div className="hidden md:flex flex-1 max-w-md mx-8">
            <Popover open={isSearchOpen} onOpenChange={setIsSearchOpen}>
              <PopoverTrigger asChild>
                <div className="relative w-full">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                  <Input
                    type="search"
                    placeholder="Search schools, users"
                    className="w-full pl-9 bg-muted/40 border-border"
                    value={searchQuery}
                    onChange={(e) => handleSearch(e.target.value)}
                  />
                </div>
              </PopoverTrigger>
              <PopoverContent className="w-[300px] md:w-[400px] p-0" align="start">
                <div className="p-4 border-b">
                  <p className="text-sm font-medium text-muted-foreground">Search Results</p>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  {isSearching ? (
                    <div className="p-4 flex justify-center">
                      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                  ) : (
                    <>
                      {searchResults.schools.length === 0 && searchResults.users.length === 0 ? (
                        <div className="p-4 text-center text-sm text-muted-foreground">
                          No results found
                        </div>
                      ) : (
                        <>
                          {searchResults.schools.length > 0 && (
                            <div className="py-2">
                              <h4 className="px-4 py-1 text-xs font-medium text-muted-foreground">Schools</h4>
                              {searchResults.schools.map(school => (
                                <div 
                                  key={school.id} 
                                  className="px-4 py-2 hover:bg-muted cursor-pointer flex justify-between items-center"
                                  onClick={() => {
                                    if (setActiveTab) setActiveTab('schools');
                                    setIsSearchOpen(false);
                                  }}
                                >
                                  <div className="flex items-center gap-2">
                                    <Building className="h-4 w-4 text-muted-foreground" />
                                    <span className="text-sm font-medium">{school.name}</span>
                                  </div>
                                  <Badge variant="outline" className="text-xs">{school.plan}</Badge>
                                </div>
                              ))}
                            </div>
                          )}
                          {searchResults.users.length > 0 && (
                            <div className="py-2">
                              <h4 className="px-4 py-1 text-xs font-medium text-muted-foreground">Users</h4>
                              {searchResults.users.map(user => (
                                <div 
                                  key={user.id} 
                                  className="px-4 py-2 hover:bg-muted cursor-pointer flex justify-between items-center"
                                  onClick={() => {
                                    if (setActiveTab) setActiveTab('users');
                                    setIsSearchOpen(false);
                                  }}
                                >
                                  <div className="flex items-center gap-2">
                                    <Users className="h-4 w-4 text-muted-foreground" />
                                    <span className="text-sm font-medium">{user.full_name || user.email}</span>
                                  </div>
                                  <Badge variant="outline" className="text-xs">{user.role}</Badge>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* User Menu */}
          <div className="flex items-center gap-2 sm:gap-4">
            <OfflineIndicator />
            <ThemeToggle />
            
            {/* Notifications */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="relative">
                  <Bell className="h-[18px] w-[18px]" strokeWidth={1.5} />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 bg-primary rounded-full" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 max-h-[400px] overflow-y-auto">
                <DropdownMenuLabel className="flex justify-between items-center">
                  <span>Notifications</span>
                  {unreadCount > 0 && (
                    <span className="text-xs text-muted-foreground tabular-nums">{unreadCount} unread</span>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {isLoadingNotifications ? (
                  <div className="p-4 flex justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : notifications.length > 0 ? (
                  <div className="grid gap-1">
                    {notifications.map((notification) => (
                      <DropdownMenuItem 
                        key={notification.id} 
                        className={cn(
                          "cursor-pointer flex flex-col items-start gap-1 p-3",
                          !notification.is_read ? "bg-muted/50" : ""
                        )}
                        onClick={() => markAsRead(notification.id)}
                      >
                        <div className="flex w-full items-start gap-2">
                          {getNotificationIcon(notification.type)}
                          <div className="flex-1 space-y-1">
                            <p className={cn("text-sm leading-none", !notification.is_read ? "font-medium" : "text-muted-foreground")}>
                              {notification.title}
                            </p>
                            <p className="text-xs text-muted-foreground line-clamp-2">
                              {notification.message}
                            </p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {new Date(notification.created_at).toLocaleString()}
                            </p>
                          </div>
                          {!notification.is_read && (
                            <div className="h-1.5 w-1.5 rounded-full bg-primary mt-1.5" />
                          )}
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                    <Bell className="h-8 w-8 opacity-20" />
                    <span>No new notifications</span>
                  </div>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="w-full text-center cursor-pointer justify-center text-primary font-medium">
                  View all notifications
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="flex items-center gap-2 px-2">
                  <Avatar className="h-8 w-8 border border-border">
                    <AvatarImage src={displayUser.profileImage} />
                    <AvatarFallback className="text-xs">{displayUser.firstName[0]}{displayUser.lastName ? displayUser.lastName[0] : ''}</AvatarFallback>
                  </Avatar>
                  <div className="hidden sm:block text-left">
                    <p className="text-sm font-medium text-foreground leading-none">
                      {displayUser.firstName} {displayUser.lastName}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {displayUser.role}
                    </p>
                  </div>
                  <ChevronDown className="h-4 w-4 text-muted-foreground hidden sm:block" strokeWidth={1.5} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>My Account</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  <span>Profile</span>
                </DropdownMenuItem>
                <DropdownMenuItem 
                  className="cursor-pointer"
                  onClick={() => setActiveTab && setActiveTab('settings')}
                >
                  <Settings className="mr-2 h-4 w-4" />
                  <span>Settings</span>
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer">
                  <HelpCircle className="mr-2 h-4 w-4" />
                  <span>Help & Support</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onLogout} className="text-red-600 focus:text-red-600 cursor-pointer">
                  <LogOut className="mr-2 h-4 w-4" />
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
