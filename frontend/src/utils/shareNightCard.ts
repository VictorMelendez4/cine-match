import { PLATFORM_LABELS } from "../types";
import { GAME_MODE_META, type GameMode, type GameRevealPayload } from "../types/game";
import { copyTextWithFallback } from "./clipboard";

export interface ShareNightCardInput {
  reveal: GameRevealPayload;
  mode?: GameMode;
  nightNumber?: number;
  playerNames?: string[];
  publicUrl?: string | null;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

export function getPublicShareUrl(override?: string | null): string | null {
  const envUrl =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env.VITE_PUBLIC_URL ?? "")
      : "";
  const originUrl = typeof window !== "undefined" ? window.location.origin : "";
  const candidate = (override?.trim() || envUrl.trim() || originUrl.trim());
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())) return null;
    const trimmedPath = parsed.pathname.replace(/\/+$/, "");
    return trimmedPath ? `${parsed.origin}${trimmedPath}` : parsed.origin;
  } catch {
    return null;
  }
}

export function formatPublicDisplayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export const WON_BY_LABEL: Record<GameRevealPayload["won_by"], string> = {
  match: "¡Match unánime!",
  vote: "Ganadora por voto secreto",
  roulette: "Elegida por la ruleta",
  veto_survivor: "Sobreviviente del veto",
};

export function getWonByLabel(
  wonBy: GameRevealPayload["won_by"],
  mode: GameMode = "couple"
): string {
  if (mode === "solo") {
    if (wonBy === "match") return "¡Tu elegida de hoy!";
    if (wonBy === "roulette") return "Elegida por la ruleta";
    return "Tu elección final";
  }
  return WON_BY_LABEL[wonBy];
}

function getHeaderLabel(mode: GameMode, nightNumber?: number): string {
  const modeLabel = GAME_MODE_META[mode].label;
  if (nightNumber && nightNumber > 0) {
    return `Kinori · Noche #${nightNumber} · Modo ${modeLabel}`;
  }
  return `Kinori · Modo ${modeLabel}`;
}

export function buildShareSummaryText({
  reveal,
  mode = "couple",
  nightNumber,
  playerNames = [],
  publicUrl,
}: ShareNightCardInput): string {
  const { winner } = reveal;
  const primaryPlatform = winner.platforms_mx[0] ?? null;
  const proposalAuthor = reveal.revealed_proposals[winner.id];
  const mediaLabel = winner.media_type === "movie" ? "Película" : "Serie";
  const runtimeUnit = winner.media_type === "tv" ? "min/ep" : "min";

  const lines: string[] = [
    getHeaderLabel(mode, nightNumber),
    "",
    `${getWonByLabel(reveal.won_by, mode)}`,
    `Ganadora: ${winner.title} (${winner.year})`,
    `${mediaLabel} · ${winner.runtime_minutes} ${runtimeUnit} · ${winner.rating.toFixed(1)}★`,
  ];

  if (primaryPlatform) {
    lines.push(`Disponible en: ${PLATFORM_LABELS[primaryPlatform]}`);
  }
  if (typeof reveal.compatibility_pct === "number") {
    const compatLabel = mode === "couple" ? "Compatibilidad" : "Afinidad del grupo";
    const ratio =
      typeof reveal.compatibility_compared === "number" && reveal.compatibility_compared > 0
        ? ` (${reveal.compatibility_agreed ?? 0} de ${reveal.compatibility_compared})`
        : "";
    lines.push(`${compatLabel}: ${reveal.compatibility_pct}%${ratio}`);
  }
  if (proposalAuthor) {
    lines.push(`Sorpresa: era la propuesta secreta de ${proposalAuthor}.`);
  }
  if (reveal.insights[0]) {
    lines.push(`${reveal.insights[0].headline}: ${reveal.insights[0].detail}`);
  }
  const cleanPlayers = playerNames.map((n) => n.trim()).filter(Boolean);
  if (cleanPlayers.length > 0 && mode !== "solo") {
    lines.push(`Grupo: ${cleanPlayers.join(" · ")}`);
  }

  const shareUrl = getPublicShareUrl(publicUrl);
  lines.push("", shareUrl ? `Decidido con Kinori · ${shareUrl}` : "Decidido con Kinori");
  return lines.join("\n");
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        // Fill remaining words into last line and truncate with ellipsis if needed
        const rest = [current, ...words.slice(i + 1)].join(" ");
        let trimmed = rest;
        while (trimmed.length > 1 && ctx.measureText(trimmed).width > maxWidth) {
          trimmed = `${trimmed.slice(0, -2).trimEnd()}…`;
        }
        lines.push(trimmed);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

const FONT_FAMILY = '"Manrope", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export async function renderNightCardPng(input: ShareNightCardInput): Promise<Blob | null> {
  if (typeof document === "undefined") return null;

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const { reveal, mode = "couple", nightNumber, playerNames = [] } = input;
  const { winner } = reveal;
  const primaryPlatform = winner.platforms_mx[0] ?? null;
  const proposalAuthor = reveal.revealed_proposals[winner.id];
  const mediaLabel = winner.media_type === "movie" ? "Película" : "Serie";
  const runtimeUnit = winner.media_type === "tv" ? "min/ep" : "min";

  // 1. Crisp #050507 ground (no SaaS radial glows)
  ctx.fillStyle = "#050507";
  ctx.fillRect(0, 0, width, height);

  // 2. Outer editorial ticket frame (#0E1015 + #222631) + clean 4px top bar (#1D63DC)
  const pad = 56;
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 28);
  ctx.fillStyle = "#0E1015";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#222631";
  ctx.stroke();

  ctx.save();
  ctx.fillStyle = "#1D63DC";
  ctx.fillRect(pad + 28, pad, width - (pad + 28) * 2, 4);
  ctx.restore();

  const innerX = pad + 64;
  const innerWidth = width - innerX * 2;

  // 3. Geometric Kinori BrandMark synced with BrandMark.tsx & favicon.svg
  const markX = innerX;
  const markY = pad + 64;
  drawRoundedRect(ctx, markX, markY, 52, 52, 12);
  ctx.fillStyle = "#0B0D12";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#343A4B";
  ctx.stroke();

  drawRoundedRect(ctx, markX + 9, markY + 15, 34, 22, 4);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = "#FFFFFF";
  ctx.stroke();

  drawRoundedRect(ctx, markX + 21, markY + 21, 10, 10, 2);
  ctx.fillStyle = "#609BFF";
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 40px ${FONT_FAMILY}`;
  ctx.textBaseline = "middle";
  ctx.fillText("Kinori", markX + 68, markY + 27);

  // 4. Night & Mode pill on top right
  const pillText =
    nightNumber && nightNumber > 0
      ? `NOCHE #${nightNumber} · ${GAME_MODE_META[mode].label.toUpperCase()}`
      : `MODO ${GAME_MODE_META[mode].label.toUpperCase()}`;
  ctx.font = `700 20px ${FONT_FAMILY}`;
  const pillTextWidth = ctx.measureText(pillText).width;
  const pillW = pillTextWidth + 44;
  const pillH = 48;
  const pillX = width - innerX - pillW;
  const pillY = markY + 2;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fillStyle = "rgba(29, 99, 220, 0.2)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(96, 155, 255, 0.45)";
  ctx.stroke();
  ctx.fillStyle = "#609BFF";
  ctx.fillText(pillText, pillX + 22, pillY + pillH / 2 + 1);

  // Divider
  ctx.strokeStyle = "#222631";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, markY + 86);
  ctx.lineTo(width - innerX, markY + 86);
  ctx.stroke();

  // 5. Won-by eyebrow
  let cursorY = markY + 150;
  ctx.fillStyle = "#609BFF";
  ctx.font = `700 26px ${FONT_FAMILY}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(getWonByLabel(reveal.won_by, mode).toUpperCase(), innerX, cursorY);

  // 6. Winner title (wrapped up to 3 lines, dynamically scaled to prevent footer collision)
  cursorY += 78;
  ctx.fillStyle = "#FFFFFF";
  let titleFontSize = winner.title.length > 44 ? 52 : winner.title.length > 28 ? 62 : 76;
  ctx.font = `700 ${titleFontSize}px ${FONT_FAMILY}`;
  let titleLines = wrapTextLines(ctx, winner.title, innerWidth, 3);
  if (titleLines.length === 3 && titleFontSize > 52) {
    titleFontSize = 52;
    ctx.font = `700 ${titleFontSize}px ${FONT_FAMILY}`;
    titleLines = wrapTextLines(ctx, winner.title, innerWidth, 3);
  }
  const titleLineHeight = Math.round(titleFontSize * 1.12);
  for (const line of titleLines) {
    ctx.fillText(line, innerX, cursorY);
    cursorY += titleLineHeight;
  }

  // 7. Meta & genres
  cursorY += 12;
  ctx.fillStyle = "#B4BCCB";
  ctx.font = `600 28px ${FONT_FAMILY}`;
  ctx.fillText(
    `${winner.year}  ·  ${mediaLabel}  ·  ${winner.runtime_minutes} ${runtimeUnit}  ·  ${winner.rating.toFixed(1)}★`,
    innerX,
    cursorY
  );

  if (winner.genres.length > 0) {
    cursorY += 42;
    ctx.fillStyle = "#8E98AE";
    ctx.font = `500 24px ${FONT_FAMILY}`;
    const genresLine = wrapTextLines(ctx, winner.genres.join("  ·  "), innerWidth, 1)[0] ?? "";
    ctx.fillText(genresLine, innerX, cursorY);
  }

  // 8. Primary platform pill
  if (primaryPlatform) {
    cursorY += 50;
    const platText = `VER EN ${PLATFORM_LABELS[primaryPlatform].toUpperCase()}`;
    ctx.font = `700 24px ${FONT_FAMILY}`;
    const platW = ctx.measureText(platText).width + 56;
    const platH = 58;
    drawRoundedRect(ctx, innerX, cursorY, platW, platH, 14);
    ctx.fillStyle = "#1D63DC";
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(platText, innerX + 28, cursorY + platH / 2 + 1);
    ctx.textBaseline = "alphabetic";
    cursorY += platH;
  }

  // Footer anchor reserved upfront so insights/players never collide
  const footerY = height - pad - 58;
  const footerDividerY = footerY - 36;
  const cleanPlayers = mode === "solo" ? [] : playerNames.map((n) => n.trim()).filter(Boolean);
  const playersBlockReserve = cleanPlayers.length > 0 ? 116 : 24;
  const maxCardBottom = footerDividerY - 28 - playersBlockReserve;

  // 9. Compatibility & Insights editorial band (hairlines top & bottom, zero nested box or left bar)
  const cardHeadline = proposalAuthor
    ? `Sorpresa: era la propuesta secreta de ${proposalAuthor}`
    : (reveal.insights[0]?.headline ?? "Noche decidida sin discutir");
  const cardDetail = proposalAuthor
    ? (reveal.insights[0]?.headline
        ? `${reveal.insights[0].headline} — ${reveal.insights[0].detail}`
        : `Nadie lo sabía durante la ronda y terminó ganando la noche.`)
    : (reveal.insights[0]?.detail ??
      "Cruzamos los gustos de todos para llegar a la ganadora perfecta.");

  const hasCompatibility = typeof reveal.compatibility_pct === "number";
  const cardY = Math.min(Math.max(cursorY + 52, 760), Math.max(cursorY + 32, maxCardBottom - 190));
  const cardH = Math.max(176, Math.min(224, maxCardBottom - cardY));

  ctx.strokeStyle = "#222631";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, cardY);
  ctx.lineTo(width - innerX, cardY);
  ctx.moveTo(innerX, cardY + cardH);
  ctx.lineTo(width - innerX, cardY + cardH);
  ctx.stroke();

  let insightX = innerX;
  let insightWidth = innerWidth;

  if (hasCompatibility) {
    const colW = 270;
    const dividerX = innerX + colW;
    ctx.strokeStyle = "#222631";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(dividerX, cardY + 24);
    ctx.lineTo(dividerX, cardY + cardH - 24);
    ctx.stroke();

    ctx.fillStyle = "#609BFF";
    ctx.font = `800 68px ${FONT_FAMILY}`;
    ctx.fillText(`${reveal.compatibility_pct}%`, innerX, cardY + 86);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 20px ${FONT_FAMILY}`;
    ctx.fillText(
      mode === "solo"
        ? "NOCHE EN SOLITARIO"
        : mode === "couple"
          ? "COMPATIBLES EN CINE"
          : "AFINIDAD DEL GRUPO",
      innerX,
      cardY + 124
    );

    if (typeof reveal.compatibility_compared === "number" && reveal.compatibility_compared > 0) {
      ctx.fillStyle = "#8E98AE";
      ctx.font = `500 18px ${FONT_FAMILY}`;
      ctx.fillText(
        `${reveal.compatibility_agreed ?? 0} de ${reveal.compatibility_compared} en común`,
        innerX,
        cardY + 154
      );
    }

    insightX = dividerX + 34;
    insightWidth = width - innerX - insightX;
  }

  ctx.fillStyle = "#609BFF";
  ctx.font = `700 25px ${FONT_FAMILY}`;
  const headlineLines = wrapTextLines(ctx, cardHeadline, insightWidth, 2);
  let cardTextY = cardY + 52;
  for (const line of headlineLines) {
    ctx.fillText(line, insightX, cardTextY);
    cardTextY += 34;
  }

  ctx.fillStyle = "#B4BCCB";
  ctx.font = `500 22px ${FONT_FAMILY}`;
  const detailLines = wrapTextLines(ctx, cardDetail, insightWidth, 2);
  cardTextY += 12;
  for (const line of detailLines) {
    ctx.fillText(line, insightX, cardTextY);
    cardTextY += 31;
  }

  // 10. Players row
  if (cleanPlayers.length > 0) {
    const playersY = Math.min(cardY + cardH + 54, footerDividerY - 58);
    ctx.fillStyle = "#8E98AE";
    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillText("DECIDIDO POR", innerX, playersY);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `600 26px ${FONT_FAMILY}`;
    const playersLine = wrapTextLines(ctx, cleanPlayers.join("  ·  "), innerWidth, 1)[0] ?? "";
    ctx.fillText(playersLine, innerX, playersY + 38);
  }

  // 11. Footer: POWERED BY CÓDIGO DEL NORTE
  ctx.strokeStyle = "#222631";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footerDividerY);
  ctx.lineTo(width - innerX, footerDividerY);
  ctx.stroke();

  const shareUrl = getPublicShareUrl(input.publicUrl);
  const footerText = shareUrl
    ? `${formatPublicDisplayHost(shareUrl).toUpperCase()}  ·  POWERED BY CÓDIGO DEL NORTE`
    : "POWERED BY CÓDIGO DEL NORTE";
  ctx.fillStyle = "#8E98AE";
  ctx.font = `600 18px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.fillText(footerText, width / 2, footerY + 2);
  ctx.textAlign = "left";

  return new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}

export async function shareNightCard(
  input: ShareNightCardInput
): Promise<"shared" | "downloaded" | "copied" | "failed"> {
  const summaryText = buildShareSummaryText(input);
  const blob = await renderNightCardPng(input);
  const fileName =
    input.nightNumber && input.nightNumber > 0
      ? `kinori-noche-${input.nightNumber}.png`
      : "kinori-noche.png";

  if (blob) {
    const file =
      typeof File !== "undefined" ? new File([blob], fileName, { type: "image/png" }) : null;

    if (
      file &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      try {
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Kinori · ${input.reveal.winner.title}`,
            text: summaryText,
            files: [file],
          });
          return "shared";
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return "failed";
        }
        // Fall through to desktop download
      }
    }

    if (typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = fileName;
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        void copyTextWithFallback(summaryText);
        return "downloaded";
      } catch {
        // Fall through to clipboard copy
      }
    }
  }

  const copied = await copyTextWithFallback(summaryText);
  return copied ? "copied" : "failed";
}
