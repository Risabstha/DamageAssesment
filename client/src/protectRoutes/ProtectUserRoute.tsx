import { Navigate } from "react-router-dom";
import { useUserTokenVerification } from "../hooks/userTokenVerification";
import Loader from "../components/common/Loader";

interface ProtectedRouteProps {
  children: React.ReactNode;
} 

//-----------------------------------------------------
//? Since Every feature for user is on same page so we don't need to protect individual routes 
//* We use Conditional Rendering to protect the route based on token status
//-----------------------------------------------------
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