import React, { Suspense } from "react";
import AdminLogin from "../Auth/AdminLogin";
import {
  createBrowserRouter,
  RouterProvider,
  Outlet,
  Navigate,
} from "react-router-dom";
import { ErrorBoundary } from "react-error-boundary";

import ErrorPage from "../components/common/ErrorPage";
import Loader from "../components/common/Loader";
import ScrollToTop from "../utils/ScrollToTop";
import ErrorFallback from "../utils/ErrorFallback";
import WatershedPage from "../pages/User/WatershedPage";
import VerifyEmailPage from "../pages/User/VerifyEmailPage";
import { ProtectAdminRoute } from "../protectRoutes/ProtectAdminRoute";
import AdminLayout from "../layouts/Admin/AdminLayout";
import BackToTop from "../utils/BackToTop";
import MainFloodExtent from "../pages/Admin/Main/MainFloodExtent";
import MainStations from "../pages/Admin/Main/MainStations";

const MainDashboard = React.lazy(() => import("../pages/Admin/Main/MainDashboard"));
const MainUser = React.lazy(() => import("../pages/Admin/Main/MainUser"));
const MainAnalysisResult = React.lazy(() => import("../pages/Admin/Main/MainAnalysisResult"));



const RootLayout = () => (
  <>
    <ScrollToTop />
    <Outlet />
    <BackToTop />
  </>
);

const PublicRouteWrapper = ({ children }: { children: React.ReactNode }) => (
  <ErrorBoundary FallbackComponent={ErrorFallback}>
    <Suspense fallback={<Loader />}>{children}</Suspense>
  </ErrorBoundary>
);

const router = createBrowserRouter([
    {
      element: <RootLayout />,
      errorElement: <ErrorPage app="" />,
      children: [
        {
          path: "/",
          element: (
            <PublicRouteWrapper>
              <WatershedPage />
            </PublicRouteWrapper>
          ),
        },
        {
          path: "/verify-email",
          element: (
            <PublicRouteWrapper>
              <VerifyEmailPage />
            </PublicRouteWrapper>
          ),
        },
         {
          path: "/admin",
          element: (
            <PublicRouteWrapper>
              <AdminLogin />
            </PublicRouteWrapper>
          ),
        },

        //? shared admin layout containing the sidebar and an <Outlet /> for changing page content.  |||  It is for sharing AdminContext profile state values across admin pages.
        {
          element: (
            <ProtectAdminRoute>
              <AdminLayout />
            </ProtectAdminRoute>
          ),
          children: [
            { path: "/admin/dashboard", element: <MainDashboard /> },
            { path: "/admin/users", element: <MainUser /> },
            { path: "/admin/analysis-results", element: <MainAnalysisResult /> },
            { path: "/admin/flood-extent", element: <MainFloodExtent /> },
            { path: "/admin/dhm-stations", element: <MainStations /> }
          ],
        },
      ],
    },


    //? If any unmatched homepage routes, it redirects to home
    {
      path: "*",
      element: <Navigate to="/" replace />,
    },
    
    //? If any unmatched admin routes, redirect to admin dashboard
    {
      path: "/admin/*",
      element: <Navigate to="/admin/dashboard" replace />,
    },
  ]);

const AppRouter: React.FC = () => {
  return <RouterProvider router={router} />;
};

export default AppRouter;
