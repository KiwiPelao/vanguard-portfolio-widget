import type { ReactNode } from "react";
import type { DisplayMode, WindowMode } from "@portfolio/core";
import { IconChevronLeft, IconEye, IconPin, IconRefresh, IconSettings } from "./Icons.tsx";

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
  windowMode: WindowMode;
  onToggleWindowMode: () => void;
  lockedPosition: boolean;
  backgroundOpacity: number;
  isTauri: boolean;
  driveState: "idle" | "syncing" | "synced" | "error";
  isStale: boolean;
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
  windowMode,
  onToggleWindowMode,
  lockedPosition,
  backgroundOpacity,
  isTauri,
  driveState,
  isStale,
  children,
}: WidgetShellProps) {
  const isTranslucent = backgroundOpacity < 0.99;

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
            title="Actualizar valores liquidativos"
            aria-label="Actualizar valores liquidativos"
          >
            <IconRefresh />
          </button>
          {isTauri && (
            <button
              type="button"
              className={`icon-btn${windowMode === "always_on_top" ? " active" : ""}`}
              onClick={onToggleWindowMode}
              title={
                windowMode === "desktop_pinned"
                  ? "Fijado al escritorio (clic para Siempre encima)"
                  : "Siempre encima (clic para Fijar al escritorio)"
              }
              aria-label="Alternar modo de ventana"
            >
              <IconPin pinned={windowMode === "always_on_top"} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            title="Ajustes"
            aria-label="Abrir ajustes"
          >
            <IconSettings />
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}
