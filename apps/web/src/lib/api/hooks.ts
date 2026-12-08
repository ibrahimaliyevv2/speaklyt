"use client";
// TanStack Query hooks for every endpoint in docs/API.md.
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { isTerminalMeetingStatus, type SummaryLanguage, type UiLocale } from "@speaklyt/shared";
import { apiFetch, ApiError } from "./client";
import type {
  ActionItemDTO,
  ActionItemListFilters,
  AnalysisDTO,
  AnalyticsDTO,
  AnalyticsRange,
  ChangePasswordBody,
  CreateActionItemBody,
  DashboardDTO,
  DeleteAccountBody,
  LoginBody,
  MeDTO,
  MeetingDetailDTO,
  MeetingListFilters,
  MeetingStatusDTO,
  MeetingSummaryDTO,
  Paginated,
  PreferencesDTO,
  RegisterBody,
  SystemStatusDTO,
  TranscriptDTO,
  UpdateActionItemBody,
  UpdateMeetingBody,
  UpdatePreferencesBody,
  UpdateProfileBody,
  UserDTO,
} from "./types";

// ── Query keys ───────────────────────────────────────────────────────────────
type ListFilters<F> = Omit<F, "cursor">;

export const queryKeys = {
  me: () => ["me"] as const,
  meetingsAll: () => ["meetings"] as const,
  meetings: (filters: ListFilters<MeetingListFilters> = {}) => ["meetings", filters] as const,
  meeting: (id: string) => ["meeting", id] as const,
  meetingStatus: (id: string) => ["meeting", id, "status"] as const,
  transcript: (id: string) => ["meeting", id, "transcript"] as const,
  analysis: (id: string) => ["meeting", id, "analysis"] as const,
  actionItemsAll: () => ["action-items"] as const,
  actionItems: (filters: ListFilters<ActionItemListFilters> = {}) => ["action-items", filters] as const,
  dashboard: () => ["dashboard"] as const,
  analyticsAll: () => ["analytics"] as const,
  analytics: (range: AnalyticsRange) => ["analytics", range] as const,
  preferences: () => ["preferences"] as const,
  systemStatus: () => ["system-status"] as const,
};

/** Don't retry 4xx errors (auth, not found, validation…). */
function retry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

function invalidateMeetingLists(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: queryKeys.meetingsAll() });
  void qc.invalidateQueries({ queryKey: queryKeys.dashboard() });
  void qc.invalidateQueries({ queryKey: queryKeys.analyticsAll() });
}

function invalidateMeeting(qc: QueryClient, id: string) {
  void qc.invalidateQueries({ queryKey: queryKeys.meeting(id) }); // also status/transcript/analysis (prefix)
  invalidateMeetingLists(qc);
  void qc.invalidateQueries({ queryKey: queryKeys.actionItemsAll() });
}

// ── Auth ─────────────────────────────────────────────────────────────────────
export function useMe(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.me(),
    queryFn: ({ signal }) => apiFetch<MeDTO>("/api/auth/me", { signal }),
    staleTime: 60_000,
    retry,
    enabled: options.enabled ?? true,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => apiFetch<{ user: UserDTO }>("/api/auth/login", { method: "POST", body }),
    onSuccess: () => {
      qc.clear();
    },
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RegisterBody) => apiFetch<{ user: UserDTO }>("/api/auth/register", { method: "POST", body }),
    onSuccess: () => {
      qc.clear();
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>("/api/auth/logout", { method: "POST" }),
    onSettled: () => {
      qc.clear();
    },
  });
}

/** Sets the NEXT_LOCALE cookie (and users.locale when signed in), then refreshes the router. */
export function useSetLocale() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (locale: UiLocale) => apiFetch<void>("/api/locale", { method: "POST", body: { locale } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me() });
      void qc.invalidateQueries({ queryKey: queryKeys.preferences() });
      router.refresh();
    },
  });
}

// ── Meetings ─────────────────────────────────────────────────────────────────
export function useMeetings(filters: ListFilters<MeetingListFilters> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.meetings(filters),
    queryFn: ({ pageParam, signal }) =>
      apiFetch<Paginated<MeetingSummaryDTO>>("/api/meetings", {
        signal,
        query: {
          q: filters.q,
          status: filters.status,
          language: filters.language,
          limit: filters.limit,
          cursor: pageParam ?? undefined,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry,
  });
}

export function useMeeting(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.meeting(id ?? ""),
    queryFn: ({ signal }) => apiFetch<MeetingDetailDTO>(`/api/meetings/${encodeURIComponent(id!)}`, { signal }),
    enabled: !!id && (options.enabled ?? true),
    retry,
  });
}

/**
 * Polls the status every 2 s while the meeting is QUEUED/PROCESSING. When it
 * turns terminal, invalidates meeting/transcript/analysis/dashboard/lists.
 */
export function useMeetingStatus(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.meetingStatus(id ?? ""),
    queryFn: ({ signal }) => apiFetch<MeetingStatusDTO>(`/api/meetings/${encodeURIComponent(id!)}/status`, { signal }),
    enabled: !!id && (options.enabled ?? true),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s && isTerminalMeetingStatus(s) ? false : 2000;
    },
    refetchIntervalInBackground: false,
    retry,
  });

  const prev = useRef<{ status: MeetingStatusDTO["status"]; updatedAt: string } | null>(null);
  const data = query.data;
  useEffect(() => {
    if (!id || !data) return;
    const before = prev.current;
    prev.current = { status: data.status, updatedAt: data.updatedAt };
    if (!before) return;
    const becameTerminal = isTerminalMeetingStatus(data.status) && !isTerminalMeetingStatus(before.status);
    const stageChanged = before.status !== data.status;
    if (becameTerminal || stageChanged) {
      void qc.invalidateQueries({ queryKey: queryKeys.meeting(id), exact: true });
      void qc.invalidateQueries({ queryKey: queryKeys.transcript(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.analysis(id) });
      invalidateMeetingLists(qc);
      if (becameTerminal) void qc.invalidateQueries({ queryKey: queryKeys.actionItemsAll() });
    }
  }, [id, data, qc]);

  return query;
}

export function useTranscript(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.transcript(id ?? ""),
    queryFn: ({ signal }) => apiFetch<TranscriptDTO>(`/api/meetings/${encodeURIComponent(id!)}/transcript`, { signal }),
    enabled: !!id && (options.enabled ?? true),
    staleTime: 5 * 60_000,
    retry,
  });
}

export function useAnalysis(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.analysis(id ?? ""),
    queryFn: ({ signal }) => apiFetch<AnalysisDTO>(`/api/meetings/${encodeURIComponent(id!)}/analysis`, { signal }),
    enabled: !!id && (options.enabled ?? true),
    staleTime: 5 * 60_000,
    retry,
  });
}

export function useUpdateMeeting(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMeetingBody) =>
      apiFetch<MeetingDetailDTO>(`/api/meetings/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    onSuccess: (meeting) => {
      qc.setQueryData(queryKeys.meeting(id), meeting);
      invalidateMeetingLists(qc);
      void qc.invalidateQueries({ queryKey: queryKeys.actionItemsAll() }); // meeting titles in items
    },
  });
}

export function useDeleteMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/api/meetings/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: queryKeys.meeting(id) });
      invalidateMeetingLists(qc);
      void qc.invalidateQueries({ queryKey: queryKeys.actionItemsAll() });
    },
  });
}

export function useCancelMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<MeetingStatusDTO>(`/api/meetings/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
    onSuccess: (status, id) => {
      qc.setQueryData(queryKeys.meetingStatus(id), status);
      invalidateMeeting(qc, id);
    },
  });
}

function useMeetingDetailMutation(path: "retry" | "reanalyze") {
  const qc = useQueryClient();
  return (vars: { id: string; body?: unknown }) =>
    apiFetch<MeetingDetailDTO>(`/api/meetings/${encodeURIComponent(vars.id)}/${path}`, {
      method: "POST",
      body: vars.body,
    }).then((meeting) => {
      qc.setQueryData(queryKeys.meeting(vars.id), meeting);
      // Reset the polled status so polling restarts from the new non-terminal state.
      qc.setQueryData<MeetingStatusDTO>(queryKeys.meetingStatus(vars.id), {
        id: meeting.id,
        status: meeting.status,
        stage: meeting.processingStage,
        progress: meeting.processingProgress,
        errorCode: meeting.errorCode,
        errorMessage: meeting.errorMessage,
        cancelRequested: meeting.activeJob?.cancelRequested ?? false,
        hasTranscript: meeting.hasTranscript,
        hasAnalysis: meeting.hasAnalysis,
        updatedAt: meeting.updatedAt,
      });
      void qc.invalidateQueries({ queryKey: queryKeys.meetingStatus(vars.id) });
      invalidateMeetingLists(qc);
      return meeting;
    });
}

export function useRetryMeeting() {
  const fn = useMeetingDetailMutation("retry");
  return useMutation({ mutationFn: (id: string) => fn({ id }) });
}

export function useReanalyzeMeeting() {
  const fn = useMeetingDetailMutation("reanalyze");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; summaryLanguage: SummaryLanguage }) =>
      fn({ id: vars.id, body: { summaryLanguage: vars.summaryLanguage } }),
    onSuccess: (_m, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.analysis(vars.id) });
    },
  });
}

// ── Action items ─────────────────────────────────────────────────────────────
export function useActionItems(filters: ListFilters<ActionItemListFilters> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.actionItems(filters),
    queryFn: ({ pageParam, signal }) =>
      apiFetch<Paginated<ActionItemDTO>>("/api/action-items", {
        signal,
        query: {
          q: filters.q,
          status: filters.status,
          meetingId: filters.meetingId,
          source: filters.source,
          limit: filters.limit,
          cursor: pageParam ?? undefined,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry,
  });
}

function invalidateActionItemViews(qc: QueryClient, meetingId?: string) {
  void qc.invalidateQueries({ queryKey: queryKeys.actionItemsAll() });
  if (meetingId) void qc.invalidateQueries({ queryKey: queryKeys.meeting(meetingId), exact: true });
  void qc.invalidateQueries({ queryKey: queryKeys.meetingsAll() });
  void qc.invalidateQueries({ queryKey: queryKeys.dashboard() });
  void qc.invalidateQueries({ queryKey: queryKeys.analyticsAll() });
}

export function useCreateActionItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateActionItemBody) => apiFetch<ActionItemDTO>("/api/action-items", { method: "POST", body }),
    onSuccess: (item) => invalidateActionItemViews(qc, item.meeting.id),
  });
}

type ItemsSnapshot = [readonly unknown[], unknown][];

/** Optimistically patches the item in every cached list and meeting detail. */
export function useUpdateActionItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateActionItemBody }) =>
      apiFetch<ActionItemDTO>(`/api/action-items/${encodeURIComponent(vars.id)}`, { method: "PATCH", body: vars.body }),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: queryKeys.actionItemsAll() });
      const patch = (item: ActionItemDTO): ActionItemDTO => {
        if (item.id !== vars.id) return item;
        const next: ActionItemDTO = { ...item, ...stripUndefined(vars.body) } as ActionItemDTO;
        if (vars.body.status !== undefined) {
          next.completedAt = vars.body.status === "DONE" ? (item.completedAt ?? new Date().toISOString()) : null;
        }
        if (item.source === "AI") next.userModified = true;
        return next;
      };
      const snapshot: ItemsSnapshot = [];
      for (const [key, data] of qc.getQueriesData<InfiniteData<Paginated<ActionItemDTO>>>({
        queryKey: queryKeys.actionItemsAll(),
      })) {
        if (!data?.pages) continue;
        snapshot.push([key, data]);
        qc.setQueryData(key, { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map(patch) })) });
      }
      for (const [key, data] of qc.getQueriesData<MeetingDetailDTO>({ queryKey: ["meeting"] })) {
        if (!data || key.length !== 2 || !Array.isArray(data.actionItems)) continue;
        if (!data.actionItems.some((i) => i.id === vars.id)) continue;
        snapshot.push([key, data]);
        qc.setQueryData(key, { ...data, actionItems: data.actionItems.map(patch) });
      }
      return { snapshot };
    },
    onError: (_e, _vars, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) qc.setQueryData(key, data);
    },
    onSettled: (item) => invalidateActionItemViews(qc, item?.meeting.id),
  });
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function useDeleteActionItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; meetingId?: string }) =>
      apiFetch<void>(`/api/action-items/${encodeURIComponent(vars.id)}`, { method: "DELETE" }),
    onSuccess: (_d, vars) => invalidateActionItemViews(qc, vars.meetingId),
  });
}

// ── Dashboard & analytics ────────────────────────────────────────────────────
export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard(),
    queryFn: ({ signal }) => apiFetch<DashboardDTO>("/api/dashboard", { signal }),
    staleTime: 30_000,
    retry,
  });
}

export function useAnalytics(range: AnalyticsRange = "30d") {
  return useQuery({
    queryKey: queryKeys.analytics(range),
    queryFn: ({ signal }) => apiFetch<AnalyticsDTO>("/api/analytics", { signal, query: { range } }),
    staleTime: 60_000,
    retry,
  });
}

// ── Settings & account ───────────────────────────────────────────────────────
export function usePreferences() {
  return useQuery({
    queryKey: queryKeys.preferences(),
    queryFn: ({ signal }) => apiFetch<PreferencesDTO>("/api/me/preferences", { signal }),
    staleTime: 60_000,
    retry,
  });
}

/** If `locale` changes, the server sets NEXT_LOCALE; this hook then calls router.refresh(). */
export function useUpdatePreferences() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (body: UpdatePreferencesBody) =>
      apiFetch<PreferencesDTO>("/api/me/preferences", { method: "PATCH", body }),
    onSuccess: (prefs, body) => {
      qc.setQueryData(queryKeys.preferences(), prefs);
      void qc.invalidateQueries({ queryKey: queryKeys.me() });
      if (body.locale !== undefined) router.refresh();
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProfileBody) => apiFetch<UserDTO>("/api/me/profile", { method: "PATCH", body }),
    onSuccess: (user) => {
      qc.setQueryData<MeDTO>(queryKeys.me(), (me) => (me ? { ...me, user } : me));
      void qc.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: ChangePasswordBody) => apiFetch<void>("/api/me/password", { method: "POST", body }),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DeleteAccountBody) => apiFetch<void>("/api/me", { method: "DELETE", body }),
    onSuccess: () => {
      qc.clear();
    },
  });
}

// ── System ───────────────────────────────────────────────────────────────────
export function useSystemStatus(options: { refetchInterval?: number | false; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.systemStatus(),
    queryFn: ({ signal }) => apiFetch<SystemStatusDTO>("/api/system/status", { signal }),
    refetchInterval: options.refetchInterval ?? 30_000,
    staleTime: 10_000,
    enabled: options.enabled ?? true,
    retry,
  });
}
