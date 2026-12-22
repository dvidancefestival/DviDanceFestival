import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock } from "lucide-react";
import { Logo } from "@/components/site";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiPost } from "@/lib/api";
import { errMsg } from "@/lib/format";
import type { AdminMe } from "@/lib/types";

export default function AdminLogin() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => apiPost<AdminMe>("/admin/auth/login", { email, password }),
    onSuccess: (me) => { qc.clear(); qc.setQueryData(["admin-me"], me); nav("/admin"); },
  });
  return (
    <div className="grain grid min-h-screen place-items-center bg-[#140116] px-4">
      <form onSubmit={(e) => { e.preventDefault(); login.mutate(); }} className="animate-rise w-full max-w-sm rounded-2xl border border-plum bg-[#1d0221]/90 p-8 shadow-2xl backdrop-blur" data-testid="admin-login-form">
        <Logo className="mx-auto h-28 w-auto" />
        <h1 className="mt-4 flex items-center justify-center gap-2 text-center text-2xl font-bold"><Lock className="size-5 text-saffron" />Admin sign in</h1>
        <p className="mt-1 text-center text-xs text-cream/50">Authorised festival staff only</p>
        <div className="mt-6 space-y-4">
          <div><Label htmlFor="em">Email</Label><Input id="em" type="email" autoComplete="username" className="mt-2 h-11" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="admin-login-email" /></div>
          <div><Label htmlFor="pw">Password</Label><Input id="pw" type="password" autoComplete="current-password" className="mt-2 h-11" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="admin-login-password" /></div>
          {login.error && <p className="text-sm text-destructive" data-testid="admin-login-error">{errMsg(login.error)}</p>}
          <Button type="submit" className="h-11 w-full rounded-full font-semibold" disabled={login.isPending} data-testid="admin-login-submit">
            {login.isPending && <Loader2 className="animate-spin" />}Sign in
          </Button>
        </div>
      </form>
    </div>
  );
}
