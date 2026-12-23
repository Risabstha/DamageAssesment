import { createContext, useContext, useState } from "react";
import type { MenuItemContextType } from "../data/RightSection";

const MenuItemContext = createContext<MenuItemContextType | null>(null);

/*
const {  openItems,  setMenuItemOpen,  toggleMenuItem,  closeAllMenuItems,  isMenuItemOpen,} = useMenuItem();

// Toggle About (NOT IN USE)
toggleMenuItem("about");

// Open Services
setMenuItemOpen("services", true);

// Close About
setMenuItemOpen("about", false);

// Check About
const aboutOpen = isMenuItemOpen("about");

// Close everything
closeAllMenuItems();

// Get number of open items
const totalOpen = openItems ? 1 : 0;
*/
export const MenuItemProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [openItems, setOpenItems] = useState<string | null>(null);

  const toggleMenuItem = (id: string) => {
    setOpenItems((prev) => (prev === id ? null : id));
  };

  const setMenuItemOpen = (id: string, open: boolean) => {
    setOpenItems(() => (open ? id : null));
  };

  const isMenuItemOpen = (id: string) => openItems === id;

  const closeAllMenuItems = () => setOpenItems(null);

  return (
    <MenuItemContext.Provider
      value={{
        openItems,
        toggleMenuItem,
        setMenuItemOpen,
        isMenuItemOpen,
        closeAllMenuItems,
      }}
    >
      {children}
    </MenuItemContext.Provider>
  );
};

export function useMenuItem() {
  const context = useContext(MenuItemContext);
  if (!context) {
    throw new Error("useMenuItem must be used inside MenuItemProvider");
  }

  return context;
}