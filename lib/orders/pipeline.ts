/**
 * Order pipeline state machine: QUOTE → ORDER → ARTWORK → PROOF → PRODUCTION → COMPLETED.
 * The DB RPCs enforce the customer moves; this module guards admin moves and the UI.
 */

export const ORDER_STATUSES = ["quote", "order", "artwork", "proof", "production", "completed"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  quote: "Quote",
  order: "Order",
  artwork: "Artwork",
  proof: "Proof",
  production: "Production",
  completed: "Completed",
};

/**
 * Allowed moves. The one backward move is proof → artwork (studio withdraws a
 * proof). Once a proof is approved the artwork is locked: files are rendered
 * from exactly that version, so there is no production → proof move;
 * post-approval corrections are a new order (reorder) with a new proof.
 */
const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  quote: ["order"],
  order: ["artwork"],
  artwork: ["proof"],
  proof: ["production", "artwork"],
  production: ["completed"],
  completed: [],
};

/** Moves staff may make by hand. ORDER is set by payment, PRODUCTION only by customer approval. */
export const STAFF_MOVES: readonly [OrderStatus, OrderStatus][] = [
  ["order", "artwork"],
  ["artwork", "proof"],
  ["proof", "artwork"],
  ["production", "completed"],
];

export function isStaffMove(from: OrderStatus, to: OrderStatus): boolean {
  return STAFF_MOVES.some(([f, t]) => f === from && t === to);
}

export interface TransitionContext {
  /** latest proof of the order item is approved */
  proofApproved: boolean;
  paid: boolean;
}

export class PipelineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PipelineError";
  }
}

export function allowedNext(from: OrderStatus): readonly OrderStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus, ctx: TransitionContext): void {
  if (!canTransition(from, to)) {
    throw new PipelineError(`Cannot move an order from ${STATUS_LABELS[from]} to ${STATUS_LABELS[to]}.`);
  }
  if (to !== "quote" && to !== "order" && !ctx.paid) {
    throw new PipelineError("The order must be paid before it can move forward.");
  }
  if (to === "production" && !ctx.proofApproved) {
    throw new PipelineError("Production is locked until the customer approves the proof.");
  }
}

export function stageIndex(status: OrderStatus): number {
  return ORDER_STATUSES.indexOf(status);
}
