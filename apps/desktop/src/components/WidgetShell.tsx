import type { ReactNode } from "react";
import type { DisplayMode, WindowMode } from "@portfolio/core";
import { IconChevronLeft, IconClose, IconEye, IconPin, IconRefresh, IconSettings } from "./Icons.tsx";

interface WidgetShellProps {
  title: string;
  subtitleTag?: string;
  showBack?: boolean;
  onBack?: () => void;
  displayMode: DisplayMode;
  onToggleMode: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
  windowMode: WindowMode;
  onToggleWindowMode: () => void;
  lockedPosition: boolean;
  backgroundOpacity: number;
  isTauri: boolean;
  driveState: "idle" | "syncing" | "synced" | "error";
  isStale: boolean;
  hasUpdateAvailable?: boolean;
  availableVersion?: string | null;
  children: ReactNode;
}

export function WidgetShell({
  title,
  subtitleTag,
  showBack,
  onBack,
  displayMode,
  onToggleMode,
  refreshing,
  onRefresh,
  onOpenSettings,
  onClose,
  windowMode,
  onToggleWindowMode,
  lockedPosition,
  backgroundOpacity,
  isTauri,
  driveState,
  isStale,
  hasUpdateAvailable,
  availableVersion,
  children,
}: WidgetShellProps) {
  const isTranslucent = backgroundOpacity < 0.99;
  const isAlwaysOnTop = windowMode === "always_on_top";

  return (
    <div
      className={`widget-shell${isTranslucent ? " is-translucent" : ""}`}
      style={{ ["--bg-opacity" as string]: String(backgroundOpacity) }}
    >
      <header
        className={`widget-topbar ${lockedPosition ? "locked-region" : "drag-region"}`}
        data-tauri-drag-region={!lockedPosition ? "" : undefined}
      >
        <div
          className="title-group"
          data-tauri-drag-region={!lockedPosition ? "" : undefined}
        >
          {showBack ? (
            <button
              type="button"
              className="back-btn"
              onClick={onBack}
              aria-label="Volver a Mi Cartera"
            >
              <IconChevronLeft />
              <span>Cartera</span>
            </button>
          ) : (
            <span
              className="widget-title"
              data-tauri-drag-region={!lockedPosition ? "" : undefined}
            >
              {title}
            </span>
          )}
          {showBack && <span className="widget-title">{title}</span>}
          {!showBack && subtitleTag && (
            <span className="widget-subtitle-tag">{subtitleTag}</span>
          )}
        </div>

        <div className="hover-actions">
          <span
            className={`status-dot ${isStale ? "stale" : driveState === "synced" ? "synced" : driveState === "error" ? "error" : ""}`}
            title={
              isStale
                ? "Mostrando caché local"
                : driveState === "synced"
                  ? "Google Drive sincronizado"
                  : driveState === "error"
                    ? "Error de sincronización"
                    : "Almacenamiento local activo"
            }
          />
          <button
            type="button"
            className={`icon-btn${displayMode === "eur" ? " active" : ""}`}
            onClick={onToggleMode}
            title={displayMode === "eur" ? "Cambiar a vista % (privacidad)" : "Cambiar a vista en €"}
            aria-label={displayMode === "eur" ? "Cambiar a vista en porcentaje" : "Cambiar a vista en euros"}
          >
            <IconEye open={displayMode === "eur"} />
          </button>
          <button
            type="button"
            className={`icon-btn${refreshing ? " spinning" : ""}`}
            onClick={onRefresh}
            disabled={refreshing}
            title="Actualizar datos"
            aria-label="Actualizar datos"
          >
            <IconRefresh />
          </button>
          {isTauri && (
            <button
              type="button"
              className={`icon-btn${isAlwaysOnTop ? " active" : ""}`}
              onClick={onToggleWindowMode}
              title={
                isAlwaysOnTop
                  ? "Siempre encima (clic para ventana normal Alt+Tab)"
                  : windowMode === "desktop_pinned"
                    ? "Fijado al fondo (clic para Siempre encima)"
                    : "Ventana normal Alt+Tab (clic para Siempre encima)"
              }
              aria-label="Alternar modo de ventana"
            >
              <IconPin pinned={isAlwaysOnTop} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            title={
              hasUpdateAvailable
                ? `Actualización v${availableVersion ?? ""} disponible — Abrir ajustes`
                : "Ajustes"
            }
            aria-label={
              hasUpdateAvailable
                ? `Abrir ajustes (actualización ${availableVersion ?? ""} disponible)`
                : "Abrir ajustes"
            }
          >
            <IconSettings />
            {hasUpdateAvailable && <span className="update-dot" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-btn close-btn"
            onClick={onClose}
            title="Cerrar ventana"
            aria-label="Cerrar ventana"
          >
            <IconClose />
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}
