import { LoginCard } from "@/components/features/auth/login-card";
import { loginErrorMessage } from "@/lib/auth/login-error";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <LoginCard errorMessage={loginErrorMessage(error)} />;
}
