import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { api } from "./api";

const REFRESH_INTERVAL_MS = 10_000;
const REQUEST_TIMEOUT_MS = 15_000;

export function useAdminQuery<T extends { success: boolean }>(endpoint: string, revision?: number) {
  const [result, setResult] = useState<{ endpoint: string; data: T | null; failed: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef<AbortController | null>(null);

  const reloadData = useCallback(async (pullToRefresh = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(pullToRefresh);
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const data = await api.get<T>(endpoint, controller.signal);
      if (!data.success) throw new Error("Invalid admin response");
      if (request.current === controller) {
        setResult({ endpoint, data, failed: false });
        return data;
      }
    } catch (error) {
      if (request.current === controller) {
        const status = (error as { status?: number } | null)?.status;
        const authorized = status !== 401 && status !== 403;
        setResult((previous) => ({
          endpoint,
          data: authorized && previous?.endpoint === endpoint ? previous.data : null,
          failed: true,
        }));
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setRefreshing(false);
      }
    }
  }, [endpoint]);

  const reload = useCallback(async (pullToRefresh = false) => {
    await reloadData(pullToRefresh);
  }, [reloadData]);

  useFocusEffect(useCallback(() => {
    void reload();
    const interval = setInterval(() => {
      if (!request.current && AppState.currentState === "active") void reload();
    }, REFRESH_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      const ongoingRequest = request.current;
      request.current = null;
      ongoingRequest?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- A new stock revision refreshes the focused screen.
  }, [reload, revision]));

  const current = result?.endpoint === endpoint ? result : null;
  return { data: current?.data ?? null, failed: current?.failed ?? false, loading: !current, refreshing, reload, reloadData };
}
