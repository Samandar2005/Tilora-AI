import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { renderViralStoryCard } from '../lib/storyCanvas.ts';
import type { AccentAnalysisResult, PhoneticRule, UiLang } from '../types.ts';

interface ViralStoryCardProps {
  result: AccentAnalysisResult;
  rules: PhoneticRule[];
  uiLang: UiLang;
  onClose: () => void;
}

export function ViralStoryCard({ result, rules, uiLang, onClose }: ViralStoryCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const t = TRANSLATIONS[uiLang];
  const pct = Math.round(result.intelligibility_pct);
  const caption = t.storySubline(pct);

  useEffect(() => {
    if (canvasRef.current) {
      renderViralStoryCard(canvasRef.current, { result, rules, uiLang });
    }
  }, [result, rules, uiLang]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `tilora-accent-${pct}pct.png`;
    link.href = dataUrl;
    link.click();
  };

  const handleShareTelegram = async () => {
    const canvas = canvasRef.current;
    if (canvas && navigator.share && navigator.canShare) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (blob) {
        const file = new File([blob], `tilora-accent-${pct}pct.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'Tilora AI',
            text: caption,
          });
          return;
        }
      }
    }

    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(
      'https://t.me/tiloraAi_bot',
    )}&text=${encodeURIComponent(caption)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(caption);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div className="modal-head">
          <h3>9:16 Stories</h3>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t.closeBtn}
          </button>
        </div>

        <div className="story-preview-wrap">
          <canvas ref={canvasRef} className="story-canvas-preview" />
        </div>

        <div className="story-actions">
          <button type="button" className="btn-primary" onClick={handleShareTelegram}>
            {t.storyShareTg}
          </button>
          <button type="button" className="btn-teal" onClick={handleDownloadPng}>
            {t.storyDownload}
          </button>
          <button type="button" className="btn-secondary" onClick={handleCopy}>
            {copied ? t.copiedOk : t.storyCopyCaption}
          </button>
        </div>
      </div>
    </div>
  );
}
