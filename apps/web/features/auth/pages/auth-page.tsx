"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";

import { apiConfig } from "@/api/config";
import { MarketingNavbar } from "@/components/layout/marketing-navbar";
import { ErrorState } from "@/components/state/error-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { loginSchema, registerSchema, type LoginValues, type RegisterValues } from "@/features/auth/schemas/auth.schema";
import { useAuth } from "@/hooks/use-auth";

const googleErrors: Record<string, string> = {
  google_email_exists: "This email already has an account. Please login with your password.",
  google_failed: "Google login failed. Please try again."
};

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const isShopping = next !== null && !next.startsWith("/dashboard");
  const googleError = googleErrors[params.get("error") ?? ""];
  const { signIn, signUp } = useAuth();
  const isRegister = mode === "register";
  const schema = isRegister ? registerSchema : loginSchema;
  const form = useForm<LoginValues | RegisterValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      password: "",
      role: isShopping ? "user" : "shop",
      name: "",
      businessName: "",
      businessType: "Retail"
    } as RegisterValues
  });
  const role = form.watch("role");

  return (
    <div className="min-h-screen bg-background">
      <MarketingNavbar />
      <main className="page-shell grid min-h-[calc(100vh-4rem)] place-items-center py-10">
        <Card className="w-full max-w-xl">
          <CardHeader>
            <CardTitle>{isRegister ? "Create account" : "Login"}</CardTitle>
          </CardHeader>
          <CardContent>
            {googleError ? <ErrorState description={googleError} /> : null}
            <form
              className="space-y-4"
              onSubmit={form.handleSubmit(async (values) => {
                try {
                  if (isRegister) {
                    await signUp(values as RegisterValues);
                  } else {
                    await signIn(values as LoginValues);
                  }
                  router.push(role === "shop" ? (next ?? "/dashboard") : isShopping ? next : "/account");
                } catch {
                  form.setError("root", { message: "Authentication failed." });
                }
              })}
            >
              <div className="space-y-2">
                <Label>Role</Label>
                <Select
                  value={role}
                  onValueChange={(value) => form.setValue("role", value as LoginValues["role"])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="shop">Merchant</SelectItem>
                    <SelectItem value="user">Customer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {isRegister ? (
                <Field label={role === "shop" ? "Shop name" : "Name"} error={(form.formState.errors as any).name?.message}>
                  <Input {...form.register("name" as never)} />
                </Field>
              ) : null}
              {isRegister && role === "shop" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Business name" error={(form.formState.errors as any).businessName?.message}>
                    <Input {...form.register("businessName" as never)} />
                  </Field>
                  <Field label="Business type" error={(form.formState.errors as any).businessType?.message}>
                    <Input {...form.register("businessType" as never)} />
                  </Field>
                </div>
              ) : null}
              <Field label="Email" error={form.formState.errors.email?.message}>
                <Input type="email" autoComplete="email" {...form.register("email")} />
              </Field>
              <Field label="Password" error={form.formState.errors.password?.message}>
                <Input type="password" autoComplete={isRegister ? "new-password" : "current-password"} {...form.register("password")} />
              </Field>
              {form.formState.errors.root?.message ? (
                <ErrorState description={form.formState.errors.root.message} />
              ) : null}
              <Button className="w-full" type="submit" disabled={form.formState.isSubmitting}>
                {isRegister ? "Create account" : "Login"}
              </Button>
              {role === "user" && apiConfig.mode === "live" ? (
                <Button asChild className="w-full" variant="outline">
                  <a href={`${apiConfig.baseUrl}/auth/google`}>Continue with Google</a>
                </Button>
              ) : null}
              <p className="text-center text-sm text-muted-foreground">
                {isRegister ? "Already have an account?" : "Need an account?"}{" "}
                <Link className="font-medium text-primary" href={`${isRegister ? "/login" : "/register"}${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
                  {isRegister ? "Login" : "Register"}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

/** Accepts only paths on this site, so a crafted link cannot send people elsewhere after login. */
function safeNextPath(next: string | null): string | null {
  const origin = "http://same-site.invalid";
  if (!next?.startsWith("/") || !URL.canParse(next, origin)) return null;
  return new URL(next, origin).origin === origin ? next : null;
}

function Field({
  label,
  error,
  children
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
