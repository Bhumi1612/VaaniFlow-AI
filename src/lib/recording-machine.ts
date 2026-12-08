export type RecordingStatus =
  | 'idle'
  | 'connecting'
  | 'recording'
  | 'stopping'
  | 'interrupted'
  | 'error';

export type RecordingMachineEvent =
  | { type: 'START' }
  | { type: 'CONNECTED' }
  | { type: 'STOP' }
  | { type: 'STOPPED' }
  | { type: 'CONNECTION_LOST'; message: string }
  | { type: 'FAIL'; message: string }
  | { type: 'RESET' };

export interface RecordingMachineState {
  status: RecordingStatus;
  errorMessage: string | null;
}

export const INITIAL_RECORDING_MACHINE_STATE: RecordingMachineState = {
  status: 'idle',
  errorMessage: null,
};

const VALID_TRANSITIONS: Record<RecordingStatus, RecordingMachineEvent['type'][]> = {
  idle: ['START', 'FAIL', 'RESET'],
  connecting: ['CONNECTED', 'STOP', 'STOPPED', 'CONNECTION_LOST', 'FAIL', 'RESET'],
  recording: ['STOP', 'STOPPED', 'CONNECTION_LOST', 'FAIL', 'RESET'],
  stopping: ['STOPPED', 'CONNECTION_LOST', 'FAIL', 'RESET'],
  interrupted: ['START', 'RESET', 'FAIL'],
  error: ['START', 'RESET'],
};

export function transitionRecordingState(
  state: RecordingMachineState,
  event: RecordingMachineEvent
): RecordingMachineState {
  if (!VALID_TRANSITIONS[state.status].includes(event.type)) {
    return state;
  }

  switch (event.type) {
    case 'START':
      return { status: 'connecting', errorMessage: null };
    case 'CONNECTED':
      return { status: 'recording', errorMessage: null };
    case 'STOP':
      return { status: 'stopping', errorMessage: null };
    case 'STOPPED':
      return { status: 'idle', errorMessage: null };
    case 'CONNECTION_LOST':
      return { status: 'interrupted', errorMessage: event.message };
    case 'FAIL':
      return { status: 'error', errorMessage: event.message };
    case 'RESET':
      return { status: 'idle', errorMessage: null };
  }
}
