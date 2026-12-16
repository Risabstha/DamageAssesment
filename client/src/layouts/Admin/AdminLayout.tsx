import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { ErrorBoundary } from "react-error-boundary";
import Loader from "../../components/common/Loader";
import ErrorFallback from "../../utils/ErrorFallback";
import SideNavBar from "./SideNavBar";


//? shared admin layout containing the sidebar and an <Outlet /> for changing page content.
export default function AdminLayout() {
  return (
    <div className="max-w-[120rem] mx-auto">
      <SideNavBar />
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <Suspense fallback={<Loader />}>
          <Outlet />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
