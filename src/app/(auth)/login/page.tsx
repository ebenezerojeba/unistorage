import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoginForm } from "@/components/auth/login-form";
import { getCurrentUser, dashboardPath } from "@/modules/auth/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const user = await getCurrentUser();
  if (user) redirect(dashboardPath(user.role));
  // Only allow same-site relative redirects.
  const safeNext = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1" className="text-xl">Welcome back</CardTitle>
        <CardDescription>Sign in to manage your storage.</CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm next={safeNext} />
        <p className="mt-6 text-center text-sm text-muted-foreground">
          New to STORESPACE?{" "}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
