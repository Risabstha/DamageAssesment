
export interface MenuContextType {
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  toggleMenu: () => void;

  dmgAssessmentOpen: boolean;
  setDmgAssessmentOpen: (open: boolean) => void;
  toggleDmgAssessment: () => void;

}

export interface MenuItemContextType {
  openItems: string | null;
  toggleMenuItem: (id: string) => void;
  setMenuItemOpen: (id: string, open: boolean) => void;
  isMenuItemOpen: (id: string) => boolean;
  closeAllMenuItems: () => void;
}

export interface AccountContextType {
  account: {
    email: string ;
    username: string ;
  } | null;
  setAccount: (account: { email: string; username: string } | null) => void;
}

