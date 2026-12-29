import { type RefObject, useEffect, useRef } from "react";

const dialogStack: symbol[] = [];
let savedBodyOverflow: string | null = null;
let programmaticBackCount = 0;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("aria-hidden") && el.tabIndex !== -1
  );
}

function lockBodyScroll(): void {
  if (typeof document === "undefined") return;
  if (dialogStack.length === 1) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
}

function unlockBodyScroll(): void {
  if (typeof document === "undefined") return;
  if (dialogStack.length === 0 && savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow;
    savedBodyOverflow = null;
  }
}

/**
 * Shared accessibility & stacking behavior for modal dialogs and drawers:
 * - Stacked Escape handling (closes ONLY the top-most dialog)
 * - Body scroll lock while any dialog is open
 * - Tab / Shift+Tab focus trap + initial focus + focus restoration
 * - Mobile Back button support via history.pushState / popstate
 */
export function useDialogA11y(
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  active = true
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return undefined;

    const id = Symbol("sala-dialog");
    const previouslyFocused =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    dialogStack.push(id);
    lockBodyScroll();

    // Move initial focus inside dialog if focus isn't already there
    const container = containerRef.current;
    if (container && !container.contains(document.activeElement)) {
      const focusable = getFocusableElements(container);
      if (focusable.length > 0) {
        focusable[0].focus({ preventScroll: true });
      }
    }

    // Push lightweight history entry for mobile Back button closing
    let pushedHistory = false;
    let closedByPopstate = false;
    const historyToken = `sala-dlg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      const prevState =
        window.history.state && typeof window.history.state === "object"
          ? (window.history.state as Record<string, unknown>)
          : {};
      window.history.pushState(
        { ...prevState, salaDialog: historyToken },
        "",
        window.location.href
      );
      pushedHistory = true;
    } catch {
      // Ignore history errors in restricted environments
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== id) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab" && containerRef.current) {
        const focusable = getFocusableElements(containerRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const current = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!current || current === first || !containerRef.current.contains(current)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!current || current === last || !containerRef.current.contains(current)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const handlePopState = () => {
      if (programmaticBackCount > 0) {
        programmaticBackCount -= 1;
        return;
      }
      const st = window.history.state as Record<string, unknown> | null;
      if (st && st.salaDialog === historyToken) return;
      if (dialogStack[dialogStack.length - 1] !== id) return;
      closedByPopstate = true;
      onCloseRef.current();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);

      const idx = dialogStack.lastIndexOf(id);
      if (idx !== -1) dialogStack.splice(idx, 1);
      unlockBodyScroll();

      if (pushedHistory && !closedByPopstate) {
        try {
          const st = window.history.state as Record<string, unknown> | null;
          if (st && st.salaDialog === historyToken) {
            programmaticBackCount += 1;
            window.history.back();
          }
        } catch {
          programmaticBackCount = Math.max(0, programmaticBackCount - 1);
          // Ignore history errors
        }
      }

      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);
}
