import { Check, Cloud, Loader2, Mail, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useDialogA11y } from "../../hooks/useDialogA11y";

interface AuthModalProps {
  onSignInWithGoogle: () => Promise<void>;
  onSignInWithMagicLink: (email: string) => Promise<void>;
  onClose: () => void;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthModal({
  onSignInWithGoogle,
  onSignInWithMagicLink,
  onClose,
}: AuthModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(dialogRef, onClose);

  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState<"google" | "email" | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleGoogle = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting("google");
    try {
      await onSignInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión con Google.");
    } finally {
      setSubmitting(null);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmed = email.trim();
    if (!SIMPLE_EMAIL_RE.test(trimmed)) {
      setError("Escribe un correo electrónico válido.");
      return;
    }
    setError(null);
    setSubmitting("email");
    try {
      await onSignInWithMagicLink(trimmed);
      setSentTo(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar el enlace.");
    } finally {
      setSubmitting(null);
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

        <div className="mt-5 space-y-4">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleGoogle()}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-[#FFFFFF] px-4 py-2 text-xs font-bold text-[#050507] transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {submitting === "google" && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Continuar con Google</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] text-[#8E98AE]">
            <span className="h-px flex-1 bg-[#222631]" aria-hidden="true" />
            <span>o recibe un enlace sin contraseña</span>
            <span className="h-px flex-1 bg-[#222631]" aria-hidden="true" />
          </div>

          {sentTo ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-[#1D63DC]/50 bg-[#1D63DC]/15 px-3.5 py-3 text-xs text-[#FFFFFF]"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#609BFF]" aria-hidden="true" />
              <p className="leading-relaxed">
                Te enviamos un enlace a <strong className="font-semibold">{sentTo}</strong>. Ábrelo
                en tu correo para entrar sin contraseña.
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleEmailSubmit(e)} noValidate className="space-y-3">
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

              <button
                type="submit"
                disabled={submitting !== null}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-60"
              >
                {submitting === "email" && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Enviar enlace mágico</span>
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#EF4444]">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
