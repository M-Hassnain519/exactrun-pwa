import { useEffect, useRef, useState } from 'react';
import { Award, Download, Share2 } from 'lucide-react';
import type { ShareableAchievementPayload } from '../types/community';
import { Button, Dialog, SegmentedControl } from './ui';

type ShareFormat = 'story' | 'square';

interface AchievementShareModalProps {
  payload: ShareableAchievementPayload;
  onClose: () => void;
}

const FORMAT_DIMENSIONS: Record<ShareFormat, { width: number; height: number; label: string }> = {
  story: { width: 1080, height: 1920, label: '9:16 Story' },
  square: { width: 1080, height: 1080, label: '1:1 Square' },
};

// Matches ExactRun's crisp light editorial share card palette (zero GPS/PII rendered).
const CARD_PALETTE = {
  bgTop: '#FFFFFF',
  bgMid: '#F6FBF9',
  bgEdge: '#EAF4EF',
  grid: 'rgba(11, 24, 41, 0.055)',
  accent: '#08AC78',
  accentDeep: '#059669',
  accentSoft: 'rgba(8, 172, 120, 0.12)',
  ink: '#0B1829',
  muted: '#5B6B7C',
  divider: '#D6E4DE',
} as const;

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function drawAchievementCard(
  canvas: HTMLCanvasElement,
  payload: ShareableAchievementPayload,
  format: ShareFormat
) {
  const { width, height } = FORMAT_DIMENSIONS[format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isStory = format === 'story';
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, CARD_PALETTE.bgTop);
  grad.addColorStop(0.55, CARD_PALETTE.bgMid);
  grad.addColorStop(1, CARD_PALETTE.bgEdge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid
  ctx.strokeStyle = CARD_PALETTE.grid;
  ctx.lineWidth = 1.5;
  const step = 72;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Accent corner glow
  const glow = ctx.createRadialGradient(width * 0.85, height * 0.14, 20, width * 0.85, height * 0.14, width * 0.55);
  glow.addColorStop(0, 'rgba(8, 172, 120, 0.18)');
  glow.addColorStop(1, 'rgba(8, 172, 120, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const pad = isStory ? 92 : 76;
  const innerW = width - pad * 2;

  // Brand Wordmark
  ctx.fillStyle = CARD_PALETTE.accent;
  traceRoundedRect(ctx, pad, pad, 16, 44, 6);
  ctx.fill();
  ctx.fillStyle = CARD_PALETTE.ink;
  ctx.font = '800 38px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('ExactRun', pad + 32, pad + 22);

  // Kind pill
  const tagText = payload.badgeTag.toUpperCase();
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  const tagW = Math.min(360, ctx.measureText(tagText).width + 44);
  traceRoundedRect(ctx, width - pad - tagW, pad, tagW, 46, 23);
  ctx.fillStyle = CARD_PALETTE.accentSoft;
  ctx.fill();
  ctx.fillStyle = CARD_PALETTE.accentDeep;
  ctx.textAlign = 'center';
  ctx.fillText(tagText, width - pad - tagW / 2, pad + 23);
  ctx.textAlign = 'left';

  // Emblem circle
  const emblemY = isStory ? height * 0.34 : height * 0.33;
  const emblemR = isStory ? 116 : 92;
  ctx.beginPath();
  ctx.arc(width / 2, emblemY, emblemR + 22, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 172, 120, 0.10)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(width / 2, emblemY, emblemR, 0, Math.PI * 2);
  ctx.fillStyle = CARD_PALETTE.accent;
  ctx.fill();

  // Crisp vector check/star mark inside emblem
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = isStory ? 14 : 12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(width / 2 - emblemR * 0.36, emblemY + 4);
  ctx.lineTo(width / 2 - emblemR * 0.08, emblemY + emblemR * 0.30);
  ctx.lineTo(width / 2 + emblemR * 0.38, emblemY - emblemR * 0.24);
  ctx.stroke();

  // Title & Subtitle
  ctx.textAlign = 'center';
  ctx.fillStyle = CARD_PALETTE.ink;
  ctx.font = isStory ? '800 72px Inter, system-ui, sans-serif' : '800 58px Inter, system-ui, sans-serif';
  const titleLines = wrapLines(ctx, payload.title, innerW, 2);
  let textY = emblemY + emblemR + (isStory ? 110 : 84);
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, textY);
    textY += isStory ? 84 : 68;
  }

  ctx.fillStyle = CARD_PALETTE.muted;
  ctx.font = isStory ? '500 34px Inter, system-ui, sans-serif' : '500 28px Inter, system-ui, sans-serif';
  const subLines = wrapLines(ctx, payload.subtitle, innerW * 0.88, 3);
  textY += 10;
  for (const line of subLines) {
    ctx.fillText(line, width / 2, textY);
    textY += isStory ? 46 : 38;
  }

  // Metric Panel
  const panelH = isStory ? 220 : 172;
  const panelY = isStory ? height - pad - panelH - 120 : height - pad - panelH - 86;
  traceRoundedRect(ctx, pad, panelY, innerW, panelH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = CARD_PALETTE.divider;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = CARD_PALETTE.muted;
  ctx.font = '700 24px Inter, system-ui, sans-serif';
  ctx.fillText(payload.metricLabel.toUpperCase(), width / 2, panelY + (isStory ? 66 : 52));

  ctx.fillStyle = CARD_PALETTE.accentDeep;
  ctx.font = isStory ? '800 76px Inter, system-ui, sans-serif' : '800 62px Inter, system-ui, sans-serif';
  ctx.fillText(payload.metricValue, width / 2, panelY + (isStory ? 148 : 118));

  // Footer
  ctx.fillStyle = CARD_PALETTE.muted;
  ctx.font = '600 24px Inter, system-ui, sans-serif';
  const footerText = payload.achievedDateLabel
    ? `Achieved ${payload.achievedDateLabel} · No GPS data shared`
    : 'ExactRun Community · No GPS data shared';
  ctx.fillText(footerText, width / 2, height - pad - 24);
  ctx.textAlign = 'left';
}

export function AchievementShareModal({ payload, onClose }: AchievementShareModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<ShareFormat>('square');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    drawAchievementCard(canvasRef.current, payload, format);
  }, [payload, format]);

  const getPngBlob = async (): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
  };

  const handleDownload = async () => {
    const blob = await getPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeSlug = payload.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    link.download = `exactrun-${safeSlug || 'achievement'}.png`;
    link.click();
    URL.revokeObjectURL(url);
    setFeedback('Saved PNG card.');
  };

  const handleShare = async () => {
    const blob = await getPngBlob();
    if (!blob) return;
    const file = new File([blob], 'exactrun-achievement.png', { type: 'image/png' });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      navigator.canShare?.({ files: [file] })
    ) {
      try {
        await navigator.share({
          title: payload.title,
          text: `${payload.title} — ${payload.metricValue} on ExactRun`,
          files: [file],
        });
        setFeedback('Shared successfully.');
        return;
      } catch {
        // User canceled share sheet
        return;
      }
    }
    await handleDownload();
  };

  return (
    <Dialog
      title="Share Achievement Card"
      subtitle="Generated locally — no GPS routes, email, or account IDs included."
      icon={<Award className="h-5 w-5" />}
      onClose={onClose}
      maxWidth="md"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download PNG
          </Button>
          <Button variant="primary" size="sm" onClick={handleShare}>
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share Card
          </Button>
        </>
      }
    >
      <SegmentedControl<ShareFormat>
        ariaLabel="Share card format"
        value={format}
        onChange={setFormat}
        fullWidth
        size="sm"
        options={[
          { value: 'square', label: FORMAT_DIMENSIONS.square.label },
          { value: 'story', label: FORMAT_DIMENSIONS.story.label },
        ]}
      />

      <div className="flex justify-center rounded-er-md border border-er-border bg-er-surface-alt p-3">
        <canvas
          ref={canvasRef}
          className={`w-full rounded-er-sm shadow-er-card ${
            format === 'story' ? 'max-h-[420px] max-w-[236px]' : 'max-w-[320px]'
          } h-auto`}
          aria-label={`Shareable achievement card for ${payload.title}`}
        />
      </div>

      {feedback && (
        <p className="text-center text-xs font-semibold text-er-brand-soft-fg">{feedback}</p>
      )}
    </Dialog>
  );
}
