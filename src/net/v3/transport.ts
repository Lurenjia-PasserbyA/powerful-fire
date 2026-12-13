/**
 * 浏览器侧传输：WebSocket 二进制帧。Node/测试可用任意实现 ClientTransport 的假传输。
 */
import type { ClientTransport } from './client';

export class WebSocketTransport implements ClientTransport {
  private socket: WebSocket | null = null;
  private onMessageCb: ((bytes: Uint8Array) => void) | null = null;
  private onCloseCb: (() => void) | null = null;

  constructor(private readonly url: string) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error(`无法连接 ${this.url}`));
      socket.onmessage = (event: MessageEvent) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        this.onMessageCb?.(new Uint8Array(event.data));
      };
      socket.onclose = () => this.onCloseCb?.();
    });
  }

  send(bytes: Uint8Array): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(bytes.slice().buffer);
  }

  onMessage(cb: (bytes: Uint8Array) => void): void {
    this.onMessageCb = cb;
  }

  onClose(cb: () => void): void {
    this.onCloseCb = cb;
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }
}
