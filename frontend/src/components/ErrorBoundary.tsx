import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

const LOCAL_PREFIXES = ["tanda_", "sala."];

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error("CineMatch ErrorBoundary caught error:", error, info.componentStack);
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetLocalData = () => {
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
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-dvh items-center justify-center bg-[#050507] px-4 text-[#FFFFFF]">
          <section className="w-full max-w-md space-y-5 rounded-2xl border border-[#222631] bg-[#0E1015] p-6 text-center sm:p-8">
            <h1 className="font-editorial text-2xl font-bold text-[#FFFFFF]">
              Algo salió mal en CineMatch
            </h1>
            <p className="text-sm leading-relaxed text-[#B4BCCB]">
              No pudimos mostrar la pantalla. Puedes recargar la página o reiniciar tus datos
              locales si el problema continúa.
            </p>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex min-h-[42px] items-center justify-center rounded-md bg-[#1D63DC] px-5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1752B8]"
              >
                Recargar página
              </button>
              <button
                type="button"
                onClick={this.handleResetLocalData}
                className="inline-flex min-h-[42px] items-center justify-center rounded-md border border-[#343A4B] bg-transparent px-4 py-2 text-xs font-semibold text-[#B4BCCB] hover:border-[#FFFFFF] hover:text-[#FFFFFF]"
              >
                Reiniciar datos locales
              </button>
            </div>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
