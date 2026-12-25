import { describe, expect, it } from "vitest";
import { SseParser } from "./sse-parser";

describe("SseParser", () => {
  it("entrega un mensaje con id, evento y datos", () => {
    const p = new SseParser();
    expect(p.push('id: 41\nevent: order.closed\ndata: {"orderId":"o1"}\n\n')).toEqual([
      { id: "41", event: "order.closed", data: '{"orderId":"o1"}' },
    ]);
  });

  it("arma mensajes que llegan partidos en varios trozos", () => {
    const p = new SseParser();
    expect(p.push("id: 7\nevent: tab")).toEqual([]);
    expect(p.push("le.changed\ndata: {}\n")).toEqual([]);
    expect(p.push("\n")).toEqual([{ id: "7", event: "table.changed", data: "{}" }]);
  });

  it("ignora el latido y acepta finales de línea CRLF", () => {
    const p = new SseParser();
    expect(p.push(": ping\r\n\r\nevent: reset\r\ndata: {}\r\n\r\n")).toEqual([
      { id: null, event: "reset", data: "{}" },
    ]);
  });

  it("recuerda el último id para los mensajes siguientes", () => {
    const p = new SseParser();
    const [a, b] = p.push("id: 3\ndata: a\n\ndata: b\n\n");
    expect(a.id).toBe("3");
    expect(b.id).toBe("3");
    expect(b.event).toBe("message");
  });
});
