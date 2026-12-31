import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { supabase } from "@/lib/supabase";
import { useNavigate, Link } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { getSubdomain, getRoleSubdomainUrl } from "@/lib/subdomain";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Loader2, Lock, Mail, ArrowRight, ShieldCheck } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

const formSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().default(false),
});

export default function SystemAdminLogin() {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleRoleNavigation = (role: string, userId: string) => {
    const subdomainUrl = getRoleSubdomainUrl(role, userId);
    const currentSub = getSubdomain();
    const targetSubMap: Record<string, string> = {
      school_admin: "admin", bursar: "admin", registrar: "admin",
      exam_officer: "admin", academic_auditor: "admin", accounts: "admin",
      content_manager: "admin",
      teacher: "teacher",
      student: "student",
      government: "gov",
      system_admin: "system",
    };
    const targetSub = targetSubMap[role];

    if (currentSub && currentSub === targetSub) {
      navigate("/");
    } else if (subdomainUrl && subdomainUrl.startsWith("http")) {
      window.location.href = subdomainUrl;
    } else {
      if (["school_admin", "bursar", "registrar", "exam_officer", "academic_auditor", "accounts", "content_manager"].includes(role)) {
        navigate("/school-admin");
      } else {
        switch (role) {
          case "system_admin": navigate("/system-admin"); break;
          case "government":   navigate("/gov"); break;
          case "teacher":      navigate("/teacher-portal"); break;
          case "student":      navigate(`/student-portal/${userId}`); break;
          default:             navigate("/");
        }
      }
    }
  };

  useEffect(() => {
    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", session.user.id)
          .single();

        if (profile) {
          handleRoleNavigation(profile.role, session.user.id);
        }
      }
    };
    checkSession();
  }, []);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberMe: false,
    },
  });

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });

      if (error) {
        throw error;
      }

      if (data.session) {
        // Fetch user profile to determine role
        const { data: profiles, error: profileError } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", data.session.user.id)
          .limit(1);

        if (profileError) {
          throw profileError;
        }

        const profile = profiles && profiles.length > 0 ? profiles[0] : null;

        if (!profile) {
          await supabase.auth.signOut();
          toast({
            variant: "destructive",
            title: "Access Denied",
            description: "Account profile not found.",
          });
          return;
        }

        toast({
          title: "Signed in",
          description: "Opening the admin console.",
        });

        handleRoleNavigation(profile.role, data.session.user.id);
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Login Failed",
        description: error.message || "Please check your credentials and try again",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left Column - Branding (Hidden on mobile) */}
      <div className="hidden lg:flex flex-col justify-between bg-[#0f0f10] p-12 text-[#ededed]">
        <div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-[18px] w-[18px] text-blue-400" strokeWidth={1.5} />
            <span className="text-[17px] font-medium leading-none">MUCHI System Admin</span>
          </div>

          <div className="mt-24 max-w-[36rem] space-y-4">
            <h1 className="text-[40px] font-medium leading-[1.08] tracking-[-0.02em]">
              Platform operations console
            </h1>
            <p className="text-[18px] leading-7 text-[#a1a1a6]">
              Manage schools, licenses, revenue, users and infrastructure across the MUCHI platform.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[#85858b]">
            <Lock className="h-4 w-4" strokeWidth={1.5} />
            <span className="text-[13px]">Restricted to the MUCHI platform team</span>
          </div>
          <div className="text-[13px] text-[#63636a]">
            © {new Date().getFullYear()} MUCHI Systems
          </div>
        </div>
      </div>

      {/* Right Column - Login Form */}
      <div className="flex items-center justify-center p-6 bg-background">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center lg:text-left">
            <div className="lg:hidden flex justify-center mb-6">
              <ShieldCheck className="h-7 w-7 text-blue-600" strokeWidth={1.5} />
            </div>
            <h2 className="text-[28px] font-medium leading-tight text-foreground">
              Admin login
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter your system administrator credentials
            </p>
          </div>

          <div className="bg-card p-8 rounded-2xl border border-border">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                          <Input 
                            placeholder="admin@muchi.com" 
                            className="pl-10 h-11" 
                            {...field} 
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>Password</FormLabel>
                      </div>
                      <FormControl>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                          <Input 
                            type="password" 
                            placeholder="••••••••" 
                            className="pl-10 h-11" 
                            {...field} 
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex items-center justify-between">
                  <FormField
                    control={form.control}
                    name="rememberMe"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center space-x-2 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <div className="leading-none">
                          <FormLabel className="font-normal text-muted-foreground cursor-pointer">
                            Remember me
                          </FormLabel>
                        </div>
                      </FormItem>
                    )}
                  />
                  
                  <Link 
                    to="/forgot-password" 
                    className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Forgot password
                  </Link>
                </div>

                <Button 
                  type="submit" 
                  className="w-full h-11 bg-primary text-primary-foreground hover:bg-primary/90 font-medium transition-colors active:scale-[0.98]" 
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    <span className="flex items-center justify-center gap-2">
                      Sign in <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                  )}
                </Button>
              </form>
            </Form>

            <div className="mt-6 pt-6 border-t border-border text-center">
              <p className="text-[13px] text-muted-foreground">
                Authorized personnel only
              </p>
              <Link to="/login" className="mt-2 inline-block text-[13px] text-muted-foreground hover:text-foreground transition-colors">
                Return to main login
              </Link>
            </div>
          </div>
          
          <div className="text-center lg:hidden text-xs text-muted-foreground mt-8">
            © {new Date().getFullYear()} MUCHI Systems
          </div>
        </div>
      </div>
    </div>
  );
}
