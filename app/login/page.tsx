import { signIn } from "@/auth";
import { LoginCard } from "@/components/features/auth/login-card";
import { loginErrorMessage } from "@/lib/auth/login-error";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  async function loginWithGoogle() {
    "use server";
    await signIn("google", { redirectTo: "/" });
  }

  return <LoginCard errorMessage={loginErrorMessage(error)} action={loginWithGoogle} />;
}
