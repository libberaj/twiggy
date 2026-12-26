"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createDemoToken, loginUser, signupUser } from "@/lib/api";

export function AuthGate({ onAuthenticated }: { onAuthenticated: (token: string) => void }) {
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleDemoStart() {
    setAuthError(null);
    setLoading(true);
    try {
      const res = await createDemoToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      });
      onAuthenticated(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to start demo session");
    } finally {
      setLoading(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setLoading(true);
    try {
      const res =
        authMode === "signup"
          ? await signupUser({
              email,
              password,
              name: name || "Twiggy User",
              city: "Bengaluru",
              diet: "veg",
            })
          : await loginUser({ email, password });
      onAuthenticated(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md shadow-2xl">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2 text-primary">
            <Sparkles className="h-5 w-5" />
            <CardTitle className="text-xl text-foreground">Twiggy Genie</CardTitle>
          </div>
          <CardDescription>
            Order food over MCP with deterministic diet, allergen, and confirmation guardrails.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button type="button" onClick={handleDemoStart} disabled={loading} className="w-full">
            Instant Demo Session (Veg · No Peanuts · Bengaluru)
          </Button>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant={authMode === "login" ? "secondary" : "ghost"}
              onClick={() => setAuthMode("login")}
            >
              Login
            </Button>
            <Button
              type="button"
              size="sm"
              variant={authMode === "signup" ? "secondary" : "ghost"}
              onClick={() => setAuthMode("signup")}
            >
              Sign Up
            </Button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {authMode === "signup" && (
              <Input
                type="text"
                required
                placeholder="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
            <Input
              type="email"
              required
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              type="password"
              required
              minLength={6}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {authError && <p className="text-xs text-red-400">{authError}</p>}
            <Button type="submit" variant="secondary" disabled={loading} className="w-full">
              {authMode === "signup" ? "Create Account" : "Sign In"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
