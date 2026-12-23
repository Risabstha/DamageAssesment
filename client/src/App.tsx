import { createContext, useState } from "react";
import AppRouter from "./router/AppRouter";
import "./styles/App.css";
import { ToastContainer } from "react-toastify";
import { AdminProvider } from "./utils/AdminContext";
import { MenuProvider } from "./stores/menuContext";
import { AccountProvider } from "./stores/AccountContext";
import { MenuItemProvider } from "./stores/MenuItemContext";

/*
 ?  for admin page, to control the collapse state of the sidebar
 */
export const NavCollapse = createContext({
  isCollapsed: false,
  setIsCollapsed: (_v: boolean) => {}, //* _v is an unused variable, which is needed for useContext type safety.
});

export default function App() {
  const [isCollapsed, setIsCollapsed] = useState(false); //* for tent-net admin page, to control the collapse state of the sidebar

  return (
    <AccountProvider>
      <MenuProvider>
        <MenuItemProvider>
          {/*
           * We'll create a wrapper group for non-admin routes and mount UserProvider in it
           * UserProvider is a context provider that fetches and provides user profile data to all nested routes, so we only need to wrap it once here instead of in each individual route component.
           * Also add Nav_tentnet and Footer here so they are present on all user pages without needing to add them in each page component, which keeps the page components cleaner and more focused on their specific content.
           */}
          <AdminProvider>
            <NavCollapse.Provider value={{ isCollapsed, setIsCollapsed }}>
              <AppRouter />
            </NavCollapse.Provider>
          </AdminProvider>
          <ToastContainer
            position="top-right"
            autoClose={3000}
            hideProgressBar={false}
            newestOnTop={false}
            closeOnClick
            rtl={false}
            pauseOnFocusLoss
            draggable
            pauseOnHover
            theme="light"
          />
        </MenuItemProvider>
      </MenuProvider>
    </AccountProvider>
  );
}
