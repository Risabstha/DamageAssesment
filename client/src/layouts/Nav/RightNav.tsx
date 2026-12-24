import { BigWave, LogOut, PanelRightClose, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMenu } from "../../stores/menuContext";
import { useAccount } from "../../stores/AccountContext";
import AuthModal from "../../Auth/AuthModal";
import * as authApi from "../../api/Auth/UserAuthApi";
import { errorMessage } from "../../api/Api";
import { useMenuItem } from "../../stores/MenuItemContext";
import Tooltip from "@mui/material/Tooltip";
import AccountSettingsUsers from "../../components/common/AccountSettingsUsers";

// export default function RightNav({ children }: { children: ReactNode }) {
export default function RightNav({
  busy, //* when analysis (of polygon ) is being performed : disable the logout option until the operation completes
  onAuthenticated,
  onSignedOut,
}: {
  busy: boolean;
  onAuthenticated: (user: authApi.User) => void;
  onSignedOut: () => void;
}) {
  //-------------------------------------------------------------
  //? Right navigation panel for saved reports and result summary
  //-------------------------------------------------------------
  const navItems = [
    { id: "flood", label: "Flood Extent", icon: <BigWave /> },
    // { id: "building", label: "Building Detection", icon: <CpuAi /> },
    // { id: "twin", label: "Digital Twin", icon: <BoxDashed /> },
  ];
  const { openItems, setMenuItemOpen } = useMenuItem();
  const { menuOpen, setMenuOpen } = useMenu();

  const { account, setAccount } = useAccount();
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountError, setAccountError] = useState("");
  const profile = useRef<HTMLDivElement>(null);
  const profileTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!profileOpen) return;
    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !profile.current?.contains(event.target)
      )
        setProfileOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setProfileOpen(false);
        profileTrigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [profileOpen]);

  async function logout() {
    setLoggingOut(true);
    setAccountError("");
    try {
      await authApi.logout();
      setProfileOpen(false);
      onSignedOut();
    } catch (error) {
      setAccountError(errorMessage(error, "Could not sign out."));
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <>
      {menuOpen && (
        <aside
          //* flex: 0 0 330px; :-    flex-grow: 0 – Do not grow.   flex-shrink: 0 – Do not shrink.   flex-basis: 330px – Set the base width to 330px.
          className="lg:absolute top-0 right-0 z-[9999] lg:h-screen 
                   lg:w-[330px] lg:flex-[0_0_330px] lg:overflow-y-auto      
                   backdrop-blur-[1.5px]
                   fixed
                   h-dvh
                   w-full
                   flex-auto
                   overflow-visible
                   print:w-full print:overflow-visible" //* print media variant. It applies the specified CSS only when the page is being printed or saved as a PDF.
        >
          {/* {children} */}
          <div className="absolute top-0  right-0 z-50 h-full w-[350px]  lg:w-full overflow-y-auto bg-white">
            <header className="border-b border-[#dce5e8] bg-[#103c47] px-6 py-[12px] flex justify-between items-center text-white">
              <div>
                <Tooltip
                  title="Close"
                  arrow
                  placement="bottom"
                  slotProps={{ popper: { sx: { zIndex: 10000 } } }}
                >
                  <button
                    className="
                   rounded-sm p-1.5  text-white/80
                   transition hover:bg-slate-600/80 hover:text-white"
                    onClick={() => setMenuOpen(false)}
                  >
                    <PanelRightClose size={18} />
                  </button>
                </Tooltip>
              </div>
              <div ref={profile} className="relative">
                <button
                  ref={profileTrigger}
                  type="button"
                  aria-label={
                    account
                      ? `Account options for ${account.username}`
                      : "Sign in"
                  }
                  aria-expanded={account ? profileOpen : undefined}
                  onClick={() => {
                    if (account) setProfileOpen(!profileOpen);
                    else setSignInOpen(true);
                  }}
                  className="  text-left  hover:bg-[#165666] focus-visible:outline-2 focus-visible:outline-white"
                >
                  {account ? (
                    <Tooltip
                      title="Profile"
                      arrow
                      placement="bottom-end"
                      slotProps={{ popper: { sx: { zIndex: 10000 } } }}
                    >
                      <div className="flex items-center gap-2 cursor-pointer px-2 py-1 rounded-md ">
                        <p className="text-lg font-bold w-8 h-8 rounded-full flex items-center justify-center bg-[#107871]">
                          {account.username.charAt(0).toUpperCase()}
                        </p>

                        <div className="flex flex-col">
                          <p className="text-sm font-semibold truncate w-36">
                            {account.username}
                          </p>
                          <p className="text-xs leading-[1.5] text-[#c6dce0] w-36 truncate">
                            {account.email}
                          </p>
                        </div>
                      </div>
                    </Tooltip>
                  ) : (
                    <span className="text-lg font-semibold px-2.5 py-1 rounded-md bg-[#107871] hover:bg-[#165666] cursor-pointer">
                      Sign In
                    </span>
                  )}
                </button>

                {/* //? Account Profile options */}
                {account && profileOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-50 space-y-2 rounded-sm border border-white/15 bg-[#103c47] p-1.5 text-white shadow-xl">
                    {/* <div
                      // type="button"
                      // disabled={loggingOut}
                      // onClick={() => {
                      //   profileTrigger.current?.focus();
                      //   setProfileOpen(false);
                      //   setSettingsOpen(true);
                      // }}
                      className="w-full border-b border-white/20 px-3 py-3 text-left"
                    >
                      <span className="block truncate font-semibold">
                        {account.username}
                      </span>
                      <span className="block truncate text-xs text-[#c6dce0]">
                        {account.email}
                      </span>
                    </div> */}
                    <button
                      type="button"
                      disabled={loggingOut}
                      onClick={() => {
                        profileTrigger.current?.focus();
                        setProfileOpen(false);
                        setSettingsOpen(true);
                      }}
                      className="flex w-full items-center gap-3 rounded-sm px-3 py-3 text-left text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      <Settings size={18} /> Account settings
                    </button>
                    <button
                      type="button"
                      disabled={loggingOut || busy}
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-3 rounded-sm px-3 py-3 text-left text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      <LogOut size={18} />{" "}
                      {loggingOut ? "Logging out..." : "Log out"}
                    </button>
                    {accountError && (
                      <p
                        role="alert"
                        className="px-3 py-2 text-sm text-red-300"
                      >
                        {accountError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </header>
            <nav className="flex flex-col gap-2 border-none mt-2 bg-white  border-[#103c47]/10  p-3">
              {!account && (
                <p
                  id="navigation-sign-in-hint"
                  className="px-4 text-xs text-[#60777b]"
                >
                  Sign in to use these tools.
                </p>
              )}

              {/* //? Navigation items */}
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!account || openItems === item.id}
                  aria-describedby={
                    !account ? "navigation-sign-in-hint" : undefined
                  }
                  onClick={() => {
                    setMenuItemOpen(item.id, true);
                    if (item.id === "flood") setMenuOpen(false);
                  }}
                  className={`group relative flex w-full items-center gap-3 rounded-lg px-4 py-3
                    text-left text-sm font-semibold cursor-pointer
                    transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50
                    ${
                      openItems === item.id
                        ? "bg-[#12776f]/10 text-[#12776f]"
                        : "text-[#183c40] hover:bg-[#12776f]/5 hover:text-[#12776f]"
                    }`}
                >
                  {/* Active indicator */}
                  <span
                    className={`absolute left-0 top-2 bottom-2 w-1 rounded-full
                      transition-all duration-200
                      ${
                        openItems === item.id
                          ? "bg-[#12776f]"
                          : "bg-transparent group-hover:bg-[#12776f]/40"
                      }`}
                  />
                  {item.icon && <span className="mr-2">{item.icon}</span>}
                  <span className="flex-1">{item.label}</span>

                  {openItems === item.id && (
                    <span className="h-2 w-2 rounded-full bg-[#12776f]" />
                  )}
                </button>
              ))}
            </nav>
          </div>
        </aside>
      )}

      {/* //? If account is signed in, and seetings is open, show account settings */}
      {account && settingsOpen && (
        <AccountSettingsUsers
          account={account}
          updateProfile={authApi.updateProfile}
          updatePassword={authApi.updatePassword}
          onProfileUpdated={(username) => setAccount({ ...account, username })}
          onPasswordUpdated={onSignedOut}
          onClose={() => setSettingsOpen(false)}
          tabClassName="bg-[#107871]"
        />
      )}
      {/* //? If account is not signed in, show sign-in modal */}
      {!account && signInOpen && (
        <AuthModal
          initialView="login"
          onAuthenticated={onAuthenticated}
          onClose={() => setSignInOpen(false)}
        />
      )}
    </>
  );
}
