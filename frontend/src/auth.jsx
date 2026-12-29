import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, get, post, setBaseCurrency } from "./api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // null = still loading, object = signed in, false = signed out.
  const [me, setMe] = useState(null);

  // Every money figure on screen formats in the household's base currency,
  // so the shared formatter is pointed at it as soon as /api/me/ resolves.
  useEffect(() => {
    setBaseCurrency(me && me.household ? me.household.base_currency : "GBP");
  }, [me]);

  const refresh = useCallback(async () => {
    try {
      setMe(await get("/api/me/"));
    } catch (e) {
      if (e.status === 401) setMe(false);
      else setMe(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signIn = useCallback(async (email, password) => {
    setMe(await post("/api/auth/signin/", { email, password }));
  }, []);

  const signOut = useCallback(async () => {
    try {
      await post("/api/auth/signout/");
    } finally {
      setMe(false);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ me, refresh, setMe, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export { api };