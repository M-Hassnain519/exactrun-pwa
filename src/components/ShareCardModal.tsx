import { useEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import { AppTheme } from '../utils/theme';
import { Button, Dialog, SegmentedControl } from './ui';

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

// Always renders the signature crisp light ExactRun editorial share card
// (white/very-light surface, dark navy #0B1829 ink, brand green #08AC78 / #059669 accents).
const CARD_PALETTE = {
  bgCenter: '#FFFFFF',
  bgMid: '#F8FBFA',
  bgEdge: '#EFF5F2',
  gridFine: 'rgba(11, 24, 41, 0.05)',
  gridMajor: 'rgba(11, 24, 41, 0.085)',
  arterial: 'rgba(100, 116, 139, 0.16)',
  arterialMinor: 'rgba(148, 163, 184, 0.14)',
  contour: 'rgba(8, 172, 120, 0.10)',
  mapFrameBorder: 'rgba(11, 24, 41, 0.08)',
  divider: '#DCE7E2',
  navy: '#0B1829',
  muted: '#5B6B7C',
  green: '#059669',
  brandGreen: '#08AC78',
  routeGlow: 'rgba(8, 172, 120, 0.24)',
  routeOuterHalo: 'rgba(5, 150, 105, 0.11)',
  startFill: '#FFFFFF',
  startStroke: '#0B1829',
  endFill: '#08AC78',
  endStroke: '#FFFFFF',
} as const;

function sanitizeRoute(route: RunRecord['route']): Array<[number, number]> {
  if (!Array.isArray(route)) return [];
  const valid: Array<[number, number]> = [];
  for (const pt of route) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      Math.abs(pt[0]) <= 90 &&
      Math.abs(pt[1]) <= 180
    ) {
      valid.push([pt[0], pt[1]]);
    }
  }
  return valid;
}

function formatSafeDate(dateIso: string): string {
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatSafeDistance(distanceKm: number): string {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return '0.000';
  }
  return distanceKm.toFixed(3);
}

function formatSafeCalories(calories: number): string {
  if (typeof calories !== 'number' || !Number.isFinite(calories) || calories < 0) {
    return '-- kcal';
  }
  return `${Math.round(calories)} kcal`;
}

function formatSafeDuration(run: RunRecord): string {
  const sec = run.movingDurationSec ?? run.durationSec;
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '--:--';
  return formatDuration(sec);
}

function formatSafePace(avgPaceSecPerKm: number | null): string {
  if (
    avgPaceSecPerKm === null ||
    !Number.isFinite(avgPaceSecPerKm) ||
    avgPaceSecPerKm <= 0
  ) {
    return '--:-- /km';
  }
  return `${formatPace(avgPaceSecPerKm)} /km`;
}

function getSafeFileDateTag(dateIso: string): string {
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) return 'run';
  return parsed.toISOString().slice(0, 10);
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const normalized = (text || 'Run').trim().replace(/\s+/g, ' ');
  if (!normalized) return ['Run'];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (!current) {
      if (lines.length === maxLines - 1) {
        lines.push(fitTextWithEllipsis(ctx, word, maxWidth));
        return lines;
      }
      lines.push(fitTextWithEllipsis(ctx, word, maxWidth));
    } else {
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i)].join(' ');
        lines.push(fitTextWithEllipsis(ctx, rest, maxWidth));
        return lines;
      }
      lines.push(current);
      current = word;
    }
  }

  if (current) {
    if (lines.length >= maxLines) {
      lines[maxLines - 1] = fitTextWithEllipsis(
        ctx,
        `${lines[maxLines - 1]} ${current}`,
        maxWidth
      );
    } else {
      lines.push(fitTextWithEllipsis(ctx, current, maxWidth));
    }
  }

  return lines.length > 0 ? lines : [fitTextWithEllipsis(ctx, normalized, maxWidth)];
}

function drawFallbackVectorMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  traceRoundedRect(ctx, x, y, size, size, size * 0.24);
  ctx.fillStyle = CARD_PALETTE.brandGreen;
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(3, size * 0.085);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.22, y + size * 0.68);
  ctx.lineTo(x + size * 0.44, y + size * 0.36);
  ctx.lineTo(x + size * 0.59, y + size * 0.55);
  ctx.lineTo(x + size * 0.78, y + size * 0.27);
  ctx.stroke();
  ctx.restore();
}

function drawSmoothPolyline(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2;
    const midY = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
}

function drawCartographicCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  contourCenterY: number
): void {
  const grad = ctx.createRadialGradient(
    width / 2,
    contourCenterY,
    60,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.78
  );
  grad.addColorStop(0, CARD_PALETTE.bgCenter);
  grad.addColorStop(0.55, CARD_PALETTE.bgMid);
  grad.addColorStop(1, CARD_PALETTE.bgEdge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Fine subtle map grid across the entire card
  const step = 64;
  ctx.lineWidth = 1;
  for (let x = step; x < width; x += step) {
    ctx.strokeStyle =
      x % (step * 4) === 0 ? CARD_PALETTE.gridMajor : CARD_PALETTE.gridFine;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.strokeStyle =
      y % (step * 4) === 0 ? CARD_PALETTE.gridMajor : CARD_PALETTE.gridFine;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Geographical guide lines (soft arterial lines reminiscent of minimalist route posters)
  ctx.save();
  ctx.strokeStyle = CARD_PALETTE.arterial;
  ctx.lineWidth = 2.2;
  const majorLines: Array<[number, number, number, number]> = [
    [0, height * 0.19, width, height * 0.26],
    [0, height * 0.35, width, height * 0.29],
    [0, height * 0.51, width, height * 0.57],
    [0, height * 0.66, width, height * 0.61],
    [width * 0.16, 0, width * 0.24, height],
    [width * 0.41, 0, width * 0.36, height],
    [width * 0.67, 0, width * 0.72, height],
    [width * 0.87, 0, width * 0.81, height],
  ];
  for (const [x1, y1, x2, y2] of majorLines) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  ctx.strokeStyle = CARD_PALETTE.arterialMinor;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([8, 10]);
  ctx.beginPath();
  ctx.moveTo(0, height * 0.43);
  ctx.lineTo(width, height * 0.39);
  ctx.moveTo(width * 0.54, 0);
  ctx.lineTo(width * 0.59, height);
  ctx.stroke();
  ctx.setLineDash([]);

  // Soft topographic contour ellipses centered around the route area
  ctx.strokeStyle = CARD_PALETTE.contour;
  ctx.lineWidth = 1.6;
  const baseRadius = Math.min(width, height) * 0.17;
  for (const mult of [1, 1.62, 2.28]) {
    ctx.beginPath();
    ctx.ellipse(
      width / 2,
      contourCenterY,
      baseRadius * mult * 1.22,
      baseRadius * mult * 0.86,
      -0.18,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }
  ctx.restore();
}

function drawRouteInBox(
  ctx: CanvasRenderingContext2D,
  route: Array<[number, number]>,
  box: { x: number; y: number; w: number; h: number; pad: number },
  isStory: boolean
): void {
  if (route.length < 2) {
    // Graceful empty state without inventing or fabricating any GPS route
    ctx.save();
    traceRoundedRect(
      ctx,
      box.x + 12,
      box.y + 12,
      box.w - 24,
      box.h - 24,
      28
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(11, 24, 41, 0.14)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.stroke();
    ctx.setLineDash([]);

    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2 - 22;

    // Minimalist map-pin glyph
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 20, Math.PI, 0, false);
    ctx.quadraticCurveTo(cx + 20, cy + 12, cx, cy + 32);
    ctx.quadraticCurveTo(cx - 20, cy + 12, cx - 20, cy - 10);
    ctx.closePath();
    ctx.strokeStyle = CARD_PALETTE.brandGreen;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy - 10, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = CARD_PALETTE.brandGreen;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = CARD_PALETTE.navy;
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('No GPS route recorded', cx, cy + 78);

    ctx.fillStyle = CARD_PALETTE.muted;
    ctx.font = '500 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Run summary metrics are still verified below.', cx, cy + 114);
    ctx.textAlign = 'left';
    ctx.restore();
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

  const innerW = Math.max(100, box.w - box.pad * 2);
  const innerH = Math.max(100, box.h - box.pad * 2);
  const midLat = (minLat + maxLat) / 2;
  const lngScale = Math.cos((midLat * Math.PI) / 180) || 1;
  const spanLng = Math.max(0.00035, (maxLng - minLng) * lngScale);
  const spanLat = Math.max(0.00035, maxLat - minLat);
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

  // Soft wide ambient halo
  ctx.strokeStyle = CARD_PALETTE.routeOuterHalo;
  ctx.lineWidth = isStory ? 34 : 28;
  drawSmoothPolyline(ctx, projected);
  ctx.stroke();

  // Crisp glowing trail under main line
  ctx.strokeStyle = CARD_PALETTE.routeGlow;
  ctx.lineWidth = isStory ? 20 : 17;
  drawSmoothPolyline(ctx, projected);
  ctx.stroke();

  // Thick, smooth green GPS route stroke
  ctx.strokeStyle = CARD_PALETTE.green;
  ctx.lineWidth = isStory ? 11 : 9.5;
  drawSmoothPolyline(ctx, projected);
  ctx.stroke();
  ctx.restore();

  const [sx, sy] = projected[0];
  const [ex, ey] = projected[projected.length - 1];
  const startRadius = isStory ? 11 : 9.5;
  const endRadius = isStory ? 13.5 : 11.5;

  // Start marker (white core, dark navy ring)
  ctx.save();
  ctx.shadowColor = 'rgba(11, 24, 41, 0.22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = CARD_PALETTE.startFill;
  ctx.strokeStyle = CARD_PALETTE.startStroke;
  ctx.lineWidth = isStory ? 5.5 : 4.5;
  ctx.beginPath();
  ctx.arc(sx, sy, startRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // End marker (brand green core, crisp white ring)
  ctx.save();
  ctx.shadowColor = 'rgba(5, 150, 105, 0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = CARD_PALETTE.endFill;
  ctx.strokeStyle = CARD_PALETTE.endStroke;
  ctx.lineWidth = isStory ? 5.5 : 4.5;
  ctx.beginPath();
  ctx.arc(ex, ey, endRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function renderShareCardCanvas(
  canvas: HTMLCanvasElement,
  run: RunRecord,
  calories: number,
  format: ShareCardFormat,
  logoImage: HTMLImageElement | null
): void {
  const dims = FORMAT_DIMENSIONS[format];
  const { width, height } = dims;
  const isStory = format === 'story';

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const marginX = isStory ? 72 : 64;
  const contentW = width - marginX * 2;
  const safeRoute = sanitizeRoute(run.route);

  // Key vertical anchors
  const divBelowRouteY = isStory ? 1272 : 624;
  const footerRuleY = isStory ? 1808 : 988;
  const footerTextY = isStory ? 1862 : 1036;

  // Measure title lines first so the map frame automatically uses all remaining hero space
  ctx.font = isStory
    ? '600 40px "Plus Jakarta Sans", system-ui, sans-serif'
    : '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapTextLines(ctx, run.title, contentW, 2);
  const titleStartY = isStory ? 196 : 150;
  const titleLineHeight = isStory ? 50 : 42;
  const titleBottomY = titleStartY + (titleLines.length - 1) * titleLineHeight;

  const routeBoxTop = titleBottomY + (isStory ? 44 : 26);
  const routeBoxBottom = divBelowRouteY - (isStory ? 34 : 22);
  const routeBox = {
    x: marginX,
    y: routeBoxTop,
    w: contentW,
    h: Math.max(200, routeBoxBottom - routeBoxTop),
    pad: isStory ? 62 : 44,
  };

  // 1. Subtle white/very-light cartographic background
  drawCartographicCanvas(ctx, width, height, routeBox.y + routeBox.h / 2);

  // Soft top scrim for clean header legibility
  const topScrimH = routeBoxTop + 28;
  const topScrim = ctx.createLinearGradient(0, 0, 0, topScrimH);
  topScrim.addColorStop(0, '#FFFFFF');
  topScrim.addColorStop(0.76, 'rgba(255, 255, 255, 0.96)');
  topScrim.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, topScrimH);

  // Soft bottom scrim for crisp white distance & metrics foundation
  const bottomScrimStart = divBelowRouteY - 64;
  const bottomScrim = ctx.createLinearGradient(0, bottomScrimStart, 0, height);
  bottomScrim.addColorStop(0, 'rgba(255, 255, 255, 0)');
  bottomScrim.addColorStop(0.14, 'rgba(255, 255, 255, 0.96)');
  bottomScrim.addColorStop(0.28, '#FFFFFF');
  bottomScrim.addColorStop(1, '#FFFFFF');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, bottomScrimStart, width, height - bottomScrimStart);

  // 2. Subtle card perimeter border for clean contrast when shared on white feeds
  ctx.strokeStyle = CARD_PALETTE.mapFrameBorder;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // 3. Prominent GPS Route Map (main hero visual)
  drawRouteInBox(ctx, safeRoute, routeBox, isStory);

  // 4. Top Header: ExactRun Logo (left) & Run Date (right)
  const logoH = isStory ? 50 : 44;
  const logoY = isStory ? 68 : 48;
  let wordmarkX = marginX;

  if (logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
    const logoW = (logoImage.naturalWidth / logoImage.naturalHeight) * logoH;
    ctx.drawImage(logoImage, marginX, logoY, logoW, logoH);
    wordmarkX = marginX + logoW + 14;
  } else {
    drawFallbackVectorMark(ctx, marginX, logoY, logoH);
    wordmarkX = marginX + logoH + 14;
  }

  const wordmarkFontSize = isStory ? 52 : 44;
  const wordmarkBaseline = logoY + logoH - (isStory ? 6 : 5);
  ctx.font = `700 ${wordmarkFontSize}px "Barlow Condensed", system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CARD_PALETTE.navy;
  ctx.fillText('Exact', wordmarkX, wordmarkBaseline);
  const exactW = ctx.measureText('Exact').width;
  ctx.fillStyle = CARD_PALETTE.brandGreen;
  ctx.fillText('Run', wordmarkX + exactW, wordmarkBaseline);

  const dateLabel = formatSafeDate(run.dateIso);
  ctx.font = isStory
    ? '500 28px "Plus Jakarta Sans", system-ui, sans-serif'
    : '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = CARD_PALETTE.muted;
  const dateW = ctx.measureText(dateLabel).width;
  ctx.fillText(dateLabel, width - marginX - dateW, wordmarkBaseline - 2);

  // 5. Run Title below header
  ctx.fillStyle = CARD_PALETTE.navy;
  ctx.font = isStory
    ? '600 40px "Plus Jakarta Sans", system-ui, sans-serif'
    : '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, marginX, titleStartY + idx * titleLineHeight);
  });

  // 6. Divider below GPS route map
  ctx.strokeStyle = CARD_PALETTE.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(marginX, divBelowRouteY);
  ctx.lineTo(width - marginX, divBelowRouteY);
  ctx.stroke();

  // 7. Exact Distance — Large, bold tabular hero value + green "km" unit
  const distLabelY = divBelowRouteY + (isStory ? 66 : 48);
  ctx.fillStyle = CARD_PALETTE.muted;
  ctx.font = isStory
    ? '600 28px "Plus Jakarta Sans", system-ui, sans-serif'
    : '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Exact Distance', marginX, distLabelY);

  const distValue = formatSafeDistance(run.distanceKm);
  const distFontSize = isStory ? 196 : 138;
  const distBaseline = divBelowRouteY + (isStory ? 242 : 172);
  ctx.fillStyle = CARD_PALETTE.navy;
  ctx.font = `700 ${distFontSize}px "Barlow Condensed", system-ui, sans-serif`;
  ctx.fillText(distValue, marginX - 3, distBaseline);
  const distW = ctx.measureText(distValue).width;

  ctx.fillStyle = CARD_PALETTE.brandGreen;
  ctx.font = isStory
    ? '700 60px "Plus Jakarta Sans", system-ui, sans-serif'
    : '700 46px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('km', marginX + distW + 14, distBaseline);

  // 8. Clean 3-column metrics strip: Duration | Avg Pace | Calories
  const statsLabelY = divBelowRouteY + (isStory ? 364 : 254);
  const statsValueY = statsLabelY + (isStory ? 66 : 52);
  const colW = contentW / 3;

  const metrics = [
    { label: 'Duration', value: formatSafeDuration(run) },
    { label: 'Avg Pace', value: formatSafePace(run.avgPaceSecPerKm) },
    { label: 'Calories', value: formatSafeCalories(calories) },
  ];

  metrics.forEach((metric, idx) => {
    const colX = marginX + idx * colW;
    ctx.fillStyle = CARD_PALETTE.muted;
    ctx.font = isStory
      ? '500 26px "Plus Jakarta Sans", system-ui, sans-serif'
      : '500 23px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(metric.label, colX, statsLabelY);

    ctx.fillStyle = CARD_PALETTE.navy;
    ctx.font = isStory
      ? '700 48px "JetBrains Mono", ui-monospace, monospace'
      : '700 39px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(
      fitTextWithEllipsis(ctx, metric.value, colW - 18),
      colX,
      statsValueY
    );
  });

  // 9. Footer branding
  ctx.strokeStyle = CARD_PALETTE.divider;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, footerRuleY);
  ctx.lineTo(width - marginX, footerRuleY);
  ctx.stroke();

  ctx.fillStyle = CARD_PALETTE.muted;
  ctx.font = isStory
    ? '500 23px "Plus Jakarta Sans", system-ui, sans-serif'
    : '500 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('1D Kalman Filtered GPS · ExactRun', marginX, footerTextY);

  const site = 'exactrun-pwa.vercel.app';
  const siteW = ctx.measureText(site).width;
  ctx.fillText(site, width - marginX - siteW, footerTextY);
}

export function ShareCardModal({
  run,
  calories,
  onClose,
}: ShareCardModalProps) {
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dims = FORMAT_DIMENSIONS[format];

  // Always load the light-surface brand mark to match the white/very-light share card
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = '/brand-mark-light.png';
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
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    renderShareCardCanvas(canvas, run, calories, format, logoImage);

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled && canvasRef.current) {
          renderShareCardCanvas(canvasRef.current, run, calories, format, logoImage);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [run, calories, format, logoImage]);

  const ensureFreshCanvas = async (): Promise<HTMLCanvasElement | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Proceed with fallback system fonts if font promise rejects
      }
    }
    renderShareCardCanvas(canvas, run, calories, format, logoImage);
    return canvas;
  };

  const handleDownload = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const canvas = await ensureFreshCanvas();
      if (!canvas) return;
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const dateTag = getSafeFileDateTag(run.dateIso);
      link.download = `exactrun-${format}-${dateTag}.png`;
      link.href = dataUrl;
      link.click();
      setShareNote(`Card PNG (${dims.label}) downloaded.`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleNativeShare = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const canvas = await ensureFreshCanvas();
      if (!canvas) return;

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (!blob) {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `exactrun-${format}-${getSafeFileDateTag(run.dateIso)}.png`;
        link.href = dataUrl;
        link.click();
        setShareNote(`Card PNG (${dims.label}) downloaded.`);
        return;
      }

      const file = new File(
        [blob],
        `exactrun-${format}-${getSafeFileDateTag(run.dateIso)}.png`,
        { type: 'image/png' }
      );

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: run.title || 'ExactRun Session',
          text: `${formatSafeDistance(run.distanceKm)} km in ${formatSafeDuration(run)} (${formatSafePace(run.avgPaceSecPerKm)}) on ExactRun`,
          files: [file],
        });
        setShareNote('Share sheet opened.');
        return;
      }

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `exactrun-${format}-${getSafeFileDateTag(run.dateIso)}.png`;
      link.href = dataUrl;
      link.click();
      setShareNote(`Card PNG (${dims.label}) downloaded.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `exactrun-${format}-${getSafeFileDateTag(run.dateIso)}.png`;
        link.href = dataUrl;
        link.click();
        setShareNote(`Card PNG (${dims.label}) downloaded.`);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const formatOptions: Array<{ value: ShareCardFormat; label: string }> = [
    { value: 'story', label: FORMAT_DIMENSIONS.story.label },
    { value: 'square', label: FORMAT_DIMENSIONS.square.label },
  ];

  return (
    <Dialog
      title="Share Run Card"
      subtitle="High-resolution PNG export"
      ariaLabel="Share Run Card"
      closeLabel="Close share preview"
      maxWidth="md"
      onClose={onClose}
      bodyClassName="space-y-3.5 p-4 sm:p-5"
    >
      {/* Export Aspect Ratio Selector: 9:16 Story & 1:1 Square */}
      <SegmentedControl
        ariaLabel="Share Card Format"
        options={formatOptions}
        value={format}
        onChange={(fmt) => {
          setFormat(fmt);
          setShareNote(null);
        }}
        size="sm"
        fullWidth
      />

      {/* High-Resolution HTML5 Canvas Preview */}
      <div className="flex items-center justify-center overflow-hidden rounded-er-md border border-er-border bg-er-surface-alt p-2.5 sm:p-3">
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          aria-label={`${run.title} ${dims.label} share card preview`}
          className={`block w-auto max-w-full rounded-er-sm shadow-er-elevated ${
            format === 'story'
              ? 'aspect-[9/16] max-h-[58vh]'
              : 'aspect-square max-h-[50vh]'
          }`}
        />
      </div>

      {shareNote && (
        <p className="text-center text-xs font-medium text-er-success-fg" role="status">
          {shareNote}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="outline"
          size="md"
          disabled={isExporting}
          onClick={() => void handleDownload()}
          className="text-xs sm:text-sm"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>{isExporting ? 'Preparing…' : 'Download PNG'}</span>
        </Button>
        <Button
          variant="primary"
          size="md"
          disabled={isExporting}
          onClick={() => void handleNativeShare()}
          className="text-xs sm:text-sm"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>{isExporting ? 'Preparing…' : 'Share Card'}</span>
        </Button>
      </div>
    </Dialog>
  );
}
