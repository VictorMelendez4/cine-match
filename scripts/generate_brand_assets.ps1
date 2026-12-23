Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "Stop"
$PublicDir = Join-Path $PSScriptRoot "..\frontend\public"
if (-not (Test-Path $PublicDir)) {
  New-Item -ItemType Directory -Path $PublicDir | Out-Null
}

function New-RoundedRectPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$W,
    [float]$H,
    [float]$R
  )
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = [Math]::Min($R * 2, [Math]::Min($W, $H))
  if ($d -le 0) {
    $path.AddRectangle([System.Drawing.RectangleF]::new($X, $Y, $W, $H))
    return $path
  }
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Draw-BrandMark {
  param(
    [System.Drawing.Graphics]$G,
    [float]$X,
    [float]$Y,
    [float]$Size
  )
  $s = $Size / 32.0
  $bgColor = [System.Drawing.ColorTranslator]::FromHtml("#0B0D12")
  $borderColor = [System.Drawing.ColorTranslator]::FromHtml("#343A4B")
  $white = [System.Drawing.ColorTranslator]::FromHtml("#FFFFFF")
  $beacon = [System.Drawing.ColorTranslator]::FromHtml("#609BFF")

  $outer = New-RoundedRectPath ($X + 1 * $s) ($Y + 1 * $s) (30 * $s) (30 * $s) (7 * $s)
  $bgBrush = New-Object System.Drawing.SolidBrush $bgColor
  $borderPen = New-Object System.Drawing.Pen $borderColor, (2.0 * $s)
  $G.FillPath($bgBrush, $outer)
  $G.DrawPath($borderPen, $outer)

  $screen = New-RoundedRectPath ($X + 5 * $s) ($Y + 8.5 * $s) (22 * $s) (15 * $s) (3 * $s)
  $screenPen = New-Object System.Drawing.Pen $white, (2.4 * $s)
  $G.DrawPath($screenPen, $screen)

  $dot = New-RoundedRectPath ($X + 12.5 * $s) ($Y + 12.5 * $s) (7 * $s) (7 * $s) (1.5 * $s)
  $dotBrush = New-Object System.Drawing.SolidBrush $beacon
  $G.FillPath($dotBrush, $dot)

  $outer.Dispose(); $screen.Dispose(); $dot.Dispose()
  $bgBrush.Dispose(); $borderPen.Dispose(); $screenPen.Dispose(); $dotBrush.Dispose()
}

function New-AppIcon {
  param([int]$Size, [string]$OutPath)
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml("#050507"))

  $pad = [float]($Size * 0.08)
  Draw-BrandMark -G $g -X $pad -Y $pad -Size ([float]($Size - $pad * 2))

  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

function New-OgImage {
  param([string]$OutPath)
  $W = 1200
  $H = 630
  $bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  $ground = [System.Drawing.ColorTranslator]::FromHtml("#050507")
  $surface = [System.Drawing.ColorTranslator]::FromHtml("#0E1015")
  $hairline = [System.Drawing.ColorTranslator]::FromHtml("#222631")
  $accentFill = [System.Drawing.ColorTranslator]::FromHtml("#1D63DC")
  $accentText = [System.Drawing.ColorTranslator]::FromHtml("#609BFF")
  $ink = [System.Drawing.ColorTranslator]::FromHtml("#FFFFFF")
  $inkSec = [System.Drawing.ColorTranslator]::FromHtml("#B4BCCB")
  $inkMuted = [System.Drawing.ColorTranslator]::FromHtml("#8E98AE")

  $g.Clear($ground)

  # Editorial frame + crisp 4px top bar
  $pad = 40
  $frame = New-RoundedRectPath $pad $pad ($W - $pad * 2) ($H - $pad * 2) 24
  $surfBrush = New-Object System.Drawing.SolidBrush $surface
  $framePen = New-Object System.Drawing.Pen $hairline, 2
  $g.FillPath($surfBrush, $frame)
  $g.DrawPath($framePen, $frame)

  $barBrush = New-Object System.Drawing.SolidBrush $accentFill
  $g.FillRectangle($barBrush, ($pad + 24), $pad, ($W - ($pad + 24) * 2), 4)

  # BrandMark + Wordmark
  Draw-BrandMark -G $g -X 104 -Y 106 -Size 60
  $wordFont = New-Object System.Drawing.Font "Segoe UI", 34, ([System.Drawing.FontStyle]::Bold)
  $inkBrush = New-Object System.Drawing.SolidBrush $ink
  $g.DrawString("CineMatch", $wordFont, $inkBrush, 180, 108)

  # Pill tag
  $tagFont = New-Object System.Drawing.Font "Segoe UI", 13, ([System.Drawing.FontStyle]::Bold)
  $tagBrush = New-Object System.Drawing.SolidBrush $accentText
  $tagText = "PAREJA  ·  AMIGOS  ·  FAMILIA"
  $g.DrawString($tagText, $tagFont, $tagBrush, 104, 214)

  # Headline
  $headFont = New-Object System.Drawing.Font "Segoe UI", 46, ([System.Drawing.FontStyle]::Bold)
  $headRect = [System.Drawing.RectangleF]::new(102, 250, 990, 150)
  $g.DrawString("Decidan que ver hoy`nen 60 segundos", $headFont, $inkBrush, $headRect)

  # Replace ASCII 'que' with accented 'qué' safely via Unicode escape
  $g.FillRectangle($surfBrush, 100, 248, 1000, 162)
  $headlineText = "Decidan qu" + [char]0x00E9 + " ver hoy`nen 60 segundos"
  $g.DrawString($headlineText, $headFont, $inkBrush, $headRect)

  # Subtitle
  $subFont = New-Object System.Drawing.Font "Segoe UI", 19, ([System.Drawing.FontStyle]::Regular)
  $subBrush = New-Object System.Drawing.SolidBrush $inkSec
  $subtitleText = "Sin cuentas ni discusiones  ·  Disponible en tus plataformas"
  $g.DrawString($subtitleText, $subFont, $subBrush, 104, 428)

  # Divider + footer
  $divPen = New-Object System.Drawing.Pen $hairline, 1.5
  $g.DrawLine($divPen, 104, 514, ($W - 104), 514)

  $footFont = New-Object System.Drawing.Font "Segoe UI", 13, ([System.Drawing.FontStyle]::Bold)
  $mutedBrush = New-Object System.Drawing.SolidBrush $inkMuted
  $footerText = "POWERED BY C" + [char]0x00D3 + "DIGO DEL NORTE"
  $g.DrawString($footerText, $footFont, $mutedBrush, 104, 536)

  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $frame.Dispose(); $surfBrush.Dispose(); $framePen.Dispose(); $barBrush.Dispose()
  $wordFont.Dispose(); $inkBrush.Dispose(); $tagFont.Dispose(); $tagBrush.Dispose()
  $headFont.Dispose(); $subFont.Dispose(); $subBrush.Dispose()
  $divPen.Dispose(); $footFont.Dispose(); $mutedBrush.Dispose()
  $g.Dispose(); $bmp.Dispose()
}

New-AppIcon -Size 192 -OutPath (Join-Path $PublicDir "icon-192.png")
New-AppIcon -Size 512 -OutPath (Join-Path $PublicDir "icon-512.png")
New-OgImage -OutPath (Join-Path $PublicDir "og-image.png")

Get-Item (Join-Path $PublicDir "icon-192.png"), (Join-Path $PublicDir "icon-512.png"), (Join-Path $PublicDir "og-image.png") |
  Select-Object Name, Length
