import {
  useCallback,
  useEffect,
  useState,
  createContext,
  useContext,
} from "react";
import type { Account } from "../platform";
export type Session = {
  user: Account;
  canEdit: string[];
  environment: "Production" | "UAT";
};
export type Translate = (a: string, b: string) => string;
export const AdminContext = createContext<{
  lang: number;
  t: Translate;
  session: Session;
  notify: (error?: unknown) => void;
}>(null!);
export const useAdmin = () => useContext(AdminContext);
export async function api<T = unknown>(
  action: string,
  payload: object = {},
  route = "admin",
): Promise<T> {
  const res = await fetch("/api/" + route, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.error || "ERROR"), { data });
  return data;
}
// Only expose a result for the current request, even when two searches finish out of order.
export function useReport<T>(
  action: "customers" | "customerHistory" | "audit",
  query: object,
) {
  const { notify } = useAdmin();
  const [response, setResponse] = useState<{ query: object; data?: T }>();
  useEffect(() => {
    let current = true;
    api<T>(action, query)
      .then((data) => {
        if (current) setResponse({ query, data });
      })
      .catch((error) => {
        if (!current) return;
        if (error instanceof Error && error.message === "LOGIN") notify(error);
        else setResponse({ query });
      });
    return () => {
      current = false;
    };
  }, [action, query, notify]);
  const loading = response?.query !== query;
  return { loading, data: loading ? undefined : response?.data };
}

export function useResource<T>(action: string, route = "admin", interval = 0) {
  const { lang, notify } = useAdmin();
  const [data, setData] = useState<T>();
  const refresh = useCallback(async () => {
    try {
      setData(await api<T>(action, { lang }, route));
    } catch (e) {
      notify(e);
    }
  }, [action, lang, notify, route]);
  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    const timer = interval ? setInterval(onVisible, interval) : undefined;
    if (interval) document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, interval]);
  return { data, refresh };
}
export function useSave(refresh: () => Promise<void>, route = "admin") {
  const { notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  async function save(action: string, payload: object) {
    setBusy(true);
    try {
      await api(action, payload, route);
      await refresh();
      notify();
      return true;
    } catch (e) {
      notify(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, save };
}
