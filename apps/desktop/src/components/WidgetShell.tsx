import { useEffect, useRef, useState, type ReactNode } from "react";
import { ALL_PORTFOLIOS_ID, type DisplayMode, type WindowMode } from "@portfolio/core";
import { IconChevronLeft, IconClose, IconEye, IconPin, IconRefresh, IconSettings } from "./Icons.tsx";

export interface PortfolioSwitcherOption {
  id: string;
  name: string;
}

interface WidgetShellProps {
  title: string;
  subtitleTag?: string;
  showBack?: boolean;
  onBack?: () => void;
  portfolios?: readonly PortfolioSwitcherOption[];
  activePortfolioId?: string;
  onSelectPortfolio?: (portfolioId: string) => void;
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
  onOpenPortfolioFactsheet?: () => void;
  children: ReactNode;
}

export function WidgetShell({
  title,
  subtitleTag,
  showBack,
  onBack,
  portfolios,
  activePortfolioId,
  onSelectPortfolio,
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
  onOpenPortfolioFactsheet,
  children,
}: WidgetShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isTranslucent = backgroundOpacity < 0.99;
  const isAlwaysOnTop = windowMode === "always_on_top";
  const canSwitch = !showBack && Boolean(portfolios && portfolios.length >= 2 && onSelectPortfolio);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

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
          ref={menuRef}
          data-tauri-drag-region={!lockedPosition && !canSwitch ? "" : undefined}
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
          ) : canSwitch ? (
            <div className="portfolio-switcher-wrap">
              <button
                type="button"
                className="portfolio-switcher-btn"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title="Cambiar de cartera"
              >
                <span className="widget-title">{title}</span>
                <span className={`switcher-caret${menuOpen ? " open" : ""}`} aria-hidden="true">▾</span>
              </button>
              {menuOpen && (
                <div className="portfolio-menu" role="menu" aria-label="Seleccionar cartera">
                  {portfolios!.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={activePortfolioId === p.id}
                      className={`portfolio-menu-item${activePortfolioId === p.id ? " active" : ""}`}
                      onClick={() => {
                        setMenuOpen(false);
                        onSelectPortfolio?.(p.id);
                      }}
                    >
                      <span>{p.name}</span>
                      {activePortfolioId === p.id && <span className="menu-check">✓</span>}
                    </button>
                  ))}
                  <div className="portfolio-menu-sep" />
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activePortfolioId === ALL_PORTFOLIOS_ID}
                    className={`portfolio-menu-item${activePortfolioId === ALL_PORTFOLIOS_ID ? " active" : ""}`}
                    onClick={() => {
                      setMenuOpen(false);
                      onSelectPortfolio?.(ALL_PORTFOLIOS_ID);
                    }}
                  >
                    <span>Todas las carteras</span>
                    {activePortfolioId === ALL_PORTFOLIOS_ID && <span className="menu-check">✓</span>}
                  </button>
                </div>
              )}
            </div>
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
          {!showBack && onOpenPortfolioFactsheet && (
            <button
              type="button"
              className="header-ficha-btn"
              onClick={onOpenPortfolioFactsheet}
              title="Ver ficha ponderada de la cartera"
              aria-label="Ver ficha de la cartera"
            >
              Ficha
            </button>
          )}
        </div>

        <div className="hover-actions">
          <span
            className={`status-dot ${isStale ? "stale" : driveState === "synced" ? "synced" : driveState === "error" ? "error" : ""}`}
            title={
              isStale
                ? "Mostrando caché local"
                : driveState === "synced"
                  ? "Google Drive privado sincronizado"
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
