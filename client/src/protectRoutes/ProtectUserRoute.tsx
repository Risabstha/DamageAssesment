import { Navigate } from "react-router-dom";
import { useUserTokenVerification } from "../hooks/userTokenVerification";
import Loader from "../components/common/Loader";

interface ProtectedRouteProps {
  children: React.ReactNode;
} 

export const ProtectUserRoute = ({ children }: ProtectedRouteProps): React.ReactNode => {
  const tokenStatus = useUserTokenVerification();

  if (tokenStatus.status === "checking") {
    return <Loader />;
  }
  if (tokenStatus.status === "invalid") {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};