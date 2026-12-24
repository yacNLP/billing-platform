import { LoginForm } from "@/features/auth/components/login-form";
import { PublicOnlyRoute } from "@/features/auth/components/public-only-route";
import { getSafeRedirectPath } from "@/features/auth/redirect-path";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;

  return (
    <PublicOnlyRoute
      redirectPath={getSafeRedirectPath(resolvedSearchParams?.next)}
    >
      <main className="flex min-h-screen items-center justify-center px-6 py-16">
        <LoginForm />
      </main>
    </PublicOnlyRoute>
  );
}
