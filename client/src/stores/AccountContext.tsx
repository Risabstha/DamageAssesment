import { createContext, useContext, useState, type ReactNode } from "react";
import type { AccountContextType } from "../data/RightSection";

/*

? Use this on any component wrapped by AccountProvider to control the account state.
 const { account, setAccount } = useAccount();

 // Set account
setAccount({ email: "user@example.com", username: "user123" });

// Clear account
setAccount(null);


 */

const AccountContext = createContext<AccountContextType | undefined>(undefined);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<{ email: string; username: string  } | null>(null);


  return (
    <AccountContext.Provider value={{ account, setAccount }}>
      {children}
    </AccountContext.Provider>
  );
}

export function useAccount() {
  const context = useContext(AccountContext);

  if (!context) {
    throw new Error("useAccount must be used inside AccountProvider");
  }

  return context;
}
