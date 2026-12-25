export interface OutgoingEvent {
  /** Stays the same if the event is sent again, so consumers can drop repeats. */
  readonly id: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export abstract class EventPublisher {
  /** Resolves only once the broker has taken responsibility for every event. */
  abstract publish(events: readonly OutgoingEvent[]): Promise<void>;
}
