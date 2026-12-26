import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Cloud, Settings } from "lucide-react";
import { NewActionButton } from "./NewActionButton";
import { cn } from "@/lib/utils";

interface DriveSidebarProps {
  navItems: Array<{
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    path: string;
    badge: number | null;
    dropTarget: string | null;
  }>;
  formattedUsedSize: string;
  isMobile: boolean;
  setSidebarOpen: (open: boolean) => void;
  draggedItemIds: string[];
  actionableSidebarPaths: Set<string>;
  sidebarDragOverPath: string | null;
  setSidebarDragOverPath: (path: string | null) => void;
  handleSidebarDragOver: (e: React.DragEvent, path: string) => void;
  handleSidebarDragEnter: (e: React.DragEvent, path: string) => void;
  handleSidebarDragLeave: (e: React.DragEvent) => void;
  handleSidebarDrop: (e: React.DragEvent, path: string) => void;
}

export const DriveSidebar = React.memo(function DriveSidebar({
  navItems,
  formattedUsedSize,
  isMobile,
  setSidebarOpen,
  draggedItemIds,
  actionableSidebarPaths,
  sidebarDragOverPath,
  setSidebarDragOverPath,
  handleSidebarDragOver,
  handleSidebarDragEnter,
  handleSidebarDragLeave,
  handleSidebarDrop,
}: DriveSidebarProps) {
  const location = useLocation();
  const { t } = useTranslation("drive");

  return (
    <div className="flex flex-col h-full bg-background select-none">
      {/* "+ New" button — Desktop only (Mobile uses the FAB) */}
      {!isMobile && (
        <div className="px-4 pt-3 pb-3">
          <NewActionButton />
        </div>
      )}

      {/* Navigation items: full-rounded pills */}
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            location.pathname === item.path ||
            (item.path === "/drive/my-drive" && location.pathname.startsWith("/drive/folder/")) ||
            (item.path === "/drive/backups" && location.pathname.startsWith("/drive/backups"));
          return (
            <Link
              key={item.label}
              to={item.path}
              onClick={() => isMobile && setSidebarOpen(false)}
              onDragOver={(e) => handleSidebarDragOver(e, item.path)}
              onDragEnter={(e) => handleSidebarDragEnter(e, item.path)}
              onDragLeave={handleSidebarDragLeave}
              onDrop={(e) => handleSidebarDrop(e, item.path)}
              onMouseEnter={() => {
                if (draggedItemIds.length > 0 && actionableSidebarPaths.has(item.path)) {
                  setSidebarDragOverPath(item.path);
                }
              }}
              onMouseLeave={() => {
                if (draggedItemIds.length > 0 && sidebarDragOverPath === item.path) {
                  setSidebarDragOverPath(null);
                }
              }}
              data-drop-target={item.dropTarget ?? undefined}
              className={cn(
                "flex items-center gap-3.5 px-4 h-11 sm:h-10 rounded-full text-sm font-medium transition-colors select-none cursor-pointer",
                isActive
                  ? "bg-[color:var(--c-C2E7FF)] text-[color:var(--c-001D35)] font-semibold dark:bg-[color:var(--c-004A77)] dark:text-[color:var(--c-C2E7FF)]"
                  : sidebarDragOverPath === item.path
                  ? "bg-[color:var(--c-C2E7FF)]/70 text-[color:var(--c-001D35)] dark:bg-[color:var(--c-004A77)]/70 dark:text-[color:var(--c-C2E7FF)]"
                  : "text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] hover:bg-[#e9eef6] dark:hover:bg-[color:var(--c-161719)] hover:text-[color:var(--c-1F1F1F)] dark:hover:text-[color:var(--c-E3E3E3)]"
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5 sm:h-4.5 sm:w-4.5 shrink-0",
                  isActive
                    ? "text-[color:var(--c-001D35)] dark:text-[color:var(--c-C2E7FF)]"
                    : "text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]"
                )}
              />
              <span className="flex-1 truncate">{item.label}</span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="text-[0.6875rem] font-semibold opacity-70 px-1.5 py-0.5 rounded-full">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}

        {/* Settings item in mobile drawer */}
        {isMobile && (
          <div className="pt-2 mt-2 border-t border-slate-200/50 dark:border-white/[0.04]">
            <Link
              to="/settings"
              onClick={() => setSidebarOpen(false)}
              className={cn(
                "flex items-center gap-3.5 px-4 h-11 rounded-full text-sm font-medium transition-colors select-none cursor-pointer",
                location.pathname === "/settings"
                  ? "bg-[color:var(--c-C2E7FF)] text-[color:var(--c-001D35)] font-semibold dark:bg-[color:var(--c-004A77)] dark:text-[color:var(--c-C2E7FF)]"
                  : "text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] hover:bg-[#e9eef6] dark:hover:bg-[color:var(--c-161719)]"
              )}
            >
              <Settings className="h-5 w-5 shrink-0 text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]" />
              <span className="flex-1 truncate">{t("nav.settings") ?? "Settings"}</span>
            </Link>
          </div>
        )}
      </nav>

      {/* Storage panel: cloud storage meter */}
      <div className="px-5 pb-[max(var(--safe-area-bottom,0px),24px)] pt-3.5 space-y-2.5 select-none border-t border-slate-200/50 dark:border-white/[0.04]">
        <div className="flex items-center gap-2 text-xs font-semibold text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          <Cloud className="h-4.5 w-4.5 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)]" />
          <span>{t("sidebar.storage")}</span>
        </div>

        {/* Google style linear progress bar */}
        <div className="w-full h-1 bg-[#e0e2ec] dark:bg-[color:var(--c-161719)] rounded-full overflow-hidden">
          <div className="h-full bg-[color:var(--c-0B57D0)] dark:bg-[color:var(--c-A8C7FA)] rounded-full w-2" />
        </div>

        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
            <Trans
              t={t}
              i18nKey="sidebar.usedOfUnlimited"
              values={{ size: formattedUsedSize }}
              components={{ strong: <strong className="font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]" /> }}
            />
          </span>
          <span className="text-[0.6875rem] text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)] font-medium">
            {t("sidebar.telegramCloudStorage")}
          </span>
        </div>
      </div>
    </div>
  );
});
