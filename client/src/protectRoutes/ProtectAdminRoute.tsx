import { Navigate } from "react-router-dom";
import { useAdminTokenVerification } from "../hooks/userTokenVerification";
import Loader from "../components/common/Loader";

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export const ProtectAdminRoute = ({ children }: ProtectedRouteProps): React.ReactNode => {
  const tokenStatus = useAdminTokenVerification();

  if (tokenStatus.status === "checking") {
    return <Loader />;
  }
  if (tokenStatus.status === "invalid") {
    return <Navigate to="/admin" replace />;  
  }

  return <>{children}</>;
};