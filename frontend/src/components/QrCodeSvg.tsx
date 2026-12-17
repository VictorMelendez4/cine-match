import QRCode from "qrcode";
import { useMemo } from "react";

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({
  value,
  size = 136,
  label = "Código QR para unirse a la sala",
}: QrCodeSvgProps) {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
      return qr.modules;
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) {
    return null;
  }

  const count = matrix.size;
  const margin = 2;
  const viewSize = count + margin * 2;
  const cells: { x: number; y: number }[] = [];

  for (let y = 0; y < count; y += 1) {
    for (let x = 0; x < count; x += 1) {
      if (matrix.get(y, x)) {
        cells.push({ x: x + margin, y: y + margin });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="shrink-0 rounded-lg border border-[#312822] bg-[#13100E]"
    >
      <rect width={viewSize} height={viewSize} fill="#13100E" />
      {cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x}
          y={cell.y}
          width={1}
          height={1}
          fill="#F5EFE6"
        />
      ))}
    </svg>
  );
}
