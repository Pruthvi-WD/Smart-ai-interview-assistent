import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Menu,
  X,
  LogOut,
  User as UserIcon,
  Layers,
  LayoutGrid,
  Compass,
  Settings,
  Download,
  Trash2,
  Loader2,
  ArrowUpRight,
  Mic,
  Bookmark,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { useAuth } from "@/context/AuthContext";
import { signInWithGoogle, logout } from "@/lib/firebase";
import { deleteAllUserData, exportAllUserData } from "@/lib/userData";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";

function BrandMark() {
  return (
    <div className="w-10 h-10 rounded-full bg-[#C8FF00] text-[#050606] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="17.2" cy="7.2" r="1.5" fill="currentColor" />
        <circle cx="7.2" cy="16.8" r="1.2" fill="currentColor" opacity="0.7" />
        <path
          d="M5.5 12C5.5 8.4 8.4 5.5 12 5.5"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.55"
        />
      </svg>
    </div>
  );
}

function useSettingsActions() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [showSettings, setShowSettings] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [busyAction, setBusyAction] = useState<"export" | "delete" | null>(null);

  const handleExportData = async () => {
    if (!user) return;
    setBusyAction("export");
    try {
      const data = await exportAllUserData(user.uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `interview-assistant-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success("Your data export has been downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export data.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAllData = async () => {
    if (!user) return;
    setBusyAction("delete");
    try {
      const res = await deleteAllUserData(user.uid);
      toast.success(
        `Deleted ${res.deletedInterviews} interview(s), ${res.deletedAnswers} answer(s), and your profile.`
      );
      setConfirmDeleteAll(false);
      setShowSettings(false);
      await logout();
      navigate("/");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete account data.");
    } finally {
      setBusyAction(null);
    }
  };

  return {
    showSettings,
    setShowSettings,
    confirmDeleteAll,
    setConfirmDeleteAll,
    busyAction,
    handleExportData,
    handleDeleteAllData,
  };
}

function SettingsModal({
  open,
  onClose,
  confirmDeleteAll,
  setConfirmDeleteAll,
  busyAction,
  onExport,
  onDeleteAll,
}: {
  open: boolean;
  onClose: () => void;
  confirmDeleteAll: boolean;
  setConfirmDeleteAll: (v: boolean) => void;
  busyAction: "export" | "delete" | null;
  onExport: () => void;
  onDeleteAll: () => void;
}) {
  const { user } = useAuth();

  return (
    <AnimatePresence>
      {open && user && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 backdrop-blur-xs p-4"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            className="editorial-card p-7 sm:p-8 rounded-2xl max-w-md w-full shadow-2xl space-y-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#1F2222] pb-4">
              <div>
                <div className="index-label mb-1">ACCOUNT LEDGER</div>
                <h2
                  id="settings-modal-title"
                  className="text-3xl font-editorial italic text-[#F5F3EF]"
                >
                  Data &amp; Privacy Settings
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close settings"
                onClick={onClose}
                className="p-2 rounded-full text-[#9A9891] hover:text-[#F5F3EF] hover:bg-[#151818] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#CBC8C1] leading-relaxed">
              Signed in as <strong className="text-[#F5F3EF] font-semibold">{user.email}</strong>.
              Export a full JSON copy of your interviews and answers, or permanently erase all
              stored data.
            </p>

            <div className="space-y-3">
              <Button
                type="button"
                variant="outline"
                disabled={busyAction !== null}
                onClick={onExport}
                className="w-full justify-start rounded-xl editorial-btn-subtle h-11 font-semibold text-xs px-4 cursor-pointer"
              >
                {busyAction === "export" ? (
                  <Loader2 className="w-4 h-4 mr-2.5 animate-spin text-[#C8FF00]" />
                ) : (
                  <Download className="w-4 h-4 mr-2.5 text-[#C8FF00]" />
                )}
                Export my data (JSON)
              </Button>

              {!confirmDeleteAll ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmDeleteAll(true)}
                  className="w-full justify-start rounded-xl border-[#FF5A4E]/40 bg-[#FF5A4E]/10 text-[#FF7B72] hover:bg-[#FF5A4E]/18 h-11 font-semibold text-xs px-4 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2.5 text-[#FF5A4E]" />
                  Delete all my data
                </Button>
              ) : (
                <div className="p-4 rounded-xl bg-[#FF5A4E]/10 border border-[#FF5A4E]/40 space-y-3">
                  <p className="text-xs text-[#FFB3AD] leading-relaxed">
                    This permanently deletes your profile, every interview session, and every answer
                    record. This cannot be undone.
                  </p>
                  <div className="flex gap-2 justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmDeleteAll(false)}
                      className="rounded-lg text-xs text-[#CBC8C1] hover:text-[#F5F3EF] cursor-pointer"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={onDeleteAll}
                      className="rounded-lg text-xs font-semibold bg-[#D93829] text-[#F5F3EF] hover:bg-[#B82D20] cursor-pointer"
                    >
                      {busyAction === "delete" ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      ) : null}
                      Confirm Permanent Delete
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Slim vertical left icon rail matching reference layout */
export function SidebarRail() {
  const { user, profile } = useAuth();
  const location = useLocation();
  const settings = useSettingsActions();

  const isActive = (path: string) =>
    path === "/" ? location.pathname === "/" : location.pathname.startsWith(path);

  const navItems = [
    { to: "/", label: "Overview", icon: LayoutGrid, active: isActive("/") },
    { to: "/dashboard", label: "Studio Cockpit", icon: Compass, active: isActive("/dashboard") },
    {
      to: "/history",
      label: "Session Records",
      icon: Layers,
      active: isActive("/history") || isActive("/report"),
    },
  ];

  return (
    <>
      <aside
        aria-label="Workspace navigation rail"
        className="hidden lg:flex w-[64px] shrink-0 flex-col items-center justify-between py-5 border-r border-[#1F2222] bg-[#0A0B0B] no-print"
      >
        <div className="flex flex-col items-center gap-7">
          <Link to="/" aria-label="AI Smart Interview Assistant Home" className="group">
            <BrandMark />
          </Link>

          <nav
            aria-label="Primary workspace navigation"
            className="flex flex-col items-center gap-3 pt-1"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={item.label}
                  aria-label={item.label}
                  aria-current={item.active ? "page" : undefined}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    item.active
                      ? "bg-[#C8FF00] text-[#050606] shadow-xs"
                      : "text-[#9A9891] hover:text-[#F5F3EF] hover:bg-[#151818]"
                  }`}
                >
                  <Icon className="w-[17px] h-[17px]" strokeWidth={1.75} />
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Vertical rotated wordmark */}
        <div
          aria-hidden="true"
          className="vertical-rail-text text-[9.5px] font-mono tracking-[0.24em] text-[#6E6D68] select-none py-8"
        >
          INTERVIEW STUDIO · AI PRACTICE
        </div>

        {/* Bottom controls */}
        <div className="flex flex-col items-center gap-3">
          {user && (
            <>
              <button
                type="button"
                title="Data & Privacy Settings"
                aria-label="Account data settings"
                onClick={() => settings.setShowSettings(true)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#9A9891] hover:text-[#F5F3EF] hover:bg-[#151818] transition-colors cursor-pointer"
              >
                <Settings className="w-[16px] h-[16px]" strokeWidth={1.65} />
              </button>
              <button
                type="button"
                title="Sign out"
                aria-label="Sign out"
                onClick={() => void logout()}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#9A9891] hover:text-[#FF5A4E] hover:bg-[#FF5A4E]/12 transition-colors cursor-pointer"
              >
                <LogOut className="w-[16px] h-[16px]" strokeWidth={1.65} />
              </button>
              <Avatar className="w-8 h-8 border border-[#2E3333]">
                <AvatarImage src={user.photoURL || ""} alt={profile?.displayName || "Profile"} />
                <AvatarFallback className="bg-[#151818] text-[#C8FF00] text-[10px] font-semibold">
                  {profile?.displayName?.slice(0, 2).toUpperCase() || (
                    <UserIcon className="w-3.5 h-3.5" />
                  )}
                </AvatarFallback>
              </Avatar>
            </>
          )}
        </div>
      </aside>

      <SettingsModal
        open={settings.showSettings}
        onClose={() => {
          settings.setShowSettings(false);
          settings.setConfirmDeleteAll(false);
        }}
        confirmDeleteAll={settings.confirmDeleteAll}
        setConfirmDeleteAll={settings.setConfirmDeleteAll}
        busyAction={settings.busyAction}
        onExport={() => void settings.handleExportData()}
        onDeleteAll={() => void settings.handleDeleteAllData()}
      />
    </>
  );
}

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [clockText, setClockText] = useState("");
  const { user, profile } = useAuth();
  const location = useLocation();
  const settings = useSettingsActions();

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const weekday = now.toLocaleDateString("en-US", { weekday: "short" }).toUpperCase();
      const dd = String(now.getDate()).padStart(2, "0");
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const yyyy = now.getFullYear();
      const hh = String(now.getHours()).padStart(2, "0");
      const min = String(now.getMinutes()).padStart(2, "0");
      setClockText(`${weekday} ${dd}.${mm}.${yyyy}   ${hh}:${min}`);
    };
    updateClock();
    const timer = setInterval(updateClock, 30_000);
    return () => clearInterval(timer);
  }, []);

  const breadcrumb = useMemo(() => {
    if (location.pathname.startsWith("/dashboard")) return ["STUDIO", "COCKPIT", "OVERVIEW"];
    if (location.pathname.startsWith("/history")) return ["STUDIO", "RECORDS", "ARCHIVE"];
    if (location.pathname.startsWith("/interview")) return ["STUDIO", "LIVE", "INTERVIEW"];
    if (location.pathname.startsWith("/report")) return ["STUDIO", "EVALUATION", "REPORT"];
    return ["STUDIO", "INTERVIEW AI", "OVERVIEW"];
  }, [location.pathname]);

  return (
    <header className="sticky top-0 z-40 bg-[#050606]/95 backdrop-blur-md border-b border-[#1F2222] no-print">
      <div className="h-16 px-6 sm:px-9 flex items-center justify-between gap-4">
        {/* Left: Mobile Brand Mark + Editorial Breadcrumb */}
        <div className="flex items-center gap-3.5 min-w-0">
          <Link to="/" className="lg:hidden group shrink-0" aria-label="Home">
            <BrandMark />
          </Link>

          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-[11px] font-mono tracking-[0.12em] uppercase truncate"
          >
            {breadcrumb.map((segment, idx) => (
              <span key={segment} className="flex items-center gap-2 shrink-0">
                {idx > 0 && <span className="text-[#2E3333]">/</span>}
                <span
                  className={
                    idx === breadcrumb.length - 1
                      ? "text-[#F5F3EF] font-semibold"
                      : "text-[#9A9891]"
                  }
                >
                  {segment}
                </span>
              </span>
            ))}
          </nav>
        </div>

        {/* Center: Live status + current date/time matching reference top center */}
        <div className="hidden xl:flex items-center gap-3 text-[10.5px] font-mono tracking-[0.12em] text-[#CBC8C1] tabular-nums whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 bg-[#C8FF00]/12 border border-[#C8FF00]/35 text-[#C8FF00] px-2.5 py-0.5 rounded-full font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-[#C8FF00]" />
            LIVE
          </span>
          <span>{clockText}</span>
        </div>

        {/* Right: Signature Iridescent Pill + Crisp Outlined Pill */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <Link
            to="/dashboard"
            className="iridescent-pill rounded-full px-4 h-9 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Practice Studio · Start</span>
          </Link>

          <Link
            to="/history"
            className="editorial-btn-outline rounded-full px-4 h-9 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Records</span>
          </Link>

          {user ? (
            <button
              type="button"
              onClick={() => settings.setShowSettings(true)}
              className="inline-flex items-center gap-2 rounded-full pl-1.5 pr-3 py-1 border border-[#2E3333] bg-[#0E1010] hover:bg-[#C8FF00] hover:border-[#C8FF00] text-[#F5F3EF] hover:text-[#050606] transition-colors cursor-pointer"
              title="Account & Data Settings"
            >
              <Avatar className="w-6 h-6 border border-[#2E3333]">
                <AvatarImage src={user.photoURL || ""} alt={profile?.displayName || "Profile"} />
                <AvatarFallback className="bg-[#151818] text-[#C8FF00] text-[10px] font-semibold">
                  {profile?.displayName?.slice(0, 2).toUpperCase() || (
                    <UserIcon className="w-3 h-3" />
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="text-xs font-medium max-w-[84px] truncate">
                {profile?.displayName?.split(" ")[0] ||
                  user.displayName?.split(" ")[0] ||
                  "Account"}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="editorial-btn-subtle rounded-full px-4 h-9 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>

        {/* Mobile Menu Trigger */}
        <div className="md:hidden">
          <button
            type="button"
            aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className="p-2 text-[#F5F3EF] bg-[#0E1010] border border-[#2E3333] rounded-full cursor-pointer"
          >
            {isOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="md:hidden overflow-hidden border-t border-[#1F2222] bg-[#0A0B0B]"
          >
            <div className="p-5 space-y-2.5">
              <Link
                to="/dashboard"
                onClick={() => setIsOpen(false)}
                className="flex items-center justify-between p-3.5 rounded-xl bg-[#0E1010] border border-[#1F2222] text-sm font-semibold text-[#F5F3EF]"
              >
                <span className="flex items-center gap-2.5">
                  <Compass className="w-4 h-4 text-[#C8FF00]" />
                  Dashboard &amp; New Interview
                </span>
                <ArrowUpRight className="w-4 h-4 text-[#9A9891]" />
              </Link>

              <Link
                to="/history"
                onClick={() => setIsOpen(false)}
                className="flex items-center justify-between p-3.5 rounded-xl bg-[#0E1010] border border-[#1F2222] text-sm font-semibold text-[#F5F3EF]"
              >
                <span className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-[#C8FF00]" />
                  Session Records
                </span>
                <ArrowUpRight className="w-4 h-4 text-[#9A9891]" />
              </Link>

              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    settings.setShowSettings(true);
                  }}
                  className="w-full flex items-center gap-2.5 p-3.5 rounded-xl bg-[#0E1010] border border-[#1F2222] text-sm font-semibold text-[#F5F3EF] cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[#C8FF00]" />
                  Data &amp; Privacy Settings
                </button>
              )}

              <div className="pt-2 border-t border-[#1F2222]">
                {user ? (
                  <Button
                    variant="outline"
                    className="w-full rounded-xl editorial-btn-subtle font-semibold h-10 text-xs"
                    onClick={() => {
                      void logout();
                      setIsOpen(false);
                    }}
                  >
                    <LogOut className="w-3.5 h-3.5 mr-2 text-[#FF5A4E]" />
                    Sign Out ({profile?.displayName || "Account"})
                  </Button>
                ) : (
                  <Button
                    className="w-full editorial-btn-primary rounded-xl font-semibold h-10 text-xs"
                    onClick={() => {
                      void signInWithGoogle();
                      setIsOpen(false);
                    }}
                  >
                    Sign In With Google
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <SettingsModal
        open={settings.showSettings}
        onClose={() => {
          settings.setShowSettings(false);
          settings.setConfirmDeleteAll(false);
        }}
        confirmDeleteAll={settings.confirmDeleteAll}
        setConfirmDeleteAll={settings.setConfirmDeleteAll}
        busyAction={settings.busyAction}
        onExport={() => void settings.handleExportData()}
        onDeleteAll={() => void settings.handleDeleteAllData()}
      />
    </header>
  );
}
