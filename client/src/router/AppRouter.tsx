import React, { Suspense } from "react";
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
import WatershedPage from "../pages/WatershedPage";
import VerifyEmailPage from "../pages/VerifyEmailPage";



const RootLayout = () => (
  <>
    <ScrollToTop />
    <Outlet />
  </>
);

const PublicRouteWrapper = ({ children }: { children: React.ReactNode }) => (
  <ErrorBoundary FallbackComponent={ErrorFallback}>
    <Suspense fallback={<Loader />}>{children}</Suspense>
  </ErrorBoundary>
);

// //? wrapper with error boundary and suspense for protected routes; for protected routes - Admin
// const AdminProtectedRouteWrapper = ({
//   children,
// }: {
//   children: React.ReactNode;
// }) => (
//   <ProtectAdminRoute>
//     <ErrorBoundary FallbackComponent={ErrorFallback}>
//       <Suspense fallback={<Loader />}>{children}</Suspense>
//     </ErrorBoundary>
//   </ProtectAdminRoute>
// );

// ─── Context Types ────────────────────────────────────────────────────────────

// ─── Router Component ──────────────────────────────────────────────────────────

const AppRouter: React.FC = () => {
  // App-level routing only — user profile context is provided inside TentNet routes
  // (The TentNet area uses its own UserProvider.)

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

  return <RouterProvider router={router} />;
};

export default AppRouter;
