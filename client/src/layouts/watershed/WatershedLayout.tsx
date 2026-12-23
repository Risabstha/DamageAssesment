import type { ReactNode } from "react";

export default function WatershedLayout({
  sidebar,
  rightbar,
  children,
}: {
  sidebar: ReactNode;
  rightbar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex  h-screen font-[system-ui,sans-serif] leading-[normal] text-[#172e3b] [@media_screen_and_(max-width:700px)]:h-auto [@media_screen_and_(max-width:700px)]:flex-col-reverse print:block print:h-auto">
      {sidebar}
      {rightbar}
      {children}
    </div>
  );
}
