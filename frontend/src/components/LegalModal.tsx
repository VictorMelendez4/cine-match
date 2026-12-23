import { ExternalLink, Shield, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface LegalModalProps {
  onClose: () => void;
  onResetLocalData?: () => void;
}

const LOCAL_PREFIXES = ["tanda_", "sala."];

export function LegalModal({ onClose, onResetLocalData }: LegalModalProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(dialogRef, onClose);

  const handleConfirmReset = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key);
      }
      window.sessionStorage.removeItem("sala.activeRoom.v1");
    } catch {
      // Ignore storage cleanup errors
    }
    if (onResetLocalData) {
      onResetLocalData();
    } else {
      window.location.reload();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Privacidad y créditos"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-reveal flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[#222631] bg-[#0B0C10] sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#222631] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-[#609BFF]" aria-hidden="true" />
            <h2 className="font-editorial text-xl font-bold text-[#FFFFFF]">
              Privacidad y créditos
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#8E98AE] hover:bg-[#161A23] hover:text-[#FFFFFF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[#222631] overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-xs leading-relaxed text-[#B4BCCB]">
          <section className="space-y-2 pb-5">
            <h3 className="text-sm font-bold text-[#FFFFFF]">Privacidad en tu dispositivo</h3>
            <p>
              CineMatch funciona sin cuentas, sin contraseñas y sin cookies de rastreo. Solo se guarda
              en tu navegador (<code className="font-code text-[#FFFFFF]">localStorage</code> y{" "}
              <code className="font-code text-[#FFFFFF]">sessionStorage</code>) tu nombre opcional,
              tus favoritas, tu lista &laquo;Por ver juntos&raquo;, tu historial de noches y tus
              preferencias de país y plataformas.
            </p>
            <p className="text-[#8E98AE]">
              Las salas en vivo viven únicamente en memoria temporal del servidor y se eliminan de
              forma automática al expirar.
            </p>
          </section>

          <section className="space-y-3 py-5">
            <h3 className="text-sm font-bold text-[#FFFFFF]">Control de tus datos</h3>
            {confirmingReset ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#EF4444] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Confirmar borrado
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="min-h-[38px] rounded-md border border-[#343A4B] px-3.5 py-2 text-xs font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
                >
                  Cancelar
                </button>
                <p className="w-full text-[11px] text-[#8E98AE]">
                  Se eliminarán tus favoritas, tu lista &laquo;Por ver juntos&raquo;, tu historial y
                  tus preferencias guardadas en este navegador.
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#0E1015] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:border-[#EF4444]/60 hover:text-[#EF4444]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Borrar mis datos locales
              </button>
            )}
          </section>

          <section className="space-y-2.5 pt-5">
            <h3 className="text-sm font-bold text-[#FFFFFF]">Créditos y licencias</h3>
            <p>
              This product uses the TMDB API but is not endorsed or certified by TMDB.{" "}
              <a
                href="https://www.themoviedb.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#609BFF] hover:underline"
              >
                TMDB
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </p>
            <p>
              Los datos de disponibilidad en plataformas de streaming son proporcionados por
              JustWatch a través de TMDB.{" "}
              <a
                href="https://www.justwatch.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#609BFF] hover:underline"
              >
                JustWatch
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </p>
            <p className="pt-1 text-[#8E98AE]">
              Desarrollado por <strong className="font-semibold text-[#FFFFFF]">Código del Norte</strong>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
