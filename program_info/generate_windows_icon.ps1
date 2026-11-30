# Generate the PrismSkinCracked Windows application icon.
# The PNG payload is wrapped in a standard ICO container for the PE resource compiler.
Add-Type -AssemblyName System.Drawing

$bitmap = [System.Drawing.Bitmap]::new(256, 256, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)

$bounds = [System.Drawing.Rectangle]::new(8, 8, 240, 240)
$background = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $bounds,
    [System.Drawing.Color]::FromArgb(18, 25, 43),
    [System.Drawing.Color]::FromArgb(57, 69, 125),
    45
)
$round = [System.Drawing.Drawing2D.GraphicsPath]::new()
$round.AddArc(8, 8, 48, 48, 180, 90)
$round.AddArc(200, 8, 48, 48, 270, 90)
$round.AddArc(200, 200, 48, 48, 0, 90)
$round.AddArc(8, 200, 48, 48, 90, 90)
$round.CloseFigure()
$graphics.FillPath($background, $round)

$cyan = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(65, 220, 255))
$blue = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(74, 139, 255))
$violet = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(166, 105, 255))
$outline = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(225, 245, 255), 5)

$left = [System.Drawing.Point[]]@(
    [System.Drawing.Point]::new(128, 35),
    [System.Drawing.Point]::new(60, 151),
    [System.Drawing.Point]::new(128, 184)
)
$right = [System.Drawing.Point[]]@(
    [System.Drawing.Point]::new(128, 35),
    [System.Drawing.Point]::new(196, 151),
    [System.Drawing.Point]::new(128, 184)
)
$top = [System.Drawing.Point[]]@(
    [System.Drawing.Point]::new(128, 35),
    [System.Drawing.Point]::new(60, 151),
    [System.Drawing.Point]::new(196, 151)
)
$graphics.FillPolygon($cyan, $left)
$graphics.FillPolygon($blue, $right)
$graphics.FillPolygon($violet, $top)
$graphics.DrawPolygon($outline, [System.Drawing.Point[]]@(
    [System.Drawing.Point]::new(128, 35),
    [System.Drawing.Point]::new(196, 151),
    [System.Drawing.Point]::new(128, 184),
    [System.Drawing.Point]::new(60, 151)
))

# Pixel-skin accent.
$skin = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 207, 164))
$hair = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(70, 48, 48))
$shirt = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(70, 205, 145))
$graphics.FillRectangle($hair, 170, 171, 34, 12)
$graphics.FillRectangle($skin, 174, 183, 26, 25)
$graphics.FillRectangle($shirt, 166, 208, 42, 22)
$graphics.FillRectangle($hair, 174, 183, 7, 5)
$graphics.FillRectangle($hair, 193, 183, 7, 5)

$pngStream = [System.IO.MemoryStream]::new()
$bitmap.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $pngStream.ToArray()
$iconPath = Join-Path $PSScriptRoot "PrismSkinCracked.ico"
$file = [System.IO.File]::Create($iconPath)
$writer = [System.IO.BinaryWriter]::new($file)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]1)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]32)
$writer.Write([UInt32]$pngBytes.Length)
$writer.Write([UInt32]22)
$writer.Write($pngBytes)
$writer.Dispose()
$file.Dispose()
$pngStream.Dispose()
$graphics.Dispose()
$bitmap.Dispose()
$background.Dispose()
$round.Dispose()
$cyan.Dispose()
$blue.Dispose()
$violet.Dispose()
$outline.Dispose()
$skin.Dispose()
$hair.Dispose()
$shirt.Dispose()
Write-Host "Generated PrismSkinCracked Windows icon."
