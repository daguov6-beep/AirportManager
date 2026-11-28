param(
  [string]$OutPath = "launcher\app.ico"
)

Add-Type -AssemblyName System.Drawing

$size = 64
$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

# Rounded dark-blue background badge
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point(0, 0)),
  (New-Object System.Drawing.Point($size, $size)),
  [System.Drawing.Color]::FromArgb(255, 14, 165, 233),
  [System.Drawing.Color]::FromArgb(255, 37, 99, 235)
)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 14
$path.AddArc(2, 2, $r, $r, 180, 90)
$path.AddArc($size - $r - 2, 2, $r, $r, 270, 90)
$path.AddArc($size - $r - 2, $size - $r - 2, $r, $r, 0, 90)
$path.AddArc(2, $size - $r - 2, $r, $r, 90, 90)
$path.CloseFigure()
$g.FillPath($bgBrush, $path)

# White shield silhouette in center
$shield = New-Object System.Drawing.Drawing2D.GraphicsPath
$pts = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(32, 11)),
  (New-Object System.Drawing.PointF(50, 18)),
  (New-Object System.Drawing.PointF(48, 36)),
  (New-Object System.Drawing.PointF(32, 53)),
  (New-Object System.Drawing.PointF(16, 36)),
  (New-Object System.Drawing.PointF(14, 18))
)
$shield.AddPolygon($pts)
$whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 255, 255, 255))
$g.FillPath($whiteBrush, $shield)

# Green checkmark inside shield
$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 22, 163, 74), 4.5)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawLines($pen, [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(23, 32)),
  (New-Object System.Drawing.PointF(30, 39)),
  (New-Object System.Drawing.PointF(42, 25))
))

$g.Dispose()

# Save as PNG-in-ICO (modern Windows Vista/10/11 native ICO format)
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $ms.ToArray()
$ms.Dispose()
$bmp.Dispose()

$outDir = Split-Path -Parent $OutPath
if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }

$fs = [System.IO.File]::Open($OutPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR
$bw.Write([UInt16]0)   # Reserved
$bw.Write([UInt16]1)   # Type: ICO
$bw.Write([UInt16]1)   # Count: 1
# ICONDIRENTRY
$bw.Write([Byte]$size) # Width
$bw.Write([Byte]$size) # Height
$bw.Write([Byte]0)     # ColorCount
$bw.Write([Byte]0)     # Reserved
$bw.Write([UInt16]1)   # Planes
$bw.Write([UInt16]32)  # BitCount
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)  # Offset (6 + 16)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()
Write-Output "Generated $OutPath ($($pngBytes.Length) bytes PNG-in-ICO)"
