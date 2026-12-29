"use client";

import "leaflet/dist/leaflet.css";
import { ChevronDown, ExternalLink, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type Point = { lat: number; lng: number };

export const mapsUrl = (p: Point | null, address: string) =>
  p ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** El mapa de Leaflet con el punto del cliente; se carga solo al abrirlo (no hay `window` en el servidor). */
function LeafletMap({ point }: { point: Point }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([point.lat, point.lng], 16);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      L.circleMarker([point.lat, point.lng], { radius: 10, color: "#b45309", fillColor: "#f59e0b", fillOpacity: 0.9 }).addTo(map);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [point.lat, point.lng]);
  return <div ref={el} className="h-56 w-full overflow-hidden rounded-lg border border-border" aria-label="Mapa del domicilio" />;
}

/** Mapa plegable (como `MapaPlegable` de cronchy-pedidos) y «Abrir en Maps». */
export function MapPanel({ point, address }: { point: Point | null; address: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {point && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-sm">
            <MapPin className="size-4" /> {open ? "Ocultar mapa" : "Ver mapa"}
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
        )}
        <a href={mapsUrl(point, address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-sm">
          Abrir en Maps <ExternalLink className="size-4" />
        </a>
      </div>
      {open && point && <LeafletMap point={point} />}
    </div>
  );
}
