import { Cloud, Loader2, Lock, Mail, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useDialogA11y } from "../../hooks/useDialogA11y";

interface AuthModalProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string) => Promise<void>;
  onClose: () => void;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthModal({ onSignIn, onSignUp, onClose }: AuthModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(dialogRef, onClose);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmed = email.trim();
    if (!SIMPLE_EMAIL_RE.test(trimmed)) {
      setError("Escribe un correo electrónico válido.");
      return;
    }
    if (password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "signin") {
        await onSignIn(trimmed, password);
      } else {
        await onSignUp(trimmed, password);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar el acceso.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guarda tu perfil en la nube"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-reveal relative w-full max-w-md rounded-t-2xl border border-[#222631] bg-[#0B0C10] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-2xl sm:p-7"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full text-[#8E98AE] hover:bg-[#161A23] hover:text-[#FFFFFF]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-1.5 pr-8">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#609BFF]">
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cuenta opcional</span>
          </div>
          <h2 className="font-editorial text-2xl font-bold text-[#FFFFFF]">
            Guarda tu perfil en la nube
          </h2>
          <p className="text-xs leading-relaxed text-[#8E98AE]">
            Opcional · Puedes seguir jugando en Kinori sin crear cuenta. Al entrar sincronizamos
            tus favoritas, vistas, &laquo;Por ver juntos&raquo; e historial.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Modo de acceso"
          className="mt-5 grid grid-cols-2 rounded-lg border border-[#222631] bg-[#050507] p-1 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`min-h-[34px] rounded-md font-semibold transition-colors ${
              mode === "signin"
                ? "bg-[#191D27] text-[#FFFFFF]"
                : "text-[#8E98AE] hover:text-[#FFFFFF]"
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`min-h-[34px] rounded-md font-semibold transition-colors ${
              mode === "signup"
                ? "bg-[#191D27] text-[#FFFFFF]"
                : "text-[#8E98AE] hover:text-[#FFFFFF]"
            }`}
          >
            Crear cuenta
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-4 space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="kinori-auth-email" className="block text-xs font-medium text-[#B4BCCB]">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8E98AE]"
                aria-hidden="true"
              />
              <input
                id="kinori-auth-email"
                type="email"
                autoComplete="email"
                placeholder="tu@correo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[42px] w-full rounded-md border border-[#343A4B] bg-[#050507] py-2 pr-3 pl-9 text-xs text-[#FFFFFF] placeholder:text-[#6B7488] focus:border-[#609BFF] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="kinori-auth-password"
              className="block text-xs font-medium text-[#B4BCCB]"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8E98AE]"
                aria-hidden="true"
              />
              <input
                id="kinori-auth-password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                placeholder="Mínimo 6 caracteres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[42px] w-full rounded-md border border-[#343A4B] bg-[#050507] py-2 pr-3 pl-9 text-xs text-[#FFFFFF] placeholder:text-[#6B7488] focus:border-[#609BFF] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#EF4444]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{mode === "signin" ? "Entrar" : "Crear cuenta"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
