import { describe, expect, it } from "vitest";
import { canSell, fechaJornada, shiftView } from "./shift-state";

const shift = (status: "open" | "closing" | "closed", isStale = false) => ({ id: "s1", status, businessDate: "2026-12-25", isStale });

describe("shiftView", () => {
  it("los cinco estados del turno", () => {
    expect(shiftView(null).kind).toBe("none");
    expect(shiftView(shift("open")).kind).toBe("open");
    expect(shiftView(shift("open", true)).kind).toBe("stale");
    expect(shiftView(shift("closing", true)).kind).toBe("stale");
    expect(shiftView(shift("closing")).kind).toBe("counting");
    expect(shiftView(shift("closed")).kind).toBe("closed");
  });

  it("solo se vende con el turno abierto de hoy", () => {
    expect(canSell(shiftView(shift("open")))).toBe(true);
    expect(canSell(shiftView(shift("open", true)))).toBe(false);
    expect(canSell(shiftView(shift("closed")))).toBe(false);
  });

  it("fecha legible de la jornada", () => {
    expect(fechaJornada("2026-12-25")).toMatch(/25 de diciembre/);
  });
});
