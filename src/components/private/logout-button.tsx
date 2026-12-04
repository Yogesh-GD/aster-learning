"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

export function LogoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function logout() {
    setLoading(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        toast.error(body?.error?.message ?? "Your session could not be revoked. Try again.");
        router.refresh();
        return;
      }
      router.replace("/inquiry/access");
      router.refresh();
    } catch {
      toast.error("Private access is temporarily unavailable. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return <button type="button" className="button button-outline" onClick={logout} disabled={loading} aria-busy={loading}>{loading ? "Signing out…" : "Log out"}</button>;
}
