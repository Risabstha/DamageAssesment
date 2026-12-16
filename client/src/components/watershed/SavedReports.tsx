import { useState } from "react";
import type { Report } from "../../types/watershed";
import Button from "../common/Button";
import AuthModal from "../../Auth/AuthModal";
import type { User } from "../../api/Auth/UserAuthApi";

type Props = {
  user: string | null;
  reports: Report[];
  page: number;
  totalPages: number;
  busy: boolean;
  onPageChange: (page: number) => void;
  onAuthenticated: (user: User) => void;
  onLogout: () => void;
  onOpen: (id: string) => void;
  onRename: (report: Report) => void;
  onDelete: (id: string) => void;
};

export default function SavedReports({
  user,
  reports,
  page,
  totalPages,
  busy,
  onPageChange,
  onAuthenticated,
  onLogout,
  onOpen,
  onRename,
  onDelete,
}: Props) {
  const [authView, setAuthView] = useState<"login" | "register" | null>(null);

  return (
    <section className="border-b border-[#dce5e8] px-6 py-[22px] print:hidden">
      <h2 className="mb-3 text-[1rem] font-bold tracking-[.07em] uppercase">
        History
      </h2>
      {user ? (
        <>
          <div className="mt-2 mb-3 text-[.87rem] leading-[1.5] flex justify-between items-center">
            <p>
              Signed in as <strong>{user}</strong>
            </p>
            <Button
              variant="primary"
              size="small"
              disabled={busy}
              onClick={onLogout}
            >
              Sign out
            </Button>
          </div>

          {reports.length ? (
            reports.map((report) => (
              <div
                className="flex items-center justify-between gap-2 border-b border-[#e3ecee] py-2 text-[.8rem]"
                key={report.id}
              >
                <Button
                  variant="link"
                  disabled={busy}
                  onClick={() => onOpen(report.id)}
                >
                  {report.name}
                  <span className="mt-1 block text-[.75rem] text-[#71858b]">
                    {report.area_km2} km² · {report.created_at}
                  </span>
                </Button>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() => onRename(report)}
                  >
                    Rename
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() => onDelete(report.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <p className="mt-2 mb-3 text-[.87rem] leading-[1.5]">
              No history yet.
            </p>
          )}
          {totalPages > 0 && (
            <nav
              aria-label="Report history pages"
              className="mt-3 flex items-center justify-between gap-2 text-[.8rem]"
            >
              <Button
                variant="secondary"
                size="small"
                disabled={busy || page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                Previous
              </Button>
              <span aria-live="polite">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="small"
                disabled={busy || page >= totalPages}
                onClick={() => onPageChange(page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      ) : (
        <>
          <p className="mt-2 mb-3 text-[.87rem] leading-[1.5]">
            Sign in to save reports.
          </p>
          <div className="flex items-center justify-between gap-2 [&_button]:flex-1">
            <Button disabled={busy} onClick={() => setAuthView("login")}>
              Sign in
            </Button>
            <Button disabled={busy} onClick={() => setAuthView("register")}>
              Create account
            </Button>
          </div>
        </>
      )}
      {/*
        1. authView starts as null, so the popup isn’t rendered.
        2. Clicking Sign in calls setAuthView("login").
        3. React re-renders, and authView && <AuthModal ... /> displays the modal with initialView="login".
        4. Inside AuthModal, showModal() opens the HTML dialog.
      */}
      {authView && (
        <AuthModal
          initialView={authView}
          onAuthenticated={onAuthenticated}
          onClose={() => setAuthView(null)}
        />
      )}
    </section>
  );
}
