import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "../lib/supabaseClient";

export interface AuthUserSummary {
  id: string;
  email: string | null;
}

function formatAuthError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Se alcanzó el límite temporal de envíos de correo. Espera unos minutos e intenta de nuevo.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "Ese correo electrónico no es válido o no está permitido.";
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

  const signInWithMagicLink = useCallback(async (email: string) => {
    const client = await getSupabaseClient();
    if (!client) throw new Error("El inicio de sesión no está disponible en este momento.");
    const { error } = await client.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) throw new Error(formatAuthError(error.message));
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
    signInWithMagicLink,
    signOut,
    deleteAccount,
  };
}
