import { InMemoryWorkerAdapter } from "./in-memory-worker-adapter.js";
import type {
  WorkerExecutionControl,
  WorkerProgressEvent,
  WorkerRequest,
  WorkerResponse,
} from "./protocol.js";

interface MessageEventLike {
  readonly data: unknown;
}

type MessageListener = (event: MessageEventLike) => void;

export interface WorkerMessagePort {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: MessageListener): void;
  removeEventListener(type: "message", listener: MessageListener): void;
}

export interface WorkerRequestEnvelope<T extends object> {
  readonly type: "request";
  readonly request: WorkerRequest<T>;
}

export interface WorkerCancelEnvelope {
  readonly type: "cancel";
  readonly requestId: string;
}

export type WorkerInboundEnvelope<T extends object> =
  | WorkerRequestEnvelope<T>
  | WorkerCancelEnvelope;

export interface WorkerProgressEnvelope {
  readonly type: "progress";
  readonly event: WorkerProgressEvent;
}

export interface WorkerResponseEnvelope<T extends object> {
  readonly type: "response";
  readonly response: WorkerResponse<T>;
}

export type WorkerOutboundEnvelope<T extends object> =
  | WorkerProgressEnvelope
  | WorkerResponseEnvelope<T>;

interface PendingRequest<T extends object> {
  readonly storeId: string;
  readonly operation: WorkerRequest<T>["operation"];
  readonly cleanup: () => void;
  readonly resolve: (response: WorkerResponse<T>) => void;
  readonly onProgress?: (event: WorkerProgressEvent) => void;
}

export interface AbortSignalLike {
  readonly aborted: boolean;
  removeEventListener?(type: "abort", listener: () => void): void;
  addEventListener(
    type: "abort",
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
}

export interface BrowserWorkerExecuteOptions {
  readonly signal?: AbortSignalLike;
  readonly onProgress?: (event: WorkerProgressEvent) => void;
}

function isWorkerProgressEnvelope(message: unknown): message is WorkerProgressEnvelope {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as Record<string, unknown>).type === "progress"
  );
}

function isWorkerResponseEnvelope<T extends object>(
  message: unknown,
): message is WorkerResponseEnvelope<T> {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as Record<string, unknown>).type === "response"
  );
}

export class BrowserWorkerClient<T extends object> {
  private readonly worker: WorkerMessagePort;
  private readonly pendingByRequestId = new Map<string, PendingRequest<T>>();
  private readonly listener: MessageListener;
  private disposed = false;

  public constructor(worker: WorkerMessagePort) {
    this.worker = worker;
    this.listener = (event) => {
      if (isWorkerProgressEnvelope(event.data)) {
        const pending = this.pendingByRequestId.get(event.data.event.requestId);
        pending?.onProgress?.(event.data.event);
        return;
      }

      if (isWorkerResponseEnvelope<T>(event.data)) {
        this.takePending(event.data.response.requestId)?.resolve(event.data.response);
      }
    };
    this.worker.addEventListener("message", this.listener);
  }

  private takePending(requestId: string): PendingRequest<T> | undefined {
    const pending = this.pendingByRequestId.get(requestId);
    this.pendingByRequestId.delete(requestId);
    pending?.cleanup();
    return pending;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.worker.removeEventListener("message", this.listener);
    for (const [requestId, { storeId, operation }] of this.pendingByRequestId) {
      this.takePending(requestId)?.resolve({
        requestId,
        storeId,
        operation,
        ok: false,
        errorCode: "CANCELLED",
        message: "Worker client was disposed.",
      });
    }
  }

  public execute(
    request: WorkerRequest<T>,
    options: BrowserWorkerExecuteOptions = {},
  ): Promise<WorkerResponse<T>> {
    const { requestId, storeId, operation } = request;
    const { signal } = options;
    if (this.disposed || signal?.aborted === true) {
      return Promise.resolve({
        requestId,
        storeId,
        operation,
        ok: false,
        errorCode: "CANCELLED",
        message: this.disposed ? "Worker client was disposed." : "Request was cancelled before dispatch.",
      });
    }

    return new Promise((resolve) => {
      const abortListener = (): void => {
        if (this.pendingByRequestId.get(requestId) === pending) {
          this.worker.postMessage({ type: "cancel", requestId } satisfies WorkerCancelEnvelope);
        }
      };
      const pending: PendingRequest<T> = {
        storeId,
        operation,
        resolve,
        cleanup: () => signal?.removeEventListener?.("abort", abortListener),
        ...(options.onProgress === undefined ? {} : { onProgress: options.onProgress }),
      };
      this.pendingByRequestId.set(requestId, pending);
      try {
        signal?.addEventListener("abort", abortListener, { once: true });
        this.worker.postMessage({ type: "request", request } satisfies WorkerRequestEnvelope<T>);
      } catch (error) {
        this.takePending(requestId);
        throw error;
      }
    });
  }
}

function isWorkerCancelEnvelope(message: unknown): message is WorkerCancelEnvelope {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as Record<string, unknown>).type === "cancel" &&
    typeof (message as Record<string, unknown>).requestId === "string"
  );
}

function isWorkerRequestEnvelope<T extends object>(message: unknown): message is WorkerRequestEnvelope<T> {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as Record<string, unknown>).type === "request" &&
    typeof (message as Record<string, unknown>).request === "object"
  );
}

export function attachBrowserWorkerHost<T extends object>(
  port: WorkerMessagePort,
  adapter: InMemoryWorkerAdapter<T>,
): () => void {
  const cancelledRequestIds = new Set<string>();
  const inflightControls = new Map<string, WorkerExecutionControl>();

  const listener: MessageListener = (event) => {
    if (isWorkerCancelEnvelope(event.data)) {
      cancelledRequestIds.add(event.data.requestId);
      return;
    }

    if (!isWorkerRequestEnvelope<T>(event.data)) {
      return;
    }

    const { request } = event.data;
    const control: WorkerExecutionControl = {
      isCancelled: () => cancelledRequestIds.has(request.requestId),
      onProgress: (progressEvent) => {
        port.postMessage({
          type: "progress",
          event: progressEvent,
        } satisfies WorkerProgressEnvelope);
      },
    };

    inflightControls.set(request.requestId, control);
    void adapter.execute(request, control).then((response) => {
      inflightControls.delete(request.requestId);
      cancelledRequestIds.delete(request.requestId);
      port.postMessage({
        type: "response",
        response,
      } satisfies WorkerResponseEnvelope<T>);
    });
  };

  port.addEventListener("message", listener);

  return () => {
    port.removeEventListener("message", listener);
    inflightControls.clear();
    cancelledRequestIds.clear();
  };
}
