import { describe, expect, it } from "vitest";
import { assertTransition, canTransition, isStaffMove, PipelineError, STAFF_MOVES } from "./pipeline";

describe("order pipeline", () => {
  it("allows the forward path", () => {
    expect(canTransition("quote", "order")).toBe(true);
    expect(canTransition("proof", "production")).toBe(true);
    expect(canTransition("production", "completed")).toBe(true);
  });

  it("blocks skipping stages and leaving completed", () => {
    expect(canTransition("order", "production")).toBe(false);
    expect(canTransition("completed", "production")).toBe(false);
  });

  it("locks production until the proof is approved", () => {
    expect(() => assertTransition("proof", "production", { paid: true, proofApproved: false })).toThrow(PipelineError);
    expect(() => assertTransition("proof", "production", { paid: true, proofApproved: true })).not.toThrow();
  });

  it("requires payment past the order stage", () => {
    expect(() => assertTransition("order", "artwork", { paid: false, proofApproved: false })).toThrow(/paid/);
  });

  it("locks approved artwork: no way back from production", () => {
    expect(canTransition("production", "proof")).toBe(false);
    expect(canTransition("production", "artwork")).toBe(false);
  });

  it("never lets staff approve on the customer's behalf or fake a payment", () => {
    expect(isStaffMove("proof", "production")).toBe(false);
    expect(isStaffMove("quote", "order")).toBe(false);
    expect(isStaffMove("proof", "artwork")).toBe(true);
    for (const [from, to] of STAFF_MOVES) expect(canTransition(from, to)).toBe(true);
  });
});
