import React, { useState, useEffect, useRef } from 'react';
import { 
  Globe, 
  FileText, 
  Plus, 
  Save, 
  Loader2, 
  Trash2, 
  Edit, 
  Eye, 
  Image as ImageIcon,
  Facebook,
  Twitter,
  Instagram,
  Linkedin,
  Mail,
  Phone,
  MapPin,
  Settings,
  List,
  Upload,
  X,
  ArrowLeft,
  Bold,
  Italic,
  Link as LinkIcon,
  Heading1,
  Heading2,
  List as ListIcon,
  ListOrdered,
  Quote,
  Code,
  Eraser,
  Briefcase,
  Calendar,
  AlertCircle
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from "@/components/ui/use-toast";
import { supabase } from '@/lib/supabase';
import { Tender } from '@shared/api';
import { processSchoolAsset } from '@/lib/uploadUtils';
import { syncFetch } from '@/lib/syncService';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';

interface WebsiteContent {
  hero_title?: string;
  hero_subtitle?: string;
  hero_image_url?: string;
  about_text?: string;
  contact_email?: string;
  contact_phone?: string;
  address?: string;
  facebook_url?: string;
  twitter_url?: string;
  instagram_url?: string;
  linkedin_url?: string;
  admissions_open?: boolean;
  admissions_title?: string;
  admissions_text?: string;
  apply_button_text?: string;
  admission_form_fields?: Array<{
    id: string;
    name: string;
    label: string;
    type: 'text' | 'number' | 'date' | 'email' | 'tel';
    required: boolean;
  }>;
  admission_required_documents?: Array<{
    id: string;
    name: string;
    label: string;
    required: boolean;
  }>;
}

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt?: string;
  cover_image_url?: string;
  status: 'Draft' | 'Published';
  published_at?: string;
  created_at: string;
  profiles?: {
    full_name: string;
  };
}

interface School {
  id: string;
  name: string;
  slug: string;
}

const quietCard = "rounded-xl border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none";
const fieldLabel = "text-sm font-normal text-[color:var(--sa-text-2)]";
const sectionLabel = "text-sm font-medium text-[color:var(--sa-text)]";
const quietInput = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const quietTextarea = "border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const quietSelect = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none";
const quietButton = "h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]";
const quietButtonSm = "h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]";
const accentButton = "h-9 bg-[color:var(--sa-accent)] font-medium text-white shadow-none sa-ease hover:bg-[color:var(--sa-accent)]/90";
const quietDialog = "border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-[0_8px_24px_rgba(0,0,0,0.08)]";
const chip = "inline-flex items-center rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] px-2 py-0.5 text-xs text-[color:var(--sa-text-2)]";

export default function WebsiteManagement() {
  const [activeTab, setActiveTab] = useState("content");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [school, setSchool] = useState<School | null>(null);
  const [content, setContent] = useState<WebsiteContent>({});
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [tenders, setTenders] = useState<Tender[]>([]);
  const { toast } = useToast();

  // Blog Post Editor State
  const [editingPost, setEditingPost] = useState<Partial<BlogPost> | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [isPreviewFormOpen, setIsPreviewFormOpen] = useState(false);
  
  // Tender Editor State
  const [editingTender, setEditingTender] = useState<Partial<Tender> | null>(null);
  const tenderDocInputRef = useRef<HTMLInputElement>(null);
  const isTenderEditorOpen = !!editingTender;

  const isEditorOpen = !!editingPost;
  const setIsEditorOpen = (open: boolean) => {
    if (!open) setEditingPost(null);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const headers = { 'Authorization': `Bearer ${session.access_token}` };

      const [contentData, postsData, schoolData] = await Promise.all([
        syncFetch('/api/school/website-content', { headers }),
        syncFetch('/api/school/blog-posts', { headers }),
        syncFetch('/api/school/settings', { headers })
      ]);

      if (contentData) setContent(contentData);
      if (postsData) setPosts(postsData);
      if (schoolData) setSchool(schoolData);
      
      const tendersData = await syncFetch('/api/school/tenders', { headers });
      if (tendersData) setTenders(tendersData);
    } catch (error) {
      console.error('Error fetching website data:', error);
      toast({ title: "Error", description: "Failed to load website data", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleContentSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch('/api/school/website-content', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(content)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Website content update queued offline." });
      } else {
        toast({ title: "Success", description: "Website content updated" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePostSave = async () => {
    if (!editingPost?.title || !editingPost?.content) {
      toast({ title: "Validation Error", description: "Title and content are required", variant: "destructive" });
      return;
    }

    setIsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const method = editingPost.id ? 'PUT' : 'POST';
      const url = editingPost.id ? `/api/school/blog-posts/${editingPost.id}` : '/api/school/blog-posts';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(editingPost)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: `Blog post ${editingPost.id ? 'update' : 'creation'} queued offline.` });
      } else {
        toast({ title: "Success", description: `Post ${editingPost.id ? 'updated' : 'created'} successfully` });
      }
      setEditingPost(null);
      fetchData(); // Refresh list
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePost = async (id: string) => {
    if (!confirm('Are you sure you want to delete this post?')) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/blog-posts/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Blog post deletion queued offline." });
      } else {
        setPosts(posts.filter(p => p.id !== id));
        toast({ title: "Success", description: "Post deleted" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      // Convert image to WebP and enforce 5MB limit
      const processedFile = await processSchoolAsset(file);

      const fileName = `${Math.random().toString(36).substring(2)}_${Date.now()}.webp`;
      const filePath = `blog-covers/${fileName}`;

      const { data, error } = await supabase.storage
        .from('school-assets')
        .upload(filePath, processedFile, {
          cacheControl: '31536000, immutable',
          upsert: false
        });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('school-assets')
        .getPublicUrl(data.path);

      if (editingPost) {
        setEditingPost({ ...editingPost, cover_image_url: publicUrl });
      }
      
      toast({ title: "Success", description: "Image uploaded successfully" });
    } catch (error: any) {
      toast({ title: "Upload Error", description: error.message, variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      // Convert image to WebP and enforce 5MB limit
      const processedFile = await processSchoolAsset(file);

      const fileName = `hero_${Math.random().toString(36).substring(2)}_${Date.now()}.webp`;
      const filePath = `hero-images/${fileName}`;

      const { data, error } = await supabase.storage
        .from('school-assets')
        .upload(filePath, processedFile, {
          cacheControl: '31536000, immutable',
          upsert: false
        });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('school-assets')
        .getPublicUrl(data.path);

      setContent({ ...content, hero_image_url: publicUrl });
      toast({ title: "Success", description: "Hero image uploaded successfully" });
    } catch (error: any) {
      toast({ title: "Upload Error", description: error.message, variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const handleTenderDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: "Upload error", description: "Document must be 10MB or smaller.", variant: "destructive" });
      e.target.value = '';
      return;
    }
    setIsUploading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `tender-documents/${Date.now()}_${safeName}`;
      const { data, error } = await supabase.storage
        .from('school-assets')
        .upload(filePath, file, {
          cacheControl: '31536000, immutable',
          upsert: false
        });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('school-assets')
        .getPublicUrl(data.path);

      setEditingTender(prev => (prev ? { ...prev, document_url: publicUrl } : prev));
      toast({ title: "Success", description: "Tender document uploaded" });
    } catch (error: any) {
      toast({ title: "Upload error", description: error.message, variant: "destructive" });
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleTenderSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTender?.title || !editingTender?.description || !editingTender?.deadline) {
      toast({ title: "Validation Error", description: "All marked fields are required", variant: "destructive" });
      return;
    }

    setIsSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const method = editingTender.id ? 'PUT' : 'POST';
      const url = editingTender.id ? `/api/school/tenders/${editingTender.id}` : '/api/school/tenders';

      const result = await syncFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(editingTender)
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: `Tender ${editingTender.id ? 'update' : 'publication'} queued offline.` });
      } else {
        toast({ title: "Success", description: `Tender ${editingTender.id ? 'updated' : 'published'} successfully` });
      }
      setEditingTender(null);
      fetchData();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTender = async (id: string) => {
    if (!confirm('Are you sure you want to delete this tender?')) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await syncFetch(`/api/school/tenders/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });

      if (result.offline) {
        toast({ title: "Offline Mode", description: "Tender deletion queued offline." });
      } else {
        setTenders(tenders.filter(t => t.id !== id));
        toast({ title: "Success", description: "Tender deleted" });
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-12">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sa-accent-text)]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[color:var(--sa-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="sa-register-rule inline-block text-2xl font-medium text-[color:var(--sa-text)]">Website management</h2>
          <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage your school's public presence and blog</p>
        </div>
        {school?.slug && (
          <Button 
            variant="outline" 
            className="h-9 gap-2 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] font-medium shadow-none sa-ease hover:bg-[color:var(--sa-raised)]"
            onClick={() => {
              const origin = window.location.origin;
              const url = `${origin}/${school.slug}`;
              window.open(url, '_blank');
            }}
          >
            <Globe className="h-4 w-4" strokeWidth={1.5} />
            View website
          </Button>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-6 h-10 rounded-lg bg-[color:var(--sa-raised)] p-1">
          <TabsTrigger
            value="content"
            className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
          >
            Website content
          </TabsTrigger>
          <TabsTrigger
            value="blog"
            className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
          >
            Blog posts
          </TabsTrigger>
          <TabsTrigger
            value="tenders"
            className="sa-ease rounded-md text-sm font-medium text-[color:var(--sa-text-2)] data-[state=active]:bg-[color:var(--sa-card)] data-[state=active]:text-[color:var(--sa-text)] data-[state=active]:shadow-none"
          >
            Tenders
          </TabsTrigger>
        </TabsList>

        <TabsContent value="content" className="mt-0">
          <form onSubmit={handleContentSave} className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card className={`${quietCard} overflow-hidden md:col-span-2`}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Hero section</CardTitle>
                <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Content that appears at the top of your homepage.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-4 md:col-span-2 lg:col-span-2">
                    <div className="space-y-2">
                      <Label htmlFor="hero_title" className={fieldLabel}>Headline</Label>
                      <Input 
                        id="hero_title" 
                        value={content.hero_title || ''} 
                        onChange={e => setContent({...content, hero_title: e.target.value})}
                        placeholder="e.g. Empowering future leaders"
                        className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-base font-medium shadow-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="hero_subtitle" className={fieldLabel}>Sub-headline</Label>
                      <Textarea 
                        id="hero_subtitle" 
                        value={content.hero_subtitle || ''} 
                        onChange={e => setContent({...content, hero_subtitle: e.target.value})}
                        placeholder="e.g. Exceptional education for the modern world."
                        className={`min-h-[100px] ${quietTextarea}`}
                      />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <Label className={sectionLabel}>Hero image</Label>
                    <div className="space-y-3">
                      <div className="group relative flex aspect-video flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                        {content.hero_image_url ? (
                          <>
                            <img src={content.hero_image_url} alt="Hero Preview" className="h-full w-full object-cover" />
                            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-[color:var(--sa-page)]/80 opacity-0 sa-ease group-hover:opacity-100">
                              <Button size="sm" variant="secondary" type="button" className="h-8 text-xs font-medium shadow-none" onClick={() => document.getElementById('hero-image-upload')?.click()}>Replace</Button>
                              <Button
                                size="sm"
                                variant="outline"
                                type="button"
                                className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-negative)] shadow-none sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                                onClick={() => setContent({...content, hero_image_url: ''})}
                              >
                                Remove
                              </Button>
                            </div>
                          </>
                        ) : (
                          <div className="p-4 text-center">
                            <ImageIcon className="mx-auto mb-2 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                            <p className="mb-4 text-xs text-[color:var(--sa-text-3)]">Recommended: 1920x1080px</p>
                            <Button size="sm" variant="outline" type="button" className={quietButtonSm} onClick={() => document.getElementById('hero-image-upload')?.click()} disabled={isUploading}>
                              {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                              Upload hero image
                            </Button>
                          </div>
                        )}
                        <Input 
                          type="file" 
                          accept="image/*" 
                          className="hidden" 
                          id="hero-image-upload" 
                          onChange={handleHeroImageUpload}
                        />
                      </div>
                      <Input
                        id="hero_image_url" 
                        value={content.hero_image_url || ''} 
                        onChange={e => setContent({...content, hero_image_url: e.target.value})}
                        placeholder="Or paste an image URL"
                        className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs shadow-none"
                      />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">About our school</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-5">
                <Label htmlFor="about_text" className={fieldLabel}>Detailed description</Label>
                <Textarea 
                  id="about_text" 
                  value={content.about_text || ''} 
                  onChange={e => setContent({...content, about_text: e.target.value})}
                  className={`min-h-[200px] ${quietTextarea}`}
                  placeholder="Share your school's history, mission and vision"
                />
              </CardContent>
            </Card>

            <Card className={quietCard}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Contact and location</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="space-y-2">
                  <Label htmlFor="contact_email" className={fieldLabel}>Public email</Label>
                  <Input 
                    id="contact_email" 
                    value={content.contact_email || ''} 
                    onChange={e => setContent({...content, contact_email: e.target.value})}
                    placeholder="contact@school.com"
                    className={quietInput}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contact_phone" className={fieldLabel}>Phone number</Label>
                  <Input 
                    id="contact_phone" 
                    value={content.contact_phone || ''} 
                    onChange={e => setContent({...content, contact_phone: e.target.value})}
                    placeholder="+260..."
                    className={quietInput}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="address" className={fieldLabel}>Address</Label>
                  <Input 
                    id="address" 
                    value={content.address || ''} 
                    onChange={e => setContent({...content, address: e.target.value})}
                    placeholder="123 Education Way, Lusaka"
                    className={quietInput}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className={`${quietCard} md:col-span-2`}>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0 border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Admissions customization</CardTitle>
                <div className="flex gap-2">
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm"
                    onClick={() => {
                      if(confirm('Are you sure you want to clear all custom fields and documents?')) {
                        setContent({...content, admission_form_fields: [], admission_required_documents: []});
                      }
                    }}
                    className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-negative)] shadow-none sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                  >
                    <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Clear all
                  </Button>
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm"
                    onClick={() => setIsPreviewFormOpen(true)}
                    className={quietButtonSm}
                  >
                    <Eye className="mr-2 h-4 w-4" strokeWidth={1.5} /> Preview form
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-6 pt-5">
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-4 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-4">
                      <div className="space-y-0.5">
                        <Label className={sectionLabel}>Admissions open</Label>
                        <p className="text-xs text-[color:var(--sa-text-3)]">Toggle visibility of the application form.</p>
                      </div>
                      <Button 
                        type="button"
                        variant={content.admissions_open ? "default" : "outline"}
                        onClick={() => setContent({...content, admissions_open: !content.admissions_open})}
                        className={`h-9 font-medium shadow-none sa-ease ${
                          content.admissions_open
                            ? 'bg-[color:var(--sa-accent)] text-white hover:bg-[color:var(--sa-accent)]/90'
                            : 'border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-card)]'
                        }`}
                      >
                        {content.admissions_open ? "Open" : "Closed"}
                      </Button>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="adm_title" className={fieldLabel}>Form title</Label>
                      <Input 
                        id="adm_title" 
                        value={content.admissions_title || ''} 
                        onChange={e => setContent({...content, admissions_title: e.target.value})}
                        placeholder="Online admission"
                        className={quietInput}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="adm_text" className={fieldLabel}>Form description</Label>
                      <Textarea 
                        id="adm_text" 
                        value={content.admissions_text || ''} 
                        onChange={e => setContent({...content, admissions_text: e.target.value})}
                        placeholder="Apply for the upcoming academic year."
                        className={`h-20 ${quietTextarea}`}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="btn_text" className={fieldLabel}>Button text</Label>
                      <Input 
                        id="btn_text" 
                        value={content.apply_button_text || ''} 
                        onChange={e => setContent({...content, apply_button_text: e.target.value})}
                        placeholder="Apply now"
                        className={quietInput}
                      />
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <Label className={sectionLabel}>Custom form fields</Label>
                        <Button 
                          type="button" 
                          variant="outline" 
                          size="sm"
                          onClick={() => {
                            const fields = content.admission_form_fields || [];
                            setContent({
                              ...content, 
                              admission_form_fields: [
                                ...fields, 
                                { id: Math.random().toString(36).substr(2, 9), name: '', label: '', type: 'text', required: true }
                              ]
                            });
                          }}
                          className={quietButtonSm}
                        >
                          <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add field
                        </Button>
                      </div>
                      <div className="space-y-3">
                        {(content.admission_form_fields || []).map((field, idx) => (
                          <div key={field.id} className="flex items-start gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                            <div className="grid flex-grow grid-cols-2 gap-2">
                              <Input 
                                placeholder="Label (e.g. Full name)" 
                                value={field.label}
                                onChange={e => {
                                  const fields = [...(content.admission_form_fields || [])];
                                  fields[idx].label = e.target.value;
                                  fields[idx].name = e.target.value.toLowerCase().replace(/\s+/g, '_');
                                  setContent({...content, admission_form_fields: fields});
                                }}
                                className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none"
                              />
                              <Select 
                                value={field.type} 
                                onValueChange={val => {
                                  const fields = [...(content.admission_form_fields || [])];
                                  fields[idx].type = val as any;
                                  setContent({...content, admission_form_fields: fields});
                                }}
                              >
                                <SelectTrigger className={quietSelect}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="text">Text</SelectItem>
                                  <SelectItem value="number">Number</SelectItem>
                                  <SelectItem value="date">Date</SelectItem>
                                  <SelectItem value="email">Email</SelectItem>
                                  <SelectItem value="tel">Phone</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <Button 
                              type="button" 
                              variant="ghost" 
                              size="sm" 
                              className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-card)] hover:text-[color:var(--sa-negative)]"
                              onClick={() => {
                                const fields = (content.admission_form_fields || []).filter((_, i) => i !== idx);
                                setContent({...content, admission_form_fields: fields});
                              }}
                            >
                              <X className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <Label className={sectionLabel}>Required documents</Label>
                        <Button 
                          type="button" 
                          variant="outline" 
                          size="sm"
                          onClick={() => {
                            const docs = content.admission_required_documents || [];
                            setContent({
                              ...content, 
                              admission_required_documents: [
                                ...docs, 
                                { id: Math.random().toString(36).substr(2, 9), name: '', label: '', required: true }
                              ]
                            });
                          }}
                          className={quietButtonSm}
                        >
                          <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> Add document
                        </Button>
                      </div>
                      <div className="space-y-3">
                        {(content.admission_required_documents || []).map((doc, idx) => (
                          <div key={doc.id} className="flex items-start gap-2 rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3">
                            <Input 
                              placeholder="Document name (e.g. Birth certificate)" 
                              value={doc.label}
                              onChange={e => {
                                const docs = [...(content.admission_required_documents || [])];
                                docs[idx].label = e.target.value;
                                docs[idx].name = e.target.value.toLowerCase().replace(/\s+/g, '_');
                                setContent({...content, admission_required_documents: docs});
                              }}
                              className="h-9 flex-grow border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-sm shadow-none"
                            />
                            <Button 
                              type="button" 
                              variant="ghost" 
                              size="sm" 
                              className="h-8 w-8 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-card)] hover:text-[color:var(--sa-negative)]"
                              onClick={() => {
                                const docs = (content.admission_required_documents || []).filter((_, i) => i !== idx);
                                setContent({...content, admission_required_documents: docs});
                              }}
                            >
                              <X className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className={`${quietCard} md:col-span-2`}>
              <CardHeader className="border-b border-[color:var(--sa-hairline)] pb-4">
                <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">Social media links</CardTitle>
              </CardHeader>
              <CardContent className="pt-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2 text-sm font-normal text-[color:var(--sa-text-2)]"><Facebook className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> Facebook</Label>
                    <Input 
                      value={content.facebook_url || ''} 
                      onChange={e => setContent({...content, facebook_url: e.target.value})}
                      placeholder="https://facebook.com/..."
                      className={quietInput}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2 text-sm font-normal text-[color:var(--sa-text-2)]"><Twitter className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> Twitter</Label>
                    <Input 
                      value={content.twitter_url || ''} 
                      onChange={e => setContent({...content, twitter_url: e.target.value})}
                      placeholder="https://twitter.com/..."
                      className={quietInput}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2 text-sm font-normal text-[color:var(--sa-text-2)]"><Instagram className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> Instagram</Label>
                    <Input 
                      value={content.instagram_url || ''} 
                      onChange={e => setContent({...content, instagram_url: e.target.value})}
                      placeholder="https://instagram.com/..."
                      className={quietInput}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2 text-sm font-normal text-[color:var(--sa-text-2)]"><Linkedin className="h-4 w-4 text-[color:var(--sa-text-3)]" strokeWidth={1.5} /> LinkedIn</Label>
                    <Input 
                      value={content.linkedin_url || ''} 
                      onChange={e => setContent({...content, linkedin_url: e.target.value})}
                      placeholder="https://linkedin.com/..."
                      className={quietInput}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-end pt-2 md:col-span-2">
              <Button type="submit" disabled={isSaving} className={`w-full md:w-auto px-4 ${accentButton}`}>
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Save className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                Save website settings
              </Button>
            </div>
          </form>
        </TabsContent>

        <TabsContent value="blog" className="mt-0 space-y-6">
          {!editingPost ? (
            <>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="sa-register-rule inline-block text-base font-medium text-[color:var(--sa-text)]">Blog posts</h3>
                  <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage and publish articles for your school</p>
                </div>
                <Button onClick={() => setEditingPost({ status: 'Draft', content: '' })} className={accentButton}>
                  <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> New post
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {posts.length === 0 ? (
                  <Card className="col-span-full rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-12 text-center shadow-none">
                    <FileText className="mx-auto mb-4 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <h4 className="text-base font-medium text-[color:var(--sa-text)]">No posts found</h4>
                    <p className="mb-6 mt-1 text-sm text-[color:var(--sa-text-3)]">Start by creating your first blog article.</p>
                    <Button variant="outline" className={quietButton} onClick={() => setEditingPost({ status: 'Draft', content: '' })}>Create first post</Button>
                  </Card>
                ) : (
                  posts.map(post => (
                    <Card key={post.id} className={`${quietCard} overflow-hidden`}>
                      <div className="relative aspect-video overflow-hidden border-b border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                        {post.cover_image_url ? (
                          <img src={post.cover_image_url} alt={post.title} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center">
                            <ImageIcon className="h-8 w-8 text-[color:var(--sa-text-3)] opacity-40" strokeWidth={1.5} />
                          </div>
                        )}
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-2 py-0.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              post.status === 'Published' ? 'bg-[color:var(--sa-positive)]' : 'bg-amber-500'
                            }`}
                          />
                          {post.status}
                        </span>
                      </div>
                      <CardHeader className="p-5 pb-2">
                        <CardTitle className="line-clamp-1 text-base font-medium text-[color:var(--sa-text)]">{post.title}</CardTitle>
                        <CardDescription className="flex items-center gap-2 text-xs text-[color:var(--sa-text-3)]">
                          {post.profiles?.full_name || 'Admin'} • {new Date(post.created_at).toLocaleDateString()}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-5 pt-0">
                        <p className="mb-4 line-clamp-2 text-sm text-[color:var(--sa-text-2)]">
                          {post.excerpt || "No excerpt provided."}
                        </p>
                        <div className="flex justify-between gap-2 border-t border-[color:var(--sa-hairline)] pt-4">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingPost(post)}
                            className="h-8 text-xs font-medium text-[color:var(--sa-text-2)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]"
                          >
                            <Edit className="mr-2 h-4 w-4" strokeWidth={1.5} /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeletePost(post.id)}
                            className="h-8 text-xs font-medium text-[color:var(--sa-negative)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                          >
                            <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Delete
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </>
          ) : (
            <Card className={`${quietCard} overflow-hidden`}>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0 border-b border-[color:var(--sa-hairline)] p-5">
                <div className="flex items-center gap-4">
                  <Button variant="ghost" size="sm" onClick={() => setEditingPost(null)} className="h-8 w-8 p-0">
                    <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                  <div>
                    <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">{editingPost.id ? 'Edit blog post' : 'Create new post'}</CardTitle>
                    <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Draft and customize your school's article.</CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" onClick={() => setEditingPost(null)} disabled={isSaving} className={quietButton}>Cancel</Button>
                  <Button onClick={handlePostSave} disabled={isSaving} className={accentButton}>
                    {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Save className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                    {editingPost.id ? 'Update changes' : 'Publish article'}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                  {/* Left Column: Post Details */}
                  <div className="space-y-6 lg:col-span-2">
                    <div className="space-y-2">
                      <Label htmlFor="post-title" className={fieldLabel}>Title</Label>
                      <Input
                        id="post-title"
                        value={editingPost.title || ''}
                        onChange={e => setEditingPost({...editingPost, title: e.target.value})}
                        className="h-10 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-base font-medium shadow-none"
                        placeholder="Post title"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Label className={fieldLabel}>Article content</Label>
                        <div className="flex items-center gap-0.5 rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-1">
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Bold" onClick={() => document.execCommand('bold')}><Bold className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Italic" onClick={() => document.execCommand('italic')}><Italic className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Heading 1" onClick={() => document.execCommand('formatBlock', false, 'H1')}><Heading1 className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Heading 2" onClick={() => document.execCommand('formatBlock', false, 'H2')}><Heading2 className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Bullet List" onClick={() => document.execCommand('insertUnorderedList')}><ListIcon className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Ordered List" onClick={() => document.execCommand('insertOrderedList')}><ListOrdered className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <div className="mx-1 h-4 w-px bg-[color:var(--sa-hairline)]" />
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Quote" onClick={() => document.execCommand('formatBlock', false, 'BLOCKQUOTE')}><Quote className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Code" onClick={() => document.execCommand('formatBlock', false, 'PRE')}><Code className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-text)]" title="Link" onClick={() => {
                            const url = prompt('Enter URL:');
                            if (url) document.execCommand('createLink', false, url);
                          }}><LinkIcon className="h-4 w-4" strokeWidth={1.5} /></Button>
                          <div className="mx-1 h-4 w-px bg-[color:var(--sa-hairline)]" />
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-[color:var(--sa-text-3)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]" title="Clear Formatting" onClick={() => document.execCommand('removeFormat')}><Eraser className="h-4 w-4" strokeWidth={1.5} /></Button>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button 
                            variant={isPreview ? "default" : "outline"} 
                            size="sm" 
                            className={`h-8 text-xs font-medium shadow-none sa-ease ${
                              isPreview
                                ? 'bg-[color:var(--sa-accent)] text-white hover:bg-[color:var(--sa-accent)]/90'
                                : 'border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] hover:bg-[color:var(--sa-raised)]'
                            }`}
                            onClick={() => setIsPreview(!isPreview)}
                          >
                            {isPreview ? <Edit className="mr-2 h-4 w-4" strokeWidth={1.5} /> : <Eye className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                            {isPreview ? "Edit" : "Preview"}
                          </Button>
                        </div>
                      </div>
                      
                      {isPreview ? (
                        <div className="prose dark:prose-invert max-w-none min-h-[500px] rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-page)] p-6">
                          <h1 className="mb-4 text-2xl font-medium">{editingPost.title || 'Untitled post'}</h1>
                          {editingPost.cover_image_url && (
                            <img src={editingPost.cover_image_url} alt="Cover" className="mb-8 aspect-video w-full rounded-lg border border-[color:var(--sa-hairline)] object-cover" />
                          )}
                          <div dangerouslySetInnerHTML={{ __html: editingPost.content || '<p className="text-[color:var(--sa-text-3)]">No content yet.</p>' }} />
                        </div>
                      ) : (
                        <>
                          <div 
                            className="prose dark:prose-invert max-w-none min-h-[500px] overflow-y-auto rounded-lg border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-6 outline-none sa-ease focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            contentEditable
                            onBlur={(e) => setEditingPost({...editingPost, content: e.currentTarget.innerHTML})}
                            dangerouslySetInnerHTML={{ __html: editingPost.content || '' }}
                          />
                          <div className="mt-2 flex items-center justify-between">
                            <p className="text-xs text-[color:var(--sa-text-3)]">Press Ctrl+B for bold and Ctrl+I for italic.</p>
                            <div className="flex items-center gap-3">
                              <span className="rounded bg-[color:var(--sa-raised)] px-2 py-0.5 font-mono text-xs tabular-nums text-[color:var(--sa-text-3)]">
                                {editingPost.content?.replace(/<[^>]*>/g, '').length || 0} characters
                              </span>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Settings & Sidebar */}
                  <div className="space-y-6">
                    <Card className={`${quietCard} space-y-6 p-5`}>
                      <div className="space-y-2">
                        <Label className={fieldLabel}>Status and visibility</Label>
                        <Select 
                          value={editingPost.status} 
                          onValueChange={(val: any) => setEditingPost({...editingPost, status: val})}
                        >
                          <SelectTrigger className={quietSelect}>
                            <SelectValue placeholder="Select status" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Draft">Draft</SelectItem>
                            <SelectItem value="Published">Published</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label className={fieldLabel}>Cover image</Label>
                        <div className="space-y-3">
                          <div className="group relative flex aspect-video flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)]">
                            {editingPost.cover_image_url ? (
                              <>
                                <img src={editingPost.cover_image_url} alt="Preview" className="h-full w-full object-cover" />
                                <div className="absolute inset-0 flex items-center justify-center gap-2 bg-[color:var(--sa-page)]/80 opacity-0 sa-ease group-hover:opacity-100">
                                  <Button size="sm" variant="secondary" className="h-8 text-xs font-medium shadow-none" onClick={() => document.getElementById('blog-image-upload')?.click()}>Replace</Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs font-medium text-[color:var(--sa-negative)] shadow-none sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                                    onClick={() => setEditingPost({...editingPost, cover_image_url: ''})}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              </>
                            ) : (
                              <div className="p-4 text-center">
                                <Upload className="mx-auto mb-2 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                                <p className="mb-4 text-xs text-[color:var(--sa-text-3)]">Recommended size: 1200x630px</p>
                                <Button size="sm" variant="outline" className={quietButtonSm} onClick={() => document.getElementById('blog-image-upload')?.click()} disabled={isUploading}>
                                  {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                                  Upload image
                                </Button>
                              </div>
                            )}
                            <Input 
                              type="file" 
                              accept="image/*" 
                              className="hidden" 
                              id="blog-image-upload" 
                              onChange={handleImageUpload}
                            />
                          </div>
                          <Input
                            id="post-image-url"
                            value={editingPost.cover_image_url || ''}
                            onChange={e => setEditingPost({...editingPost, cover_image_url: e.target.value})}
                            className="h-9 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] text-xs shadow-none"
                            placeholder="Or paste an external image URL"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="post-excerpt" className={fieldLabel}>Excerpt</Label>
                        <Textarea
                          id="post-excerpt"
                          value={editingPost.excerpt || ''}
                          onChange={e => setEditingPost({...editingPost, excerpt: e.target.value})}
                          className={`min-h-[100px] resize-none ${quietTextarea}`}
                          placeholder="A brief summary of the article"
                        />
                      </div>
                    </Card>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="tenders" className="mt-0 space-y-6">
          {!editingTender ? (
            <>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="sa-register-rule inline-block text-base font-medium text-[color:var(--sa-text)]">Supply tenders</h3>
                  <p className="mt-2 text-sm text-[color:var(--sa-text-2)]">Manage supply opportunities displayed on your public website</p>
                </div>
                <Button onClick={() => setEditingTender({ status: 'Open', category: 'Food Supplies' })} className={accentButton}>
                  <Plus className="mr-2 h-4 w-4" strokeWidth={1.5} /> New tender
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {tenders.length === 0 ? (
                  <Card className="col-span-full rounded-xl border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] p-12 text-center shadow-none">
                    <Briefcase className="mx-auto mb-4 h-5 w-5 text-[color:var(--sa-text-3)]" strokeWidth={1.5} />
                    <h4 className="text-base font-medium text-[color:var(--sa-text)]">No active tenders</h4>
                    <p className="mb-4 mt-1 text-sm text-[color:var(--sa-text-3)]">Display supply opportunities for the feeding programme or other needs.</p>
                    <Button variant="outline" className={quietButton} onClick={() => setEditingTender({ status: 'Open', category: 'Food Supplies' })}>
                      Post first tender
                    </Button>
                  </Card>
                ) : (
                  tenders.map(tender => (
                    <Card key={tender.id} className={`${quietCard} overflow-hidden`}>
                      <CardHeader className="p-5 pb-3">
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <span className={chip}>{tender.category}</span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--sa-text-2)]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                tender.status === 'Open' ? 'bg-[color:var(--sa-positive)]' :
                                tender.status === 'Closed' ? 'bg-[color:var(--sa-text-3)]' : 'bg-amber-500'
                              }`}
                            />
                            {tender.status}
                          </span>
                        </div>
                        <CardTitle className="line-clamp-1 text-base font-medium text-[color:var(--sa-text)]">{tender.title}</CardTitle>
                        <CardDescription className="mt-1 flex items-center gap-2 text-xs text-[color:var(--sa-text-3)]">
                          <Calendar className="h-4 w-4" strokeWidth={1.5} />
                          Deadline: {new Date(tender.deadline).toLocaleDateString()}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-5 pt-0">
                        <p className="mb-4 line-clamp-3 min-h-[60px] text-sm text-[color:var(--sa-text-2)]">
                          {tender.description}
                        </p>
                        <div className="flex gap-2 border-t border-[color:var(--sa-hairline)] pt-4">
                          <Button
                            variant="outline"
                            size="sm"
                            className={`flex-1 ${quietButtonSm}`}
                            onClick={() => setEditingTender(tender)}
                          >
                            <Edit className="mr-2 h-4 w-4" strokeWidth={1.5} /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 text-xs font-medium text-[color:var(--sa-negative)] sa-ease hover:bg-[color:var(--sa-raised)] hover:text-[color:var(--sa-negative)]"
                            onClick={() => handleDeleteTender(tender.id)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} /> Delete
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </>
          ) : (
            <Card className={`${quietCard} overflow-hidden`}>
              <CardHeader className="flex flex-row items-center gap-4 space-y-0 border-b border-[color:var(--sa-hairline)] p-5">
                <Button variant="ghost" size="sm" onClick={() => setEditingTender(null)} className="h-8 w-8 p-0">
                  <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
                </Button>
                <div>
                  <CardTitle className="text-base font-medium text-[color:var(--sa-text)]">{editingTender.id ? 'Edit tender' : 'New supply opportunity'}</CardTitle>
                  <CardDescription className="text-sm text-[color:var(--sa-text-3)]">Details for suppliers and service providers.</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <form onSubmit={handleTenderSave} className="space-y-6">
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="tender-title" className={fieldLabel}>Tender title <span className="text-[color:var(--sa-negative)]">*</span></Label>
                        <Input 
                          id="tender-title" 
                          value={editingTender.title || ''} 
                          onChange={e => setEditingTender({...editingTender, title: e.target.value})}
                          placeholder="e.g. Supply of Grade A maize (50kg bags)"
                          className={quietInput}
                        />
                      </div>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Category <span className="text-[color:var(--sa-negative)]">*</span></Label>
                          <Select 
                            value={editingTender.category} 
                            onValueChange={val => setEditingTender({...editingTender, category: val})}
                          >
                            <SelectTrigger className={quietSelect}>
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Food Supplies">Food supplies</SelectItem>
                              <SelectItem value="Stationery">Stationery</SelectItem>
                              <SelectItem value="Infrastructure">Infrastructure</SelectItem>
                              <SelectItem value="IT Equipment">IT equipment</SelectItem>
                              <SelectItem value="Other">Other</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label className={fieldLabel}>Status</Label>
                          <Select 
                            value={editingTender.status} 
                            onValueChange={(val: any) => setEditingTender({...editingTender, status: val})}
                          >
                            <SelectTrigger className={quietSelect}>
                              <SelectValue placeholder="Select status" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Open">Open</SelectItem>
                              <SelectItem value="Closed">Closed</SelectItem>
                              <SelectItem value="Awarded">Awarded</SelectItem>
                              <SelectItem value="Cancelled">Cancelled</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="tender-deadline" className={fieldLabel}>Submission deadline <span className="text-[color:var(--sa-negative)]">*</span></Label>
                        <Input 
                          id="tender-deadline" 
                          type="datetime-local"
                          value={editingTender.deadline ? new Date(editingTender.deadline).toISOString().slice(0, 16) : ''} 
                          onChange={e => setEditingTender({...editingTender, deadline: e.target.value})}
                          className={quietInput}
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="tender-description" className={fieldLabel}>Detailed description <span className="text-[color:var(--sa-negative)]">*</span></Label>
                        <Textarea 
                          id="tender-description" 
                          className={`min-h-[150px] ${quietTextarea}`}
                          value={editingTender.description || ''} 
                          onChange={e => setEditingTender({...editingTender, description: e.target.value})}
                          placeholder="Provide full specifications, requirements and submission process"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="tender-contact" className={fieldLabel}>Contact information</Label>
                        <Input 
                          id="tender-contact" 
                          value={editingTender.contact_info || ''} 
                          onChange={e => setEditingTender({...editingTender, contact_info: e.target.value})}
                          placeholder="Email or phone for inquiries"
                          className={quietInput}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="tender-doc" className={fieldLabel}>Document URL</Label>
                        <div className="flex gap-2">
                          <Input 
                            id="tender-doc" 
                            value={editingTender.document_url || ''} 
                            onChange={e => setEditingTender({...editingTender, document_url: e.target.value})}
                            placeholder="Link to full PDF document"
                            className={quietInput}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={isUploading}
                            onClick={() => tenderDocInputRef.current?.click()}
                            className="h-9 w-9 shrink-0 border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] shadow-none sa-ease hover:bg-[color:var(--sa-raised)]"
                          >
                            {isUploading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Upload className="h-4 w-4" strokeWidth={1.5} />}
                          </Button>
                          <input
                            ref={tenderDocInputRef}
                            type="file"
                            accept=".pdf,.doc,.docx"
                            className="hidden"
                            onChange={handleTenderDocumentUpload}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 border-t border-[color:var(--sa-hairline)] pt-4">
                    <Button type="button" variant="outline" onClick={() => setEditingTender(null)} className={quietButton}>Cancel</Button>
                    <Button type="submit" disabled={isSaving} className={accentButton}>
                      {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Save className="mr-2 h-4 w-4" strokeWidth={1.5} />}
                      {editingTender.id ? 'Update tender' : 'Publish tender'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Admission Form Preview Dialog */}
      <Dialog open={isPreviewFormOpen} onOpenChange={setIsPreviewFormOpen}>
        <DialogContent className={`max-h-[90vh] max-w-2xl overflow-y-auto ${quietDialog}`}>
          <DialogHeader>
            <DialogTitle className="text-lg font-medium text-[color:var(--sa-text)]">{content.admissions_title || 'Online admission'}</DialogTitle>
            <DialogDescription className="text-sm text-[color:var(--sa-text-2)]">{content.admissions_text || 'Apply for our school.'}</DialogDescription>
          </DialogHeader>
          
          <div className="space-y-6 pt-4">
            <Card className={quietCard}>
              <CardContent className="space-y-4 pt-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Standard Fields (Simulated) */}
                  <div className="space-y-2">
                    <Label className="text-xs text-[color:var(--sa-text-3)]">Student name (standard)</Label>
                    <Input disabled placeholder="Full legal name" className="bg-[color:var(--sa-raised)]" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-[color:var(--sa-text-3)]">Date of birth (standard)</Label>
                    <Input disabled type="date" className="bg-[color:var(--sa-raised)]" />
                  </div>
                </div>

                {/* Custom Fields */}
                {(content.admission_form_fields || []).map((field) => (
                  <div key={field.id} className="space-y-2">
                    <Label className="flex items-center gap-1 text-sm font-normal text-[color:var(--sa-text-2)]">
                      {field.label} {field.required && <span className="text-[color:var(--sa-negative)]">*</span>}
                    </Label>
                    <Input 
                      type={field.type} 
                      placeholder={`Enter ${field.label.toLowerCase()}...`}
                      className="bg-[color:var(--sa-card)]"
                    />
                  </div>
                ))}

                {/* Document Uploads */}
                {(content.admission_required_documents || []).length > 0 && (
                  <div className="space-y-4 pt-4">
                    <Label className="block border-b border-[color:var(--sa-hairline)] pb-2 text-sm font-medium text-[color:var(--sa-text)]">Required documents</Label>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {(content.admission_required_documents || []).map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between rounded-lg border border-dashed border-[color:var(--sa-hairline)] bg-[color:var(--sa-raised)] p-3 text-sm">
                          <span className="flex items-center gap-2 text-xs text-[color:var(--sa-text-2)]">
                            <Plus className="h-4 w-4" strokeWidth={1.5} /> {doc.label}
                          </span>
                          <span className="rounded-md border border-[color:var(--sa-hairline)] bg-[color:var(--sa-card)] px-1.5 py-0.5 text-xs text-[color:var(--sa-text-3)]">PDF/JPG</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
            
            <Button className={`w-full ${accentButton}`} onClick={() => setIsPreviewFormOpen(false)}>
              {content.apply_button_text || 'Apply now'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
