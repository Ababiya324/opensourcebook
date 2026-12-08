import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Icon } from "../design/Icon";
import { Logo } from "../design/ui";
import { UpdateButton } from "./UpdateButton";
import { t } from "../strings";

export interface TopSearch {
  value: string;
  onChange: (value: string) => void;
  /** What the box says while empty, and what a screen reader calls it. */
  placeholder: string;
  label: string;
}

/**
 * The bar every top-level page wears: the mark and name, the two tabs, and at
 * the right search, which follows the tab, Update available when a newer
 * version is out, and, when `onOpenPhone` is given, Open on your phone and
 * Settings as icons. On a phone the name goes, search folds into an icon that
 * opens it, and Open on your phone is not shown.
 */
export function TopBar({ search, onOpenPhone }: { search?: TopSearch; onOpenPhone?: () => void }) {
  const { pathname } = useLocation();
  // The feed's older address still counts as the Library tab.
  const onLibrary = pathname === "/library" || pathname === "/feed";
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const searching = open || Boolean(search?.value);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  function close() {
    search?.onChange("");
    setOpen(false);
  }
  return (
    <header className={`topbar${searching ? " finding" : ""}`}>
      <Link to="/" className="logo" aria-label={t("topBar.home")}>
        <Logo />
      </Link>
      <nav className="topnav" aria-label={t("topBar.main")}>
        <NavLink to="/" end>
          {t("topBar.projects")}
        </NavLink>
        <NavLink to="/library" className={onLibrary ? "active" : ""}>
          {t("topBar.library")}
        </NavLink>
      </nav>
      <span className="sp" />
      {search && (
        <>
          <button type="button" className="ib topfind-btn" aria-label={search.label} aria-expanded={searching} onClick={() => setOpen(true)}>
            <Icon name="search" />
          </button>
          <label className="topfind">
            <Icon name="search" />
            <input
              ref={field}
              type="search"
              placeholder={search.placeholder}
              aria-label={search.label}
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && close()}
            />
            <button type="button" className="ib topfind-close" aria-label={t("topBar.closeSearch")} onClick={close}>
              <Icon name="x" />
            </button>
          </label>
        </>
      )}
      <UpdateButton />
      {onOpenPhone && (
        <span className="toplinks">
          <button type="button" className="toplink toplink-phone" aria-haspopup="dialog" aria-label={t("shell.phone")} title={t("shell.phone")} onClick={onOpenPhone}>
            <Icon name="phone" />
          </button>
          <NavLink to="/settings" end className="toplink" aria-label={t("shell.settings")} title={t("shell.settings")}>
            <Icon name="settings" />
          </NavLink>
        </span>
      )}
    </header>
  );
}
