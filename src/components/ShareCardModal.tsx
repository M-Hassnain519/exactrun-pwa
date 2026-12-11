import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, X } from 'lucide-react';
import { RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import { AppTheme } from '../utils/theme';

export type ShareCardVariant = 'classic' | 'compact' | 'hero';

interface ShareCardModalProps {
  run: RunRecord;
  calories: number;
  theme: AppTheme;
  onClose: () => void;
}

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;

const VARIANT_OPTIONS: Array<{ id: ShareCardVariant; label: string }> = [
  { id: 'classic', label: 'Classic Clean' },
  { id: 'compact', label: 'Compact Strip' },
  { id: 'hero', label: 'Hero Stat' },
];

interface CanvasPalette {
  gradStart: string;
  gradMid: string;
  gradEnd: string;
  gridLine: string;
  arterialLine: string;
  contourLine: string;
  scrimTopStart: string;
  scrimTopMid: string;
  scrimTopEnd: string;
  scrimBottomStart: string;
  scrimBottomMid: string;
  scrimBottomEnd: string;
  panelFill: string;
  panelBorder: string;
  divider: string;
  inkPrimary: string;
  inkSecondary: string;
  accent: string;
  routeGlow: string;
  startFill: string;
  startStroke: string;
  endFill: string;
  endStroke: string;
}

function getPalette(theme: AppTheme): CanvasPalette {
  if (theme === 'dark') {
    return {
      gradStart: '#131D2E',
      gradMid: '#0F172A',
      gradEnd: '#090E1A',
      gridLine: 'rgba(148, 163, 184, 0.08)',
      arterialLine: 'rgba(148, 163, 184, 0.12)',
      contourLine: 'rgba(16, 185, 129, 0.12)',
      scrimTopStart: 'rgba(11, 17, 30, 0.96)',
      scrimTopMid: 'rgba(11, 17, 30, 0.78)',
      scrimTopEnd: 'rgba(11, 17, 30, 0)',
      scrimBottomStart: 'rgba(15, 23, 42, 0)',
      scrimBottomMid: 'rgba(15, 23, 42, 0.92)',
      scrimBottomEnd: '#0F172A',
      panelFill: 'rgba(15, 23, 42, 0.88)',
      panelBorder: 'rgba(51, 65, 85, 0.85)',
      divider: 'rgba(51, 65, 85, 0.85)',
      inkPrimary: '#F8FAFC',
      inkSecondary: '#94A3B8',
      accent: '#34D399',
      routeGlow: 'rgba(16, 185, 129, 0.28)',
      startFill: '#0F172A',
      startStroke: '#F8FAFC',
      endFill: '#34D399',
      endStroke: '#0F172A',
    };
  }

  return {
    gradStart: '#FFFFFF',
    gradMid: '#F8FAFC',
    gradEnd: '#EFF6F4',
    gridLine: 'rgba(148, 163, 184, 0.18)',
    arterialLine: 'rgba(100, 116, 139, 0.16)',
    contourLine: 'rgba(5, 150, 105, 0.1)',
    scrimTopStart: 'rgba(248, 250, 252, 0.96)',
    scrimTopMid: 'rgba(248, 250, 252, 0.78)',
    scrimTopEnd: 'rgba(248, 250, 252, 0)',
    scrimBottomStart: 'rgba(255, 255, 255, 0)',
    scrimBottomMid: 'rgba(255, 255, 255, 0.9)',
    scrimBottomEnd: '#FFFFFF',
    panelFill: 'rgba(255, 255, 255, 0.92)',
    panelBorder: 'rgba(203, 213, 225, 0.9)',
    divider: 'rgba(203, 213, 225, 0.9)',
    inkPrimary: '#0F172A',
    inkSecondary: '#64748B',
    accent: '#059669',
    routeGlow: 'rgba(20, 184, 166, 0.25)',
    startFill: '#FFFFFF',
    startStroke: '#0F172A',
    endFill: '#059669',
    endStroke: '#FFFFFF',
  };
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCartographicBackdrop(
  ctx: CanvasRenderingContext2D,
  palette: CanvasPalette,
  contourCenterY = 520
): void {
  const grad = ctx.createRadialGradient(540, contourCenterY, 90, 540, 640, 980);
  grad.addColorStop(0, palette.gradStart);
  grad.addColorStop(0.55, palette.gradMid);
  grad.addColorStop(1, palette.gradEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  for (let x = 72; x < CARD_WIDTH; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let y = 72; y < CARD_HEIGHT; y += 72) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CARD_WIDTH, y);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.arterialLine;
  ctx.lineWidth = 2.5;
  const arterials: Array<[number, number, number, number]> = [
    [0, 290, 1080, 385],
    [0, 475, 1080, 418],
    [0, 665, 1080, 738],
    [0, 845, 1080, 795],
    [175, 0, 255, 1350],
    [420, 0, 378, 1350],
    [685, 0, 738, 1350],
    [915, 0, 862, 1350],
  ];
  for (const [x1, y1, x2, y2] of arterials) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.contourLine;
  ctx.lineWidth = 1.5;
  for (const r of [180, 295, 420]) {
    ctx.beginPath();
    ctx.ellipse(540, contourCenterY, r * 1.18, r * 0.84, -0.2, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawRouteInBox(
  ctx: CanvasRenderingContext2D,
  route: Array<[number, number]>,
  box: { x: number; y: number; w: number; h: number; pad: number },
  palette: CanvasPalette
): void {
  if (route.length < 2) {
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
    const msg = 'GPS Route Recorded';
    const tw = ctx.measureText(msg).width;
    ctx.fillText(msg, box.x + (box.w - tw) / 2, box.y + box.h / 2 + 10);
    return;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const [lat, lng] of route) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  const innerW = box.w - box.pad * 2;
  const innerH = box.h - box.pad * 2;
  const midLat = (minLat + maxLat) / 2;
  const lngScale = Math.cos((midLat * Math.PI) / 180) || 1;
  const spanLng = Math.max(0.0004, (maxLng - minLng) * lngScale);
  const spanLat = Math.max(0.0004, maxLat - minLat);
  const scale = Math.min(innerW / spanLng, innerH / spanLat);

  const drawW = spanLng * scale;
  const drawH = spanLat * scale;
  const offsetX = box.x + (box.w - drawW) / 2;
  const offsetY = box.y + (box.h - drawH) / 2;

  const projected = route.map(([lat, lng]): [number, number] => [
    offsetX + (lng - minLng) * lngScale * scale,
    offsetY + (maxLat - lat) * scale,
  ]);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = palette.routeGlow;
  ctx.lineWidth = 24;
  ctx.beginPath();
  projected.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 10;
  ctx.beginPath();
  projected.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  const [sx, sy] = projected[0];
  const [ex, ey] = projected[projected.length - 1];

  ctx.fillStyle = palette.startFill;
  ctx.strokeStyle = palette.startStroke;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(sx, sy, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.endFill;
  ctx.strokeStyle = palette.endStroke;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(ex, ey, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawHeaderBlock(
  ctx: CanvasRenderingContext2D,
  run: RunRecord,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  const dateLabel = new Date(run.dateIso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  let wordmarkX = 76;
  if (logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
    const logoHeight = 46;
    const logoWidth =
      (logoImage.naturalWidth / logoImage.naturalHeight) * logoHeight;
    ctx.drawImage(logoImage, 76, 67, logoWidth, logoHeight);
    wordmarkX = 76 + logoWidth + 14;
  }

  ctx.font = '700 48px "Barlow Condensed", sans-serif';
  ctx.fillStyle = palette.inkPrimary;
  ctx.fillText('Exact', wordmarkX, 106);
  const exactW = ctx.measureText('Exact').width;
  ctx.fillStyle = palette.accent;
  ctx.fillText('Run', wordmarkX + exactW, 106);

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
  const dateWidth = ctx.measureText(dateLabel).width;
  ctx.fillText(dateLabel, CARD_WIDTH - 76 - dateWidth, 106);

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = '600 36px "Plus Jakarta Sans", sans-serif';
  const safeTitle = run.title.length > 34 ? `${run.title.slice(0, 33)}…` : run.title;
  ctx.fillText(safeTitle, 76, 174);
}

function drawFooter(ctx: CanvasRenderingContext2D, palette: CanvasPalette): void {
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('1D Kalman Filtered GPS · ExactRun', 76, CARD_HEIGHT - 54);
}

function renderClassicClean(
  ctx: CanvasRenderingContext2D,
  run: RunRecord,
  calories: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  drawCartographicBackdrop(ctx, palette, 520);

  const topScrim = ctx.createLinearGradient(0, 0, 0, 260);
  topScrim.addColorStop(0, palette.scrimTopStart);
  topScrim.addColorStop(0.65, palette.scrimTopMid);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, CARD_WIDTH, 260);

  const bottomScrim = ctx.createLinearGradient(0, 770, 0, CARD_HEIGHT);
  bottomScrim.addColorStop(0, palette.scrimBottomStart);
  bottomScrim.addColorStop(0.24, palette.scrimBottomMid);
  bottomScrim.addColorStop(0.55, palette.scrimBottomEnd);
  bottomScrim.addColorStop(1, palette.scrimBottomEnd);
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, 770, CARD_WIDTH, CARD_HEIGHT - 770);

  drawRouteInBox(
    ctx,
    run.route,
    { x: 96, y: 236, w: CARD_WIDTH - 192, h: 550, pad: 48 },
    palette
  );

  drawHeaderBlock(ctx, run, palette, logoImage);

  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(76, 848);
  ctx.lineTo(CARD_WIDTH - 76, 848);
  ctx.stroke();

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Exact Distance', 76, 902);

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = '700 132px "Barlow Condensed", sans-serif';
  const distStr = run.distanceKm.toFixed(3);
  ctx.fillText(distStr, 76, 1020);
  const distW = ctx.measureText(distStr).width;

  ctx.fillStyle = palette.accent;
  ctx.font = '700 46px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('km', 92 + distW, 1020);

  const statsY = 1108;
  const cols = [
    { label: 'Duration', value: formatDuration(run.durationSec) },
    { label: 'Avg Pace', value: `${formatPace(run.avgPaceSecPerKm)} /km` },
    { label: 'Calories', value: `${calories} kcal` },
  ];
  cols.forEach((col, i) => {
    const cx = 76 + i * 324;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(col.label, cx, statsY);

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = '700 46px "JetBrains Mono", monospace';
    ctx.fillText(col.value, cx, statsY + 62);
  });

  drawFooter(ctx, palette);
}

function renderCompactStrip(
  ctx: CanvasRenderingContext2D,
  run: RunRecord,
  calories: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  drawCartographicBackdrop(ctx, palette, 590);

  const topScrim = ctx.createLinearGradient(0, 0, 0, 230);
  topScrim.addColorStop(0, palette.scrimTopStart);
  topScrim.addColorStop(0.75, palette.scrimTopMid);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, CARD_WIDTH, 230);

  drawHeaderBlock(ctx, run, palette, logoImage);

  // Subtle top rule separating header from framed route
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(76, 210);
  ctx.lineTo(CARD_WIDTH - 76, 210);
  ctx.stroke();

  // Elevated framed route viewport
  const frame = { x: 76, y: 244, w: CARD_WIDTH - 152, h: 724 };
  ctx.save();
  traceRoundedRect(ctx, frame.x, frame.y, frame.w, frame.h, 28);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  // Soft interior grid inside route frame
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  for (let gx = frame.x + 64; gx < frame.x + frame.w; gx += 64) {
    ctx.beginPath();
    ctx.moveTo(gx, frame.y);
    ctx.lineTo(gx, frame.y + frame.h);
    ctx.stroke();
  }
  for (let gy = frame.y + 64; gy < frame.y + frame.h; gy += 64) {
    ctx.beginPath();
    ctx.moveTo(frame.x, gy);
    ctx.lineTo(frame.x + frame.w, gy);
    ctx.stroke();
  }

  drawRouteInBox(
    ctx,
    run.route,
    { x: frame.x, y: frame.y, w: frame.w, h: frame.h, pad: 64 },
    palette
  );
  ctx.restore();

  // Compact horizontal 4-column stats bar
  const strip = { x: 76, y: 1004, w: CARD_WIDTH - 152, h: 212 };
  traceRoundedRect(ctx, strip.x, strip.y, strip.w, strip.h, 24);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const metrics = [
    { label: 'Distance', value: `${run.distanceKm.toFixed(2)}`, unit: 'km', accent: true },
    { label: 'Avg Pace', value: formatPace(run.avgPaceSecPerKm), unit: '/km', accent: false },
    { label: 'Duration', value: formatDuration(run.durationSec), unit: 'time', accent: false },
    { label: 'Calories', value: `${calories}`, unit: 'kcal', accent: false },
  ];

  const colW = strip.w / metrics.length;
  metrics.forEach((m, idx) => {
    const colX = strip.x + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = palette.divider;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(colX, strip.y + 38);
      ctx.lineTo(colX, strip.y + strip.h - 38);
      ctx.stroke();
    }

    const padLeft = colX + 26;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(m.label, padLeft, strip.y + 62);

    ctx.fillStyle = m.accent ? palette.accent : palette.inkPrimary;
    ctx.font = '700 42px "JetBrains Mono", monospace';
    ctx.fillText(m.value, padLeft, strip.y + 124);

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(m.unit, padLeft, strip.y + 166);
  });

  drawFooter(ctx, palette);
}

function renderHeroStat(
  ctx: CanvasRenderingContext2D,
  run: RunRecord,
  calories: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  drawCartographicBackdrop(ctx, palette, 780);

  const topScrim = ctx.createLinearGradient(0, 0, 0, 520);
  topScrim.addColorStop(0, palette.scrimBottomEnd);
  topScrim.addColorStop(0.75, palette.scrimTopStart);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, CARD_WIDTH, 520);

  const bottomScrim = ctx.createLinearGradient(0, 1020, 0, CARD_HEIGHT);
  bottomScrim.addColorStop(0, palette.scrimBottomStart);
  bottomScrim.addColorStop(0.28, palette.scrimBottomMid);
  bottomScrim.addColorStop(1, palette.scrimBottomEnd);
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, 1020, CARD_WIDTH, CARD_HEIGHT - 1020);

  drawHeaderBlock(ctx, run, palette, logoImage);

  // Hero distance focal stat block
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Exact Distance', 76, 256);

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = '700 182px "Barlow Condensed", sans-serif';
  const distStr = run.distanceKm.toFixed(3);
  ctx.fillText(distStr, 72, 418);
  const distW = ctx.measureText(distStr).width;

  ctx.fillStyle = palette.accent;
  ctx.font = '700 56px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('km', 92 + distW, 418);

  // Clean hairline rule above framed route
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(76, 466);
  ctx.lineTo(CARD_WIDTH - 76, 466);
  ctx.stroke();

  // Structured route frame in center-lower canvas
  const routeFrame = { x: 76, y: 504, w: CARD_WIDTH - 152, h: 526 };
  ctx.save();
  traceRoundedRect(ctx, routeFrame.x, routeFrame.y, routeFrame.w, routeFrame.h, 28);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  for (let gx = routeFrame.x + 64; gx < routeFrame.x + routeFrame.w; gx += 64) {
    ctx.beginPath();
    ctx.moveTo(gx, routeFrame.y);
    ctx.lineTo(gx, routeFrame.y + routeFrame.h);
    ctx.stroke();
  }
  for (let gy = routeFrame.y + 64; gy < routeFrame.y + routeFrame.h; gy += 64) {
    ctx.beginPath();
    ctx.moveTo(routeFrame.x, gy);
    ctx.lineTo(routeFrame.x + routeFrame.w, gy);
    ctx.stroke();
  }

  drawRouteInBox(
    ctx,
    run.route,
    {
      x: routeFrame.x,
      y: routeFrame.y,
      w: routeFrame.w,
      h: routeFrame.h,
      pad: 56,
    },
    palette
  );
  ctx.restore();

  // Secondary 3-column stats strip
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(76, 1068);
  ctx.lineTo(CARD_WIDTH - 76, 1068);
  ctx.stroke();

  const statsY = 1126;
  const cols = [
    { label: 'Avg Pace', value: `${formatPace(run.avgPaceSecPerKm)} /km` },
    { label: 'Duration', value: formatDuration(run.durationSec) },
    { label: 'Calories', value: `${calories} kcal` },
  ];
  cols.forEach((col, i) => {
    const cx = 76 + i * 324;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(col.label, cx, statsY);

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = '700 46px "JetBrains Mono", monospace';
    ctx.fillText(col.value, cx, statsY + 62);
  });

  drawFooter(ctx, palette);
}

function renderShareCardCanvas(
  canvas: HTMLCanvasElement,
  run: RunRecord,
  calories: number,
  variant: ShareCardVariant,
  theme: AppTheme,
  logoImage: HTMLImageElement | null
): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = getPalette(theme);

  if (variant === 'compact') {
    renderCompactStrip(ctx, run, calories, palette, logoImage);
  } else if (variant === 'hero') {
    renderHeroStat(ctx, run, calories, palette, logoImage);
  } else {
    renderClassicClean(ctx, run, calories, palette, logoImage);
  }
}

export function ShareCardModal({
  run,
  calories,
  theme,
  onClose,
}: ShareCardModalProps) {
  const [variant, setVariant] = useState<ShareCardVariant>('classic');
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.src = theme === 'dark' ? '/brand-mark-dark.png' : '/brand-mark-light.png';
    if (img.complete && img.naturalWidth > 0) {
      setLogoImage(img);
    } else {
      img.onload = () => {
        if (active) setLogoImage(img);
      };
    }
    return () => {
      active = false;
    };
  }, [theme]);

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    renderShareCardCanvas(canvas, run, calories, variant, theme, logoImage);

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled && canvasRef.current) {
          renderShareCardCanvas(
            canvasRef.current,
            run,
            calories,
            variant,
            theme,
            logoImage
          );
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [run, calories, variant, theme, logoImage]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    const dateTag = run.dateIso.slice(0, 10);
    link.download = `exactrun-${variant}-${dateTag}.png`;
    link.href = dataUrl;
    link.click();
    setShareNote('Card PNG downloaded.');
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (!blob) {
        handleDownload();
        return;
      }

      const file = new File(
        [blob],
        `exactrun-${variant}-${run.dateIso.slice(0, 10)}.png`,
        { type: 'image/png' }
      );

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: run.title,
          text: `${run.distanceKm.toFixed(3)} km in ${formatDuration(run.durationSec)} (${formatPace(run.avgPaceSecPerKm)} /km) on ExactRun`,
          files: [file],
        });
        return;
      }
      handleDownload();
    } catch {
      handleDownload();
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Share Run Card"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative z-[1] flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#FFFFFF] shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-[#FFFFFF] px-5 py-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Share Run Card
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close share preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto overscroll-contain bg-[#FFFFFF] p-5 dark:bg-[#0F172A]">
          {/* 3 Distinct VIP Card Style Selector */}
          <div
            className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
            role="group"
            aria-label="Share Card Style"
          >
            {VARIANT_OPTIONS.map((opt) => {
              const selected = variant === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setVariant(opt.id);
                    setShareNote(null);
                  }}
                  aria-pressed={selected}
                  className={`min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Standalone 1080x1350 HTML5 Canvas Preview */}
          <div className="flex items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
            <canvas
              ref={canvasRef}
              width={CARD_WIDTH}
              height={CARD_HEIGHT}
              aria-label={`${run.title} ${variant} share card canvas preview`}
              className="block aspect-[4/5] max-h-[50vh] w-auto max-w-full rounded-lg shadow-xs"
            />
          </div>

          {shareNote && (
            <p className="text-center text-xs font-medium text-emerald-700 dark:text-emerald-400" role="status">
              {shareNote}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownload}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              <Share2 className="h-4 w-4" />
              <span>Share Card</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
