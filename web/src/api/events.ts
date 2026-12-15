// Server events over one WebSocket (/ws): reconnects with a growing pause, and tells listeners what arrived.
export interface ServerEvent {
  type: string;
  game_id?: string;
  [key: string]: unknown;
}

type Listener = (event: ServerEvent) => void;

export class EventConnection {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private pause = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(private url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`) {
    this.open();
  }

  private open() {
    if (this.closed) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.onmessage = (m) => {
      this.pause = 1000;
      let event: ServerEvent;
      try {
        event = JSON.parse(String(m.data)) as ServerEvent;
      } catch {
        return;
      }
      this.listeners.forEach((l) => l(event));
    };
    socket.onclose = () => {
      if (this.closed) return;
      this.timer = setTimeout(() => this.open(), this.pause);
      this.pause = Math.min(this.pause * 2, 30_000);
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.socket?.close();
  }
}
