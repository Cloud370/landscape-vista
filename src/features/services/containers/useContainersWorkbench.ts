import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { NormalizedApiError } from "@/lib/api/client";
import {
  connectContainerTasks,
  connectDockerTasks,
  fetchContainersBundle,
} from "@/lib/api/containers";
import { queryKeys } from "@/lib/query-keys";
import {
  parseContainerTasksWsMessage,
  parseDockerTasksWsMessage,
  type MergedPullTask,
} from "./containers-workbench-model";

const IDLE_POLL_MS = 12_000;
const ACTIVE_TASK_POLL_MS = 2_500;

export function useContainersBundleQuery(options: {
  includeNative: boolean;
  enabled: boolean;
  paused?: boolean;
}) {
  const { includeNative, enabled, paused = false } = options;
  return useQuery({
    queryKey: [...queryKeys.containers.all, includeNative ? "with-native" : "docker-only"],
    queryFn: ({ signal }) => fetchContainersBundle(signal, { includeNative }),
    enabled,
    staleTime: 1_500,
    refetchInterval: (query) => {
      if (paused) return false;
      const data = query.state.data;
      const hasActiveTasks =
        (data?.docker.tasks?.some((item) => !item.complete) ?? false) ||
        (includeNative &&
          (data?.native?.tasks?.some((item) => !item.complete && !item.failed) ?? false));
      return hasActiveTasks ? ACTIVE_TASK_POLL_MS : IDLE_POLL_MS;
    },
    refetchIntervalInBackground: false,
    retry: 1,
  });
}

function tryParseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function useLivePullTaskStreams(options: {
  dockerRunning: boolean;
  hasNative: boolean;
}) {
  const { dockerRunning, hasNative } = options;
  const queryClient = useQueryClient();
  const [liveDockerTasks, setLiveDockerTasks] = useState<MergedPullTask[]>([]);
  const [liveNativeTasks, setLiveNativeTasks] = useState<MergedPullTask[]>([]);
  const [dockerStreamOpen, setDockerStreamOpen] = useState(false);
  const [nativeStreamOpen, setNativeStreamOpen] = useState(false);

  const prevDockerIncompleteRef = useRef<Set<string>>(new Set());
  const prevNativeIncompleteRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (__VISTA_MOCK__ || !dockerRunning) {
      return;
    }

    let socket: ReturnType<typeof connectDockerTasks> | null = null;
    try {
      socket = connectDockerTasks({
        onOpen: () => setDockerStreamOpen(true),
        onClose: () => setDockerStreamOpen(false),
        onError: () => setDockerStreamOpen(false),
        onMessage: (event) => {
          const parsed = tryParseJson(event.data);
          if (parsed == null) return;
          setLiveDockerTasks((previous) => {
            const next = parseDockerTasksWsMessage(parsed, previous);
            const nextIncomplete = new Set(next.filter((item) => !item.complete).map((item) => item.id));
            let completedAny = false;
            for (const prevId of prevDockerIncompleteRef.current) {
              if (!nextIncomplete.has(prevId)) completedAny = true;
            }
            prevDockerIncompleteRef.current = nextIncomplete;
            if (completedAny) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.containers.all });
            }
            return next;
          });
        },
      });
    } catch {
      setDockerStreamOpen(false);
    }

    return () => {
      socket?.close();
      setDockerStreamOpen(false);
      setLiveDockerTasks([]);
      prevDockerIncompleteRef.current = new Set();
    };
  }, [dockerRunning, queryClient]);

  useEffect(() => {
    if (__VISTA_MOCK__ || !hasNative) {
      return;
    }

    let socket: ReturnType<typeof connectContainerTasks> | null = null;
    try {
      socket = connectContainerTasks({
        onOpen: () => setNativeStreamOpen(true),
        onClose: () => setNativeStreamOpen(false),
        onError: () => setNativeStreamOpen(false),
        onMessage: (event) => {
          const parsed = tryParseJson(event.data);
          if (parsed == null) return;
          const next = parseContainerTasksWsMessage(parsed);
          const nextIncomplete = new Set(
            next.filter((item) => !item.complete && !item.failed).map((item) => item.id),
          );
          let completedAny = false;
          for (const prevId of prevNativeIncompleteRef.current) {
            if (!nextIncomplete.has(prevId)) completedAny = true;
          }
          prevNativeIncompleteRef.current = nextIncomplete;
          setLiveNativeTasks(next);
          if (completedAny) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.containers.all });
          }
        },
      });
    } catch {
      setNativeStreamOpen(false);
    }

    return () => {
      socket?.close();
      setNativeStreamOpen(false);
      setLiveNativeTasks([]);
      prevNativeIncompleteRef.current = new Set();
    };
  }, [hasNative, queryClient]);

  return {
    liveDockerTasks: __VISTA_MOCK__ || !dockerRunning ? [] : liveDockerTasks,
    liveNativeTasks: __VISTA_MOCK__ || !hasNative ? [] : liveNativeTasks,
    streaming: !__VISTA_MOCK__ && (dockerStreamOpen || nativeStreamOpen),
  };
}

export function formatContainerApiError(t: TFunction, cause: unknown): string {
  const error = cause as Partial<NormalizedApiError> | null | undefined;
  if (error?.errorId === "config.conflict") {
    return t("containers.errors.stale");
  }
  if (error?.status === 404) {
    return t("containers.errors.notFound");
  }
  if (error?.status === 409) {
    if (typeof error.message === "string" && error.message.trim().length > 0) {
      return t("containers.errors.actionFailed", { message: error.message.trim() });
    }
    return t("containers.errors.conflict");
  }
  if (error?.status === 503) {
    return t("containers.errors.unavailable");
  }
  if (typeof error?.message === "string" && error.message.trim().length > 0) {
    return t("containers.errors.actionFailed", { message: error.message.trim() });
  }
  return t("containers.errors.genericFailed");
}
