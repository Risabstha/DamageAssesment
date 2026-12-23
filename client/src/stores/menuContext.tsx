import { createContext, useContext, useState, type ReactNode } from "react";
import type { MenuContextType } from "../data/RightSection";

/*
? Use this on any component wrapped by MenuProvider to control the menu state.
  const { menuOpen, setMenuOpen, toggleMenu, dmgAssessmentOpen, setDmgAssessmentOpen, toggleDmgAssessment } = useMenu(); 
  
 // Open
setMenuOpen(true);

// Close
setMenuOpen(false);

// Toggle
toggleMenu();
 */

const MenuContext = createContext<MenuContextType | undefined>(undefined);

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dmgAssessmentOpen, setDmgAssessmentOpen] = useState(true);
  

  const toggleMenu = () => {
    setMenuOpen((prev) => !prev);
  };
  
  const toggleDmgAssessment = () => {
    setDmgAssessmentOpen((prev) => !prev);
  };

  return (
    <MenuContext.Provider value={{ menuOpen, setMenuOpen, toggleMenu, dmgAssessmentOpen, setDmgAssessmentOpen, toggleDmgAssessment }}>
      {children}
    </MenuContext.Provider>
  );
}

export function useMenu() {
  const context = useContext(MenuContext);

  if (!context) {
    throw new Error("useMenu must be used inside MenuProvider");
  }

  return context;
}
