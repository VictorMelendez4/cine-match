import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "../lib/supabaseClient";

export interface AuthUserSummary {
  id: string;
  email: string | null;
}

function formatAuthError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Correo o contraseña incorrectos.";
  }
  if (lower.includes("user already registered") || lower.includes("already been registered")) {
    return "Ese correo ya tiene cuenta. Cambia a «Entrar».";
  }
  if (lower.includes("password should be at least") || lower.includes("weak_password")) {
    return "La contraseña debe tener al menos 6 caracteres.";
  }
  if (lower.includes("email not confirmed")) {
    return "Tu cuenta requiere confirmar el correo (desactiva «Confirm email» en Supabase para entrar directo).";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Demasiados intentos seguidos. Espera un momento e intenta de nuevo.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "Ese correo electrónico no es válido.";
  }
  if (lower.includes("redirect")) {
    return "La URL de regreso no está autorizada en Supabase.";
  }
  return rawMessage || "No se pudo completar la solicitud.";
}

export function useSupabaseAuth() {
  const authConfigured = isSupabaseConfigured();
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(authConfigured);

  useEffect(() => {
    if (!authConfigured) {
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    void getSupabaseClient().then(async (client) => {
      if (cancelled || !client) {
        if (!cancelled) setLoading(false);
        return;
      }

      try {
        const { data } = await client.auth.getSession();
        if (!cancelled) {
          const sessionUser = data.session?.user;
          setUser(
            sessionUser ? { id: sessionUser.id, email: sessionUser.email ?? null } : null
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }

      const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
        if (cancelled) return;
        const sessionUser = session?.user;
        setUser(sessionUser ? { id: sessionUser.id, email: sessionUser.email ?? null } : null);
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [authConfigured]);

  const signInWithGoogle = useCallback(async () => {
    const client = await getSupabaseClient();
    if (!client) throw new Error("El inicio de sesión no está disponible en este momento.");
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) throw new Error(formatAuthError(error.message));
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const client = await getSupabaseClient();
    if (!client) throw new Error("El inicio de sesión no está disponible en este momento.");
    const { error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(formatAuthError(error.message));
  }, []);

  const signUpWithPassword = useCallback(async (email: string, password: string) => {
    const client = await getSupabaseClient();
    if (!client) throw new Error("El inicio de sesión no está disponible en este momento.");
    const { data, error } = await client.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(formatAuthError(error.message));
    if (!data.session) {
      throw new Error(
        "Cuenta creada, pero Supabase pidió confirmar el correo. Desactiva «Confirm email» en Authentication → Providers → Email."
      );
    }
  }, []);

  const signOut = useCallback(async () => {
    const client = await getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setUser(null);
  }, []);

  const deleteAccount = useCallback(async () => {
    const client = await getSupabaseClient();
    if (!client) throw new Error("No se pudo conectar con el servicio de cuentas.");
    const { error } = await client.rpc("delete_my_account");
    if (error) throw new Error("No se pudo eliminar tu cuenta. Intenta de nuevo.");
    await client.auth.signOut();
    setUser(null);
  }, []);

  return {
    authConfigured,
    user,
    loading,
    signInWithGoogle,
    signInWithPassword,
    signUpWithPassword,
    signOut,
    deleteAccount,
  };
}
