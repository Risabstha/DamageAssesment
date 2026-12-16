import { useState, useEffect } from "react";
// import api from "../api/Api";
// import apiUser from "../api/Api";
import api from "../api/Api";

type TokenStatusValue = "checking" | "valid" | "invalid";

interface TokenStatus {
  status: TokenStatusValue;
}

//? With HttpOnly cookies there's no token to read or clear in JS — the cookie is sent
//? automatically (withCredentials) and only the backend can clear it. Verification is
//? simply: call the endpoint → 200 = valid, 401 = invalid.
const TOKEN_CONFIG = {
  user: {
    verifyEndpoint: "/auth/verify/user",
    // apiInstance: apiUser,
    apiInstance: api
  },
  admin: {
    verifyEndpoint: "/auth/verify/admin",
    // apiInstance: api,
    apiInstance: api
  },
} as const;

const useTokenVerification = (userType: "user" | "admin"): TokenStatus => {
  const [status, setStatus] = useState<TokenStatus>({ status: "checking" });

  useEffect(() => {
    const verify = async () => {
      const config = TOKEN_CONFIG[userType];

      try {
        await config.apiInstance.post(config.verifyEndpoint);
        setStatus({ status: "valid" });
      } catch {
        // 401 → no valid cookie → not logged in
        setStatus({ status: "invalid" });
      }
    };

    verify();
  }, [userType]);

  return status;
};

export const useUserTokenVerification = () => useTokenVerification("user");
export const useAdminTokenVerification = () => useTokenVerification("admin");
