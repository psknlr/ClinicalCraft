/** Line drawings for the tray (24 × 24, drawn for this project). */
const P: Record<string, string> = {
  look: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  feel: "M7 12.5V6.8a1.4 1.4 0 0 1 2.8 0V11m0-5.7a1.4 1.4 0 0 1 2.8 0V11m0-4.8a1.4 1.4 0 0 1 2.8 0v5.3m0-3.2a1.4 1.4 0 0 1 2.8 0V15c0 3.6-2.4 6-5.8 6-3 0-4.4-1.2-5.9-3.6L4.2 13.6a1.4 1.4 0 0 1 2.3-1.6L7 12.6",
  listen: "M5 3.5v5a4.5 4.5 0 0 0 9 0v-5M3.8 3.5h2.4m6.6 0h2.4M9.5 13v3.2a4.3 4.3 0 0 0 8.6 0v-2.4m0 0a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2Z",
  percuss: "M4 15.5h9m-9 3h9M15.5 4.5v9m0 0 2.8-2.8m-2.8 2.8-2.8-2.8M20 19a4.5 4.5 0 0 0-9 0",
  torch: "M9 3.5h6l1 4-2.2 2.6V20a1 1 0 0 1-1 1h-1.6a1 1 0 0 1-1-1v-9.900L8 7.500ZM8 7.500h8M12 13v2.5",
  vitals: "M2.5 12.500h4l2-6 4 12 2.5-8 1.5 2h5",
  thermometer: "M10 14.200V5a2 2 0 0 1 4 0v9.200a4 4 0 1 1-4 0ZM12 9v8",
  cuff: "M4 7h13v8H4ZM17 11h3m-9 4v3a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M7 10h5",
  oximeter: "M4 8h10l5 2.500V14l-5 2H4ZM4 12h9M16.5 12.200h.1",
  hammer: "M5 5.500l7.5-2.5 1.3 3.9-7.5 2.500ZM10.8 8l4 12.5",
  move: "M4 14c2-6 10-9 15-7m0 0-3.5-2.500M19 7l-3 3M5 19h6",
  pin: "M12 3.500a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM12 8.500V21",
  fork: "M8.5 3v7a3.5 3.5 0 0 0 7 0V3M12 13.500V21",
  scope: "M9 21V11a3 3 0 0 1 3-3h1V4l6 2.500V10l-6 1v10Z",
  tape: "M12 5a7 7 0 1 0 7 7M12 9a3 3 0 1 0 3 3M12 5h9v4h-9M15 5v2m3-2v2",
  speak: "M4 5h16v10.500h-8L7 20v-4.500H4ZM8 9h8M8 12h5",
  ask: "M9 6a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM12 9.500V16m0 0-3 5m3-5 3 5M12 11.5 6 8m6 3.500L18 8",
  private: "M4 4v16M20 4v16M4 5h16M8 5v13m4-13v13m4-13v13",
  talk: "M4 5h16v10.500h-8L7 20v-4.500H4Z",
  tests: "M9 3h6M10 3v7l-5 8.500A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.500L14 10V3M7.5 15h9",
  treat: "M14.5 4.500l5 5M17 7l-8.5 8.5-3-3L14 4M5.5 12.5 3.5 20.500l8-2M10 9l2.5 2.5",
  decide: "M12 3.500v3M5 6.500h14M5 6.500l-2.5 7a2.7 2.7 0 0 0 5 0Zm14 0-2.5 7a2.7 2.7 0 0 0 5 0ZM12 6.500V20m-4 0h8",
  chart: "M6 4h12v17H6ZM9.5 4V2.500h5V4M9 9h6M9 13h6M9 17h3",
};

export function icon(id: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", P[id] ?? P.look!);
  s.append(p);
  return s;
}
