'use client';
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapKind } from '@/lib/gym-directory';

export type Dot = { id: string; name: string; kind: MapKind; lat: number; lng: number };
/** Colour and a letter, so the kinds can be told apart without colour. Status ramps of the design system. */
export const KIND_STYLE: Record<MapKind, { letter: string; fill: string; ink: string }> = {
  active_partner: { letter: 'P', fill: 'var(--color-forest)', ink: '#fff' }, unclaimed: { letter: 'U', fill: 'var(--color-info-700)', ink: '#fff' }, claimed_inactive: { letter: 'C', fill: 'var(--color-success-700)', ink: '#fff' },
  draft: { letter: 'D', fill: 'var(--color-gray-100)', ink: 'var(--color-gray-900)' }, temporarily_closed: { letter: 'T', fill: 'var(--color-warning-700)', ink: '#fff' }, onboarding: { letter: 'O', fill: 'var(--color-lime)', ink: 'var(--color-on-lime)' }, suspended_partner: { letter: 'S', fill: 'var(--color-error-700)', ink: '#fff' },
};
const CELL = 46;
const icon = (text: string, fill: string, ink: string, size: number) => L.divIcon({
  className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<span style="display:grid;place-items:center;width:${size}px;height:${size}px;border-radius:999px;background:${fill};color:${ink};border:2px solid #fff;box-shadow:0 1px 4px rgba(16,45,36,.45);font:700 ${size > 30 ? 13 : 12}px/1 var(--font-jakarta),sans-serif">${text}</span>`,
});

/**
 * Markers close together on the screen are drawn as one circle with their number (a click zooms in), and only what is in view
 * is drawn, so a large directory stays light. Every marker can be reached and opened with the keyboard.
 */
export default function DirectoryMap({ dots, fitKey, label, groupLabel, onOpen }: { dots: Dot[]; fitKey: string; label: (d: Dot) => string; groupLabel: (n: number) => string; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const layer = useRef<L.LayerGroup | null>(null);
  const now = useRef({ dots, label, groupLabel, onOpen }); now.current = { dots, label, groupLabel, onOpen };
  const draw = useRef(() => {});
  useEffect(() => {
    if (!box.current || map.current) return undefined;
    const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: false }).setView([-6.37, 35.0], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
    map.current = m; layer.current = L.layerGroup().addTo(m);
    draw.current = () => {
      const seen = m.getBounds().pad(0.2); const groups = new Map<string, Dot[]>();
      for (const d of now.current.dots) {
        if (!seen.contains([d.lat, d.lng])) continue;
        const p = m.project([d.lat, d.lng]); const key = `${Math.floor(p.x / CELL)}:${Math.floor(p.y / CELL)}`;
        const g = groups.get(key); if (g) g.push(d); else groups.set(key, [d]);
      }
      layer.current!.clearLayers();
      for (const g of groups.values()) {
        const alone = g.length === 1 || m.getZoom() >= 18;
        for (const d of alone ? g : [g[0]]) {
          const s = KIND_STYLE[d.kind]; const text = alone ? now.current.label(d) : now.current.groupLabel(g.length);
          const at: L.LatLngExpression = alone ? [d.lat, d.lng] : [g.reduce((a, x) => a + x.lat, 0) / g.length, g.reduce((a, x) => a + x.lng, 0) / g.length];
          const mark = L.marker(at, { icon: alone ? icon(s.letter, s.fill, s.ink, 26) : icon(String(g.length), 'var(--color-bg-primary)', 'var(--color-forest)', 36), title: text, alt: text, keyboard: true });
          const go = () => (alone ? now.current.onOpen(d.id) : m.fitBounds(L.latLngBounds(g.map(x => [x.lat, x.lng] as [number, number])), { maxZoom: Math.min(m.getZoom() + 4, 18), padding: [40, 40] }));
          mark.on('click', go).on('keypress', (e) => { if ((e as unknown as { originalEvent: KeyboardEvent }).originalEvent.key === 'Enter') go(); });
          mark.addTo(layer.current!);
          // Leaflet gives `alt` to picture markers only: without this a screen reader would hear just the letter.
          mark.getElement()?.setAttribute('aria-label', text);
        }
      }
    };
    m.on('moveend zoomend resize', () => draw.current());
    const settle = setTimeout(() => m.invalidateSize(), 200);
    return () => { clearTimeout(settle); m.remove(); map.current = null; layer.current = null; };
  }, []);
  // New filters show everything that matches; the same filters keep the place the person moved to.
  useEffect(() => {
    if (!map.current) return;
    if (dots.length) map.current.fitBounds(L.latLngBounds(dots.map(d => [d.lat, d.lng] as [number, number])), { maxZoom: 14, padding: [40, 40], animate: false });
    draw.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  return <div ref={box} data-testid="gd-map" className="isolate h-[26rem] w-full overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)]" />;
}
