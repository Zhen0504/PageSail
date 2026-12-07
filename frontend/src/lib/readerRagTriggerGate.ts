export type ReaderRagTriggerState = {
  activeParagraphId: string | null;
  pendingTimerId: number | null;
  requestSeq: number;
};

export type ReaderRagTriggerDecision = {
  state: ReaderRagTriggerState;
  shouldSchedule: boolean;
  timerToClear: number | null;
};

export const createReaderRagTriggerState = (): ReaderRagTriggerState => ({
  activeParagraphId: null,
  pendingTimerId: null,
  requestSeq: 0,
});

export const scheduleReaderRagTrigger = (
  state: ReaderRagTriggerState,
  paragraphId: string,
): ReaderRagTriggerDecision => {
  const activeParagraphId = paragraphId.trim();
  if (!activeParagraphId || activeParagraphId === state.activeParagraphId) {
    return {
      state,
      shouldSchedule: false,
      timerToClear: null,
    };
  }

  return {
    state: {
      activeParagraphId,
      pendingTimerId: null,
      requestSeq: state.requestSeq + 1,
    },
    shouldSchedule: true,
    timerToClear: state.pendingTimerId,
  };
};

export const setPendingReaderRagTimer = (
  state: ReaderRagTriggerState,
  pendingTimerId: number,
): ReaderRagTriggerState => ({
  ...state,
  pendingTimerId,
});

export const startReaderRagRequest = (
  state: ReaderRagTriggerState,
): {
  state: ReaderRagTriggerState;
  requestSeq: number;
} => {
  const requestSeq = state.requestSeq + 1;
  return {
    state: {
      ...state,
      pendingTimerId: null,
      requestSeq,
    },
    requestSeq,
  };
};

export const resetReaderRagTrigger = (
  state: ReaderRagTriggerState,
): {
  state: ReaderRagTriggerState;
  timerToClear: number | null;
} => ({
  state: {
    activeParagraphId: null,
    pendingTimerId: null,
    requestSeq: state.requestSeq + 1,
  },
  timerToClear: state.pendingTimerId,
});

export const isCurrentReaderRagRequest = (
  state: ReaderRagTriggerState,
  requestSeq: number,
): boolean => state.requestSeq === requestSeq;
