import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, X } from 'lucide-react';
import { RunRecord, SplitRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import { formatHalfKmMarkLabel, getRunHalfKmSplits } from '../utils/splits';
import { AppTheme } from '../utils/theme';

export type ShareCardVariant = 'classic' | 'compact' | 'hero';
export type ShareCardFormat = 'story' | 'square';

interface ShareCardModalProps {
  run: RunRecord;
  calories: number;
  currentStreak?: number;
  theme: AppTheme;
  onClose: () => void;
}

const FORMAT_DIMENSIONS: Record<
  ShareCardFormat,
  { width: number; height: number; label: string }
> = {
  story: { width: 1080, height: 1920, label: '9:16 Story' },
  square: { width: 1080, height: 1080, label: '1:1 Square' },
};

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
  pillFill: string;
  pillBorder: string;
  pillText: string;
  streakFill: string;
  streakBorder: string;
  streakText: string;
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
      panelFill: 'rgba(15, 23, 42, 0.9)',
      panelBorder: 'rgba(51, 65, 85, 0.85)',
      pillFill: 'rgba(16, 185, 129, 0.14)',
      pillBorder: 'rgba(52, 211, 153, 0.35)',
      pillText: '#34D399',
      streakFill: 'rgba(245, 158, 11, 0.16)',
      streakBorder: 'rgba(251, 191, 36, 0.42)',
      streakText: '#FBBF24',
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
    scrimBottomMid: 'rgba(255, 255, 255, 0.92)',
    scrimBottomEnd: '#FFFFFF',
    panelFill: 'rgba(255, 255, 255, 0.94)',
    panelBorder: 'rgba(203, 213, 225, 0.9)',
    pillFill: 'rgba(5, 150, 105, 0.08)',
    pillBorder: 'rgba(5, 150, 105, 0.28)',
    pillText: '#047857',
    streakFill: 'rgba(245, 158, 11, 0.12)',
    streakBorder: 'rgba(217, 119, 6, 0.35)',
    streakText: '#B45309',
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

function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(trimmed + ellipsis).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}${ellipsis}`;
}

function drawCartographicBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: CanvasPalette,
  contourCenterY: number
): void {
  const grad = ctx.createRadialGradient(
    width / 2,
    contourCenterY,
    90,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  grad.addColorStop(0, palette.gradStart);
  grad.addColorStop(0.55, palette.gradMid);
  grad.addColorStop(1, palette.gradEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  for (let x = 72; x < width; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 72; y < height; y += 72) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.arterialLine;
  ctx.lineWidth = 2.5;
  const arterials: Array<[number, number, number, number]> = [
    [0, height * 0.22, width, height * 0.29],
    [0, height * 0.36, width, height * 0.31],
    [0, height * 0.5, width, height * 0.56],
    [0, height * 0.65, width, height * 0.61],
    [175, 0, 255, height],
    [420, 0, 378, height],
    [685, 0, 738, height],
    [915, 0, 862, height],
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
    ctx.ellipse(width / 2, contourCenterY, r * 1.18, r * 0.84, -0.2, 0, Math.PI * 2);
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
    ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
    const msg = 'GPS Route Recorded';
    const tw = ctx.measureText(msg).width;
    ctx.fillText(msg, box.x + (box.w - tw) / 2, box.y + box.h / 2 + 9);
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
  ctx.lineWidth = 22;
  ctx.beginPath();
  projected.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 9;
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
  ctx.arc(sx, sy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.endFill;
  ctx.strokeStyle = palette.endStroke;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(ex, ey, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawFallbackVectorMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  palette: CanvasPalette
): void {
  ctx.save();
  traceRoundedRect(ctx, x, y, size, size, 12);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.24, y + size * 0.68);
  ctx.lineTo(x + size * 0.45, y + size * 0.38);
  ctx.lineTo(x + size * 0.6, y + size * 0.56);
  ctx.lineTo(x + size * 0.78, y + size * 0.28);
  ctx.stroke();
  ctx.restore();
}

function drawHeaderBlock(
  ctx: CanvasRenderingContext2D,
  width: number,
  run: RunRecord,
  currentStreak: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  const marginX = 72;
  const dateLabel = new Date(run.dateIso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  let wordmarkX = marginX;
  if (logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
    const logoHeight = 44;
    const logoWidth =
      (logoImage.naturalWidth / logoImage.naturalHeight) * logoHeight;
    ctx.drawImage(logoImage, marginX, 62, logoWidth, logoHeight);
    wordmarkX = marginX + logoWidth + 14;
  } else {
    drawFallbackVectorMark(ctx, marginX, 62, 44, palette);
    wordmarkX = marginX + 44 + 14;
  }

  ctx.font = '700 46px "Barlow Condensed", sans-serif';
  ctx.fillStyle = palette.inkPrimary;
  ctx.fillText('Exact', wordmarkX, 100);
  const exactW = ctx.measureText('Exact').width;
  ctx.fillStyle = palette.accent;
  ctx.fillText('Run', wordmarkX + exactW, 100);

  // Right-side Date + Streak Badge
  ctx.font = '500 25px "Plus Jakarta Sans", sans-serif';
  const dateWidth = ctx.measureText(dateLabel).width;
  const dateX = width - marginX - dateWidth;
  ctx.fillStyle = palette.inkSecondary;
  ctx.fillText(dateLabel, dateX, 98);

  const badgeText = currentStreak > 0 ? `${currentStreak}d Streak` : 'Verified GPS';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = badgeTextW + 28;
  const badgeH = 38;
  const badgeX = dateX - badgeW - 18;
  const badgeY = 70;

  if (badgeX > wordmarkX + exactW + 96) {
    traceRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 10);
    ctx.fillStyle = currentStreak > 0 ? palette.streakFill : palette.pillFill;
    ctx.fill();
    ctx.strokeStyle = currentStreak > 0 ? palette.streakBorder : palette.pillBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = currentStreak > 0 ? palette.streakText : palette.pillText;
    ctx.fillText(badgeText, badgeX + 14, badgeY + 26);
  }

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = '600 35px "Plus Jakarta Sans", sans-serif';
  const safeTitle = fitTextWithEllipsis(ctx, run.title, width - marginX * 2);
  ctx.fillText(safeTitle, marginX, 166);
}

function getSummarySplits(run: RunRecord): {
  modeLabel: string;
  items: Array<{ label: string; pace: string }>;
  totalCount: number;
  bestPace: number | null;
} {
  const full1k = run.splits.filter((s) => !s.isPartial);
  const useHalfKm = full1k.length === 0;
  const source: SplitRecord[] = useHalfKm ? getRunHalfKmSplits(run) : run.splits;
  const modeLabel = useHalfKm ? '500M SPLITS' : '1 KM SPLITS';

  const items = source.slice(0, 4).map((split) => ({
    label: useHalfKm
      ? formatHalfKmMarkLabel(split)
      : split.isPartial && split.partialDistanceKm
      ? `+${split.partialDistanceKm.toFixed(2)}k`
      : `Km ${split.kmIndex}`,
    pace: `${formatPace(split.paceSecPerKm)} /km`,
  }));

  const fullOnly = source.filter((s) => !s.isPartial);
  const bestPool = fullOnly.length > 0 ? fullOnly : source;
  const bestPace =
    bestPool.length > 0 ? Math.min(...bestPool.map((s) => s.paceSecPerKm)) : null;

  return {
    modeLabel,
    items,
    totalCount: source.length,
    bestPace,
  };
}

function drawSplitsPanel(
  ctx: CanvasRenderingContext2D,
  run: RunRecord,
  box: { x: number; y: number; w: number; h: number },
  palette: CanvasPalette
): void {
  traceRoundedRect(ctx, box.x, box.y, box.w, box.h, 20);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const summary = getSummarySplits(run);
  const padX = 24;
  const headerY = box.y + 34;

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(summary.modeLabel, box.x + padX, headerY);

  if (summary.bestPace !== null) {
    const rightMeta =
      summary.totalCount > 4
        ? `Top 4 of ${summary.totalCount} · Best ${formatPace(summary.bestPace)} /km`
        : `Best ${formatPace(summary.bestPace)} /km`;
    ctx.font = '600 19px "JetBrains Mono", monospace';
    ctx.fillStyle = palette.accent;
    const rw = ctx.measureText(rightMeta).width;
    ctx.fillText(rightMeta, box.x + box.w - padX - rw, headerY);
  }

  if (summary.items.length === 0) {
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      'Runs over 0.05 km record live 500m & 1 km split telemetry here.',
      box.x + padX,
      box.y + 82
    );
    return;
  }

  const gap = 14;
  const innerW = box.w - padX * 2;
  const cols = Math.max(2, summary.items.length);
  const cellW = (innerW - gap * (cols - 1)) / cols;
  const cellY = box.y + 48;
  const cellH = box.h - 62;

  summary.items.forEach((item, idx) => {
    const cx = box.x + padX + idx * (cellW + gap);
    traceRoundedRect(ctx, cx, cellY, cellW, cellH, 12);
    ctx.fillStyle = palette.pillFill;
    ctx.fill();
    ctx.strokeStyle = palette.pillBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      fitTextWithEllipsis(ctx, item.label, cellW - 24),
      cx + 12,
      cellY + 26
    );

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = '700 25px "JetBrains Mono", monospace';
    ctx.fillText(
      fitTextWithEllipsis(ctx, item.pace, cellW - 24),
      cx + 12,
      cellY + 56
    );
  });
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: CanvasPalette
): void {
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('1D Kalman Filtered GPS · ExactRun', 72, height - 40);

  const site = 'exactrun-pwa.vercel.app';
  const sw = ctx.measureText(site).width;
  ctx.fillText(site, width - 72 - sw, height - 40);
}

function renderClassicClean(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  format: ShareCardFormat,
  run: RunRecord,
  calories: number,
  currentStreak: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  const isStory = format === 'story';
  const splitsH = isStory ? 136 : 122;
  const splitsY = height - 76 - splitsH;

  const routeBox = {
    x: 78,
    y: 204,
    w: width - 156,
    h: isStory ? 840 : 344,
    pad: isStory ? 56 : 42,
  };
  const routeBottom = routeBox.y + routeBox.h;

  drawCartographicBackdrop(ctx, width, height, palette, routeBox.y + routeBox.h / 2);

  const topScrim = ctx.createLinearGradient(0, 0, 0, 240);
  topScrim.addColorStop(0, palette.scrimTopStart);
  topScrim.addColorStop(0.65, palette.scrimTopMid);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, 240);

  const bottomScrimStart = routeBottom - 60;
  const bottomScrim = ctx.createLinearGradient(0, bottomScrimStart, 0, height);
  bottomScrim.addColorStop(0, palette.scrimBottomStart);
  bottomScrim.addColorStop(0.24, palette.scrimBottomMid);
  bottomScrim.addColorStop(0.55, palette.scrimBottomEnd);
  bottomScrim.addColorStop(1, palette.scrimBottomEnd);
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, bottomScrimStart, width, height - bottomScrimStart);

  drawRouteInBox(ctx, run.route, routeBox, palette);
  drawHeaderBlock(ctx, width, run, currentStreak, palette, logoImage);

  const divY = routeBottom + (isStory ? 44 : 24);
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, divY);
  ctx.lineTo(width - 72, divY);
  ctx.stroke();

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Exact Distance', 72, divY + (isStory ? 54 : 40));

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = isStory
    ? '700 146px "Barlow Condensed", sans-serif'
    : '700 112px "Barlow Condensed", sans-serif';
  const distStr = run.distanceKm.toFixed(3);
  const distBaseline = divY + (isStory ? 182 : 138);
  ctx.fillText(distStr, 72, distBaseline);
  const distW = ctx.measureText(distStr).width;

  ctx.fillStyle = palette.accent;
  ctx.font = isStory
    ? '700 50px "Plus Jakarta Sans", sans-serif'
    : '700 42px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('km', 88 + distW, distBaseline);

  const statsY = divY + (isStory ? 276 : 196);
  const cols = [
    { label: 'Duration', value: formatDuration(run.durationSec) },
    { label: 'Avg Pace', value: `${formatPace(run.avgPaceSecPerKm)} /km` },
    { label: 'Calories', value: `${calories} kcal` },
  ];
  cols.forEach((col, i) => {
    const cx = 72 + i * 324;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(col.label, cx, statsY);

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = isStory
      ? '700 46px "JetBrains Mono", monospace'
      : '700 40px "JetBrains Mono", monospace';
    ctx.fillText(fitTextWithEllipsis(ctx, col.value, 300), cx, statsY + (isStory ? 60 : 52));
  });

  drawSplitsPanel(ctx, run, { x: 72, y: splitsY, w: width - 144, h: splitsH }, palette);
  drawFooter(ctx, width, height, palette);
}

function renderCompactStrip(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  format: ShareCardFormat,
  run: RunRecord,
  calories: number,
  currentStreak: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  const isStory = format === 'story';
  const splitsH = isStory ? 136 : 122;
  const splitsY = height - 76 - splitsH;

  drawCartographicBackdrop(ctx, width, height, palette, height * 0.44);

  const topScrim = ctx.createLinearGradient(0, 0, 0, 220);
  topScrim.addColorStop(0, palette.scrimTopStart);
  topScrim.addColorStop(0.75, palette.scrimTopMid);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, 220);

  drawHeaderBlock(ctx, width, run, currentStreak, palette, logoImage);

  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 198);
  ctx.lineTo(width - 72, 198);
  ctx.stroke();

  const stripH = isStory ? 226 : 174;
  const stripY = splitsY - 22 - stripH;
  const frame = {
    x: 72,
    y: 222,
    w: width - 144,
    h: stripY - 22 - 222,
  };

  ctx.save();
  traceRoundedRect(ctx, frame.x, frame.y, frame.w, frame.h, 28);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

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
    { x: frame.x, y: frame.y, w: frame.w, h: frame.h, pad: isStory ? 64 : 46 },
    palette
  );
  ctx.restore();

  const strip = { x: 72, y: stripY, w: width - 144, h: stripH };
  traceRoundedRect(ctx, strip.x, strip.y, strip.w, strip.h, 24);
  ctx.fillStyle = palette.panelFill;
  ctx.fill();
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const metrics = [
    { label: 'Distance', value: run.distanceKm.toFixed(2), unit: 'km', accent: true },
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
      ctx.moveTo(colX, strip.y + 30);
      ctx.lineTo(colX, strip.y + strip.h - 30);
      ctx.stroke();
    }

    const padLeft = colX + 24;
    const maxCellW = colW - 36;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(m.label, padLeft, strip.y + (isStory ? 62 : 48));

    ctx.fillStyle = m.accent ? palette.accent : palette.inkPrimary;
    ctx.font = isStory
      ? '700 42px "JetBrains Mono", monospace'
      : '700 36px "JetBrains Mono", monospace';
    ctx.fillText(
      fitTextWithEllipsis(ctx, m.value, maxCellW),
      padLeft,
      strip.y + (isStory ? 124 : 102)
    );

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 19px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(m.unit, padLeft, strip.y + (isStory ? 168 : 140));
  });

  drawSplitsPanel(ctx, run, { x: 72, y: splitsY, w: width - 144, h: splitsH }, palette);
  drawFooter(ctx, width, height, palette);
}

function renderHeroStat(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  format: ShareCardFormat,
  run: RunRecord,
  calories: number,
  currentStreak: number,
  palette: CanvasPalette,
  logoImage: HTMLImageElement | null
): void {
  const isStory = format === 'story';
  const splitsH = isStory ? 136 : 122;
  const splitsY = height - 76 - splitsH;

  drawCartographicBackdrop(ctx, width, height, palette, height * 0.56);

  const heroEnd = isStory ? 460 : 390;
  const topScrim = ctx.createLinearGradient(0, 0, 0, heroEnd);
  topScrim.addColorStop(0, palette.scrimBottomEnd);
  topScrim.addColorStop(0.75, palette.scrimTopStart);
  topScrim.addColorStop(1, palette.scrimTopEnd);
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, heroEnd);

  const bottomScrimY = splitsY - 220;
  const bottomScrim = ctx.createLinearGradient(0, bottomScrimY, 0, height);
  bottomScrim.addColorStop(0, palette.scrimBottomStart);
  bottomScrim.addColorStop(0.32, palette.scrimBottomMid);
  bottomScrim.addColorStop(1, palette.scrimBottomEnd);
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, bottomScrimY, width, height - bottomScrimY);

  drawHeaderBlock(ctx, width, run, currentStreak, palette, logoImage);

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Exact Distance', 72, isStory ? 248 : 224);

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = isStory
    ? '700 184px "Barlow Condensed", sans-serif'
    : '700 138px "Barlow Condensed", sans-serif';
  const distStr = run.distanceKm.toFixed(3);
  const heroDistY = isStory ? 412 : 344;
  ctx.fillText(distStr, 70, heroDistY);
  const distW = ctx.measureText(distStr).width;

  ctx.fillStyle = palette.accent;
  ctx.font = isStory
    ? '700 54px "Plus Jakarta Sans", sans-serif'
    : '700 46px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('km', 88 + distW, heroDistY);

  const topRuleY = isStory ? 454 : 374;
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, topRuleY);
  ctx.lineTo(width - 72, topRuleY);
  ctx.stroke();

  const statsStripH = isStory ? 132 : 114;
  const statsDivY = splitsY - 22 - statsStripH;
  const routeFrame = {
    x: 72,
    y: topRuleY + 22,
    w: width - 144,
    h: statsDivY - 22 - (topRuleY + 22),
  };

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
      pad: isStory ? 56 : 38,
    },
    palette
  );
  ctx.restore();

  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, statsDivY);
  ctx.lineTo(width - 72, statsDivY);
  ctx.stroke();

  const statsY = statsDivY + (isStory ? 44 : 38);
  const cols = [
    { label: 'Avg Pace', value: `${formatPace(run.avgPaceSecPerKm)} /km` },
    { label: 'Duration', value: formatDuration(run.durationSec) },
    { label: 'Calories', value: `${calories} kcal` },
  ];
  cols.forEach((col, i) => {
    const cx = 72 + i * 324;
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(col.label, cx, statsY);

    ctx.fillStyle = palette.inkPrimary;
    ctx.font = isStory
      ? '700 46px "JetBrains Mono", monospace'
      : '700 40px "JetBrains Mono", monospace';
    ctx.fillText(fitTextWithEllipsis(ctx, col.value, 300), cx, statsY + (isStory ? 58 : 50));
  });

  drawSplitsPanel(ctx, run, { x: 72, y: splitsY, w: width - 144, h: splitsH }, palette);
  drawFooter(ctx, width, height, palette);
}

function renderShareCardCanvas(
  canvas: HTMLCanvasElement,
  run: RunRecord,
  calories: number,
  currentStreak: number,
  variant: ShareCardVariant,
  format: ShareCardFormat,
  theme: AppTheme,
  logoImage: HTMLImageElement | null
): void {
  const dims = FORMAT_DIMENSIONS[format];
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = getPalette(theme);

  if (variant === 'compact') {
    renderCompactStrip(
      ctx,
      dims.width,
      dims.height,
      format,
      run,
      calories,
      currentStreak,
      palette,
      logoImage
    );
  } else if (variant === 'hero') {
    renderHeroStat(
      ctx,
      dims.width,
      dims.height,
      format,
      run,
      calories,
      currentStreak,
      palette,
      logoImage
    );
  } else {
    renderClassicClean(
      ctx,
      dims.width,
      dims.height,
      format,
      run,
      calories,
      currentStreak,
      palette,
      logoImage
    );
  }
}

export function ShareCardModal({
  run,
  calories,
  currentStreak = 0,
  theme,
  onClose,
}: ShareCardModalProps) {
  const [variant, setVariant] = useState<ShareCardVariant>('classic');
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dims = FORMAT_DIMENSIONS[format];

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = theme === 'dark' ? '/brand-mark-dark.png' : '/brand-mark-light.png';
    if (img.complete && img.naturalWidth > 0) {
      setLogoImage(img);
    } else {
      img.onload = () => {
        if (active) setLogoImage(img);
      };
      img.onerror = () => {
        if (active) setLogoImage(null);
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

    renderShareCardCanvas(
      canvas,
      run,
      calories,
      currentStreak,
      variant,
      format,
      theme,
      logoImage
    );

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled && canvasRef.current) {
          renderShareCardCanvas(
            canvasRef.current,
            run,
            calories,
            currentStreak,
            variant,
            format,
            theme,
            logoImage
          );
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [run, calories, currentStreak, variant, format, theme, logoImage]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    const dateTag = run.dateIso.slice(0, 10);
    link.download = `exactrun-${format}-${variant}-${dateTag}.png`;
    link.href = dataUrl;
    link.click();
    setShareNote(`Card PNG (${dims.label}) downloaded.`);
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
        `exactrun-${format}-${variant}-${run.dateIso.slice(0, 10)}.png`,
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

        <div className="space-y-3.5 overflow-y-auto overscroll-contain bg-[#FFFFFF] p-5 dark:bg-[#0F172A]">
          {/* Export Aspect Ratio Selector: 9:16 Story & 1:1 Square */}
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
            role="group"
            aria-label="Share Card Format"
          >
            {(['story', 'square'] as ShareCardFormat[]).map((fmt) => {
              const selected = format === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    setFormat(fmt);
                    setShareNote(null);
                  }}
                  aria-pressed={selected}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-slate-900 text-white shadow-2xs dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {FORMAT_DIMENSIONS[fmt].label}
                </button>
              );
            })}
          </div>

          {/* 3 Distinct Card Style Selector */}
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
                  className={`min-h-[34px] rounded-lg px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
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

          {/* High-Resolution HTML5 Canvas Preview */}
          <div className="flex items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
            <canvas
              ref={canvasRef}
              width={dims.width}
              height={dims.height}
              aria-label={`${run.title} ${dims.label} ${variant} share card canvas preview`}
              className={`block w-auto max-w-full rounded-lg shadow-xs ${
                format === 'story'
                  ? 'aspect-[9/16] max-h-[46vh]'
                  : 'aspect-square max-h-[44vh]'
              }`}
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
