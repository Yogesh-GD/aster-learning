"use client";

import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { loginResponseSchema, loginSchema } from "@/lib/validators/auth";

export function AccessForm({ redirectTo, unauthorizedDevice = false }: { redirectTo: string; unauthorizedDevice?: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ password });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Enter the shared access password.";
      setError(message);
      toast.error(message);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(parsed.data),
      });
      const payload = loginResponseSchema.safeParse(await response.json());
      if (!payload.success || !payload.data.ok) {
        const message = payload.success && !payload.data.ok ? payload.data.error.message : "Private access is temporarily unavailable.";
        setError(message);
        toast.error(message);
        return;
      }

      setPassword("");
      router.replace(redirectTo);
      router.refresh();
    } catch {
      const message = "Private access is temporarily unavailable. Try again later.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  return <form className="private-access-form" onSubmit={submit} noValidate>
    <div className="private-form-icon" aria-hidden="true"><LockKeyhole size={21} /></div>
    <p className="eyebrow">PRIVATE INQUIRY</p>
    <h1>Welcome back.</h1>
    {unauthorizedDevice && <p className="private-form-error" role="alert">This browser’s paired-device credential is missing or no longer authorized. Sign in again, then pair or request approval for this device.</p>}
    <p className="private-access-copy">Enter the shared access password to continue to the private inquiry area.</p>
    <div className="private-password-field">
      <label htmlFor="shared-password">Access password</label>
      <div className="private-password-control">
        <input id="shared-password" type={showPassword ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "access-error" : "access-help"} disabled={loading} />
        <button className="password-visibility" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} disabled={loading}>{showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}</button>
      </div>
      <span className="private-form-hint" id="access-help">Your access stays in this browser session.</span>
      {error && <p className="private-form-error" id="access-error" role="alert">{error}</p>}
    </div>
    <button className="button button-dark private-submit" type="submit" disabled={loading} aria-busy={loading}>{loading ? <><span className="loading-dot" aria-hidden="true" /> Checking access…</> : <>Continue <span aria-hidden="true">→</span></>}</button>
    <p className="private-privacy-note">Your access is limited to the private inquiry area.</p>
  </form>;
}
