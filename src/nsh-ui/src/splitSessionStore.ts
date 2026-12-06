import { contextUsage, restoreContextUsage } from "./composerStatusStore";
import {
  beginExternalContinuation,
  externalSubmissionId,
  promoteSecondaryExternalHistory,
  secondaryExternalHistory,
  swapExternalHistory,
} from "./externalSessionHistory";
import { transferComposerDraft } from "./composerDraftStore";
// Independent state and operations for the secondary split session pane (Pane 1).
//
// Pane 1 releases its loaded transcript and streaming state on close or switch.
// Drafts are shared with the primary composer and follow their session.

import { batch, computed, signal, untracked } from "nsh";
import {
  type BlankSessionPreference,
  createSession,
  startDialogTurn,
  submitUserMessage,
  type ExternalCommandSubmission,
  type SessionTranscriptView,
  type SubmitUserMessageResult,
  type TranscriptTurnView,
  type WorkspaceRecord,
} from "./api";
import {
  buildAttachmentContexts,
  composerMessage,
  boardTurnMetadata,
  type FileAttachment,
  type ImageAttachment,
} from "./attachmentStore";
import { fleetActive, invokeCommand } from "./bridge";
import { secondaryComposerDraft, stageComposerChange } from "./composerDraftStore";
import { requestSideQuestionClose, sideQuestionOpen } from "./btwStore";
import { fleetDeviceById, fleetSessionRow, fleetWorkspaceByKey } from "./fleetStore";
import { isCommandUnavailable } from "./hostCommands";
import { tr } from "./i18n";
import { noteTranscriptSource } from "./toolDetailStore";
import { reconcilePlanBuildTurns } from "./planBuildStore";
import { clearPermissionsForSession } from "./permissionStore";
import { clearPromptSuggestion, hydratePromptSuggestionFromTranscript } from "./promptSuggestionStore";
import { markSessionSeen, markSessionSeenIfViewing } from "./sessionStatusStore";
import { mergeSessionReferences, sessionReferenceKey, type SessionReferenceCandidate, type SessionReferenceDraft } from "./sessionReferences";
import { ensureRemoteConnected } from "./sshRemoteStore";
import {
  activeSessionDevice,
  activeSessionId,
  activeSessionKey,
  activeWorkspaceId,
  activeWorkspaceKey,
  auxOwnerPane,
  auxPaneOpen,
  agentTypeOf,
  chosenAgentType,
  clearSecondaryStreamedText,
  createClientTurnId,
  deviceContext,
  deviceOfSession,
  focusPane,
  focusedPane,
  isSessionArchived,
  refreshCreatedSessionRow,
  refreshSessionsSilently,
  notifySecondaryRunningTurn,
  notifySecondarySessionSwitch,
  notifySessionCreated,
  registerSecondaryPaneBridge,
  replacePrimaryPaneFromTransfer,
  runningTurns,
  runStep,
  secondarySessionDevice,
  secondarySessionId,
  secondarySessionKey,
  BACKFILL_DELAY_MS,
  BACKFILL_TURN_BATCH,
  earlierPageSizeFor,
  earliestTurnIndexOf,
  INITIAL_FAST_TURN_COUNT,
  mergePrependedTurns,
  secondaryWorkspaceId,
  SESSION_SPLIT_DEFAULT_RATIO,
  sessionKey,
  sessionLastActivityMs,
  sessionSummaryOnDevice,
  sessions,
  setSessionSplitRatio,
  shouldAutoBackfillTurns,
  splitPaneOpen,
  TAIL_REFRESH_MIN_LIMIT,
  workspaceDirectoryUnavailable,
  workspaces,
  type PaneTranscriptSnapshot,
  type PendingTurnState,
  type SplitPaneTransferEvent,
} from "./state";
import { clearQuestionsForSession, loadQuestionMailbox } from "./userQuestionStore";

export const secondaryTurns = signal<TranscriptTurnView[]>([]);
export const secondaryTurnsLoading = signal(false);
export const secondaryTranscriptNotice = signal("");
export const secondaryTurnError = signal("");
export const secondarySendNotice = signal("");
export const secondaryPendingTurnState = signal<PendingTurnState | null>(null);
export const secondaryComposerText = secondaryComposerDraft.text;
export const secondaryImageAttachments = secondaryComposerDraft.images;
export const secondaryFileAttachments = secondaryComposerDraft.files;
export const secondarySessionReferences = secondaryComposerDraft.references;
const secondaryTranscriptHasEarlier = signal(false);

let secondaryTranscriptCursor: { sessionKey: string; cursor: string } | null = null;
let secondaryTurnsLoadSeq = 0;
let secondaryEarlierLoadSeq = 0;
let secondaryEarlierInFlight = false;
let secondaryBackfillTimer: ReturnType<typeof setTimeout> | null = null;
let secondaryAutoBackfillGuard: (() => boolean) | null = null;
let secondaryBeforePrependListener: (() => void) | null = null;

export function registerSecondaryAutoBackfillGuard(guard: (() => boolean) | null): void {
  secondaryAutoBackfillGuard = guard;
}

export function registerSecondaryBeforePrependListener(listener: (() => void) | null): void {
  secondaryBeforePrependListener = listener;
}

function cancelPendingSecondaryBackfill(): void {
  if (secondaryBackfillTimer !== null) {
    clearTimeout(secondaryBackfillTimer);
    secondaryBackfillTimer = null;
  }
}

function secondaryRouteOptions(deviceId?: string): { target: string } | undefined {
  const device = deviceId ?? secondarySessionDevice();
  return fleetActive() && device ? { target: device } : undefined;
}

export const secondaryRunningTurnId = computed<string | null>(() => {
  const key = secondarySessionKey();
  return key ? (runningTurns()[key] ?? null) : null;
});

export const secondarySessionSummary = computed(() => {
  return sessionSummaryOnDevice(secondarySessionId(), secondarySessionDevice());
});

export const secondaryWorkspaceRecord = computed<WorkspaceRecord | null>(() => {
  const wsId = secondaryWorkspaceId();
  if (!wsId) return null;
  if (fleetActive()) {
    const dev = secondarySessionDevice() || deviceContext();
    const row = fleetWorkspaceByKey({ deviceId: dev, workspaceId: wsId });
    if (row) {
      return {
        id: row.workspaceId,
        name: row.name,
        rootPath: row.rootPath,
        workspaceKind: row.kind === "remote_ssh" ? "remote" : row.kind,
        ...(row.sshHost ? { sshHost: row.sshHost } : {}),
        ...(row.connectionId ? { connectionId: row.connectionId } : {}),
        ...(row.connectionName ? { connectionName: row.connectionName } : {}),
      };
    }
    const current = activeWorkspaceKey();
    if (current?.deviceId !== dev || current.workspaceId !== wsId) return null;
  }
  return workspaces().find(item => item.id === wsId) ?? null;
});

export const secondaryWorkspaceName = computed<string>(() => {
  const ws = secondaryWorkspaceRecord();
  if (ws?.name) return ws.name;
  const root = ws?.rootPath ?? "";
  if (root) {
    const parts = root.split(/[\\/]/).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1]!;
  }
  return "";
});

export const secondaryWorkspaceRoot = computed<string>(() => secondaryWorkspaceRecord()?.rootPath ?? "");

export const secondarySessionTitle = computed<string>(() => {
  const id = secondarySessionId();
  if (!id) return tr("sessions.splitPickTitle");
  const local = secondarySessionSummary();
  if (local?.sessionName?.trim()) return local.sessionName.trim();
  const fleetRow = fleetSessionRow(secondarySessionDevice(), id);
  if (fleetRow?.title?.trim()) return fleetRow.title.trim();
  return id;
});

export const secondaryHasEarlierTurns = computed<boolean>(
  () => Boolean(secondarySessionId()) && secondaryTranscriptHasEarlier(),
);

export function removeSecondaryImageAttachment(id: string): void {
  secondaryImageAttachments.update(current => current.filter(item => item.id !== id));
}

export function addSecondaryFileAttachment(item: FileAttachment): void {
  secondaryFileAttachments.update(current => {
    const exists = current.some(existing => existing.path === item.path);
    return exists ? current : [...current, item];
  });
}

export function removeSecondaryFileAttachment(id: string): void {
  secondaryFileAttachments.update(current => current.filter(item => item.id !== id));
}

export function addSecondarySessionReference(reference: SessionReferenceCandidate): void {
  secondarySessionReferences.update(current => mergeSessionReferences(current, [reference]));
}

export function removeSecondarySessionReference(key: string): void {
  secondarySessionReferences.update(current => current.filter(reference => sessionReferenceKey(reference) !== key));
}

function matchesSecondaryPending(pending: PendingTurnState, sessionId: string, key?: string): boolean {
  const targetKey = key ?? secondarySessionKey() ?? sessionKey(sessionId);
  if (pending.sessionKey) return pending.sessionKey === targetKey;
  return pending.sessionId === sessionId;
}

export function setSecondaryPendingTurn(
  sessionId: string,
  userText: string,
  turnId?: string,
  images?: ImageAttachment[],
  referenceDraft?: SessionReferenceDraft,
): void {
  const trimmed = userText.trim();
  if (!sessionId || (!trimmed && !(images && images.length > 0) && !(referenceDraft && referenceDraft.references.length > 0))) {
    return;
  }
  const key = secondarySessionKey() ?? sessionKey(sessionId, secondarySessionDevice());
  secondaryPendingTurnState.set({
    sessionId,
    sessionKey: key,
    ...(turnId ? { turnId } : {}),
    userText: trimmed,
    ...(images && images.length > 0 ? { images: [...images] } : {}),
    ...(referenceDraft && referenceDraft.references.length > 0 ? { referenceDraft } : {}),
    createdAt: Date.now(),
  });
}

export function bindSecondaryPendingTurnId(
  sessionId: string,
  turnId: string,
  userText?: string,
  images?: ImageAttachment[],
): void {
  const current = secondaryPendingTurnState();
  const key = secondarySessionKey() ?? sessionKey(sessionId, secondarySessionDevice());
  const trimmedIncoming = userText?.trim() ?? "";
  if (current && matchesSecondaryPending(current, sessionId, key)) {
    const mergedImages =
      current.images && current.images.length > 0
        ? current.images
        : images && images.length > 0
          ? [...images]
          : undefined;
    const sameOrUnbound = !current.turnId || current.turnId === turnId;
    const nextUserText = sameOrUnbound
      ? current.userText || trimmedIncoming
      : trimmedIncoming || current.userText;
    secondaryPendingTurnState.set({
      ...current,
      sessionKey: current.sessionKey ?? key,
      turnId,
      userText: nextUserText,
      ...(mergedImages ? { images: mergedImages } : {}),
    });
    return;
  }
  if (trimmedIncoming || (images && images.length > 0)) {
    setSecondaryPendingTurn(sessionId, trimmedIncoming, turnId, images);
  }
}

export function clearSecondaryPendingTurn(sessionId?: string, key?: string, expectedTurnId?: string): void {
  const current = secondaryPendingTurnState();
  if (!current) return;
  if (sessionId && !matchesSecondaryPending(current, sessionId, key)) return;
  if (expectedTurnId !== undefined) {
    if (!current.turnId || current.turnId !== expectedTurnId) return;
  }
  secondaryPendingTurnState.set(null);
}

function reconcileSecondaryPendingWithPersisted(
  sessionId: string,
  turns: TranscriptTurnView[],
  key: string,
): void {
  const pending = secondaryPendingTurnState();
  if (!pending || !matchesSecondaryPending(pending, sessionId, key) || !pending.turnId) return;
  const matched = turns.find(turn => turn.turnId === pending.turnId);
  if (matched && matched.settled !== false) {
    clearSecondaryPendingTurn(sessionId, key, pending.turnId);
  }
}

function resetSecondaryRuntimeState(): void {
  secondaryExternalHistory.clear();
  cancelPendingSecondaryBackfill();
  secondaryTurnsLoadSeq += 1;
  secondaryEarlierLoadSeq += 1;
  secondaryEarlierInFlight = false;
  secondaryTranscriptCursor = null;
  secondaryTranscriptHasEarlier.set(false);
  secondaryTurns.set([]);
  secondaryTurnsLoading.set(false);
  secondaryTranscriptNotice.set("");
  secondaryTurnError.set("");
  secondarySendNotice.set("");
  secondaryPendingTurnState.set(null);
}

/** Picks the best default second session when opening split view without a target. */
function pickDefaultSecondarySession(): { sessionId: string; deviceId: string; workspaceId: string } | null {
  const primaryKey = activeSessionKey();
  const activeWs = activeWorkspaceId() ?? "";
  const activeDev = fleetActive() ? deviceContext() : "";

  for (const row of sessions()) {
    if (isSessionArchived(row)) continue;
    const rowDev = fleetActive() ? (row.deviceId ?? activeDev) : "";
    if (`${rowDev}/${row.sessionId}` === primaryKey) continue;
    return {
      sessionId: row.sessionId,
      deviceId: rowDev,
      workspaceId: row.workspaceId || activeWs,
    };
  }

  if (fleetActive()) {
    const device = fleetDeviceById(activeDev);
    for (const ws of device?.workspaces ?? []) {
      for (const row of ws.sessions) {
        if (`${row.deviceId}/${row.sessionId}` === primaryKey) continue;
        return {
          sessionId: row.sessionId,
          deviceId: row.deviceId,
          workspaceId: row.workspaceId || ws.workspaceId,
        };
      }
    }
  }
  return null;
}

/**
 * Selects a session into the secondary split pane (Pane 1). Opens split view if
 * closed. If the session is already open in Pane 0, focuses Pane 0 instead of
 * duplicating the same session in both panes.
 */
export function selectSecondarySession(
  sessionId: string,
  deviceId?: string,
  workspaceId?: string | null,
  options?: { freshlyCreated?: boolean; autoSelected?: boolean },
): void {
  const device = fleetActive() ? (deviceId ?? deviceOfSession(sessionId)) : "";
  const nextKey = `${device}/${sessionId}`;
  const freshlyCreated = options?.freshlyCreated === true;

  if (activeSessionKey() === nextKey) {
    focusPane(0);
    return;
  }
  if (sideQuestionOpen()) {
    requestSideQuestionClose(() => selectSecondarySession(sessionId, deviceId, workspaceId, options), "replace");
    return;
  }

  const prevId = secondarySessionId();
  const prevKey = secondarySessionKey();
  const row = sessionSummaryOnDevice(sessionId, device);
  const fleetRow = fleetActive() ? fleetSessionRow(device, sessionId) : null;
  const resolvedWs =
    workspaceId ||
    row?.workspaceId ||
    fleetRow?.workspaceId ||
    activeWorkspaceId() ||
    null;

  const openingSplit = !untracked(splitPaneOpen);
  batch(() => {
    if (openingSplit) setSessionSplitRatio(SESSION_SPLIT_DEFAULT_RATIO);
    splitPaneOpen.set(true);
    focusedPane.set(1);
    if (prevKey !== nextKey) {
      notifySecondarySessionSwitch("leave", prevId, prevKey);
      resetSecondaryRuntimeState();
      secondarySessionDevice.set(device);
      secondaryWorkspaceId.set(resolvedWs);
      secondarySessionId.set(sessionId);
      secondaryTurnsLoading.set(!freshlyCreated);
      notifySecondarySessionSwitch("enter", sessionId, nextKey);
    } else if (resolvedWs && secondaryWorkspaceId() !== resolvedWs) {
      secondaryWorkspaceId.set(resolvedWs);
    }
  });

  const secondaryWs = secondaryWorkspaceRecord();
  if (secondaryWs) void ensureRemoteConnected(secondaryWs);
  if (freshlyCreated) return;
  const seenActivity = sessionLastActivityMs(row) ?? fleetRow?.lastActivityMs;
  if (options?.autoSelected) {
    markSessionSeenIfViewing(sessionId, seenActivity, device, resolvedWs ?? undefined);
  } else {
    markSessionSeen(sessionId, seenActivity, device, resolvedWs ?? undefined);
  }
  const sameSessionWithHistory =
    prevKey === nextKey &&
    Boolean(secondaryTranscriptCursor && secondaryTranscriptCursor.sessionKey === nextKey) &&
    untracked(secondaryTurns).length > 0;
  const needsExternalRefresh =
    !sameSessionWithHistory ||
    secondaryExternalHistory.history()?.kind === "source" ||
    row?.customMetadata?.externalHistoryMode === "follow" ||
    Boolean(fleetRow?.importedSource && secondaryExternalHistory.history()?.kind !== "branch");
  void loadSecondaryTurns(sessionId, {
    silent: true,
    ...(needsExternalRefresh ? { refreshExternalHistory: true } : {}),
  });
  void loadQuestionMailbox(sessionId, device);
}

/**
 * Opens dual-session split view. When `target.sessionId` is omitted, opens the
 * next available non-archived session in Pane 1 (or the inline split session
 * picker if no second session exists yet).
 */
export function openSplitPane(target?: {
  sessionId?: string | null;
  deviceId?: string;
  workspaceId?: string | null;
}): void {
  if (target?.sessionId) {
    const dev = fleetActive() ? (target.deviceId ?? deviceOfSession(target.sessionId)) : "";
    if (`${dev}/${target.sessionId}` !== activeSessionKey()) {
      selectSecondarySession(target.sessionId, dev, target.workspaceId);
      return;
    }
  }
  if (splitPaneOpen() && secondarySessionId()) {
    focusPane(1);
    return;
  }
  const candidate = pickDefaultSecondarySession();
  if (candidate) {
    selectSecondarySession(candidate.sessionId, candidate.deviceId, candidate.workspaceId, { autoSelected: true });
    return;
  }
  if (sideQuestionOpen()) {
    requestSideQuestionClose(() => openSplitPane(target), "replace");
    return;
  }
  const openingSplit = !untracked(splitPaneOpen);
  batch(() => {
    if (openingSplit) setSessionSplitRatio(SESSION_SPLIT_DEFAULT_RATIO);
    splitPaneOpen.set(true);
    focusedPane.set(1);
    resetSecondaryRuntimeState();
    secondarySessionDevice.set(fleetActive() ? deviceContext() : "");
    secondaryWorkspaceId.set(activeWorkspaceId());
    secondarySessionId.set(null);
  });
}

/**
 * Closes either Pane 0 or Pane 1 and immediately releases secondary state from
 * memory. Closing Pane 0 while Pane 1 holds a session promotes Pane 1 into the
 * primary pane in place so the user keeps their loaded conversation without reloading.
 */
export function closeSplitPane(paneToClose: 0 | 1 = 1): void {
  if (!splitPaneOpen()) return;
  const secId = untracked(secondarySessionId);
  const secDev = untracked(secondarySessionDevice);
  const secWs =
    untracked(secondaryWorkspaceId) ||
    (secId && fleetActive() ? fleetSessionRow(secDev, secId)?.workspaceId : undefined) ||
    untracked(activeWorkspaceId) ||
    null;
  const secKey = untracked(secondarySessionKey);

  if (paneToClose === 0 && secId && !(secWs && workspaceDirectoryUnavailable(secWs, secDev))) {
    const incomingForPrimary: PaneTranscriptSnapshot = {
      sessionId: secId,
      deviceId: secDev,
      workspaceId: secWs,
      turns: untracked(secondaryTurns),
      turnsLoading: untracked(secondaryTurnsLoading),
      cursor: secondaryTranscriptCursor,
      hasEarlier: untracked(secondaryTranscriptHasEarlier),
      transcriptNotice: untracked(secondaryTranscriptNotice),
      turnError: untracked(secondaryTurnError),
      sendNotice: untracked(secondarySendNotice),
      pendingTurn: untracked(secondaryPendingTurnState),
    };
    const transfer: SplitPaneTransferEvent = {
      kind: "promote",
      previousPrimaryId: untracked(activeSessionId),
      previousPrimaryKey: untracked(activeSessionKey),
      previousSecondaryId: secId,
      previousSecondaryKey: secKey,
    };
    replacePrimaryPaneFromTransfer(incomingForPrimary, transfer, {
      stashLeavingPrimaryTail: true,
      applySecondary: () => {
        promoteSecondaryExternalHistory();
        splitPaneOpen.set(false);
        setSessionSplitRatio(SESSION_SPLIT_DEFAULT_RATIO);
        focusedPane.set(0);
        auxOwnerPane.set(0);
        secondarySessionId.set(null);
        secondarySessionDevice.set("");
        secondaryWorkspaceId.set(null);
        resetSecondaryRuntimeState();
      },
    });
    return;
  }

  batch(() => {
    notifySecondarySessionSwitch("close", secId, secKey);
    splitPaneOpen.set(false);
    setSessionSplitRatio(SESSION_SPLIT_DEFAULT_RATIO);
    focusedPane.set(0);
    auxOwnerPane.set(0);
    secondarySessionId.set(null);
    secondarySessionDevice.set("");
    secondaryWorkspaceId.set(null);
    resetSecondaryRuntimeState();
  });
}

/** Swaps the sessions displayed in Pane 0 and Pane 1 in place without reloading. */
export function swapSplitPanes(): void {
  if (!splitPaneOpen()) return;
  const pId = untracked(activeSessionId);
  const pKey = untracked(activeSessionKey);
  const sId = untracked(secondarySessionId);
  const sDev = untracked(secondarySessionDevice);
  const sKey = untracked(secondarySessionKey);
  const sWs =
    untracked(secondaryWorkspaceId) ||
    (sId && fleetActive() ? fleetSessionRow(sDev, sId)?.workspaceId : undefined) ||
    untracked(activeWorkspaceId) ||
    null;
  if (!pId || !sId) return;
  if (sWs && workspaceDirectoryUnavailable(sWs, sDev)) return;

  const incomingForPrimary: PaneTranscriptSnapshot = {
    sessionId: sId,
    deviceId: sDev,
    workspaceId: sWs,
    turns: untracked(secondaryTurns),
    turnsLoading: untracked(secondaryTurnsLoading),
    cursor: secondaryTranscriptCursor,
    hasEarlier: untracked(secondaryTranscriptHasEarlier),
    transcriptNotice: untracked(secondaryTranscriptNotice),
    turnError: untracked(secondaryTurnError),
    sendNotice: untracked(secondarySendNotice),
    pendingTurn: untracked(secondaryPendingTurnState),
  };

  cancelPendingSecondaryBackfill();
  secondaryTurnsLoadSeq += 1;
  secondaryEarlierLoadSeq += 1;
  secondaryEarlierInFlight = false;

  const transfer: SplitPaneTransferEvent = {
    kind: "swap",
    previousPrimaryId: pId,
    previousPrimaryKey: pKey,
    previousSecondaryId: sId,
    previousSecondaryKey: sKey,
  };

  const { previousPrimary } = replacePrimaryPaneFromTransfer(incomingForPrimary, transfer, {
    applySecondary: prev => {
      swapExternalHistory();
      if (untracked(auxPaneOpen)) {
        auxOwnerPane.update(owner => (owner === 1 ? 0 : 1));
      }
      secondarySessionDevice.set(prev.deviceId);
      secondaryWorkspaceId.set(prev.workspaceId);
      secondarySessionId.set(prev.sessionId);
      secondaryTranscriptCursor = prev.cursor;
      secondaryTranscriptHasEarlier.set(prev.hasEarlier);
      secondaryTurns.set(prev.turns);
      secondaryTurnsLoading.set(prev.turnsLoading);
      secondaryTranscriptNotice.set(prev.transcriptNotice);
      secondaryTurnError.set(prev.turnError);
      secondarySendNotice.set(prev.sendNotice);
      secondaryPendingTurnState.set(prev.pendingTurn);
      focusedPane.set(untracked(focusedPane) === 0 ? 1 : 0);
    },
  });

  if (previousPrimary.sessionId) {
    const newSecKey = `${previousPrimary.deviceId}/${previousPrimary.sessionId}`;
    if (previousPrimary.turnsLoading) {
      void loadSecondaryTurns(previousPrimary.sessionId, { silent: true, refreshExternalHistory: true });
    } else if (previousPrimary.hasEarlier && shouldAutoBackfillTurns(previousPrimary.turns)) {
      scheduleSecondaryBackfill(previousPrimary.sessionId, newSecKey, secondaryTurnsLoadSeq);
    }
  }
}

/** Clears Pane 1's session (falling back to the split picker) if it was deleted/archived. */
export function clearSecondarySession(): void {
  const prevId = secondarySessionId();
  const prevKey = secondarySessionKey();
  batch(() => {
    notifySecondarySessionSwitch("leave", prevId, prevKey);
    secondarySessionId.set(null);
    resetSecondaryRuntimeState();
  });
}

function scheduleSecondaryBackfill(sessionId: string, key: string, expectedLoadSeq: number): void {
  cancelPendingSecondaryBackfill();
  if (!secondaryTranscriptHasEarlier()) return;
  if (!shouldAutoBackfillTurns(secondaryTurns())) return;
  secondaryBackfillTimer = setTimeout(() => {
    secondaryBackfillTimer = null;
    if (!splitPaneOpen() || secondaryTurnsLoadSeq !== expectedLoadSeq || secondarySessionKey() !== key) return;
    if (secondaryEarlierInFlight || !secondaryTranscriptHasEarlier()) return;
    if (!shouldAutoBackfillTurns(secondaryTurns())) return;
    if (secondaryAutoBackfillGuard && !secondaryAutoBackfillGuard()) return;
    void fetchSecondaryEarlierPage(sessionId, key, BACKFILL_TURN_BATCH, {
      isAutoBackfill: true,
      expectedLoadSeq,
    });
  }, BACKFILL_DELAY_MS);
}

async function fetchSecondaryEarlierPage(
  sessionId: string,
  key: string,
  pageSize: number,
  options?: { isAutoBackfill?: boolean; expectedLoadSeq?: number },
): Promise<void> {
  if (!splitPaneOpen() || secondarySessionId() !== sessionId) return;
  const workspaceId = secondaryWorkspaceId() || activeWorkspaceId();
  if (!workspaceId || secondaryEarlierInFlight) return;
  const device = secondarySessionDevice();
  const earliest = earliestTurnIndexOf(secondaryTurns());
  if (earliest === undefined || earliest === 0) {
    secondaryTranscriptHasEarlier.set(false);
    return;
  }

  const reqSeq = ++secondaryEarlierLoadSeq;
  const loadSeqSnapshot = options?.expectedLoadSeq ?? secondaryTurnsLoadSeq;
  secondaryEarlierInFlight = true;
  try {
    const view = await invokeCommand<SessionTranscriptView>(
      "get_session_transcript_view",
      {
        session_id: sessionId,
        workspace_id: workspaceId,
        limit: pageSize,
        before_turn_index: earliest,
        tool_detail: "summary",
      },
      secondaryRouteOptions(device),
    );
    if (
      !splitPaneOpen() ||
      reqSeq !== secondaryEarlierLoadSeq ||
      secondaryTurnsLoadSeq !== loadSeqSnapshot ||
      secondarySessionKey() !== key
    ) {
      return;
    }
    if (view.mode !== "before") return;
    const older = Array.isArray(view.turns) ? view.turns : [];
    noteTranscriptSource(older, { sessionId, workspaceId, deviceId: device });
    const more = Boolean(view.hasEarlier);
    if (older.length > 0) {
      secondaryBeforePrependListener?.();
    }
    batch(() => {
      if (older.length > 0) {
        secondaryTurns.set(mergePrependedTurns(older, secondaryTurns()));
      }
      secondaryTranscriptHasEarlier.set(more);
    });
    if (
      options?.isAutoBackfill &&
      more &&
      older.length > 0 &&
      shouldAutoBackfillTurns(secondaryTurns())
    ) {
      scheduleSecondaryBackfill(sessionId, key, loadSeqSnapshot);
    }
  } catch (error) {
    if (!options?.isAutoBackfill) throw error;
  } finally {
    secondaryEarlierInFlight = false;
  }
}

export async function loadSecondaryTurns(
  sessionId: string,
  options?: { silent?: boolean; refreshExternalHistory?: boolean; onCommit?: (loaded: TranscriptTurnView[]) => void },
): Promise<TranscriptTurnView[] | null> {
  if (!splitPaneOpen() || secondarySessionId() !== sessionId) return null;
  const workspaceId = secondaryWorkspaceId() || activeWorkspaceId();
  if (!workspaceId) return null;
  const key = secondarySessionKey();
  if (!key) return null;
  const device = secondarySessionDevice();
  const seq = ++secondaryTurnsLoadSeq;
  const usageAtReadStart = untracked(() => contextUsage()[key]);
  let loaded: TranscriptTurnView[] | null = null;

  await runStep(
    async () => {
      const held = secondaryTurns();
      const hasSameSessionCursor =
        Boolean(secondaryTranscriptCursor && secondaryTranscriptCursor.sessionKey === key) &&
        secondarySessionKey() === key &&
        held.length > 0;
      const useCursor = !options?.refreshExternalHistory && hasSameSessionCursor;
      const cursor = useCursor ? secondaryTranscriptCursor!.cursor : undefined;
      const limit = useCursor
        ? Math.max(TAIL_REFRESH_MIN_LIMIT, INITIAL_FAST_TURN_COUNT)
        : hasSameSessionCursor
          ? Math.min(Math.max(held.length, INITIAL_FAST_TURN_COUNT), 30)
          : INITIAL_FAST_TURN_COUNT;
      let view: SessionTranscriptView | null = null;
      try {
        view = await invokeCommand<SessionTranscriptView>(
          "get_session_transcript_view",
          {
            session_id: sessionId,
            workspace_id: workspaceId,
            ...(limit ? { limit } : {}),
            ...(options?.refreshExternalHistory ? { refresh_external_history: true } : {}),
            ...(cursor ? { cursor } : { tool_detail: "summary" }),
          },
          secondaryRouteOptions(device),
        );
        if (seq !== secondaryTurnsLoadSeq || secondarySessionKey() !== key) return;
        if (view.mode === "after" && !held.some(turn => turn.turnIndex === view!.keptThroughIndex)) {
          const fallbackLimit = Math.min(Math.max(held.length, INITIAL_FAST_TURN_COUNT), 30);
          view = await invokeCommand<SessionTranscriptView>(
            "get_session_transcript_view",
            {
              session_id: sessionId,
              workspace_id: workspaceId,
              limit: fallbackLimit,
              tool_detail: "summary",
            },
            secondaryRouteOptions(device),
          );
        }
      } catch (error) {
        if (isCommandUnavailable(error, "get_session_transcript_view")) {
          if (seq === secondaryTurnsLoadSeq && secondarySessionKey() === key) {
            secondaryTranscriptCursor = null;
            secondaryTranscriptHasEarlier.set(false);
            secondaryTranscriptNotice.set(tr("sessions.transcriptHostOutdated"));
            secondaryTurns.set([]);
          }
          loaded = [];
          return;
        }
        throw error;
      } finally {
        if (seq === secondaryTurnsLoadSeq && secondarySessionKey() === key) {
          secondaryTurnsLoading.set(false);
        }
      }
      if (seq !== secondaryTurnsLoadSeq || secondarySessionKey() !== key || !view) return;
      const unchanged =
        view.mode === "after" &&
        view.turns.length === 0 &&
        held.length > 0 &&
        held.every(turn => turn.turnIndex <= (view!.keptThroughIndex ?? -1));
      const list = unchanged
        ? held
        : view.mode === "after"
          ? [...held.filter(turn => turn.turnIndex <= (view!.keptThroughIndex ?? -1)), ...view.turns]
          : Array.isArray(view.turns)
            ? view.turns
            : [];
      noteTranscriptSource(view.turns, { sessionId, workspaceId, deviceId: device });
      reconcilePlanBuildTurns(key, view.turns);
      secondaryTranscriptCursor = view.cursor ? { sessionKey: key, cursor: view.cursor } : null;
      batch(() => {
        restoreContextUsage(key, view!.contextUsage, usageAtReadStart);
        secondaryExternalHistory.update(key, view!.externalHistory);
        secondaryTranscriptNotice.set("");
        secondaryTurnsLoading.set(false);
        if (view!.mode === "full") {
          secondaryTranscriptHasEarlier.set(Boolean(view!.hasEarlier));
        }
        if (!unchanged) secondaryTurns.set(list);
        if (options?.onCommit) {
          options.onCommit(list);
        } else {
          reconcileSecondaryPendingWithPersisted(sessionId, list, key);
        }
        hydratePromptSuggestionFromTranscript(
          sessionId,
          view.runningTurn?.activeTurnId ? null : view.promptSuggestion,
          list[list.length - 1],
          device,
        );
      });
      if (view.runningTurn?.activeTurnId) {
        notifySecondaryRunningTurn(sessionId, device, view.runningTurn);
      } else {
        const staleTurn = runningTurns()[key];
        const pending = secondaryPendingTurnState();
        const optimisticStart =
          pending &&
          pending.sessionId === sessionId &&
          (!pending.sessionKey || pending.sessionKey === key) &&
          (!pending.turnId || pending.turnId === staleTurn);
        if (staleTurn && !optimisticStart) {
          runningTurns.update(current => {
            if (current[key] !== staleTurn) return current;
            const next = { ...current };
            delete next[key];
            return next;
          });
        }
      }
      if (
        ((view.mode === "full" && view.hasEarlier) || (view.mode === "after" && secondaryTranscriptHasEarlier())) &&
        shouldAutoBackfillTurns(list)
      ) {
        scheduleSecondaryBackfill(sessionId, key, seq);
      }
      loaded = list;
    },
    options?.silent ? { trackBusy: false, clearError: false } : undefined,
  );
  return loaded;
}

export async function loadSecondaryEarlierTurns(): Promise<void> {
  const sessionId = secondarySessionId();
  const key = secondarySessionKey();
  if (!sessionId || !key) return;
  cancelPendingSecondaryBackfill();
  await fetchSecondaryEarlierPage(sessionId, key, earlierPageSizeFor(secondaryTurns()), { isAutoBackfill: false });
}

export async function sendSecondaryTurn(
  text: string,
  sendDuringTurn?: "immediate" | "queue",
  options?: { attachments?: ImageAttachment[]; references?: SessionReferenceCandidate[]; turnId?: string; externalCommand?: ExternalCommandSubmission },
): Promise<SubmitUserMessageResult["outcome"] | null> {
  const sessionId = secondarySessionId();
  const origin = secondarySessionKey();
  if (!sessionId || !origin) return null;
  const target = secondaryComposerDraft.capture();
  const draft = target.read();
  const retry = options?.attachments !== undefined || options?.references !== undefined;
  const external = options?.externalCommand;
  const outgoingImages = options?.attachments ?? draft.images;
  const outgoingFiles = retry ? [] : draft.files;
  const fromComposer = !retry && draft.text === (external?.invocation ?? text);
  if (external && !fromComposer) return null;
  const references = options?.references ?? (fromComposer ? draft.references : []);
  const { message, displayBody } = composerMessage(text, outgoingFiles, references, external?.invocation);
  if (!message.text && outgoingImages.length === 0) return null;

  const device = secondarySessionDevice();
  const agentType = agentTypeOf(sessionId, device);
  const route = secondaryRouteOptions(device);
  const workspaceId = secondaryWorkspaceId() || undefined;
  const attachments = buildAttachmentContexts(outgoingImages, { deviceId: device, workspace: secondaryWorkspaceRecord() });
  const running = Boolean(secondaryRunningTurnId());
  if (external?.execution && (running || secondaryPendingTurnState())) {
    secondarySendNotice.set(tr("chat.externalSlash.freshBusy"));
    return null;
  }
  if (external?.execution && (outgoingImages.length || outgoingFiles.length || references.length)) {
    secondarySendNotice.set(tr("chat.externalSlash.freshContext"));
    return null;
  }

  const history = secondaryExternalHistory.history();
  const source = history?.kind === "source" ? history : null;
  if (source && (!source.viewedTurnId || external)) {
    secondaryTurnError.set(tr("sessions.externalHistoryOpenBeforeSend"));
    return null;
  }
  const continueFromTurnId = source?.viewedTurnId;
  const finishContinuation = continueFromTurnId ? beginExternalContinuation(origin) : undefined;
  if (finishContinuation === null) return null;
  const clientTurnId = continueFromTurnId ? externalSubmissionId(draft, continueFromTurnId, createClientTurnId) : !running && !external?.execution ? (options?.turnId || createClientTurnId()) : options?.turnId;
  const pendingRefDraft = message.userMessageMetadata && references.length
    ? { text: displayBody, references }
    : undefined;
  let restoreDraft = () => {};
  batch(() => {
    secondaryTurnError.set("");
    secondarySendNotice.set("");
    clearPromptSuggestion(sessionId, device);
    restoreDraft = stageComposerChange(target, {
      ...(fromComposer ? { text: "", references: [] } : {}),
      ...(!retry && draft.images.length ? { images: [] } : {}),
      ...(!retry && draft.files.length ? { files: [] } : {}),
    });
    if (!running && !source) {
      setSecondaryPendingTurn(sessionId, message.displayText, clientTurnId, outgoingImages, pendingRefDraft);
    }
  });

  let outcome: SubmitUserMessageResult["outcome"] | null = null;
  await runStep(async () => {
    try {
      if (external?.execution) {
        const result = await startDialogTurn({
          sessionId,
          userInput: message.text,
          originalUserInput: message.displayText,
          agentType,
          ...(workspaceId ? { workspaceId } : {}),
          execution: external.execution,
        }, route);
        if (!result.success) throw new Error(result.message);
        outcome = "started";
        return;
      }
      const metadata = await boardTurnMetadata()?.(1, origin, message.userMessageMetadata) ?? message.userMessageMetadata;
      const result = await submitUserMessage(
        {
          sessionId,
          ...(workspaceId ? { workspaceId } : {}),
          ...(continueFromTurnId ? { continueFromTurnId } : {}),
          text: message.text,
          ...(clientTurnId ? { turnId: clientTurnId } : {}),
          ...(external || message.userMessageMetadata ? { displayText: message.displayText } : {}),
          ...(metadata ? { userMessageMetadata: metadata } : {}),
          agentType,
          ...(attachments.length ? { attachments } : {}),
          ...(references.length ? { sendDuringTurn: "queue" } : sendDuringTurn ? { sendDuringTurn } : {}),
        },
        route,
      );
      if (source) {
        if (!result.forkedSessionId) throw new Error(tr("sessions.externalHistoryUpdateHost"));
        if (result.outcome === "failed") restoreDraft();
        else outcome = result.outcome;
        if (target.isVisible()) {
          selectSecondarySession(result.forkedSessionId, device, workspaceId);
          if (result.outcome === "failed") {
            transferComposerDraft(target, secondaryComposerDraft.capture(), draft);
            secondaryTurnError.set(result.error || tr("sessions.externalHistorySendFailed"));
          }
        }
        return;
      }
      outcome = result.outcome;
      if (!target.isVisible()) return;
      if (result.outcome === "started") {
        bindSecondaryPendingTurnId(sessionId, result.turnId, message.displayText, outgoingImages);
      } else {
        if (!running && secondaryRunningTurnId() !== result.turnId) {
          clearSecondaryPendingTurn(sessionId, origin, clientTurnId);
        }
        if (result.outcome === "queued" && references.length && secondarySessionKey() === origin) {
          secondarySendNotice.set(tr("sessions.sessionReferenceQueues"));
        }
        if (result.outcome === "steered") void loadSecondaryTurns(sessionId, { silent: true });
      }
    } catch (error) {
      if (!running) clearSecondaryPendingTurn(sessionId, origin, clientTurnId);
      restoreDraft();
      if (target.isVisible()) {
        secondaryTurnError.set(error instanceof Error ? error.message : String(error));
      }
    } finally {
      finishContinuation?.();
    }
  });
  return outcome;
}

export const stoppingSecondaryTurn = signal<boolean>(false);

export async function stopSecondaryTurn(): Promise<void> {
  if (stoppingSecondaryTurn()) return;
  const sessionId = secondarySessionId();
  const key = secondarySessionKey();
  if (!sessionId || !key) return;
  const device = secondarySessionDevice();
  const fleetRunning = fleetActive() && fleetSessionRow(device, sessionId)?.status === "running";
  const turnId = secondaryRunningTurnId() ?? runningTurns()[key] ?? null;
  if (!turnId && !fleetRunning) return;

  stoppingSecondaryTurn.set(true);
  try {
    await runStep(async () => {
      try {
        await invokeCommand<{ turnId: string; method: string }>(
          "stop_dialog_turn",
          { sessionId, ...(turnId ? { dialogTurnId: turnId } : {}) },
          secondaryRouteOptions(device),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error ?? "");
        if (!/no running turn to stop/i.test(message)) throw error;
      }
      if (turnId && runningTurns()[key] && runningTurns()[key] !== turnId) return;
      clearQuestionsForSession(sessionId, device);
      clearPermissionsForSession(sessionId, device);
      runningTurns.update(current => {
        if (turnId && current[key] !== turnId) return current;
        if (!(key in current)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
      void refreshSessionsSilently();
      if (secondarySessionKey() !== key) return;
      void loadSecondaryTurns(sessionId, { silent: true }).then(loaded => {
        if (loaded && secondarySessionKey() === key) {
          clearSecondaryStreamedText();
          clearSecondaryPendingTurn(sessionId, key, turnId ?? undefined);
        }
      });
    });
  } finally {
    stoppingSecondaryTurn.set(false);
  }
}

export async function createSecondarySession(
  workspaceId?: string | null,
  deviceId?: string | null,
  agentType?: string | null,
  reuseBlank?: BlankSessionPreference,
): Promise<void> {
  const targetWs = workspaceId || secondaryWorkspaceId() || activeWorkspaceId();
  if (!targetWs) return;
  const device = fleetActive() ? (deviceId || secondarySessionDevice() || deviceContext()) : "";
  const originalSession = secondarySessionKey();
  const wasOpen = splitPaneOpen();
  const targetWsRoot = fleetActive()
    ? fleetWorkspaceByKey({ deviceId: device, workspaceId: targetWs })?.rootPath
    : workspaces().find(item => item.id === targetWs)?.rootPath;

  await runStep(async () => {
    const created = await createSession(
      {
        sessionName: tr("nav.newSession"),
        ...(reuseBlank ? { reuseBlank } : {}),
        agentType: agentType || chosenAgentType(),
        workspaceId: targetWs,
        ...(targetWsRoot ? { workspacePath: targetWsRoot } : {}),
      },
      device ? { target: device } : undefined,
    );
    refreshCreatedSessionRow(targetWs, device, created?.sessionId);
    if (created?.sessionId) {
      if (secondarySessionKey() !== originalSession || splitPaneOpen() !== wasOpen) return;
      if (created.reused) {
        selectSecondarySession(created.sessionId, device, targetWs);
        return;
      }
      const createdModel = (created.modelId ?? created.modelName ?? "").trim() || undefined;
      notifySessionCreated({ sessionId: created.sessionId, deviceId: device, modelId: createdModel });
      selectSecondarySession(created.sessionId, device, targetWs, { freshlyCreated: true });
    }
  });
}

// Wire the bridge so `state.ts` and `agentEvents.ts` can coordinate with Pane 1
// without circular module imports.
registerSecondaryPaneBridge({
  loadTurns: loadSecondaryTurns,
  clearIfMatches: predicate => {
    if (!splitPaneOpen()) return;
    if (predicate.deviceId !== undefined && secondarySessionDevice() !== predicate.deviceId) return;
    if (predicate.sessionId && secondarySessionId() === predicate.sessionId) {
      clearSecondarySession();
    } else if (predicate.workspaceId && secondaryWorkspaceId() === predicate.workspaceId) {
      clearSecondarySession();
    }
  },
  getTurns: () => secondaryTurns(),
  getPendingTurn: () => secondaryPendingTurnState(),
  setPendingTurn: setSecondaryPendingTurn,
  bindPendingTurnId: bindSecondaryPendingTurnId,
  clearPendingTurn: clearSecondaryPendingTurn,
  setTurnError: message => secondaryTurnError.set(message),
});
