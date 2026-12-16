import { DurableObject } from "cloudflare:workers";
import {
  handleAdminRequest,
  type AdminEnv,
} from "./admin-api";

export class AdminMutationDO extends DurableObject<Cloudflare.Env> {
  private readonly bindings: Cloudflare.Env;

  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.bindings = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    const isPublish =
      url.pathname === "/api/admin/publish" &&
      request.method === "POST";

    const isDelete =
      url.pathname === "/api/admin/product" &&
      request.method === "DELETE";

    if (!isPublish && !isDelete) {
      return new Response("Not found.", { status: 404 });
    }

    const operation = this.mutationQueue.then(() =>
      this.processMutation(request)
    );

    // Keep the queue usable even if this operation rejects.
    this.mutationQueue = operation.then(
      () => undefined,
      () => undefined
    );

    return operation;
  }

  private async processMutation(
    request: Request
  ): Promise<Response> {
    return handleAdminRequest(
      request,
      this.bindings as unknown as AdminEnv
    );
  }
}
