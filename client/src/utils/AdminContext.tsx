import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { getAdminById } from "../api/Auth/AdminAuth";

export interface AdminProfile {
  id: string;
  username: string;
  email: string;
  role: "admin" | "superadmin";
}

interface AdminContextType {
  admin: AdminProfile | null;
  refreshAdmin: () => Promise<void>;  //* called after fetching the latest admin profile
  clearAdmin: () => void;             //* called on logout or when clearing the admin profile from session storage
  updateAdminUsername: (username: string) => void;
}

const AdminContext = createContext<AdminContextType | undefined>(undefined);

export const AdminProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const requestId = useRef(0);

  const clearAdmin = useCallback(() => {
    requestId.current += 1;
    setAdmin(null);
    sessionStorage.removeItem("admin_profile");
  }, []);

  const updateAdminUsername = useCallback((username: string) => {
    setAdmin((current) => current ? { ...current, username } : current);
  }, []);

  const refreshAdmin = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setAdmin(null);
    try {
      const { data } = await getAdminById();
      if (currentRequest === requestId.current) setAdmin(data);
    } catch (error) {
      if (currentRequest === requestId.current) setAdmin(null);
      throw error;
    }
  }, []);

  return (
    <AdminContext.Provider value={{ admin, refreshAdmin, clearAdmin, updateAdminUsername }}>
      {children}
    </AdminContext.Provider>
  );
};

export const useAdmin = () => {
  const context = useContext(AdminContext);
  if (context === undefined) {
    throw new Error("useAdmin must be wrapped inside an <AdminProvider />");
  }
  return context;
};
