import React, { useState, useContext } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import logo from "../../assets/antarikchya.webp";
import {
  LayoutDashboard,
  Menu,
  LogOut,
  X,
  PanelLeftOpen,
  PanelLeftClose,
} from "lucide-react";
import { NavCollapse } from "../../App";
import { toast } from "react-toastify";
import { logout as logoutAdmin } from "../../api/Auth/AdminAuth";
import { useAdmin } from "../../utils/AdminContext";
import { ApiError } from "../../api/Api";
import AccountSettings from "./AccountSettings";

interface NavItem {
  name: string;
  icon: React.ReactNode;
  path: string;
}

const SideNavBar: React.FC = () => {
  const { isCollapsed, setIsCollapsed } = useContext(NavCollapse);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { admin, refreshAdmin, clearAdmin } = useAdmin();

  React.useEffect(() => {
    void refreshAdmin().catch((error: unknown) => {
      if (!(error instanceof ApiError))
        toast.error("Could not load the admin profile.");
    });
  }, [refreshAdmin]);

  const adminUsername = admin?.username || "Unknown admin";
  const adminEmail = admin?.email || "No email found";

  const navItems: NavItem[] = [
    {
      name: "Dashboard",
      icon: <LayoutDashboard size={24} />,
      path: "/admin/dashboard",
    },
    {
      name: "Analysis Result",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m8 11 2 2 4-4" />
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      ),
      path: "/admin/analysis-results",
    },

    {
      name: "Flood Extent",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="lucide lucide-big-wave preview-icon"
        >
          <path d="M2 14c.6.5 1.2 1 2.5 1 .633 0 1.106-.128 1.5-.32" />
          <path d="M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
          <path d="M2 7.383C4.583 5.313 6.397 3 10 3c1.984 0 3.63 1.083 3.946 2.504.06.27-.17.496-.446.496a1 1 0 1 0 0 9c3 0 3-2 6-2 1.3 0 1.9.5 2.5 1" />
        </svg>
      ),
      path: "/admin/flood-extent",
    },
    {
      name: "Stations",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="lucide lucide-map-pin preview-icon"
        >
          <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      ),
      path: "/admin/dhm-stations",
    },
    {
      name: "Users",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M16 2v2" />
          <path d="M17.915 22a6 6 0 0 0-12 0" />
          <path d="M8 2v2" />
          <circle cx="12" cy="12" r="4" />
          <rect x="3" y="4" width="18" height="18" rx="2" />
        </svg>
      ),
      path: "/admin/users",
    },
    // },
    //  {
    //   name: "Building Detection",
    //   icon: (
    //     <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    //       <path d="m8 11 2 2 4-4" /><circle cx="11" cy="11" r="8" />
    //       <path d="m21 21-4.3-4.3" />
    //     </svg>
    //   ),
    //   path: "/admin/building-results",
    // },

    // //? only super admins can see the following section
    // ...(showAdminSection
    //   ? [
    //       {
    //         name: "Admins",
    //         icon: (
    //           <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    //             <path d="M10 15H6a4 4 0 0 0-4 4v2" /><path d="m14.305 16.53.923-.382" />
    //             <path d="m15.228 13.852-.923-.383" /><path d="m16.852 12.228-.383-.923" />
    //             <path d="m16.852 17.772-.383.924" /><path d="m19.148 12.228.383-.923" />
    //             <path d="m19.53 18.696-.382-.924" /><path d="m20.772 13.852.924-.383" />
    //             <path d="m20.772 16.148.924.383" /><circle cx="18" cy="15" r="3" />
    //             <circle cx="9" cy="7" r="4" />
    //           </svg>
    //         ),
    //         path: "/admin/admins",
    //       },
    //       {
    //         name: "Register",
    //         icon: <ClipboardList size={24} />,
    //         path: "/admin/register-admin",
    //       },
    //     ]
    //   : []),
  ];

  const isActive = (path: string) => location.pathname === path;

  const handleLogout = async () => {
    try {
      const response = await logoutAdmin();
      if (response?.status === 200) {
        clearAdmin(); //* wipes context state + sessionStorage cache; backend clears the HttpOnly cookie
        navigate("/admin");

        // toast.success(response.data || "Logged out successfully!", {
        //   position: "top-right",
        //   autoClose: 3000,
        // });
      } else {
        toast.error("Unable to logout. Please try again.", {
          position: "top-right",
          autoClose: 3000,
        });
      }
    } catch (error: unknown) {
      const errorMsg = "An error occurred during logout";
      console.error(errorMsg, error);
      toast.error(errorMsg, { position: "top-right", autoClose: 3000 });
    }
  };

  // ─── Shared sidebar inner content ────────────────────────────────────────────
  // Accepts `collapsed` so both views can drive it independently if needed.
  const renderSidebarContent = ({
    collapsed,
    onNavClick,
  }: {
    collapsed: boolean;
    onNavClick: () => void;
  }) => (
    <div className="flex flex-col h-full ">
      {/* Header */}
      <div
        className={`flex items-center overflow-hidden border-b border-gray-700
         transition-all duration-300 ease-in-out p-6
        ${collapsed ? "" : "justify-between "}`}
      >
        <img
          src={logo}
          alt="Logo"
          aria-hidden={collapsed}
          className={`${collapsed ? "w-0 h-0" : "w-8 h-8"}  flex-shrink-0 rounded-sm`}
          style={{
            opacity: collapsed ? 0 : 1,
            transition: "opacity 150ms ease-in-out",
            // expanding: wait 100ms then fade in | collapsing: fade out immediately
            transitionDelay: collapsed ? "0ms" : "100ms",
          }}
        />

        {/* Collapse toggle – only meaningful on desktop */}
        <button
          type="button"
          onClick={() => setIsCollapsed(!collapsed)}
          className="hidden lg:flex p-2 rounded-lg flex-shrink-0 
        hover:bg-gray-700 transition-colors
        text-gray-200 hover:text-white"
        >
          {collapsed ? (
            <PanelLeftOpen size={20} />
          ) : (
            <PanelLeftClose size={20} />
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 p-4 overflow-y-auto overflow-x-hidden"
        style={{ scrollbarWidth: "thin", scrollbarColor: "#4b5563 #1f2937" }}
      >
        <ul className="h-full flex flex-col justify-between space-y-4">
          {/* Top nav links */}
          <div className="flex flex-col space-y-2">
            {navItems.map((item) => (
              <li key={item.name} className="list-none">
                <Link
                  to={item.path}
                  onClick={onNavClick}
                  className={`flex items-center gap-3 p-3 rounded-lg text-sm lg:text-base transition-colors duration-200 ${
                    collapsed ? "justify-start" : ""
                  } ${
                    isActive(item.path)
                      ? "bg-[#e72129] text-white"
                      : "hover:bg-gray-700 text-gray-300 hover:text-white"
                  }`}
                >
                  <span className="flex-shrink-0">{item.icon}</span>
                  <span
                    className="font-medium whitespace-nowrap"
                    style={{
                      opacity: collapsed ? 0 : 1,
                      transition: collapsed
                        ? "opacity 0ms"
                        : "opacity 150ms 150ms", //* opacity - css property  |||  120ms - animation duration  |||  200ms - delay before animation starts
                    }}
                  >
                    {item.name}
                  </span>
                </Link>
              </li>
            ))}
          </div>

          {/* Bottom: user info + logout */}
          <div
            className={`flex flex-col space-y-3 ${collapsed ? "items-center" : ""}`}
          >
            <button
              title="Click to Update Profile"
              type="button"
              aria-label="Account settings"
              aria-haspopup="dialog"
              disabled={!admin}
              onClick={() => {
                onNavClick();
                setAccountSettingsOpen(true);
              }}
              className={`
              group w-full flex items-center gap-3 rounded-xl
              border border-white/10 bg-white/5 px-3 py-2
              text-left transition-all duration-200
              hover:bg-white/10 hover:border-white/20
              focus-visible:outline-2 focus-visible:outline-gray-300
              disabled:opacity-50 disabled:cursor-not-allowed
              ${collapsed ? "justify-center" : ""}
            `}
            >
              {/* Avatar */}
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center
                  rounded-full bg-[#e72129] text-white font-semibold
                  uppercase shadow-sm"
              >
                {adminUsername?.charAt(0) || "A"}
              </div>

              {!collapsed && (
                <>
                  {/* Account details */}
                  <div
                    className="min-w-0 flex-1 font-medium whitespace-nowrap"
                    style={{
                      opacity: collapsed ? 0 : 1,
                      transition: collapsed
                        ? "opacity 0ms"
                        : "opacity 150ms 150ms", //* opacity - css property  |||  120ms - animation duration  |||  200ms - delay before animation starts
                    }}
                  >
                    <div className="truncate text-sm font-semibold text-gray-100">
                      {adminUsername}
                    </div>

                    <div className="truncate text-xs text-gray-400 mt-0.5">
                      {adminEmail}
                    </div>
                  </div>

                  {/* Settings icon */}
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0 text-gray-400 transition-transform
                   group-hover:rotate-45 group-hover:text-white"
                  >
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.7 2.94-.08-.03a1.7 1.7 0 0 0-1.82.4l-.06.06h-3.4l-.02-.08a1.7 1.7 0 0 0-1.16-1.3l-.08-.03-2.94 1.7-.06-.06a1.7 1.7 0 0 0-1.88-.34l-.08.03-1.7-2.94.06-.06a1.7 1.7 0 0 0 .4-1.82l-.03-.08v-3.4l.08-.02a1.7 1.7 0 0 0 1.3-1.16l.03-.08-1.7-2.94.06-.06a1.7 1.7 0 0 0 .34-1.88l-.03-.08 2.94-1.7.06.06a1.7 1.7 0 0 0 1.82.4l.08-.03h3.4l.02.08a1.7 1.7 0 0 0 1.16 1.3l.08.03 2.94-1.7.06.06a1.7 1.7 0 0 0 1.88.34l.08-.03 1.7 2.94-.06.06a1.7 1.7 0 0 0-.4 1.82l.03.08v3.4l-.08.02a1.7 1.7 0 0 0-1.3 1.16l-.03.08 1.7 2.94-.06.06a1.7 1.7 0 0 0-.34 1.88z" />
                  </svg>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onNavClick();
                handleLogout();
              }}
              className={`flex items-center gap-3 p-3 w-full rounded-lg text-sm lg:text-base transition-colors duration-200 ${
                collapsed ? "justify-start" : ""
              } hover:bg-gray-700 text-gray-300 hover:text-white`}
            >
              <span className="flex-shrink-0">
                <LogOut size={24} />
              </span>
              {!collapsed && (
                <span
                  className="font-medium whitespace-nowrap"
                  style={{
                    opacity: collapsed ? 0 : 1,
                    transition: collapsed
                      ? "opacity 0ms"
                      : "opacity 150ms 150ms", //* opacity - css property  |||  120ms - animation duration  |||  200ms - delay before animation starts
                  }}
                >
                  Logout
                </span>
              )}
            </button>
          </div>
        </ul>
      </nav>
    </div>
  );

  // ─── Desktop view (lg+) ──────────────────────────────────────────────────────
  const renderDesktopSidebar = () => (
    <aside
      className={`hidden lg:flex flex-col fixed  h-screen bg-gray-800 transition-all duration-300 ease-in-out z-40 ${
        isCollapsed ? "w-20" : "w-64"
      }`}
    >
      {renderSidebarContent({ collapsed: isCollapsed, onNavClick: () => {} })}
    </aside>
  );

  // ─── Mobile view (<lg) ───────────────────────────────────────────────────────
  const renderMobileSidebar = () => (
    <>
      {/* Hamburger / close button */}
      <div className="lg:hidden fixed top-3 right-3 z-50">
        <button
          type="button"
          aria-label={
            isMobileOpen ? "Close admin navigation" : "Open admin navigation"
          }
          aria-expanded={isMobileOpen}
          aria-controls="admin-mobile-navigation"
          onClick={() => setIsMobileOpen(!isMobileOpen)}
          className="p-2 bg-gray-700 rounded-lg hover:bg-gray-600 transition-colors"
        >
          {isMobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Backdrop */}
      {isMobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 backdrop-blur-md z-40"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Drawer */}
      <aside
        id="admin-mobile-navigation"
        inert={!isMobileOpen}
        className={`lg:hidden fixed top-0 left-0 h-screen w-64 bg-gray-900 transition-transform duration-300 ease-in-out z-40 compact:h-dvh compact:max-w-[calc(100vw-3rem)] ${
          isMobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Mobile always shows expanded layout (collapsed=false) */}
        {renderSidebarContent({
          collapsed: false,
          onNavClick: () => setIsMobileOpen(false),
        })}
      </aside>
    </>
  );

  // ─── Spacer keeps page content offset on desktop ─────────────────────────────
  const renderDesktopSpacer = () => (
    <div
      className={`hidden lg:block flex-shrink-0 transition-all duration-300 ${
        isCollapsed ? "w-20" : "w-64"
      }`}
    />
  );

  return (
    <>
      {renderDesktopSidebar()}
      {renderMobileSidebar()}
      {renderDesktopSpacer()}
      {accountSettingsOpen && admin && (
        <AccountSettings onClose={() => setAccountSettingsOpen(false)} />
      )}
    </>
  );
};

export default SideNavBar;
