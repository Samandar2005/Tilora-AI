import { TRANSLATIONS } from '../i18n/translations.ts';
import type { AccentAnalysisResult, PhoneticRule, UiLang } from '../types.ts';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Renders a 1080x1920 (9:16) Viral Stories Share Card using Tilora brand colors
 * (#1B365D Indigo -> #0D7377 Teal -> #FFFFFF) onto the provided canvas.
 */
export function renderViralStoryCard(
  canvas: HTMLCanvasElement,
  params: {
    result: AccentAnalysisResult;
    rules: PhoneticRule[];
    uiLang: UiLang;
  },
): void {
  const W = 1080;
  const H = 1920;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const t = TRANSLATIONS[params.uiLang];
  const pct = Math.round(params.result.intelligibility_pct);

  // 1) Deep Indigo -> Emerald Teal background gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#1B365D');
  grad.addColorStop(0.55, '#134D6B');
  grad.addColorStop(1, '#0D7377');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative glow circles
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.beginPath();
  ctx.arc(880, 320, 290, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(180, 1580, 340, 0, Math.PI * 2);
  ctx.fill();

  // 2) Top Brand Lockup (Tilora 3-wave T + Title)
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 90, 120, 96, 96, 24);
  ctx.fill();

  // Three voice bars forming "T"
  ctx.fillStyle = '#1B365D';
  drawRoundedRect(ctx, 114, 144, 48, 13, 6);
  ctx.fill();
  ctx.fillStyle = '#0D7377';
  drawRoundedRect(ctx, 131, 165, 14, 34, 7);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 54px system-ui, -apple-system, sans-serif';
  ctx.fillText('TILORA AI', 212, 178);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = '500 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(t.slogan, 212, 218);

  // 3) Main Center White Card
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  drawRoundedRect(ctx, 84, 320, W - 168, 1080, 44);
  ctx.fill();

  ctx.fillStyle = '#0D7377';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(t.storyHeadline, W / 2, 420);

  // Score Circle Ring
  const cx = W / 2;
  const cy = 665;
  const radius = 190;
  ctx.lineWidth = 28;
  ctx.strokeStyle = '#E4ECF4';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  const endAngle = -Math.PI / 2 + (Math.PI * 2 * Math.max(5, Math.min(100, pct))) / 100;
  ctx.strokeStyle = pct >= 80 ? '#137333' : pct >= 60 ? '#0D7377' : '#C5221F';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, endAngle);
  ctx.stroke();

  ctx.fillStyle = '#1B365D';
  ctx.font = '900 132px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${pct}%`, cx, cy + 36);

  ctx.fillStyle = '#4A5D78';
  ctx.font = '700 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(`CEFR: ${params.result.estimated_cefr}  •  ${params.result.accent_influence}`, cx, cy + 102);

  // Top 3 Weakest Sounds Pills
  ctx.fillStyle = '#1B365D';
  ctx.font = '700 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(t.weakSoundsTitle, cx, 965);

  const uniqueRuleIds = Array.from(
    new Set(
      params.result.words
        .filter((w) => w.color !== 'green' && w.uz_rule_id)
        .map((w) => w.uz_rule_id as number),
    ),
  ).slice(0, 3);

  const focusList =
    uniqueRuleIds.length > 0
      ? uniqueRuleIds.map((id) => params.rules.find((r) => r.id === id)).filter(Boolean)
      : params.rules.slice(0, 3);

  focusList.forEach((rule, idx) => {
    if (!rule) return;
    const py = 1015 + idx * 104;
    ctx.fillStyle = '#F2F6FA';
    drawRoundedRect(ctx, 148, py, W - 296, 82, 20);
    ctx.fill();

    ctx.fillStyle = '#0D7377';
    ctx.textAlign = 'left';
    ctx.font = '800 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(`#${rule.id} ${rule.ipa}`, 182, py + 52);

    ctx.fillStyle = '#1B365D';
    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    const label = rule.title[params.uiLang].slice(0, 34);
    ctx.fillText(label, 385, py + 52);
  });

  // 4) Bottom Viral Callout
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 38px system-ui, -apple-system, sans-serif';
  const caption = t.storySubline(pct);
  const mid = Math.ceil(caption.length / 2);
  const splitIdx = caption.lastIndexOf(' ', mid);
  const line1 = splitIdx > 0 ? caption.slice(0, splitIdx) : caption;
  const line2 = splitIdx > 0 ? caption.slice(splitIdx + 1) : '';
  ctx.fillText(line1, W / 2, 1525);
  if (line2) {
    ctx.fillText(line2, W / 2, 1585);
  }

  // Bot Pill CTA
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 270, 1665, W - 540, 96, 48);
  ctx.fill();
  ctx.fillStyle = '#1B365D';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText('@tiloraAi_bot', W / 2, 1726);
}
